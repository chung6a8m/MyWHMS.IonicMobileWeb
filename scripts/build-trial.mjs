import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { lstat, mkdir, mkdtemp, open, readFile, realpath, rm, rmdir, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  artifactBasePath, artifactContract, artifactMode, backendBaselineCommit, createReleaseMarker, fileInventory,
  manifestName, readArtifactContents, sha256, validateArtifact,
} from './artifact.mjs';

const repo = await realpath(fileURLToPath(new URL('..', import.meta.url)));

function git(...args) {
  return execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
}

function sourceHead() {
  return git('rev-parse', '--verify', 'HEAD^{commit}');
}

function descendant(parent, child) {
  const path = relative(parent, child);
  return path && path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path) ? path : undefined;
}

function verifyCleanSource(expected, stage) {
  const gitStage = stage && descendant(repo, stage);
  const paths = gitStage ? ['--', '.', `:(top,literal,exclude)${gitStage.split(sep).join('/')}`] : [];
  if (!/^[a-f0-9]{40}$/.test(expected) || sourceHead() !== expected) throw new Error('Checkout does not match the requested full client SHA');
  if (git('status', '--porcelain=v1', '--untracked-files=all', ...paths)) throw new Error('Build requires a clean client checkout');
}

async function checkAbsent(path) {
  try {
    await lstat(path);
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  throw new Error(`Use a new artifact output directory; this path already exists: ${path}`);
}

async function toolingIdentity() {
  const packagePath = join(repo, 'package.json');
  const { engines, packageManager } = JSON.parse(await readFile(packagePath, 'utf8'));
  const nodeVersion = process.versions.node;
  const npmCli = process.env.npm_execpath;
  if (!npmCli) throw new Error('Run the trial builder through npm run build:trial');
  const npmVersion = execFileSync(process.execPath, [npmCli, '--version'], { cwd: repo, encoding: 'utf8' }).trim();
  if (nodeVersion !== engines.node || npmVersion !== engines.npm || packageManager !== `npm@${npmVersion}`) {
    throw new Error(`Trial requires pinned Node ${engines.node} and npm ${engines.npm}; got Node ${nodeVersion} and npm ${npmVersion}`);
  }
  return { nodeVersion, npmVersion, lockSha256: sha256(await readFile(join(repo, 'package-lock.json'))) };
}

async function buildLive(stage, { buildId, draftRecovery }) {
  for (const key of Object.keys(process.env)) {
    if (/^VITE_/i.test(key)) delete process.env[key];
  }
  process.env.NODE_ENV = 'production';
  const { build } = await import('vite');
  await build({
    root: repo,
    mode: artifactMode,
    base: artifactBasePath,
    envDir: false,
    envPrefix: [],
    publicDir: false,
    define: { __IMW_TRIAL_BUILD_ID__: JSON.stringify(buildId), __IMW_DRAFT_RECOVERY__: draftRecovery },
    build: { outDir: stage, emptyOutDir: false, sourcemap: false },
  });
}

async function publishArtifact(output, { contents, manifestBytes }) {
  await mkdir(output);
  const assets = join(output, 'assets');
  const createdFiles = [];
  let createdAssets = false;
  try {
    await mkdir(assets);
    createdAssets = true;
    // The manifest goes last so a consumer cannot validate an incomplete output.
    for (const [name, bytes] of [...contents, [manifestName, manifestBytes]]) {
      const file = join(output, name);
      const handle = await open(file, 'wx');
      createdFiles.push(file);
      try {
        await handle.writeFile(bytes);
      } finally {
        await handle.close();
      }
    }
    await validateArtifact(output, { backendTargetCommit: backendBaselineCommit });
  } catch (error) {
    const results = await Promise.allSettled(createdFiles.map((file) => unlink(file)));
    const cleanupErrors = results.flatMap((result) => result.status === 'rejected' ? [result.reason] : []);
    for (const directory of createdAssets ? [assets, output] : [output]) {
      await rmdir(directory).catch((cleanupError) => cleanupErrors.push(cleanupError));
    }
    if (cleanupErrors.length) {
      throw new AggregateError([error, ...cleanupErrors], `Artifact publication and cleanup failed at ${output}: ${error.message}`, { cause: error });
    }
    throw error;
  }
}

async function buildTrial([directory = 'dist', clientCommit = sourceHead(), ...extra]) {
  if (extra.length) throw new Error('Usage: npm run build:trial -- [new-output-directory] [full-client-sha]');
  verifyCleanSource(clientCommit);
  const tools = await toolingIdentity();
  const destination = resolve(repo, directory);
  await checkAbsent(destination);
  await mkdir(dirname(destination), { recursive: true });
  const parent = await realpath(dirname(destination));
  const output = join(parent, basename(destination));
  const stage = await mkdtemp(join(parent, '.imw-build-'));
  const identity = {
    schemaVersion: 1,
    clientCommit,
    dirty: false,
    buildId: randomBytes(32).toString('hex'),
    mode: artifactMode,
    basePath: artifactBasePath,
    apiContractVersion: artifactContract,
    draftRecovery: process.env.VITE_IMW_DRAFT_RECOVERY === 'true',
    ...tools,
    backendTargetCommit: backendBaselineCommit,
  };
  try {
    await buildLive(stage, identity);
    const index = join(stage, 'index.html');
    const html = await readFile(index, 'utf8');
    if (!html.includes('</head>')) throw new Error('Vite did not emit an HTML entry head');
    await writeFile(index, html.replace('</head>', `  ${createReleaseMarker(identity)}\n</head>`));

    const manifest = {
      ...identity,
      files: fileInventory(await readArtifactContents(stage)),
    };
    await writeFile(join(stage, manifestName), `${JSON.stringify(manifest, null, 2)}\n`);
    const artifact = await validateArtifact(stage, { backendTargetCommit: backendBaselineCommit });
    verifyCleanSource(clientCommit, stage);
    await publishArtifact(output, artifact);
    process.stdout.write(`Built trial ${identity.buildId} from ${clientCommit}\nArtifact ${output}\nManifest SHA-256 ${sha256(artifact.manifestBytes)}\n`);
  } finally {
    if (descendant(parent, stage) && basename(stage).startsWith('.imw-build-')) {
      await rm(stage, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 });
    }
  }
}

try {
  await buildTrial(process.argv.slice(2));
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
