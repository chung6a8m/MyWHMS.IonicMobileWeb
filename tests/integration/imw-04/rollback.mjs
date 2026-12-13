import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect } from '@playwright/test';
import { login, loopback, openChromium, pathname, reportFailure, verifiedTlsLeaf } from '../trial-browser.mjs';

const origin = loopback(process.env.IMW04_HTTPS_ORIGIN ?? 'https://127.0.0.1:8445', true);
const writer = { username: process.env.IMW01B_WRITER_USER ?? 'demo-kho-tong', password: process.env.IMW01B_WRITER_PASSWORD };
const orders = '/im/sales/orders';
const newOrder = `${orders}/new`;

function required(name) {
  const value = process.env[name];
  assert.ok(value, `Supply ${name} for the isolated pilot.`);
  return value;
}

async function artifact(profile) {
  return JSON.parse(await readFile(join(required(`IMW04_${profile}_ARTIFACT`), 'imw-manifest.json'), 'utf8'));
}

function activate(retained) {
  const root = required('IMW04_TRIAL_ROOT');
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.endsWith('_PASSWORD')));
  const result = spawnSync(process.execPath, ['scripts/trial.mjs', 'activate', join(root, 'releases', retained),
    root, required('IMW04_BACKEND_PUBLISH'), required('IMW04_BACKEND_MANIFEST')], {
    encoding: 'utf8', env, timeout: 25_000,
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
}

async function pick(page, action, title, option) {
  await page.getByRole('button', { name: action, exact: true }).click();
  const modal = page.getByRole('dialog', { name: title, exact: true });
  await expect(modal).toBeVisible();
  const controls = page.locator('ion-modal');
  await controls.getByPlaceholder('Tìm kiếm').fill(option);
  await controls.getByText(option, { exact: true }).click();
  await expect(modal).toBeHidden();
}

async function activeBuild(page) {
  return page.evaluate(async () => {
    const result = await fetch('/im/index.html', { cache: 'no-store', headers: { Accept: 'text/html' } });
    const entry = new DOMParser().parseFromString(await result.text(), 'text/html');
    return entry.querySelector('meta[name="imw-release"]')?.getAttribute('content');
  });
}

async function verifyAsset(page, asset) {
  const observations = await page.evaluate(async (entry) => {
    const response = await fetch(`/im/${entry.path}`, { cache: 'no-store' });
    const bytes = await response.arrayBuffer();
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    return { status: response.status, cache: response.headers.get('cache-control'),
      sha256: [...new Uint8Array(hash)].map(byte => byte.toString(16).padStart(2, '0')).join('') };
  }, asset);
  assert.equal(observations.status, 200);
  assert.match(observations.cache ?? '', /immutable/i);
  assert.equal(observations.sha256, asset.sha256);
}

async function main() {
  assert.ok(writer.password, 'Supply the synthetic writer password at runtime.');
  const enabled = await artifact('ON');
  const disabled = await artifact('OFF');
  assert.equal(enabled.draftRecovery, true);
  assert.equal(disabled.draftRecovery, false);
  assert.equal(enabled.clientCommit, disabled.clientCommit);
  const onlyIn = (current, other) => current.files.find(entry => entry.path.endsWith('.js')
    && !other.files.some(candidate => candidate.path === entry.path));
  const enabledAsset = onlyIn(enabled, disabled);
  const disabledAsset = onlyIn(disabled, enabled);
  assert.ok(enabledAsset && disabledAsset);

  const ca = await readFile(required('IMW04_TLS_ROOT'));
  const browser = await openChromium(await verifiedTlsLeaf(origin, ca));
  let temporarilyRolledBack = false;
  try {
    const context = await browser.newContext({ baseURL: origin, viewport: { width: 390, height: 844 }, hasTouch: true });
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    const writes = [];
    context.on('request', request => {
      if (request.method() === 'POST' && /\/SalesOrder\/(Create|Update|Confirm|Cancel|Close)$/.test(pathname(request.url()))) {
        writes.push(pathname(request.url()));
      }
    });

    await page.goto(`/Account/Login?returnUrl=${encodeURIComponent(orders)}`);
    await login(page, writer);
    await expect(page.getByRole('heading', { name: 'Đơn bán hàng', exact: true })).toBeVisible();
    assert.equal(await activeBuild(page), enabled.buildId);
    await page.getByRole('button', { name: 'Tạo đơn nháp', exact: true }).click();
    await pick(page, 'Chọn khách hàng', 'Chọn khách hàng', 'Bán lẻ mẫu 1');
    await pick(page, 'Thêm sản phẩm', 'Chọn sản phẩm', 'Nước suối 350 ml');
    const quantity = page.getByRole('textbox', { name: 'Số lượng dòng 1', exact: true });
    const save = page.getByRole('button', { name: 'Lưu nháp', exact: true });
    const incompatibility = page.getByText('Phiên bản đang phục vụ chưa tương thích.', { exact: true });
    await quantity.fill('0,');
    const originalDocument = await page.evaluate(() => {
      window.imwPilotDocument = crypto.randomUUID();
      return window.imwPilotDocument;
    });

    activate(disabled.buildId);
    temporarilyRolledBack = true;
    assert.equal(await activeBuild(page), disabled.buildId);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(incompatibility).toBeVisible();
    await expect(save).toBeDisabled();
    await expect(quantity).toHaveValue('0,');
    await verifyAsset(page, enabledAsset);
    await verifyAsset(page, disabledAsset);

    const second = await context.newPage();
    await second.goto(newOrder);
    await expect(second.getByRole('heading', { name: 'Tạo đơn nháp', exact: true })).toBeVisible();
    await expect(second.getByRole('button', { name: 'Chọn khách hàng', exact: true })).toBeEnabled();
    await expect(second.getByText('Khôi phục bản nhập thử nghiệm', { exact: true })).toHaveCount(0);
    await expect(second.getByRole('button', { name: 'Khôi phục bản nhập', exact: true })).toHaveCount(0);
    await second.close();
    await page.bringToFront();

    activate(enabled.buildId);
    temporarilyRolledBack = false;
    assert.equal(await activeBuild(page), enabled.buildId);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(incompatibility).toBeHidden();
    await expect(quantity).toHaveValue('0,');
    assert.equal(await page.evaluate(() => window.imwPilotDocument), originalDocument);

    page.on('dialog', dialog => { void dialog.accept(); });
    await page.reload();
    await page.getByRole('button', { name: 'Khôi phục bản nhập', exact: true }).click();
    await expect(quantity).toHaveValue('0,');
    assert.deepEqual(writes, []);
    console.log('PASS IMW-04 static HTTPS rollback: both asset hashes verified, default-off entry ignored recovery, opt-in draft retained and restored explicitly, zero writes');
  } finally {
    try {
      await browser.close();
    } finally {
      if (temporarilyRolledBack) activate(enabled.buildId);
    }
  }
}

main().catch(error => reportFailure(error, [writer.password]));
