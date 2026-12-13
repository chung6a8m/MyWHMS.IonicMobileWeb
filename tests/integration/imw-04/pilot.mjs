import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { expect, webkit } from '@playwright/test';
import { backendBaselineCommit, parseReleaseMarker } from '../../../scripts/artifact.mjs';
import { records } from '../imw-03/idb-fixture.mjs';
import {
  bootstrapPath, browserRequest, login, loopback, openChromium, pathname, reportFailure, salesPath, verifiedTlsLeaf,
} from '../trial-browser.mjs';

const orders = '/im/sales/orders';
const newDraft = `${orders}/new`;
const writer = {
  username: process.env.IMW01B_WRITER_USER ?? 'demo-kho-tong', password: process.env.IMW01B_WRITER_PASSWORD,
  id: process.env.IMW04_WRITER_ORDER_ID ?? '13', warehouse: 1,
};
const reader = {
  username: process.env.IMW01B_READER_USER ?? 'imw-reader', password: process.env.IMW01B_READER_PASSWORD,
  id: process.env.IMW04_READER_ORDER_ID ?? '4', warehouse: 2,
};
const quantity = (page) => page.getByRole('textbox', { name: 'Số lượng dòng 1', exact: true });
const heading = (page) => page.getByRole('heading', { name: 'Chi tiết đơn', exact: true });
const button = (page, name) => page.getByRole('button', { name, exact: true });
const dialog = (page, name) => page.getByRole('dialog', { name, exact: true });
const text = (page, value) => page.getByText(value, { exact: true });
const modalSearch = (page) => page.locator('ion-modal').getByPlaceholder('Tìm kiếm');

function note(name, details) {
  console.log(`PASS ${name} ${JSON.stringify(details)}`);
}

function observeWrites(context) {
  const writes = [];
  context.on('request', (request) => {
    const path = pathname(request.url());
    if (request.method() === 'POST' && new RegExp(`^${salesPath}/(?:Create|Update|Confirm|Cancel|Close)$`, 'i').test(path)) {
      writes.push(path);
    }
  });
  return writes;
}

async function checkCookies(context, origin, secure) {
  const cookies = await context.cookies(origin);
  const auth = cookies.find(({ name }) => name === '.AspNetAuth');
  const csrf = cookies.find(({ name }) => name === 'CSRF-TOKEN');
  assert.ok(auth && csrf?.value, 'Login and bootstrap must issue both cookies.');
  assert.equal(auth.httpOnly, true);
  assert.equal(csrf.httpOnly, false);
  for (const cookie of [auth, csrf]) {
    assert.equal(cookie.domain, '127.0.0.1');
    assert.equal(cookie.path, '/');
    assert.equal(cookie.sameSite, 'Lax');
    assert.equal(cookie.secure, secure);
  }
  return csrf.value;
}

async function signIn(page, context, origin, actor, secure, fromAnonymous) {
  const deepLink = `${orders}/${actor.id}?lang=vi&from=pilot%2Flaptop`;
  await page.goto(fromAnonymous ? deepLink : `/Account/Login?returnUrl=${encodeURIComponent(deepLink)}`);
  await page.waitForURL((url) => url.pathname.toLowerCase() === '/account/login');
  assert.equal(new URL(page.url()).searchParams.get('returnUrl'), deepLink);
  const bootstrap = page.waitForResponse((response) => pathname(response.url()) === bootstrapPath && response.ok());
  const retrieve = page.waitForResponse((response) => pathname(response.url()) === `${salesPath}/Retrieve` && response.ok());
  const [bootstrapResponse, retrieveResponse] = await Promise.all([bootstrap, retrieve, login(page, actor)]);
  await expect(page).toHaveURL(origin + deepLink);
  await expect(heading(page)).toBeVisible();
  const session = await bootstrapResponse.json();
  const record = await retrieveResponse.json();
  assert.equal(session.Username, actor.username);
  assert.equal(session.ApiContractVersion, 'mobile-v1');
  assert.deepEqual(session.Warehouses.map(({ Id }) => Id), [actor.warehouse]);
  assert.equal(record.Entity.Id, actor.id);
  assert.equal(new URL(retrieveResponse.url()).origin, origin);
  const csrf = await checkCookies(context, origin, secure);
  const headers = await retrieveResponse.request().allHeaders();
  assert.equal(headers['x-mywhms-account'], session.UserId);
  assert.ok(headers['x-csrf-token'] === csrf, 'The read POST must carry the current antiforgery token.');
  return session;
}

async function pick(page, name, choice) {
  await expect(dialog(page, name)).toBeVisible();
  await expect(modalSearch(page)).toBeFocused();
  await modalSearch(page).fill(choice);
  await text(page.locator('ion-modal'), choice).click();
  await expect(dialog(page, name)).toBeHidden();
}

async function narrowDraft(page, origin, width, owner) {
  await button(page, 'Về danh sách').click();
  await button(page, 'Tạo đơn nháp').click();
  await expect(page).toHaveURL(origin + newDraft);
  await expect(text(page, 'Khôi phục bản nhập thử nghiệm')).toBeVisible();
  await expect(page.getByText(/Bản nhập được giữ tối đa 24 giờ trong trình duyệt\./)).toBeVisible();
  await button(page, 'Chọn khách hàng').tap();
  await pick(page, 'Chọn khách hàng', 'Bán lẻ mẫu 1');
  const add = button(page, 'Thêm sản phẩm');
  await add.tap();
  await pick(page, 'Chọn sản phẩm', 'Nước suối 350 ml');

  await expect(quantity(page)).toHaveAttribute('inputmode', 'decimal');
  await quantity(page).focus();
  await expect(quantity(page)).toBeFocused();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('0,');
  await expect(quantity(page)).toHaveValue('0,');
  await expect(button(page, 'Lưu nháp')).toBeVisible();

  const catalog = dialog(page, 'Chọn sản phẩm');
  await add.press('Enter');
  await expect(modalSearch(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(catalog).toBeHidden();
  await expect(add).toBeFocused();

  await add.tap();
  await expect(catalog).toBeVisible();
  await page.goBack();
  await expect(catalog).toBeHidden();
  await expect(page).toHaveURL(origin + newDraft);
  await expect(add).toBeFocused();
  await expect(quantity(page)).toHaveValue('0,');
  await page.goBack();
  await expect(page).toHaveURL(origin + orders);
  await page.goForward();
  await expect(quantity(page)).toHaveValue('0,');

  const widths = await page.evaluate(async () => {
    const content = document.querySelector('.ion-page:not(.ion-page-hidden) ion-content');
    const scroll = await content?.getScrollElement();
    return {
      viewport: document.documentElement.clientWidth,
      pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      contentOverflow: scroll && scroll.scrollWidth - scroll.clientWidth,
    };
  });
  assert.deepEqual(widths, { viewport: width, pageOverflow: 0, contentOverflow: 0 });
  const box = await add.boundingBox();
  assert.ok(box?.width >= 44 && box.height >= 44, 'The add-line touch target must be at least 44 CSS px.');

  await expect.poll(async () => (await records(page, owner)).some((row) => row.draft?.input.Lines[0]?.Quantity === '0,')).toBe(true);
  const allowReload = (event) => void event.accept();
  page.on('dialog', allowReload);
  try {
    await page.reload();
  } finally {
    page.off('dialog', allowReload);
  }
  const restore = button(page, 'Khôi phục bản nhập');
  await expect(restore).toBeVisible();
  await expect(quantity(page)).toHaveCount(0);
  await restore.click();
  await expect(quantity(page)).toHaveValue('0,');
  note('IMW-04 navigation, layout and opted-in storage', { width, height: 844, raw: '0,', explicitReloadRestore: true });
}

async function switchAccounts(page, context, origin, secure, writerSession) {
  await button(page, 'Thêm sản phẩm').tap();
  const catalog = dialog(page, 'Chọn sản phẩm');
  await expect(catalog).toBeVisible();
  const second = await context.newPage();
  const session = await signIn(second, context, origin, reader, secure, false);
  assert.notEqual(session.UserId, writerSession.UserId);
  assert.equal(session.Capabilities.CanReadSalesDrafts, true);
  for (const capability of ['CanCreateSalesDraft', 'CanUpdateSalesDraft']) {
    assert.equal(session.Capabilities[capability], false, capability);
  }
  for (const permission of ['Warehouse:Confirm', 'Warehouse:Cancel', 'Warehouse:Close']) {
    assert.ok(!session.Permissions.includes(permission), permission);
  }
  await expect(text(second, 'Chỉ xem')).toBeVisible();
  for (const action of ['Lưu nháp', 'Xác nhận đơn', 'Hủy đơn', 'Đóng đơn']) {
    await expect(button(second, action)).toHaveCount(0);
  }
  const csrf = await checkCookies(context, origin, secure);
  const denial = await browserRequest(second, `${salesPath}/Retrieve`, {
    'X-MyWHMS-Account': session.UserId, 'X-CSRF-TOKEN': csrf,
  }, { Id: writer.id });
  assert.ok(denial.status >= 400 && denial.status < 500);
  assert.equal(denial.value.Error.Code, 'DocumentUnavailable');

  await page.bringToFront();
  await expect(text(page, 'Tài khoản hiện không có quyền thực hiện thao tác này.')).toBeVisible();
  await expect(catalog).toHaveCount(0);
  await expect(page.locator('ion-modal')).toHaveCount(0);
  await expect(quantity(page)).toHaveCount(0);
  await expect(button(page, 'Khôi phục bản nhập')).toHaveCount(0);
  await second.close();
}

async function chromiumPilot(origin, width, certificate) {
  const browser = await openChromium(certificate);
  try {
    const context = await browser.newContext({ baseURL: origin, viewport: { width, height: 844 }, hasTouch: true });
    context.setDefaultTimeout(15_000);
    const writes = observeWrites(context);
    const page = await context.newPage();
    const session = await signIn(page, context, origin, writer, Boolean(certificate), true);
    const entry = await page.evaluate(async () => {
      const response = await fetch('/im/index.html');
      return { status: response.status, cache: response.headers.get('cache-control'), html: await response.text() };
    });
    assert.equal(entry.status, 200);
    assert.match(entry.cache ?? '', /no-store/i);
    const artifact = parseReleaseMarker(entry.html);
    assert.equal(artifact.draftRecovery, true);
    assert.equal(artifact.backendTargetCommit, backendBaselineCommit);
    assert.equal(session.Capabilities.CanUpdateSalesDraft, true);
    await expect(button(page, 'Lưu nháp')).toBeVisible();
    await narrowDraft(page, origin, width, session.UserId);
    await switchAccounts(page, context, origin, Boolean(certificate), session);
    assert.deepEqual(writes, []);
    note('IMW-04 Windows laptop Chromium', {
      origin, width, engineVersion: browser.version(), artifact, tlsCaAndHostnameVerified: Boolean(certificate),
      writerWarehouse: writer.warehouse, readerWarehouse: reader.warehouse, businessWrites: writes.length,
    });
    return artifact;
  } finally {
    await browser.close();
  }
}

async function webkitPilot(origin) {
  if (process.env.IMW04_WEBKIT !== '1') {
    console.log('NOT_VERIFIED optional Windows laptop WebKit smoke (disabled).');
    return;
  }
  assert.ok(existsSync(webkit.executablePath()), 'Install the pinned WebKit with npm exec -- playwright install webkit.');
  const browser = await webkit.launch();
  try {
    const context = await browser.newContext({ baseURL: origin, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    context.setDefaultTimeout(15_000);
    const writes = observeWrites(context);
    const page = await context.newPage();
    await signIn(page, context, origin, reader, false, true);
    await expect(text(page, 'Chỉ xem')).toBeVisible();
    await expect(button(page, 'Lưu nháp')).toHaveCount(0);
    assert.deepEqual(writes, []);
    note('IMW-04 Windows laptop WebKit engine smoke', { origin, width: 390, engineVersion: browser.version(), businessWrites: writes.length });
  } finally {
    await browser.close();
  }
}

try {
  assert.ok(writer.password && reader.password, 'Provide the synthetic writer and reader passwords in IMW01B_WRITER_PASSWORD and IMW01B_READER_PASSWORD.');
  assert.ok(writer.id !== reader.id && [writer.id, reader.id].every((id) => /^[1-9]\d{0,18}$/.test(id)), 'Use distinct synthetic order IDs.');
  const http = loopback(process.env.IMW04_HTTP_ORIGIN ?? 'http://127.0.0.1:8091', false);
  const https = loopback(process.env.IMW04_HTTPS_ORIGIN ?? 'https://127.0.0.1:8445', true);
  assert.ok(process.env.IMW04_TLS_ROOT, 'Provide IMW04_TLS_ROOT as the path to the isolated Caddy root certificate.');
  const certificate = await verifiedTlsLeaf(https, readFileSync(process.env.IMW04_TLS_ROOT));
  const plain = await chromiumPilot(http, 360);
  const secure = await chromiumPilot(https, 390, certificate);
  assert.deepEqual(plain, secure);
  await webkitPilot(http);
  console.log('NOT_VERIFIED Android Chrome and iOS Safari on real devices.');
} catch (error) {
  reportFailure(error, [writer.password, reader.password]);
}
