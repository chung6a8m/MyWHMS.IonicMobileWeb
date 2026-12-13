import assert from 'node:assert/strict';
import { setTimeout } from 'node:timers/promises';
import { expect } from '@playwright/test';
import { bootstrapPath, browserRequest, login, loopback, openChromium, pathname, reportFailure, salesPath } from '../trial-browser.mjs';

const orders = '/im/sales/orders';
const deliveryPath = '/Services/Sales/SalesDelivery';
const labels = { Confirm: 'Xác nhận đơn', Cancel: 'Hủy đơn', Close: 'Đóng đơn' };
const stateLabels = { 1: 'Nháp', 2: 'Đã xác nhận', 3: 'Đã đóng', 4: 'Đã hủy' };
const operator = { username: process.env.IMW02_OPERATOR_USER ?? 'imw-lifecycle', password: process.env.IMW02_OPERATOR_PASSWORD };
const reader = { username: process.env.IMW01B_READER_USER ?? 'imw-reader', password: process.env.IMW01B_READER_PASSWORD };

function idVariable(name, fallback) {
  const value = process.env[name] ?? fallback;
  assert.match(value, /^[1-9]\d{0,18}$/, `${name} must be a positive decimal ID.`);
  return value;
}

function fixture() {
  return {
    WarehouseId: Number(idVariable('IMW02_WAREHOUSE', '1')),
    CustomerId: Number(idVariable('IMW02_CUSTOMER', '1')),
    stocked: Number(idVariable('IMW02_STOCKED_PRODUCT', '1')),
    empty: Number(idVariable('IMW02_EMPTY_PRODUCT', '2')),
    UnitMeasureId: Number(idVariable('IMW02_UOM', '1')),
    readerOrder: idVariable('IMW02_READER_ORDER_ID', '4'),
    OrderDate: '2026-12-14',
  };
}

const action = (page, name) => page.getByRole('button', { name: labels[name], exact: true });
const checkState = (page) => page.getByRole('button', { name: 'Kiểm tra trạng thái đơn', exact: true });
const badge = (page, state) => page.locator('main.imw-content')
  .filter({ has: page.getByRole('heading', { name: 'Chi tiết đơn', exact: true }), visible: true })
  .getByText(stateLabels[state], { exact: true });
const text = (page, label) => page.getByText(label, { exact: true });
const details = (id) => `${orders}/${id}`;
const orderRevision = ({ Id, Revision }) => ({ Id, Revision });

function note(name, observed) {
  console.log(`PASS ${name} ${JSON.stringify(observed)}`);
}

function deadline(promise, note) {
  return Promise.race([promise, setTimeout(15_000, undefined, { ref: false }).then(() => { throw new Error(note); })]);
}

async function signedIn(page, actor, target = orders) {
  await page.goto(`/Account/Login?returnUrl=${encodeURIComponent(target)}`);
  await login(page, actor);
  await expect(page).toHaveURL(new RegExp(`${target}$`));
  const result = await browserRequest(page, bootstrapPath);
  assert.equal(result.status, 200);
  assert.equal(result.value.Username, actor.username);
  return result.value;
}

async function post({ context, origin, session }, path, data) {
  const csrf = (await context.cookies(origin)).find(({ name }) => name === 'CSRF-TOKEN');
  assert.ok(csrf?.value, 'The synthetic actor must have an antiforgery cookie.');
  const response = await context.request.post(path, {
    data, headers: { 'X-MyWHMS-Account': session.UserId, 'X-CSRF-TOKEN': csrf.value },
  });
  return { status: response.status(), value: await response.json() };
}

function okay({ status, value }) {
  assert.equal(status, 200, value.Error?.Code);
  assert.equal(value.Error, undefined);
  return value;
}

function requireRejection({ status, value }, code) {
  assert.ok(status >= 400 && status < 500, `Expected a server rejection for ${code}; saw ${status}.`);
  assert.equal(value.Error.Code, code);
}

function draft(env, items) {
  const { WarehouseId, CustomerId, OrderDate, UnitMeasureId } = env.fixture;
  return { WarehouseId, CustomerId, OrderDate, TaxId: null, Lines: items.map(({ Quantity, ProductId }, index) => ({
    LineId: String(index + 1), Quantity, ProductId, UnitMeasureId, UnitPrice: '8',
  })) };
}

async function makeOrder(env, quantity = '1.000000', withShortage = false) {
  const items = [{ ProductId: env.fixture.stocked, Quantity: quantity }];
  if (withShortage) items.push({ ProductId: env.fixture.empty, Quantity: '1.000000' });
  const request = draft(env, items);
  const result = okay(await post(env, `${salesPath}/Create`, request));
  assert.match(result.Id, /^[1-9]\d{0,18}$/);
  assert.equal(result.State, 1);
  assert.equal(result.Revision, '1');
  return { ...orderRevision(result), request };
}

async function readOrder(env, id, revision, state) {
  const view = okay(await post(env, `${salesPath}/Retrieve`, { Id: id }));
  assert.deepEqual(orderRevision(view.Entity), { Id: id, Revision: revision });
  assert.equal(view.Entity.State, state);
  return view;
}

async function openOrder(page, id) {
  await page.goto(details(id));
  await expect(page.getByRole('heading', { name: 'Chi tiết đơn', exact: true })).toBeVisible();
}

async function confirmation(page, name) {
  await action(page, name).click();
  await expect(page.getByRole('dialog', { name: 'Xác nhận thao tác' })).toBeVisible();
  return page.locator('ion-modal').getByRole('button', { name: 'Thực hiện lệnh', exact: true });
}

async function send(env, name, expected, button) {
  const control = button ?? await confirmation(env.page, name);
  const received = env.page.waitForResponse((response) => pathname(response.url()) === `${salesPath}/${name}`);
  await control.click();
  const response = await received;
  const request = response.request();
  const headers = await request.allHeaders();
  assert.deepEqual(request.postDataJSON(), orderRevision(expected));
  assert.equal(headers['x-mywhms-account'], env.session.UserId);
  assert.ok(headers['x-csrf-token'], 'Protected lifecycle write requires antiforgery header.');
  return { status: response.status(), value: await response.json() };
}

function assertCommand(result, id, revision, state) {
  assert.deepEqual(okay(result), { Id: id, Revision: revision, State: state });
}

async function confirmCloseWithDelivery(env) {
  const { page, writes, fixture: { UnitMeasureId, OrderDate } } = env;
  const order = await makeOrder(env, '2.125000');
  await page.setViewportSize({ width: 360, height: 780 });
  await openOrder(page, order.Id);
  const confirmationCount = writes.length;
  const quantity = page.getByRole('textbox', { name: 'Số lượng dòng 1', exact: true });
  await quantity.fill('3,');
  await expect(action(page, 'Confirm')).toBeDisabled();
  await expect(text(page, 'Lưu hoặc bỏ bản nhập trước khi thực hiện lệnh.')).toBeVisible();
  await page.getByRole('button', { name: 'Bỏ bản nhập', exact: true }).click();
  await page.locator('ion-modal').getByRole('button', { name: 'Bỏ bản nhập', exact: true }).click();
  await expect(quantity).toHaveValue('2.125000');
  await confirmation(page, 'Confirm');
  await page.locator('ion-modal').getByRole('button', { name: 'Ở lại', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Xác nhận thao tác' })).toBeHidden();
  assert.equal(writes.length, confirmationCount);
  assertCommand(await send(env, 'Confirm', order), order.Id, '2', 2);
  await expect(badge(page, 2)).toBeVisible();
  const confirmed = await readOrder(env, order.Id, '2', 2);
  assert.match(confirmed.Entity.Total, /^17(?:\.0+)?$/);
  assert.equal(confirmed.Lines[0].ReservedQuantity, '2.125000');
  assert.equal(confirmed.HasOpenDeliveries, false);
  assert.equal(writes.length - confirmationCount, 1);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 360);
  note('IMW-ACTION-01 confirm', { Id: order.Id, Revision: '2', State: 2, ReservedQuantity: '2.125000', Total: confirmed.Entity.Total });

  await page.setViewportSize({ width: 390, height: 844 });
  const closeControl = await confirmation(page, 'Close');
  const closeRoute = `**${salesPath}/Close`;
  const deliveryCreated = Promise.withResolvers();
  let delivery;
  await page.route(closeRoute, async (route) => {
    try {
      delivery = okay(await post(env, `${deliveryPath}/Create`, { SalesOrderId: order.Id, DocumentDate: OrderDate,
        Lines: [{ LineId: '1', SalesOrderLineId: '1', UnitMeasureId, Quantity: '1' }] }));
      deliveryCreated.resolve(delivery);
      await route.continue();
    } catch (error) {
      deliveryCreated.reject(error);
      await route.abort().catch(() => {});
    }
  });

  try {
    const [, rejected] = await Promise.all([
      deadline(deliveryCreated.promise, 'Close did not reach the controlled delivery race.'),
      send(env, 'Close', confirmed.Entity, closeControl),
    ]);
    requireRejection(rejected, 'SalesOrderPendingDeliveries');
    await expect(text(page, 'Đơn có phiếu giao đang mở.')).toBeVisible();
    await expect(action(page, 'Close')).toBeDisabled();
    await expect(action(page, 'Cancel')).toBeDisabled();
    assert.equal((await readOrder(env, order.Id, '2', 2)).HasOpenDeliveries, true);
    const retrieveRoute = `**${salesPath}/Retrieve`;
    await page.route(retrieveRoute, (route) => route.fulfill({ status: 503 }));
    try {
      const failedRead = page.waitForResponse((response) => pathname(response.url()) === `${salesPath}/Retrieve`);
      await checkState(page).click();
      assert.equal((await failedRead).status(), 503);
      await expect(checkState(page)).toBeEnabled();
      await expect(action(page, 'Close')).toBeDisabled();
      await expect(action(page, 'Cancel')).toBeDisabled();
    } finally {
      await page.unroute(retrieveRoute);
    }
    const stillOpen = page.waitForResponse((response) => pathname(response.url()) === `${salesPath}/Retrieve` && response.ok());
    await checkState(page).click();
    assert.equal((await (await stillOpen).json()).HasOpenDeliveries, true);
    await expect(checkState(page)).toBeEnabled();
    await expect(action(page, 'Close')).toBeDisabled();
    await expect(action(page, 'Cancel')).toBeDisabled();
  } finally {
    await page.unroute(closeRoute);
    if (delivery) okay(await post(env, `${deliveryPath}/Cancel`, orderRevision(delivery)));
  }
  await checkState(page).click();
  await expect(action(page, 'Close')).toBeEnabled();
  assert.equal((await readOrder(env, order.Id, '2', 2)).HasOpenDeliveries, false);
  assertCommand(await send(env, 'Close', confirmed.Entity), order.Id, '3', 3);
  await expect(badge(page, 3)).toBeVisible();
  const closed = await readOrder(env, order.Id, '3', 3);
  assert.equal(closed.Lines[0].ReservedQuantity, '0.000000');
  assert.equal(closed.Lines[0].ReleasedQuantity, '2.125000');
  assert.equal(writes.length - confirmationCount, 3);
  note('IMW-ACTION-02 close', { Id: order.Id, DeliveryId: delivery.Id, RejectedRevision: '2', Revision: '3', State: 3,
    ReleasedQuantity: '2.125000', PendingDeliveriesRejected: true });
}

async function shortageAndCancel(env) {
  const { page } = env;
  const short = await makeOrder(env, '1.000000', true);
  await openOrder(page, short.Id);
  requireRejection(await send(env, 'Confirm', short), 'InsufficientAvailableStock');
  await expect(text(page, 'Không đủ hàng để xác nhận đơn.')).toBeVisible();
  const shortView = await readOrder(env, short.Id, '1', 1);
  assert.ok(shortView.Entity.Total == null && shortView.Lines.every((line) => line.ReservedQuantity == null));
  note('IMW-ACTION-01 shortage', { Id: short.Id, Revision: '1', State: 1, ReservedQuantity: null });

  const draftOrder = await makeOrder(env);
  await openOrder(page, draftOrder.Id);
  assertCommand(await send(env, 'Cancel', draftOrder), draftOrder.Id, '2', 4);
  await expect(badge(page, 4)).toBeVisible();
  assert.ok((await readOrder(env, draftOrder.Id, '2', 4)).Lines[0].ReservedQuantity == null);
  note('IMW-ACTION-02 cancel draft', { Id: draftOrder.Id, Revision: '2', State: 4 });

  const ready = await makeOrder(env, '3.000000');
  const confirmed = okay(await post(env, `${salesPath}/Confirm`, orderRevision(ready)));
  assert.equal((await readOrder(env, ready.Id, '2', 2)).Lines[0].ReservedQuantity, '3.000000');
  await openOrder(page, ready.Id);
  assertCommand(await send(env, 'Cancel', confirmed), ready.Id, '3', 4);
  await expect(badge(page, 4)).toBeVisible();
  const released = (await readOrder(env, ready.Id, '3', 4)).Lines[0];
  assert.equal(released.ReservedQuantity, '0.000000');
  assert.equal(released.ReleasedQuantity, '3.000000');
  note('IMW-ACTION-02 cancel confirmed', { Id: ready.Id, Revision: '3', State: 4, ReleasedQuantity: released.ReleasedQuantity });
}

async function staleRevision(env) {
  const { page } = env;
  const order = await makeOrder(env);
  await openOrder(page, order.Id);
  const control = await confirmation(page, 'Confirm');
  const path = `**${salesPath}/Confirm`;
  const updated = Promise.withResolvers();
  await page.route(path, async (route) => {
    try {
      const saved = okay(await post(env, `${salesPath}/Update`, {
        ...order.request, ...orderRevision(order), Lines: [{ ...order.request.Lines[0], Quantity: '2.000001' }],
      }));
      updated.resolve(saved);
      await route.continue();
    } catch (error) {
      updated.reject(error);
      await route.abort().catch(() => {});
    }
  });
  try {
    const [competing, conflict] = await Promise.all([
      deadline(updated.promise, 'Confirm did not reach the controlled stale-revision race.'),
      send(env, 'Confirm', order, control),
    ]);
    assert.equal(competing.Revision, '2');
    requireRejection(conflict, 'SalesOrderRevisionConflict');
  } finally {
    await page.unroute(path);
  }
  await expect(text(page, 'Phiên bản đơn đã thay đổi. Kiểm tra trạng thái đơn trước khi tiếp tục.')).toBeVisible();
  await expect(action(page, 'Confirm')).toBeDisabled();
  await checkState(page).click();
  await expect(action(page, 'Confirm')).toBeEnabled();
  assert.equal((await readOrder(env, order.Id, '2', 1)).Lines[0].Quantity, '2.000001');
  note('IMW-ACTION-02 stale revision', { Id: order.Id, Revision: '2', State: 1, RejectedRevision: '1', Quantity: '2.000001' });
}

async function permissionAndWarehouse(env, browser) {
  const id = env.fixture.readerOrder;
  const impossible = { Id: id, Revision: '9223372036854775807' };
  requireRejection(await post(env, `${salesPath}/Confirm`, impossible), 'WarehouseScopeDenied');
  requireRejection(await post(env, `${salesPath}/Retrieve`, { Id: id }), 'DocumentUnavailable');
  const context = await browser.newContext({ baseURL: env.origin, viewport: { width: 390, height: 844 }, hasTouch: true });
  try {
    const page = await context.newPage();
    const session = await signedIn(page, reader, details(id));
    assert.ok(!session.Permissions.includes('Warehouse:Confirm'));
    await expect(text(page, 'Chỉ xem')).toBeVisible();
    for (const name of Object.keys(labels)) await expect(action(page, name)).toHaveCount(0);
    requireRejection(await post({ context, origin: env.origin, session }, `${salesPath}/Confirm`, impossible), 'AccessDenied');
  } finally {
    await context.close();
  }
  note('IMW-G05 scope and permissions', { Warehouse: env.fixture.WarehouseId, ReaderOrder: id,
    ScopeRejection: 'WarehouseScopeDenied', ReaderRejection: 'AccessDenied' });
}

async function lostAck(env) {
  const { page, writes } = env;
  const target = await makeOrder(env, '4.000000');
  const confirmed = okay(await post(env, `${salesPath}/Confirm`, orderRevision(target)));
  const before = await readOrder(env, target.Id, '2', 2);
  await openOrder(page, target.Id);
  const oldDocument = await page.evaluate(() => {
    window.imwLifecycleDocument = crypto.randomUUID();
    return window.imwLifecycleDocument;
  });
  const cancelRoute = `**${salesPath}/Cancel`;
  const committed = Promise.withResolvers();
  await page.route(cancelRoute, async (route) => {
    try {
      const response = await route.fetch({ maxRetries: 0, maxRedirects: 0 });
      assert.equal(response.status(), 200);
      committed.resolve(await response.json());
      await route.abort('connectionreset');
    } catch (error) {
      committed.reject(error);
    }
  });
  const count = writes.length;
  try {
    const confirm = await confirmation(page, 'Cancel');
    const [ack] = await Promise.all([
      deadline(committed.promise, 'Cancel did not commit on the backend before abort.'),
      confirm.evaluate((button) => { button.click(); button.click(); }),
    ]);
    assert.deepEqual(ack, { Id: target.Id, Revision: '3', State: 4 });
    await expect(text(page, 'Chưa rõ kết quả lệnh')).toBeVisible();
    assert.equal(writes.length - count, 1);
    assert.deepEqual(writes.at(-1).body, orderRevision(confirmed));

    await page.getByRole('button', { name: 'Về danh sách' }).click();
    await expect(page).toHaveURL(new RegExp(`${orders}$`));
    await page.getByRole('button').filter({ hasText: before.Entity.Number }).click();
    await expect(page).toHaveURL(new RegExp(`${details(target.Id)}$`));
    await expect(text(page, 'Chưa rõ kết quả lệnh')).toBeVisible();
    assert.equal(await page.evaluate(() => window.imwLifecycleDocument), oldDocument);
    assert.equal(writes.length - count, 1);

    await checkState(page).click();
    await expect(badge(page, 4)).toBeVisible();
    await expect(text(page, 'Chưa rõ kết quả lệnh')).toHaveCount(0);
    await expect(text(page, 'Đã tải trạng thái đơn hiện tại.')).toBeVisible();
    await expect(text(page, 'Lệnh đã được máy chủ xác nhận.')).toHaveCount(0);
    assert.equal(writes.length - count, 1);
    const restored = await readOrder(env, target.Id, '3', 4);
    assert.equal(restored.Lines[0].ReservedQuantity, '0.000000');
    assert.equal(restored.Lines[0].ReleasedQuantity, '4.000000');
    note('IMW-ACTION-03 lost ACK', { Id: target.Id, SentRevision: '2', Revision: '3', State: 4,
      ReleasedQuantity: '4.000000', CancelRequests: 1, SameDocument: true });
  } finally {
    await page.unroute(cancelRoute);
  }
}

async function lateAcknowledgement(env) {
  const { context, page, writes } = env;
  const target = await makeOrder(env);
  const before = await readOrder(env, target.Id, '1', 1);
  await openOrder(page, target.Id);
  const count = writes.length;
  const intercepted = Promise.withResolvers();
  const released = Promise.withResolvers();
  const finished = Promise.withResolvers();
  const path = `**${salesPath}/Cancel`;
  await page.route(path, async (route) => {
    try {
      const response = await route.fetch({ maxRetries: 0, maxRedirects: 0 });
      assert.equal(response.status(), 200);
      intercepted.resolve(await response.json());
      await released.promise;
      await route.fulfill({ response }).catch(() => {});
    } catch (error) {
      intercepted.reject(error);
    } finally {
      finished.resolve();
    }
  });
  let other;
  try {
    const control = await confirmation(page, 'Cancel');
    const [ack] = await Promise.all([deadline(intercepted.promise, 'Cannot capture the real late Cancel ACK.'), control.click()]);
    assert.deepEqual(ack, { Id: target.Id, Revision: '2', State: 4 });
    await expect(text(page, 'Đang gửi lệnh…')).toBeVisible();

    other = await context.newPage();
    const session = await signedIn(other, reader);
    assert.notEqual(session.UserId, env.session.UserId);
    await page.bringToFront();
    await expect(text(page, 'Đơn không còn khả dụng.')).toBeVisible();
    released.resolve();
    await deadline(finished.promise, 'The late acknowledgement did not settle after switching account.');
    await expect(page).toHaveURL(new RegExp(`${details(target.Id)}$`));
    await expect(text(page, before.Entity.Number)).toHaveCount(0);
    await expect(text(page, 'Lệnh đã được máy chủ xác nhận.')).toHaveCount(0);
    assert.equal(writes.length - count, 1);
    assert.deepEqual(writes.at(-1).body, orderRevision(target));
    note('IMW-ACTION-03 late ACK after account change', { Id: target.Id, Revision: '2', State: 4, CancelRequests: 1 });
  } finally {
    released.resolve();
    await page.unroute(path);
    await other?.close();
  }
}

async function main() {
  assert.ok(operator.password && reader.password, 'Supply the isolated lifecycle operator and reader passwords.');
  const origin = loopback(process.env.IMW01B_HTTP_ORIGIN ?? 'http://127.0.0.1:8081', false);
  const browser = await openChromium();
  try {
    const context = await browser.newContext({ baseURL: origin, viewport: { width: 390, height: 844 }, hasTouch: true });
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    const writes = [];
    page.on('request', (request) => {
      const path = pathname(request.url());
      if (request.method() === 'POST' && /\/SalesOrder\/(Confirm|Cancel|Close)$/.test(path)) {
        writes.push({ name: path.split('/').at(-1), body: request.postDataJSON() });
      }
    });
    const session = await signedIn(page, operator);
    const env = { context, origin, page, session, writes, fixture: fixture() };
    assert.deepEqual(session.Warehouses.map(({ Id }) => Id), [env.fixture.WarehouseId]);
    for (const permission of Object.keys(labels)) assert.ok(session.Permissions.includes(`Warehouse:${permission}`));
    assert.ok(!session.Permissions.includes('Warehouse:Post'));
    console.log(`Chromium ${browser.version()} / MyWHMS live order lifecycle at ${origin}`);
    await confirmCloseWithDelivery(env);
    await shortageAndCancel(env);
    await staleRevision(env);
    await permissionAndWarehouse(env, browser);
    await lostAck(env);
    await lateAcknowledgement(env);
  } finally {
    await browser.close();
  }
}

main().catch((error) => reportFailure(error, [operator.password, reader.password]));
