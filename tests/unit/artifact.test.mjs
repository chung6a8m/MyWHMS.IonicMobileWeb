import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { backendBaselineCommit, createReleaseMarker, fileInventory, manifestName, parseReleaseMarker, validateArtifact } from '../../scripts/artifact.mjs';

const identity = {
  schemaVersion: 1,
  mode: 'live',
  basePath: '/im/',
  apiContractVersion: 'mobile-v1',
  buildId: 'a'.repeat(64),
  clientCommit: 'b'.repeat(40),
  backendTargetCommit: backendBaselineCommit,
  dirty: false,
  nodeVersion: '26.15.0',
  npmVersion: '11.21.3',
  lockSha256: 'c'.repeat(64),
};
const entry = 'assets/index-DEMOab_1.js';
const stylesheet = 'assets/style-DEMOab-2.css';
const marker = createReleaseMarker(identity);
const hello = `document.body.dataset.release = '${identity.buildId}';`;
const parent = tmpdir();
const roots = [];

function entryHtml(src = `/im/${entry}`, extra = '') {
  return `<!doctype html><html><head>${marker}${extra}<link rel="stylesheet" href="/im/${stylesheet}"></head>
<body><div id="root"></div><script type="module" src="${src}"></script></body></html>`;
}

async function fixture({ html = entryHtml(), source = hello, extra = new Map(), changeManifest = (manifest) => manifest } = {}) {
  const root = await mkdtemp(join(parent, 'imw-artifact-test-'));
  roots.push(root);
  await mkdir(join(root, 'assets'));
  const contents = new Map([
    ['index.html', Buffer.from(html)],
    [entry, Buffer.from(source)],
    [stylesheet, Buffer.from('body { color: black }')],
    ...extra,
  ]);
  for (const [path, bytes] of contents) await writeFile(join(root, path), bytes);
  const manifest = changeManifest({ ...identity, files: fileInventory(contents) });
  await writeFile(join(root, manifestName), JSON.stringify(manifest));
  return { root, manifest };
}

afterEach(async () => {
  for (const path of roots.splice(0)) {
    if (dirname(path) === parent && basename(path).startsWith('imw-artifact-test-')) await rm(path, { recursive: true, force: true });
  }
});

test('validates manifest bytes, the asset inventory and compiled identity for the actual entry', async () => {
  const { root, manifest } = await fixture();
  const inspected = await validateArtifact(root, { backendTargetCommit: backendBaselineCommit });
  expect(inspected.manifest).toEqual(manifest);
  expect([...inspected.contents.keys()].sort()).toEqual([entry, stylesheet, 'index.html'].sort());
  expect(parseReleaseMarker(inspected.contents.get('index.html').toString('utf8'))).toMatchObject({ buildId: identity.buildId });
});

test('rejects a wrong backend target, dirty source or extra manifest properties', async () => {
  const complete = await fixture();
  await expect(validateArtifact(complete.root, { backendTargetCommit: 'd'.repeat(40) })).rejects.toThrow('different backend');
  const dirty = await fixture({ changeManifest: (manifest) => ({ ...manifest, dirty: true }) });
  await expect(validateArtifact(dirty.root)).rejects.toThrow('Invalid artifact manifest');
  const extra = await fixture({ changeManifest: (manifest) => ({ ...manifest, apiUrl: 'http://example.invalid' }) });
  await expect(validateArtifact(extra.root)).rejects.toThrow('Invalid artifact manifest');
});

test('requires opted-in recovery to agree between manifest and entry marker while preserving the legacy off default', async () => {
  const legacy = await fixture();
  const prior = await validateArtifact(legacy.root);
  expect(parseReleaseMarker(prior.contents.get('index.html').toString('utf8')).draftRecovery).toBe(false);

  const enabledMarker = createReleaseMarker({ ...identity, draftRecovery: true });
  const createEnabled = (manifest) => ({ ...manifest, draftRecovery: true });
  const consistent = await fixture({ html: entryHtml().replace(marker, enabledMarker), changeManifest: createEnabled });
  await expect(validateArtifact(consistent.root)).resolves.toMatchObject({ manifest: { draftRecovery: true } });
  const unmarked = await fixture({ changeManifest: createEnabled });
  await expect(validateArtifact(unmarked.root)).rejects.toThrow('Entry HTML does not match artifact identity');
});

test('rejects both missing/extra inventory and files changed at the original size', async () => {
  const missing = await fixture({ changeManifest: (manifest) => ({ ...manifest, files: manifest.files.slice(1) }) });
  await expect(validateArtifact(missing.root)).rejects.toThrow('inventory differs');
  const extra = await fixture();
  await writeFile(join(extra.root, 'assets/extra-abCDE123.js'), 'let unexpected = true;');
  await expect(validateArtifact(extra.root)).rejects.toThrow('inventory differs');
  const changed = await fixture();
  await writeFile(join(changed.root, entry), hello.replaceAll("'", '"'));
  await expect(validateArtifact(changed.root)).rejects.toThrow('checksum differs');
});

test('rejects unexpected asset types and markup disguised as an allowed asset', async () => {
  const extra = await fixture({ extra: new Map([['assets/extra-abCDE123.txt', Buffer.from('misplaced public file')]]) });
  await expect(validateArtifact(extra.root)).rejects.toThrow('Invalid artifact file inventory');
  const unservable = await fixture();
  await writeFile(join(unservable.root, 'assets/extra.name-abCDE123.js'), hello);
  await expect(validateArtifact(unservable.root)).rejects.toThrow('Unexpected asset path or type');
  const htmlScript = await fixture({ source: '<!doctype html><h1>Login replacement</h1>' });
  await expect(validateArtifact(htmlScript.root)).rejects.toThrow('Unexpected markup');
  const font = await fixture({ extra: new Map([['assets/font-abCDE123.woff2', Buffer.alloc(48)]]) });
  await expect(validateArtifact(font.root)).rejects.toThrow('Invalid Web Open Font Format');
});

test('rejects misrouted entry URLs, a duplicate marker, or a missing compiled build ID', async () => {
  const relative = await fixture({ html: entryHtml(`/${entry}`) });
  await expect(validateArtifact(relative.root)).rejects.toThrow('does not resolve under /im/');
  const duplicate = await fixture({ html: entryHtml(`/im/${entry}`, marker) });
  await expect(validateArtifact(duplicate.root)).rejects.toThrow('Invalid entry HTML release marker');
  const noId = await fixture({ source: 'console.log("missing identity");' });
  await expect(validateArtifact(noId.root)).rejects.toThrow('No JavaScript asset');
});
