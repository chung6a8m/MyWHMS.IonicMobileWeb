import { createHash } from 'node:crypto';
import { lstat, readFile, readdir } from 'node:fs/promises';
import { extname, join } from 'node:path';

export const manifestName = 'imw-manifest.json';
export const artifactBasePath = '/im/';
export const artifactContract = 'mobile-v1';
export const artifactMode = 'live';
export const backendBaselineCommit = '03f70f882282daaafd5065207a0a6017d27d3df5';

const digest = /^[a-f0-9]{64}$/;
const commit = /^[a-f0-9]{40}$/;
const semver = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/;
const assetPath = /^assets\/[A-Za-z0-9_-]+-[A-Za-z0-9_-]{8}\.(?:js|css|svg|woff|woff2)$/;
const manifestFields = [
  'schemaVersion', 'clientCommit', 'dirty', 'buildId', 'mode', 'basePath', 'apiContractVersion', 'nodeVersion',
  'npmVersion', 'lockSha256', 'backendTargetCommit', 'files',
];
const decoder = new TextDecoder('utf-8', { fatal: true });

export function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasKeys(value, names) {
  return isRecord(value) && Object.keys(value).length === names.length && names.every((name) => Object.hasOwn(value, name));
}

function releaseIdentity({ buildId, mode, basePath, apiContractVersion, clientCommit, backendTargetCommit, draftRecovery = false }) {
  if (typeof buildId !== 'string' || !digest.test(buildId) || typeof clientCommit !== 'string' || !commit.test(clientCommit) ||
      typeof backendTargetCommit !== 'string' || !commit.test(backendTargetCommit) || mode !== artifactMode ||
      basePath !== artifactBasePath || apiContractVersion !== artifactContract || typeof draftRecovery !== 'boolean') {
    throw new Error('Invalid artifact release identity');
  }
  return { buildId, mode, basePath, apiContractVersion, clientCommit, backendTargetCommit, draftRecovery };
}

export function createReleaseMarker(identity) {
  const { buildId, mode, basePath, apiContractVersion, clientCommit, backendTargetCommit, draftRecovery } = releaseIdentity(identity);
  const recovery = Object.hasOwn(identity, 'draftRecovery') ? ` data-draft-recovery="${draftRecovery}"` : '';
  return `<meta name="imw-release" content="${buildId}" data-mode="${mode}" data-base-path="${basePath}" data-api-contract="${apiContractVersion}" data-client-commit="${clientCommit}" data-backend-target="${backendTargetCommit}"${recovery}>`;
}

export function parseReleaseMarker(html) {
  const markers = html.match(/<meta\b[^>]*\bname\s*=\s*["']imw-release["'][^>]*>/gi) ?? [];
  const match = /^<meta name="imw-release" content="([a-f0-9]{64})" data-mode="(live)" data-base-path="(\/im\/)" data-api-contract="(mobile-v1)" data-client-commit="([a-f0-9]{40})" data-backend-target="([a-f0-9]{40})"(?: data-draft-recovery="(true|false)")?>$/.exec(markers[0] ?? '');
  if (markers.length !== 1 || !match) throw new Error('Invalid entry HTML release marker');
  const [, buildId, mode, basePath, apiContractVersion, clientCommit, backendTargetCommit, recovery] = match;
  return releaseIdentity({ buildId, mode, basePath, apiContractVersion, clientCommit, backendTargetCommit, draftRecovery: recovery === 'true' });
}

function decodeText(bytes, name) {
  const text = decoder.decode(bytes);
  if (!text.length || text.includes('\0')) throw new Error(`Invalid text in ${name}`);
  return text;
}

function validateAsset(name, bytes) {
  const type = extname(name);
  if (type === '.woff' || type === '.woff2') {
    const signature = type === '.woff' ? 'wOFF' : 'wOF2';
    if (bytes.length < (type === '.woff' ? 44 : 48) || bytes.toString('ascii', 0, 4) !== signature || bytes.readUInt32BE(8) !== bytes.length) {
      throw new Error(`Invalid Web Open Font Format header in ${name}`);
    }
    return;
  }
  const text = decodeText(bytes, name);
  if (type === '.svg') {
    if (!/^\s*(?:<\?xml[^>]*\?>\s*)?<svg(?=\s|>)/.test(text) || !/<\/svg>\s*$/.test(text)) {
      throw new Error(`Expected SVG content in ${name}`);
    }
  } else if (/^\s*</.test(text)) {
    throw new Error(`Unexpected markup in ${name}`);
  }
}

async function regularBytes(path) {
  if (!(await lstat(path)).isFile()) throw new Error(`Expected a regular artifact file at ${path}`);
  return readFile(path);
}

export async function readArtifactContents(root) {
  if (!(await lstat(root)).isDirectory()) throw new Error('The artifact must be a regular directory');
  const rootEntries = (await readdir(root)).sort();
  if (rootEntries.join('\n') !== ['assets', manifestName, 'index.html'].sort().join('\n')) {
    throw new Error('Unexpected artifact root files');
  }
  const assets = join(root, 'assets');
  if (!(await lstat(assets)).isDirectory()) throw new Error('Expected a regular assets directory');
  const paths = (await readdir(assets)).sort().map((name) => `assets/${name}`);
  if (!paths.length || paths.some((path) => !assetPath.test(path)) ||
      new Set(paths.map((path) => path.toLowerCase())).size !== paths.length) {
    throw new Error('Unexpected asset path or type');
  }
  const entries = await Promise.all(paths.map(async (path) => {
    const bytes = await regularBytes(join(root, path));
    validateAsset(path, bytes);
    return [path, bytes];
  }));
  entries.push(['index.html', await regularBytes(join(root, 'index.html'))]);
  return new Map(entries);
}

export function fileInventory(contents) {
  return [...contents].map(([path, bytes]) => ({ path, sha256: sha256(bytes), size: bytes.length }));
}

function validateManifest(manifest, backendTargetCommit) {
  const keys = isRecord(manifest) && Object.hasOwn(manifest, 'draftRecovery') ? [...manifestFields, 'draftRecovery'] : manifestFields;
  if (!hasKeys(manifest, keys) || manifest.schemaVersion !== 1 || manifest.dirty !== false ||
      typeof manifest.nodeVersion !== 'string' || !semver.test(manifest.nodeVersion) || !manifest.nodeVersion.startsWith('26.') ||
      typeof manifest.npmVersion !== 'string' || !semver.test(manifest.npmVersion) ||
      typeof manifest.lockSha256 !== 'string' || !digest.test(manifest.lockSha256) || !Array.isArray(manifest.files)) {
    throw new Error('Invalid artifact manifest');
  }
  const identity = releaseIdentity(manifest);
  if (backendTargetCommit !== undefined && identity.backendTargetCommit !== backendTargetCommit) {
    throw new Error('Artifact targets a different backend commit');
  }
  const expected = new Map();
  for (const entry of manifest.files) {
    if (!hasKeys(entry, ['path', 'sha256', 'size']) || typeof entry.path !== 'string' ||
        (entry.path !== 'index.html' && !assetPath.test(entry.path)) || expected.has(entry.path) ||
        typeof entry.sha256 !== 'string' || !digest.test(entry.sha256) || !Number.isSafeInteger(entry.size) || entry.size <= 0) {
      throw new Error('Invalid artifact file inventory');
    }
    expected.set(entry.path, entry);
  }
  return { identity, expected };
}

function attribute(tag, name) {
  return new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`, 'i').exec(tag)?.[1];
}

function validateIndex(html, identity, contents) {
  if (!/^\s*<!doctype html>/i.test(html) || !/<div\b[^>]*\sid="root"\s*>/i.test(html) ||
      /<base\b|http-equiv\s*=\s*["']refresh["']/i.test(html)) throw new Error('Invalid static entry HTML');
  const marker = parseReleaseMarker(html);
  if (createReleaseMarker(marker) !== createReleaseMarker(identity)) throw new Error('Entry HTML does not match artifact identity');

  const scripts = [...html.matchAll(/(<script\b[^>]*>)([\s\S]*?)<\/script\s*>/gi)];
  const scriptTagCount = (html.match(/<script\b/gi) ?? []).length;
  if (scripts.length !== 1 || scriptTagCount !== 1) throw new Error('Expected exactly one entry module');
  const [, script, body] = scripts[0];
  if (attribute(script, 'type') !== 'module' || body.trim()) throw new Error('Expected an external entry module');

  function requireAsset(url, extension) {
    if (!url?.startsWith(artifactBasePath) || !url.endsWith(extension) || !contents.has(url.slice(artifactBasePath.length))) {
      throw new Error('Entry HTML asset does not resolve under /im/');
    }
  }

  requireAsset(attribute(script, 'src'), '.js');
  for (const tag of html.match(/<link\b[^>]*>/gi) ?? []) {
    const relation = attribute(tag, 'rel');
    if (relation !== 'stylesheet' && relation !== 'modulepreload') throw new Error('Unsupported entry HTML link');
    requireAsset(attribute(tag, 'href'), relation === 'stylesheet' ? '.css' : '.js');
  }
  if (![...contents].some(([name, bytes]) => name.endsWith('.js') && bytes.includes(identity.buildId))) {
    throw new Error('No JavaScript asset contains the release build identity');
  }
}

export async function validateArtifact(root, { backendTargetCommit } = {}) {
  const manifestBytes = await regularBytes(join(root, manifestName));
  const manifest = JSON.parse(decodeText(manifestBytes, manifestName));
  const { identity, expected } = validateManifest(manifest, backendTargetCommit);
  const contents = await readArtifactContents(root);
  if (expected.size !== contents.size) throw new Error('Artifact file inventory differs from disk');
  for (const [name, bytes] of contents) {
    const file = expected.get(name);
    if (!file || bytes.length !== file.size || sha256(bytes) !== file.sha256) throw new Error(`Artifact checksum differs: ${name}`);
  }
  validateIndex(decodeText(contents.get('index.html'), 'index.html'), identity, contents);
  return { manifest, manifestBytes, contents };
}
