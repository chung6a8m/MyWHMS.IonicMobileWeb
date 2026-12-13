import assert from 'node:assert/strict';
import { setTimeout } from 'node:timers/promises';
import { expect } from '@playwright/test';
import { bootstrapPath, browserRequest, login, loopback, openChromium, pathname, reportFailure, salesPath } from '../trial-browser.mjs';

const listPath = '/im/sales/orders';
const newPath = `${listPath}/new`;
const customer = process.env.IMW01C_CUSTOMER ?? 'Bán lẻ mẫu 1';
const firstProduct = process.env.IMW01C_PRODUCT_A ?? 'Nước suối 350 ml';
const secondProduct = process.env.IMW01C_PRODUCT_B ?? 'Nước suối 500 ml';
const writer = { username: process.env.IMW01B_WRITER_USER ?? 'demo-kho-tong', password: process.env.IMW01B_WRITER_PASSWORD };
const reader = { username: process.env.IMW01B_READER_USER ?? 'imw-reader', password: process.env.IMW01B_READER_PASSWORD };

function quantity(page, id = '1') {
  return page.getByRole('textbox', { name: `Số lượng dòng ${id}`, exact: true });
}

function price(page, id = '1') {
  return page.getByRole('textbox', { name: `Đơn giá dòng ${id}`, exact: true });
}

const save = (page) => page.getByRole('button', { name: 'Lưu nháp', exact: true });
const saved = (page) => page.getByText('Đã lưu đơn nháp.', { exact: true });
const unknown = (page) => page.getByRole('heading', { name: 'Chưa rõ kết quả lưu' });

function withinDeadline(promise, note) {
  return Promise.race([
    promise,
    setTimeout(20_000, undefined, { ref: false }).then(() => { throw new Error(note); }),
  ]);
}

async function signedIn(page, actor) {
  await page.goto(`/Account/Login?returnUrl=${encodeURIComponent(listPath)}`);
  await login(page, actor);
  await expect(page.getByRole('heading', { name: 'Đơn bán hàng' })).toBeVisible();
  const session = await browserRequest(page, bootstrapPath);
  assert.equal(session.status, 200);
  assert.equal(session.value.Username, actor.username);
  return session.value;
}

async function withWriter(browser, origin, exercise) {
  const context = await browser.newContext({ baseURL: origin, viewport: { width: 390, height: 844 }, hasTouch: true });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    const writes = [];
    page.on('request', (request) => {
      const path = pathname(request.url());
      if (request.method() === 'POST' && /\/SalesOrder\/(Create|Update|Confirm|Cancel|Close)$/.test(path)) writes.push(path);
    });
    const session = await signedIn(page, writer);
    assert.equal(session.Capabilities.CanCreateSalesDraft, true);
    assert.equal(session.Capabilities.CanUpdateSalesDraft, true);
    await exercise({ page, context, origin, session, writes });
  } finally {
    await context.close();
  }
}

async function pick(page, modalName, option) {
  const modal = page.getByRole('dialog', { name: modalName });
  const controls = page.locator('ion-modal');
  await expect(modal).toBeVisible();
  await controls.getByPlaceholder('Tìm kiếm').fill(option);
  const label = controls.getByText(option, { exact: true });
  await expect(label).toBeVisible();
  await label.click();
  await expect(modal).toBeHidden();
}

async function product(page, name) {
  await page.getByRole('button', { name: 'Thêm sản phẩm' }).click();
  await pick(page, 'Chọn sản phẩm', name);
}

async function editor(page) {
  await page.getByRole('button', { name: 'Tạo đơn nháp' }).click();
  await expect(page).toHaveURL(new RegExp(`${newPath}$`));
  await page.getByRole('button', { name: 'Chọn khách hàng' }).click();
  await pick(page, 'Chọn khách hàng', customer);
  await product(page, firstProduct);
  await expect(quantity(page)).toHaveValue('1');
}

async function send(page, action) {
  const reply = page.waitForResponse((response) => pathname(response.url()) === `${salesPath}/${action}`);
  await save(page).click();
  const response = await reply;
  return { status: response.status(), ack: await response.json(), body: response.request().postDataJSON() };
}

function acknowledged(result, revision, id) {
  assert.equal(result.status, 200);
  assert.strictEqual(result.ack.Revision, revision);
  assert.strictEqual(result.ack.State, 1);
  assert.match(result.ack.Id, /^[1-9]\d{0,18}$/);
  if (id) assert.equal(result.ack.Id, id);
  return result.ack.Id;
}

async function api({ context, origin, session }, action, data) {
  const csrf = (await context.cookies(origin)).find(({ name }) => name === 'CSRF-TOKEN');
  assert.ok(csrf?.value);
  const response = await context.request.post(`${salesPath}/${action}`, {
    data, headers: { 'X-CSRF-TOKEN': csrf.value, 'X-MyWHMS-Account': session.UserId },
  });
  return { status: response.status(), ack: await response.json() };
}

function storedLine(line) {
  return { LineId: line.LineId, ProductId: line.ProductId, UnitMeasureId: line.UnitMeasureId, Quantity: line.Quantity, UnitPrice: line.UnitPrice };
}

async function retrieve(environment, id, revision) {
  const result = await api(environment, 'Retrieve', { Id: id });
  assert.equal(result.status, 200);
  assert.equal(result.ack.Entity.Id, id);
  assert.equal(result.ack.Entity.State, 1);
  assert.equal(result.ack.Entity.Revision, revision);
  assert.ok(result.ack.Entity.Total == null);
  return result.ack;
}

async function createUpdateConflict(environment) {
  const { page, writes } = environment;
  const unsupportedId = process.env.IMW01C_UNSUPPORTED_ORDER_ID ?? '2';
  assert.match(unsupportedId, /^[1-9]\d{0,18}$/);
  await page.goto(`${listPath}/${unsupportedId}`);
  await expect(page.getByText('Chỉ xem', { exact: true })).toBeVisible();
  await expect(page.getByText('Dữ liệu hoặc trạng thái của đơn nằm ngoài phạm vi chỉnh sửa trên mobile.')).toBeVisible();
  await expect(save(page)).toHaveCount(0);
  assert.deepEqual(writes, []);
  console.log(`PASS IMW-SAVE-04 unsupported converted-UOM Draft ${unsupportedId}: read-only, zero writes`);
  await page.getByRole('button', { name: 'Về danh sách' }).click();
  await editor(page);
  await product(page, secondProduct);
  await page.getByLabel('Ngày đơn', { exact: true }).fill('2026-12-14');
  await quantity(page).fill('0,125000');
  await price(page).fill('9999999999999.999999');
  await quantity(page, '2').fill('2.125000');
  await price(page, '2').fill('12345.000001');

  const created = await send(page, 'Create');
  const id = acknowledged(created, '1');
  assert.equal('Id' in created.body || 'Revision' in created.body, false);
  assert.equal(created.body.OrderDate, '2026-12-14');
  assert.equal(created.body.TaxId, null);
  assert.deepEqual(created.body.Lines.map(({ LineId, Quantity, UnitPrice }) => [LineId, Quantity, UnitPrice]), [
    ['1', '0.125000', '9999999999999.999999'], ['2', '2.125000', '12345.000001'],
  ]);
  await expect(page).toHaveURL(new RegExp(`${listPath}/${id}$`));
  await expect(saved(page)).toBeVisible();
  const initial = await retrieve(environment, id, '1');
  assert.deepEqual(initial.Lines.map(storedLine), created.body.Lines);
  await expect(quantity(page)).toHaveValue('0.125000');
  await expect(price(page)).toHaveValue('9999999999999.999999');

  await page.getByRole('button', { name: 'Xóa dòng 1', exact: true }).click();
  await quantity(page, '2').fill('3,500000');
  const updated = await send(page, 'Update');
  acknowledged(updated, '2', id);
  assert.equal(updated.body.Id, id);
  assert.equal(updated.body.Revision, '1');
  assert.deepEqual(updated.body.Lines, [{ ...created.body.Lines[1], Quantity: '3.500000' }]);
  await expect(saved(page)).toBeVisible();
  await expect(quantity(page)).toHaveCount(0);
  const current = await retrieve(environment, id, '2');
  assert.deepEqual(current.Lines.map(storedLine), updated.body.Lines);
  console.log(`PASS IMW-SAVE-04 ${JSON.stringify({ Id: id, CreateRevision: '1', UpdateRevision: '2', State: 1, LineIds: ['1', '2'], RemainingLineId: '2' })}`);

  await quantity(page, '2').fill('7,000001');
  const other = await api(environment, 'Update', {
    ...updated.body, Revision: '2', Lines: [{ ...updated.body.Lines[0], Quantity: '4.000000' }],
  });
  acknowledged(other, '3', id);
  const conflict = await send(page, 'Update');
  assert.equal(conflict.status, 400);
  assert.equal(conflict.ack.Error.Code, 'SalesOrderRevisionConflict');
  assert.equal(conflict.body.Revision, '2');
  await expect(quantity(page, '2')).toHaveValue('7,000001');
  await expect(page.getByText('Đơn đã thay đổi trên máy chủ. Bản nhập được giữ để đối chiếu.')).toBeVisible();
  const unchanged = await retrieve(environment, id, '3');
  assert.equal(unchanged.Lines[0].Quantity, '4.000000');
  await page.getByRole('button', { name: 'Xem bản trên hệ thống' }).click();
  await expect(quantity(page, '2')).toHaveValue('7,000001');
  await page.getByRole('button', { name: 'Dùng bản trên hệ thống', exact: true }).click();
  await page.getByRole('button', { name: 'Xác nhận dùng bản trên hệ thống', exact: true }).click();
  await expect(quantity(page, '2')).toHaveValue('4.000000');
  assert.deepEqual(writes, [`${salesPath}/Create`, `${salesPath}/Update`, `${salesPath}/Update`]);
  console.log(`PASS IMW-SAVE-02 ${JSON.stringify({ Id: id, CurrentRevision: '3', RejectedRevision: '2', State: 1 })}`);
}

async function offlineReauthentication({ page, context, writes }) {
  await editor(page);
  await quantity(page).fill('5,123456');
  await context.setOffline(true);
  await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(false);
  try {
    await save(page).click();
    await expect(page.getByText('Chưa thể gửi yêu cầu lưu. Hãy kiểm tra kết nối, quyền và phiên.')).toBeVisible();
    assert.equal(writes.length, 0);
  } finally {
    await context.setOffline(false);
  }
  await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(true);
  await expect(quantity(page)).toHaveValue('5,123456');
  assert.equal(writes.length, 0);
  console.log('PASS IMW-OFFLINE-01: no Save dispatch during offline or reconnect');

  await context.clearCookies({ name: '.AspNetAuth' });
  const rejected = page.waitForResponse((response) => pathname(response.url()) === bootstrapPath && response.status() === 401);
  await save(page).click();
  assert.equal((await rejected).headers()['x-mywhms-session-error'], 'NotLoggedIn');
  await expect(quantity(page)).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Tên đăng nhập' })).toHaveValue(writer.username);
  await page.getByLabel('Mật khẩu', { exact: true }).fill(writer.password);
  const loginReply = page.waitForResponse((response) => pathname(response.url()) === '/Account/Login' && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Đăng nhập lại trong tab' }).click();
  assert.equal((await loginReply).status(), 200);
  await expect(page).toHaveURL(new RegExp(`${newPath}$`));
  await expect(quantity(page)).toHaveValue('5,123456');
  assert.equal(writes.length, 0);
  const savedAfterLogin = await send(page, 'Create');
  const id = acknowledged(savedAfterLogin, '1');
  await expect(saved(page)).toBeVisible();
  assert.deepEqual(writes, [`${salesPath}/Create`]);
  console.log(`PASS IMW-AUTH-01 ${JSON.stringify({ Id: id, Revision: '1', State: 1, AuthCookieRemoved: true, UserInitiatedSave: true })}`);
}

async function lostCreateAcknowledgement(environment) {
  const { page, writes } = environment;
  await editor(page);
  await quantity(page).fill('6,123456');
  const committed = Promise.withResolvers();
  await page.route(`**${salesPath}/Create`, async (route) => {
    try {
      const response = await route.fetch();
      assert.equal(response.status(), 200);
      committed.resolve(await response.json());
      await route.abort('connectionreset');
    } catch (error) {
      committed.reject(error);
    }
  });
  const [ack] = await Promise.all([
    withinDeadline(committed.promise, 'Create did not reach and commit at MyWHMS.'),
    save(page).evaluate((button) => { button.click(); button.click(); }),
  ]);
  assert.equal(ack.Revision, '1');
  assert.match(ack.Id, /^[1-9]\d{0,18}$/);
  await expect(unknown(page)).toBeVisible();
  await expect(save(page)).toBeDisabled();
  assert.deepEqual(writes, [`${salesPath}/Create`]);
  const actual = await retrieve(environment, ack.Id, '1');
  assert.equal(actual.Lines[0].Quantity, '6.123456');
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`${listPath}$`));
  await page.goForward();
  await expect(unknown(page)).toBeVisible();
  await expect(quantity(page)).toHaveValue('6,123456');
  await expect(save(page)).toBeDisabled();
  assert.deepEqual(writes, [`${salesPath}/Create`]);
  console.log(`PASS IMW-SAVE-01 ${JSON.stringify({ Id: ack.Id, Revision: '1', State: 1, CreateAttempts: writes.length })}`);
}

async function switchedWhilePending({ page, context, writes, session }, afterDispatch) {
  await editor(page);
  await quantity(page).fill(afterDispatch ? '8.123456' : '9.123456');
  const fetched = Promise.withResolvers();
  const released = Promise.withResolvers();
  const completed = Promise.withResolvers();
  const path = afterDispatch ? `${salesPath}/Create` : bootstrapPath;
  let held = false;
  await page.route(`**${path}`, async (route) => {
    if (held || route.request().headers()['x-mywhms-account'] !== session.UserId) {
      await route.continue();
      return;
    }
    held = true;
    try {
      const response = await route.fetch();
      assert.equal(response.status(), 200);
      fetched.resolve(await response.json());
      await released.promise;
      await route.fulfill({ response }).catch(() => {});
    } catch (error) {
      fetched.reject(error);
    } finally {
      completed.resolve();
    }
  });

  let other;
  try {
    const [original] = await Promise.all([
      withinDeadline(fetched.promise, `The original ${path} response was never captured.`),
      save(page).click(),
    ]);
    if (afterDispatch) {
      assert.equal(original.Revision, '1');
      assert.match(original.Id, /^[1-9]\d{0,18}$/);
      await expect(quantity(page)).toBeDisabled();
    } else {
      assert.equal(original.UserId, session.UserId);
    }
    other = await context.newPage();
    const switched = await signedIn(other, reader);
    assert.notEqual(switched.UserId, session.UserId);
    await page.bringToFront();
    await expect(page.getByText('Tài khoản hiện không có quyền thực hiện thao tác này.')).toBeVisible();
    await expect(quantity(page)).toHaveCount(0);
    await expect(save(page)).toHaveCount(0);
    released.resolve();
    await withinDeadline(completed.promise, 'The held response did not settle after account change.');
    await expect(page).toHaveURL(new RegExp(`${newPath}$`));
    await expect(saved(page)).toHaveCount(0);
    await expect(quantity(page)).toHaveCount(0);
    assert.deepEqual(writes, afterDispatch ? [`${salesPath}/Create`] : []);
    console.log(`PASS IMW-SAVE-03 ${JSON.stringify(afterDispatch
      ? { Id: original.Id, Revision: '1', State: 1, Branch: 'Committed ACK held across MVC account change', CreateAttempts: 1 }
      : { Branch: 'Original preflight held across MVC account change', CreateAttempts: 0 })}`);
  } finally {
    released.resolve();
    await other?.close();
  }
}

async function main() {
  assert.ok(writer.password && reader.password, 'Supply the isolated trial writer and reader passwords at runtime.');
  const origin = loopback(process.env.IMW01B_HTTP_ORIGIN ?? 'http://127.0.0.1:8081', false);
  const browser = await openChromium();
  try {
    console.log(`Chromium ${browser.version()} / MyWHMS live Drafts at ${origin}`);
    await withWriter(browser, origin, createUpdateConflict);
    await withWriter(browser, origin, offlineReauthentication);
    await withWriter(browser, origin, lostCreateAcknowledgement);
    await withWriter(browser, origin, (environment) => switchedWhilePending(environment, false));
    await withWriter(browser, origin, (environment) => switchedWhilePending(environment, true));
  } finally {
    await browser.close();
  }
}

main().catch((error) => reportFailure(error, [writer.password, reader.password]));
