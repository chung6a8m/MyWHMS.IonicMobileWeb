import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { link, lstat, mkdir, open, readFile, readdir, realpath, rename, rmdir, unlink } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { manifestName, parseReleaseMarker, sha256, validateArtifact } from './artifact.mjs';
import { verifyBackend, verifyListener } from './trial-backend.mjs';

const assetName = /^[A-Za-z0-9][A-Za-z0-9_.-]*-[A-Za-z0-9_-]{8}\.(js|css|svg|woff|woff2)$/;
const config = fileURLToPath(new URL('../Caddyfile.trial', import.meta.url));

async function statIfPresent(path) {
  try {
    return await lstat(path);
  } catch (error) {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  }
}

async function readRegular(path) {
  if (!(await lstat(path)).isFile()) throw new Error(`Expected a regular file: ${path}`);
  return readFile(path);
}

async function directory(path, create = false) {
  if (create) await mkdir(path, { recursive: true });
  if (!(await lstat(path)).isDirectory()) throw new Error(`Expected a regular directory: ${path}`);
  return realpath(path);
}

async function layout(root, create = false) {
  const target = resolve(root);
  if (target === dirname(target)) throw new Error('Select a dedicated directory for the trial.');
  const trialRoot = await directory(target, create);
  const releases = await directory(join(trialRoot, 'releases'), create);
  const shared = await directory(join(trialRoot, 'shared'), create);
  const assets = await directory(join(shared, 'assets'), create);
  const current = await directory(join(trialRoot, 'current'), create);
  return { trialRoot, releases, shared, assets, current };
}

async function writeNew(path, bytes) {
  const file = await open(path, 'wx');
  try {
    await file.writeFile(bytes);
    await file.sync();
  } finally {
    await file.close();
  }
}

async function deleteFileIfPresent(path) {
  await unlink(path).catch((error) => { if (error.code !== 'ENOENT') throw error; });
}

async function renameWithWindowsRetry(from, to) {
  const retryMs = [30, 60, 120, 240, 480, 960];
  for (let attempt = 0; ; attempt++) {
    try {
      await rename(from, to);
      return;
    } catch (error) {
      if (process.platform !== 'win32' || !['EACCES', 'EBUSY', 'EPERM'].includes(error.code) || attempt >= retryMs.length) throw error;
      await delay(retryMs[attempt]);
    }
  }
}

async function assertSameFile(path, bytes) {
  if (!(await readRegular(path)).equals(bytes)) throw new Error(`Release file collision: ${path}`);
}

async function installAsset(path, bytes) {
  const temporary = join(dirname(path), `.asset-${randomUUID()}`);
  try {
    await writeNew(temporary, bytes);
    try {
      await link(temporary, path);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      await assertSameFile(path, bytes);
    }
  } finally {
    await deleteFileIfPresent(temporary);
  }
}

async function retainRelease(releases, artifact) {
  const { manifest, manifestBytes, contents } = artifact;
  const retained = join(releases, manifest.buildId);
  const releasesMatch = async () => {
    const existing = await validateArtifact(retained, { backendTargetCommit: manifest.backendTargetCommit });
    if (!existing.manifestBytes.equals(manifestBytes)) throw new Error(`Release manifest collision: ${manifest.buildId}`);
  };
  if (await statIfPresent(retained)) return releasesMatch();

  const temporary = join(releases, `.release-${randomUUID()}`);
  await mkdir(temporary);
  try {
    await mkdir(join(temporary, 'assets'));
    for (const [name, bytes] of contents) await writeNew(join(temporary, name), bytes);
    await writeNew(join(temporary, manifestName), manifestBytes);
    if (dirname(await realpath(temporary)) !== releases || dirname(retained) !== releases) {
      throw new Error('Release staging must stay within the trial releases directory.');
    }
    try {
      await renameWithWindowsRetry(temporary, retained);
    } catch (error) {
      if (!(await statIfPresent(retained)) || !['EEXIST', 'ENOTEMPTY', 'EPERM', 'EACCES'].includes(error.code)) throw error;
      await releasesMatch();
    }
  } finally {
    if (await statIfPresent(temporary)) {
      for (const name of contents.keys()) await deleteFileIfPresent(join(temporary, name));
      await deleteFileIfPresent(join(temporary, manifestName));
      if (await statIfPresent(join(temporary, 'assets'))) await rmdir(join(temporary, 'assets'));
      await rmdir(temporary);
    }
  }
}

async function replaceHtml(currentDir, bytes) {
  const active = join(currentDir, 'index.html');
  const previous = await statIfPresent(active);
  if (previous && !previous.isFile()) throw new Error('Current HTML must be a regular file.');
  const temporary = join(currentDir, `.index-${randomUUID()}`);
  try {
    await writeNew(temporary, bytes);
    // Readers must observe the whole previous HTML or the whole replacement.
    await renameWithWindowsRetry(temporary, active);
  } finally {
    await deleteFileIfPresent(temporary);
  }
}

export async function activate(artifactDir, trialDir, backendPublished, backendManifest) {
  const artifact = await validateArtifact(resolve(artifactDir));
  const { manifest, manifestBytes, contents } = artifact;
  const backend = await verifyBackend(backendPublished, backendManifest, manifest.backendTargetCommit);
  const { releases, shared, current } = await layout(trialDir, true);
  const files = [...contents].filter(([name]) => name.startsWith('assets/'));
  for (const [name, bytes] of files) {
    const existing = join(shared, name);
    if (await statIfPresent(existing)) await assertSameFile(existing, bytes);
  }
  await retainRelease(releases, artifact);
  for (const [name, bytes] of files) await installAsset(join(shared, name), bytes);
  await replaceHtml(current, contents.get('index.html'));
  console.log(JSON.stringify({ action: 'activate', buildId: manifest.buildId, clientCommit: manifest.clientCommit,
    manifestSha256: sha256(manifestBytes), backend }));
}

export async function serve(caddy, trialDir, origin, backendPort, backendPublished, backendManifest) {
  const url = new URL(origin);
  if (!/^https?:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(origin) || !url.port || Number(url.port) < 1024
    || !/^[1-9]\d{0,4}$/.test(backendPort) || Number(backendPort) > 65535 || Number(backendPort) < 1024 || backendPort === url.port) {
    throw new Error('Use a loopback trial origin and a separate loopback backend port between 1024 and 65535.');
  }
  const { trialRoot, releases, shared, assets, current } = await layout(trialDir);
  const html = await readRegular(join(current, 'index.html'));
  const marker = parseReleaseMarker(html.toString('utf8'));
  const release = await validateArtifact(join(releases, marker.buildId), { backendTargetCommit: marker.backendTargetCommit });
  if (release.manifest.buildId !== marker.buildId || !release.contents.get('index.html').equals(html)) {
    throw new Error('Active HTML differs from the retained release.');
  }
  for (const entry of await readdir(assets, { withFileTypes: true })) {
    if (entry.name.startsWith('.asset-') && entry.isFile()) continue;
    if (!entry.isFile() || !assetName.test(entry.name)) throw new Error(`Unexpected file in shared assets: ${entry.name}`);
  }
  for (const [name, bytes] of release.contents) {
    if (name.startsWith('assets/')) await assertSameFile(join(shared, name), bytes);
  }
  const backend = await verifyBackend(backendPublished, backendManifest, release.manifest.backendTargetCommit);
  const listener = await verifyListener(backendPort, backend);
  if (url.protocol === 'https:' && !listener.forwarded) {
    throw new Error('HTTPS requires the controlled direct backend with --UseForwardedHeaders=True.');
  }
  const version = execFileSync(caddy, ['version'], { encoding: 'utf8', timeout: 5000 }).trim();
  if (!/^v2\.11\.2(?:\s|$)/.test(version)) throw new Error(`Expected Caddy 2.11.2, found ${version}`);
  const options = {
    stdio: 'inherit',
    env: { ...process.env, IMW_TRIAL_ROOT: trialRoot.replaceAll('\\', '/'), IMW_TRIAL_ORIGIN: origin,
      IMW_TRIAL_BACKEND_PORT: backendPort, XDG_DATA_HOME: await directory(join(trialRoot, 'caddy-data'), true),
      XDG_CONFIG_HOME: await directory(join(trialRoot, 'caddy-config'), true) },
  };
  const flags = ['--config', config, '--adapter', 'caddyfile'];
  execFileSync(caddy, ['validate', ...flags], options);
  console.log(JSON.stringify({ action: 'serve', origin, buildId: marker.buildId, clientCommit: marker.clientCommit,
    manifestSha256: sha256(release.manifestBytes), backend, listener, caddy: version }));
  execFileSync(caddy, ['run', ...flags], options);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, ...args] = process.argv.slice(2);
  try {
    if (command === 'activate' && args.length === 4) await activate(...args);
    else if (command === 'serve' && args.length === 6) await serve(...args);
    else throw new Error('Usage: trial.mjs activate <artifact> <trial-root> <backend-publish> <backend-manifest> | '
      + 'serve <caddy-executable> <trial-root> <origin> <backend-port> <backend-publish> <backend-manifest>');
  } catch (error) {
    console.error(error.stderr?.trim() || error.message);
    process.exitCode = 1;
  }
}
