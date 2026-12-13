import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { cp, mkdir, readFile, readdir, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { expect } from '@playwright/test';
import { login, loopback, openChromium, pathname, reportFailure, salesPath } from '../trial-browser.mjs';

const writer = { username: process.env.IMW01B_WRITER_USER ?? 'demo-kho-tong', password: process.env.IMW01B_WRITER_PASSWORD };
const origin = loopback(process.env.IMW01D_ORIGIN ?? 'http://127.0.0.1:8091', false);
const orders = '/im/sales/orders';
const quantity = (page) => page.getByRole('textbox', { name: 'Số lượng dòng 1', exact: true });
const save = (page) => page.getByRole('button', { name: 'Lưu nháp', exact: true });

function env(name) {
  const value = process.env[name];
  assert.ok(value, `Supply ${name} for the isolated static trial.`);
  return value;
}

async function resource(path, accept, method = 'GET') {
  return fetch(new URL(path, origin), { method, headers: { Accept: accept }, redirect: 'manual', cache: 'no-store' });
}

function notHtml(response) {
  assert.doesNotMatch(response.headers.get('content-type') ?? '', /text\/html/i);
}

async function routing() {
  const redirect = await resource('/im?return=%2Fb', 'text/html');
  assert.equal(redirect.status, 308);
  assert.equal(redirect.headers.get('location'), '/im/?return=%2Fb');
  const deep = await resource(`${orders}/9?from=static`, 'text/html');
  assert.equal(deep.status, 200);
  assert.match(deep.headers.get('content-type') ?? '', /text\/html/i);
  assert.match(deep.headers.get('cache-control') ?? '', /no-store/i);
  assert.equal((await resource(`${orders}/9`, 'text/html', 'HEAD')).status, 200);
  const nonNav = await resource(`${orders}/9`, 'application/json');
  assert.equal(nonNav.status, 404);
  notHtml(nonNav);
  const writeNav = await resource(orders, 'text/html', 'POST');
  assert.ok([404, 405].includes(writeNav.status));
  notHtml(writeNav);
  for (const suffix of ['js', 'css', 'svg', 'woff2']) {
    for (const stem of ['does-not-exist', 'does-not-exist-AbCd1234']) {
      const asset = await resource(`/im/assets/${stem}.${suffix}`, 'text/html');
      assert.equal(asset.status, 404);
      notHtml(asset);
      assert.doesNotMatch(asset.headers.get('cache-control') ?? '', /immutable/i);
    }
  }
  const api = await resource('/Services/Mobile/V1/Bootstrap', 'application/json');
  assert.equal(api.status, 401);
  assert.match(api.headers.get('content-type') ?? '', /application\/json/i);
  const mvc = await resource('/Account/Login?returnUrl=%2Fim%2F', 'text/html');
  assert.equal(mvc.status, 200);
  assert.match(await mvc.text(), /LoginPanel/);
  console.log('PASS IMW-ROUTE-01: static deep navigation, asset MIME/cache, root MVC and API isolation');
}

async function artifact(path) {
  const root = resolve(path);
  const manifest = JSON.parse(await readFile(join(root, 'imw-manifest.json'), 'utf8'));
  const assets = await readdir(join(root, 'assets'));
  return { root, manifest, assets };
}

function activate(source, expectedFailure) {
  const runtimeEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.endsWith('_PASSWORD')));
  const result = spawnSync(process.execPath, ['scripts/trial.mjs', 'activate', source, env('IMW01D_TRIAL_ROOT'),
    env('IMW01D_BACKEND_PUBLISH'), env('IMW01D_BACKEND_MANIFEST')], { encoding: 'utf8', env: runtimeEnv, timeout: 25_000 });
  if (expectedFailure) {
    assert.ok(result.status !== null && result.status !== 0, 'Invalid release must fail activation cleanly');
    assert.match(result.stderr, expectedFailure);
  } else {
    assert.equal(result.status, 0, result.stderr || result.stdout);
  }
}

async function signIn(page, target) {
  await page.goto(`/Account/Login?returnUrl=${encodeURIComponent(target)}`);
  await login(page, writer);
  await expect(page).toHaveURL(new RegExp(`${target}$`));
}

async function pick(page, action, name, option) {
  await page.getByRole('button', { name: action, exact: true }).click();
  const modal = page.getByRole('dialog', { name, exact: true });
  await expect(modal).toBeVisible();
  const controls = page.locator('ion-modal');
  await controls.getByPlaceholder('Tìm kiếm').fill(option);
  await controls.getByText(option, { exact: true }).click();
  await expect(modal).toBeHidden();
}

async function activeEntry() {
  const response = await resource('/im/', 'text/html');
  assert.equal(response.status, 200);
  return response.text();
}

async function exercise(page) {
  const old = await artifact(env('IMW01D_RELEASE_A'));
  const next = await artifact(env('IMW01D_RELEASE_B'));
  assert.notEqual(old.manifest.buildId, next.manifest.buildId);
  const oldOnlyAsset = old.assets.find(name => /\.js$/.test(name) && !next.assets.includes(name));
  const newOnlyAsset = next.assets.find(name => /\.js$/.test(name) && !old.assets.includes(name));
  assert.ok(oldOnlyAsset && newOnlyAsset, 'Two artifacts must carry different hashed JavaScript assets');
  const cssFile = old.assets.find(name => /\.css$/.test(name));
  assert.ok(cssFile);
  const css = await resource(`/im/assets/${cssFile}`, 'text/css');
  assert.equal(css.status, 200);
  assert.match(css.headers.get('content-type') ?? '', /text\/css/i);
  assert.match(css.headers.get('cache-control') ?? '', /immutable/i);
  const originalHtml = await activeEntry();
  assert.ok(originalHtml.includes(old.manifest.buildId));

  const corruptPath = join(resolve(env('IMW01D_TRIAL_ROOT')), 'validation-fixtures', randomUUID());
  await mkdir(join(corruptPath, '..'), { recursive: true });
  await cp(next.root, corruptPath, { recursive: true, errorOnExist: true, force: false });
  const damaged = join(corruptPath, 'assets', newOnlyAsset);
  await writeFile(damaged, Buffer.concat([await readFile(damaged), Buffer.from('\n/* verification fixture */\n')]));
  activate(corruptPath, /Artifact checksum differs/);
  assert.equal(await activeEntry(), originalHtml);

  const collision = join(env('IMW01D_TRIAL_ROOT'), 'shared', 'assets', newOnlyAsset);
  const fixtureBytes = Buffer.from('/* synthetic asset collision */\n');
  await writeFile(collision, fixtureBytes, { flag: 'wx' });
  try {
    activate(next.root, /Release file collision/);
    assert.equal(await activeEntry(), originalHtml);
  } finally {
    assert.deepEqual(await readFile(collision), fixtureBytes);
    await unlink(collision);
  }

  await signIn(page, orders);
  await page.getByRole('button', { name: 'Tạo đơn nháp', exact: true }).click();
  await pick(page, 'Chọn khách hàng', 'Chọn khách hàng', 'Bán lẻ mẫu 1');
  await pick(page, 'Thêm sản phẩm', 'Chọn sản phẩm', 'Nước suối 350 ml');
  await quantity(page).fill('0,');
  const documentId = await page.evaluate(() => {
    window.imwTrialDocumentId = crypto.randomUUID();
    return window.imwTrialDocumentId;
  });

  activate(next.root);
  assert.ok((await activeEntry()).includes(next.manifest.buildId));
  for (const file of [oldOnlyAsset, newOnlyAsset]) {
    const javascript = await resource(`/im/assets/${file}`, 'application/javascript');
    assert.equal(javascript.status, 200);
    assert.match(javascript.headers.get('content-type') ?? '', /javascript/i);
    assert.match(javascript.headers.get('cache-control') ?? '', /immutable/i);
  }
  const notice = page.getByText('Có phiên bản mới', { exact: true });
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(notice).toBeVisible();
  await expect(quantity(page)).toHaveValue('0,');
  await expect(save(page)).toBeEnabled();
  assert.equal(await page.evaluate(() => window.imwTrialDocumentId), documentId);

  activate(join(env('IMW01D_TRIAL_ROOT'), 'releases', old.manifest.buildId));
  assert.equal(await activeEntry(), originalHtml);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(notice).toBeHidden();
  await expect(quantity(page)).toHaveValue('0,');
  assert.equal(await page.evaluate(() => window.imwTrialDocumentId), documentId);
  console.log(`PASS IMW-REL-01: rejected corrupted release, activated ${next.manifest.buildId}, retained both assets and rolled back with raw draft intact`);

  const incompatible = originalHtml.replaceAll('mobile-v1', 'mobile-v2');
  assert.notEqual(incompatible, originalHtml);
  await page.route('**/im/index.html', route => route.fulfill({ contentType: 'text/html', body: incompatible }));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  const mismatch = page.getByText('Phiên bản đang phục vụ chưa tương thích.', { exact: true });
  await expect(mismatch).toBeVisible();
  await expect(save(page)).toBeDisabled();
  await expect(quantity(page)).toHaveValue('0,');
  await page.unroute('**/im/index.html');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(mismatch).toBeHidden();
  await expect(save(page)).toBeEnabled();
  console.log('PASS IMW-G09: incompatible HTTP response fixture locks Save and keeps the draft');

  await quantity(page).fill('3,125001');
  const reply = page.waitForResponse(response => pathname(response.url()) === `${salesPath}/Create`);
  await save(page).click();
  const response = await reply;
  assert.equal(response.status(), 200);
  const ack = await response.json();
  assert.deepEqual({ Revision: ack.Revision, State: ack.State }, { Revision: '1', State: 1 });
  assert.match(ack.Id, /^[1-9]\d{0,18}$/);
  await expect(page).toHaveURL(new RegExp(`${orders}/${ack.Id}$`));
  await expect(quantity(page)).toHaveValue('3.125001');
  await page.evaluate(() => window.dispatchEvent(new Event('vite:preloadError', { cancelable: true })));
  await expect(page.getByText('Không tải được một phần ứng dụng.', { exact: true })).toBeVisible();
  assert.equal(await page.evaluate(() => window.imwTrialDocumentId), documentId);
  console.log(`PASS IMW-REL-02 saved ${JSON.stringify({ Id: ack.Id, Revision: ack.Revision, Quantity: '3.125001' })}`);
}

async function reopen(page) {
  const id = env('IMW01D_SAVED_ID');
  const revision = env('IMW01D_SAVED_REVISION');
  assert.match(id, /^[1-9]\d{0,18}$/);
  await signIn(page, `${orders}/${id}`);
  await expect(quantity(page)).toHaveValue('3.125001');
  const read = await page.evaluate(async ({ path, id }) => {
    const boot = await fetch('/Services/Mobile/V1/Bootstrap');
    const current = await boot.json();
    const csrf = document.cookie.split('; ').find(piece => piece.startsWith('CSRF-TOKEN='))?.slice('CSRF-TOKEN='.length);
    const result = await fetch(path, { method: 'POST', headers: {
      'Content-Type': 'application/json', 'X-MyWHMS-Account': current.UserId, 'X-CSRF-TOKEN': csrf ?? '',
    }, body: JSON.stringify({ Id: id }) });
    return result.json();
  }, { path: `${salesPath}/Retrieve`, id });
  assert.equal(read.Entity.Id, id);
  assert.equal(read.Entity.Revision, revision);
  assert.equal(read.Entity.State, 1);
  assert.equal(read.Lines[0]?.Quantity, '3.125001');
  console.log(`PASS IMW-REL-02 reopened ${JSON.stringify({ Id: id, Revision: revision, Quantity: read.Lines[0].Quantity })}`);
}

async function main() {
  assert.ok(writer.password, 'Supply the isolated trial writer password at runtime.');
  await routing();
  const browser = await openChromium();
  try {
    const page = await browser.newPage({ baseURL: origin, viewport: { width: 390, height: 844 }, hasTouch: true });
    page.setDefaultTimeout(15_000);
    if (process.argv[2] === 'reopen') await reopen(page);
    else await exercise(page);
  } finally {
    await browser.close();
  }
}

main().catch(error => reportFailure(error, [writer.password]));
