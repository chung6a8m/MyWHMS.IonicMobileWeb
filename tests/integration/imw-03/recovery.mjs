import assert from 'node:assert/strict';
import { setTimeout } from 'node:timers/promises';
import { expect } from '@playwright/test';
import { bootstrapPath, browserRequest, login, loopback, openChromium, pathname, reportFailure, salesPath } from '../trial-browser.mjs';
import { databaseExists, injectWriteFailure, records, restoreWrites, writeFailures } from './idb-fixture.mjs';

const orders = '/im/sales/orders';
const newPath = `${orders}/new`;
const writer = { username: process.env.IMW01B_WRITER_USER ?? 'demo-kho-tong', password: process.env.IMW01B_WRITER_PASSWORD };
const otherWriter = process.env.IMW03_OTHER_WRITER_PASSWORD;
const other = {
  username: otherWriter ? process.env.IMW03_OTHER_WRITER_USER ?? 'demo-kho-ban' : process.env.IMW01B_READER_USER ?? 'imw-reader',
  password: otherWriter ?? process.env.IMW01B_READER_PASSWORD,
};
const adminPassword = process.env.IMW01B_ADMIN_PASSWORD;
const operator = { username: process.env.IMW02_OPERATOR_USER ?? 'imw-lifecycle', password: process.env.IMW02_OPERATOR_PASSWORD };

const quantity = (page) => page.getByRole('textbox', { name: 'Số lượng dòng 1', exact: true });
const save = (page) => page.getByRole('button', { name: 'Lưu nháp', exact: true });
const text = (page, label) => page.getByText(label, { exact: true });
const recoveryTrial = (page) => text(page, 'Khôi phục bản nhập thử nghiệm');
const offer = (page) => page.getByRole('button', { name: 'Khôi phục bản nhập', exact: true });
const localError = (page) => text(page, 'Không truy cập được bản nhập trên trình duyệt.');
const locked = (page) => text(page, 'Bản nhập đang khóa để đối chiếu.');
const mismatch = (page) => text(page, 'Phiên bản đơn trên hệ thống đã thay đổi.');
const conflict = (page) => text(page, 'Bản nhập đã thay đổi ở tab khác.');
const cleanRetry = (page) => page.getByRole('button', { name: 'Hoàn tất dọn bản nhập trên trình duyệt', exact: true });

function note(name, details = {}) {
  console.log(`PASS ${name} ${JSON.stringify(details)}`);
}

function deadline(promise, note) {
  return Promise.race([promise, setTimeout(20_000, undefined, { ref: false }).then(() => { throw new Error(note); })]);
}

async function signedIn(page, actor, target = orders) {
  await page.goto(`/Account/Login?returnUrl=${encodeURIComponent(target)}`);
  await login(page, actor);
  await expect(page).toHaveURL(new RegExp(`${target}$`));
  const session = await browserRequest(page, bootstrapPath);
  assert.equal(session.status, 200);
  assert.equal(session.value.Username, actor.username);
  return session.value;
}

function observeWrites(page, writes) {
  page.on('request', (request) => {
    const path = pathname(request.url());
    if (request.method() === 'POST' && /\/SalesOrder\/(Create|Update|Confirm|Cancel|Close)$/.test(path)) writes.push(path);
  });
}

async function withWriter(browser, origin, exercise) {
  const context = await browser.newContext({ baseURL: origin, viewport: { width: 390, height: 844 }, hasTouch: true });
  try {
    if (exercise === twoTabs) {
      // Keep both documents active like adjacent browser windows so the second edit reaches the IndexedDB CAS.
      await context.addInitScript(() => Object.defineProperty(document, 'visibilityState', { get: () => 'visible' }));
    }
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    const writes = [];
    observeWrites(page, writes);
    const session = await signedIn(page, exercise === reconcileLifecycle ? operator : writer);
    assert.equal(session.Capabilities.CanCreateSalesDraft, true);
    await exercise({ page, context, origin, session, writes }, browser);
  } finally {
    await context.close();
  }
}

async function reload(page) {
  const accept = (dialog) => void dialog.accept();
  page.on('dialog', accept);
  try {
    await page.reload();
  } finally {
    page.off('dialog', accept);
  }
}

async function pick(page, modalName, choice) {
  const modal = page.getByRole('dialog', { name: modalName });
  const controls = page.locator('ion-modal');
  await expect(modal).toBeVisible();
  await controls.getByPlaceholder('Tìm kiếm').fill(choice);
  await controls.getByText(choice, { exact: true }).click();
  await expect(modal).toBeHidden();
}

async function newDraft(page, raw) {
  await page.getByRole('button', { name: 'Tạo đơn nháp', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`${newPath}$`));
  await page.getByRole('button', { name: 'Chọn khách hàng', exact: true }).click();
  await pick(page, 'Chọn khách hàng', 'Bán lẻ mẫu 1');
  await page.getByRole('button', { name: 'Thêm sản phẩm', exact: true }).click();
  await pick(page, 'Chọn sản phẩm', 'Nước suối 350 ml');
  await quantity(page).fill(raw);
  await expect(quantity(page)).toHaveValue(raw);
}

async function persisted(page, owner, raw) {
  let found;
  await expect.poll(async () => {
    found = (await records(page, owner)).find((row) => row.draft?.input.Lines[0]?.Quantity === raw);
    return found?.draft?.input.Lines[0].Quantity;
  }).toBe(raw);
  return found;
}

async function clearSavedDraft(page) {
  await page.getByRole('button', { name: 'Xóa bản nhập đã lưu', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Xóa bản nhập đã lưu', exact: true })).toBeVisible();
  await page.locator('ion-modal').getByRole('button', { name: 'Xác nhận xóa bản nhập đã lưu', exact: true }).click();
}

async function post({ context, origin, session }, path, data) {
  const csrf = (await context.cookies(origin)).find(({ name }) => name === 'CSRF-TOKEN');
  assert.ok(csrf?.value);
  const response = await context.request.post(path, {
    data, headers: { 'X-MyWHMS-Account': session.UserId, 'X-CSRF-TOKEN': csrf.value },
  });
  const value = await response.json();
  assert.equal(response.status(), 200, value.Error?.Code);
  assert.equal(value.Error, undefined);
  return value;
}

async function makeSavedDraft(env) {
  const data = { WarehouseId: env.session.Warehouses[0].Id, CustomerId: 1, OrderDate: '2026-12-14', TaxId: null,
    Lines: [{ LineId: '1', ProductId: 1, UnitMeasureId: 1, Quantity: '1.000000', UnitPrice: '12000.000000' }] };
  const { Id, Revision } = await post(env, `${salesPath}/Create`, data);
  assert.equal(Revision, '1');
  assert.match(Id, /^[1-9]\d{0,18}$/);
  return { data, Id, Revision };
}

async function defaultOff({ page, writes }) {
  await newDraft(page, '0,');
  await expect(recoveryTrial(page)).toHaveCount(0);
  assert.equal(await databaseExists(page), false);
  await reload(page);
  await expect(page.getByRole('button', { name: 'Chọn khách hàng', exact: true })).toBeVisible();
  await expect(quantity(page)).toHaveCount(0);
  await expect(offer(page)).toHaveCount(0);
  assert.equal(await databaseExists(page), false);
  assert.deepEqual(writes, []);
  note('IMW-RECOVERY-06 prior default off', { NoIndexedDbNamespace: true, ReloadDidNotRestore: true });
}

async function reloadAndOwner(env) {
  const { page, context, session, writes } = env;
  await expect(recoveryTrial(page)).toBeVisible();
  await newDraft(page, '0,');
  await persisted(page, session.UserId, '0,');
  await reload(page);
  await expect(offer(page)).toBeVisible();
  await expect(quantity(page)).toHaveCount(0);
  await offer(page).click();
  await expect(quantity(page)).toHaveValue('0,');

  const second = await context.newPage();
  observeWrites(second, writes);
  const switched = await signedIn(second, other, newPath);
  assert.notEqual(switched.UserId, session.UserId);
  if (switched.Capabilities.CanCreateSalesDraft) {
    await expect(second.getByRole('button', { name: 'Chọn khách hàng', exact: true })).toBeVisible();
  } else {
    await expect(text(second, 'Tài khoản hiện không có quyền thực hiện thao tác này.')).toBeVisible();
  }
  await expect(offer(second)).toHaveCount(0);
  await expect(quantity(second)).toHaveCount(0);
  await second.close();
  await signedIn(page, writer, newPath);
  await expect(offer(page)).toBeVisible();
  await offer(page).click();
  await expect(quantity(page)).toHaveValue('0,');
  assert.deepEqual(writes, []);
  note('IMW-RECOVERY-01 reload and owner', { RawQuantity: '0,', RestoredExplicitly: true,
    DifferentAccountCouldCreate: switched.Capabilities.CanCreateSalesDraft, Writes: 0 });
}

async function savedRevision(env) {
  const { page, session, writes } = env;
  const order = await makeSavedDraft(env);
  await page.goto(`${orders}/${order.Id}`);
  await quantity(page).fill('0,');
  await persisted(page, session.UserId, '0,');
  const retrievePath = `**${salesPath}/Retrieve`;
  await page.route(retrievePath, (route) => route.fulfill({ status: 503 }));
  try {
    const failure = page.waitForResponse((response) => pathname(response.url()) === `${salesPath}/Retrieve` && response.status() === 503);
    await reload(page);
    await failure;
    await expect(text(page, 'Không tải được dữ liệu.')).toBeVisible();
    await expect(offer(page)).toHaveCount(0);
  } finally {
    await page.unroute(retrievePath);
  }
  const fresh = page.waitForResponse((response) => pathname(response.url()) === `${salesPath}/Retrieve` && response.ok());
  await page.getByRole('button', { name: 'Tải lại', exact: true }).click();
  assert.equal((await (await fresh).json()).Entity.Revision, '1');
  await expect(offer(page)).toBeVisible();
  await offer(page).click();
  await expect(quantity(page)).toHaveValue('0,');

  const newer = await post(env, `${salesPath}/Update`, { Id: order.Id, Revision: '1', ...order.data,
    Lines: [{ ...order.data.Lines[0], Quantity: '2.000001' }] });
  assert.equal(newer.Revision, '2');
  const current = page.waitForResponse((response) => pathname(response.url()) === `${salesPath}/Retrieve` && response.ok());
  await reload(page);
  assert.equal((await (await current).json()).Entity.Revision, '2');
  await expect(mismatch(page)).toBeVisible();
  await expect(offer(page)).toHaveCount(0);
  await expect(quantity(page)).toHaveValue('2.000001');
  await expect(save(page)).toBeDisabled();
  assert.deepEqual(writes, []);
  note('IMW-RECOVERY-01 fresh Retrieve and revision', { Id: order.Id, LocalRevision: '1', ServerRevision: '2', Writes: 0 });
}

async function savedWarehouse(env, browser) {
  const { page, origin, session, writes } = env;
  const order = await makeSavedDraft(env);
  const adminContext = await browser.newContext({ baseURL: origin });
  try {
    const adminPage = await adminContext.newPage();
    const admin = await signedIn(adminPage, { username: process.env.IMW01B_ADMIN_USER ?? 'admin', password: adminPassword });
    const administrative = { context: adminContext, origin, session: admin };
    const grantPath = '/Services/WarehouseSecurity/UserWarehouseGrant';
    const isWriterGrant = (row) => String(row.UserId) === session.UserId
      && row.WarehouseId === order.data.WarehouseId && !row.AllWarehouses;
    const grants = async () => (await post(administrative, `${grantPath}/List`, {
      EqualityFilter: { UserId: Number(session.UserId) },
    })).Entities.filter(isWriterGrant);
    const grant = (await grants())[0];
    assert.ok(grant && (await grants()).length === 1, 'The synthetic writer must have one exact warehouse grant.');

    await page.goto(`${orders}/${order.Id}`);
    await page.bringToFront();
    await quantity(page).fill('0,');
    await persisted(page, session.UserId, '0,');
    try {
      await post(administrative, `${grantPath}/Delete`, { EntityId: grant.Id });
      const check = page.waitForResponse((response) => pathname(response.url()) === bootstrapPath && response.ok());
      await reload(page);
      assert.deepEqual((await (await check).json()).Warehouses, []);
      await expect(text(page, 'Tài khoản hiện không có quyền thực hiện thao tác này.')).toBeVisible();
      await expect(offer(page)).toHaveCount(0);
      await expect(quantity(page)).toHaveCount(0);
      assert.equal((await records(page, session.UserId))[0].draft.input.Lines[0].Quantity, '0,');
    } finally {
      if (!(await grants()).length) {
        await post(administrative, `${grantPath}/Create`, {
          Entity: { UserId: Number(session.UserId), WarehouseId: order.data.WarehouseId, AllWarehouses: false },
        });
      }
    }

    const retrieve = page.waitForResponse((response) => pathname(response.url()) === `${salesPath}/Retrieve` && response.ok());
    await reload(page);
    assert.equal((await (await retrieve).json()).Entity.Id, order.Id);
    await expect(offer(page)).toBeVisible();
    await offer(page).click();
    await expect(quantity(page)).toHaveValue('0,');
    assert.deepEqual(writes, []);
    note('IMW-RECOVERY-01 warehouse revalidation', { Id: order.Id, HiddenAfterRevocation: true, RestoredAfterRealRetrieve: true, Writes: 0 });
  } finally {
    await adminContext.close();
  }
}

async function expiry(env) {
  const { page, session, writes } = env;
  await newDraft(page, '0,');
  const captured = await persisted(page, session.UserId, '0,');
  const ttl = 24 * 60 * 60 * 1000;
  assert.ok(captured.expiresAt <= Date.now() + ttl && captured.expiresAt >= Date.now() + ttl - 15_000);
  await records(page, session.UserId, { expiresAt: Date.now() - 60_000 });
  await reload(page);
  await expect(page.getByRole('button', { name: 'Chọn khách hàng', exact: true })).toBeVisible();
  await expect(offer(page)).toHaveCount(0);
  await expect(quantity(page)).toHaveCount(0);
  await expect.poll(async () => {
    const [tombstone] = await records(page, session.UserId);
    return { purged: Boolean(tombstone && !tombstone.draft && !tombstone.expiresAt), version: tombstone?.version };
  }).toEqual({ purged: true, version: captured.version + 1 });
  assert.deepEqual(writes, []);
  note('IMW-RECOVERY-02 24-hour expiry', { StoredExpiryHours: 24, TombstoneRetained: true, Writes: 0 });
}

async function twoTabs(env) {
  const { page, context, session, writes } = env;
  await newDraft(page, '0,');
  const base = await persisted(page, session.UserId, '0,');
  const second = await context.newPage();
  observeWrites(second, writes);
  try {
    await second.goto(newPath);
    await expect(offer(second)).toBeVisible();
    await offer(second).click();
    await expect(quantity(second)).toHaveValue('0,');
    await page.bringToFront();
    await quantity(page).fill('1,');
    const advanced = await persisted(page, session.UserId, '1,');
    assert.ok(advanced.version > base.version);
    await second.bringToFront();
    await quantity(second).fill('2,');
    await expect(conflict(second)).toBeVisible();
    await expect(quantity(second)).toHaveValue('2,');
    await expect(save(second)).toBeDisabled();
    assert.equal((await records(second, session.UserId))[0].draft.input.Lines[0].Quantity, '1,');

    await second.getByRole('button', { name: 'Bỏ bản nhập trong tab này', exact: true }).click();
    await second.locator('ion-modal').getByRole('button', { name: 'Xác nhận bỏ bản nhập trong tab này', exact: true }).click();
    await expect(offer(second)).toBeVisible();
    await offer(second).click();
    await expect(quantity(second)).toHaveValue('1,');

    await page.bringToFront();
    await reload(page);
    await expect(offer(page)).toBeVisible();
    await clearSavedDraft(page);
    await expect(offer(page)).toHaveCount(0);
    const [tombstone] = await records(page, session.UserId);
    assert.ok(tombstone.version > advanced.version && !tombstone.draft);
    await second.bringToFront();
    await quantity(second).fill('3,');
    await expect(quantity(second)).toHaveValue('3,');
    await expect(conflict(second)).toBeVisible();
    await expect(save(second)).toBeDisabled();
    assert.deepEqual(await records(second, session.UserId), [tombstone]);
    assert.deepEqual(writes, []);
    note('IMW-RECOVERY-05 two tabs and tombstone', { RemoteSnapshotRetained: true, StaleRamRetained: true,
      TombstoneResistedStaleWrite: true, Writes: 0 });
  } finally {
    await second.close();
  }
}

async function pendingWriteFailure(env) {
  const { page, session, writes } = env;
  await newDraft(page, '5.123456');
  const snapshot = await persisted(page, session.UserId, '5.123456');
  await injectWriteFailure(page, 'pending');
  try {
    await save(page).click();
    await expect.poll(() => writeFailures(page)).toBeGreaterThan(0);
    await expect(localError(page)).toBeVisible();
    await expect(quantity(page)).toHaveValue('5.123456');
    await expect(save(page)).toBeDisabled();
    assert.deepEqual(writes, []);
    assert.deepEqual(await records(page, session.UserId), [snapshot]);
  } finally {
    await restoreWrites(page);
  }
  await reload(page);
  await expect(offer(page)).toBeVisible();
  assert.deepEqual(writes, []);
  note('IMW-RECOVERY-03 pending storage failure', { IndexedDbWriteRejected: true, Mutations: 0 });
}

async function damagedRecord(env) {
  const { page, session, writes } = env;
  await newDraft(page, '0,');
  await persisted(page, session.UserId, '0,');
  await records(page, session.UserId, { schemaVersion: 999 });
  await reload(page);
  await expect(localError(page)).toBeVisible();
  await expect(offer(page)).toHaveCount(0);
  await expect(save(page)).toBeDisabled();
  assert.deepEqual(writes, []);
  note('IMW-RECOVERY-03 malformed schema', { RestoreBlocked: true, Writes: 0 });
}

async function lostAck(env) {
  const { page, session, writes } = env;
  await newDraft(page, '6.123456');
  await persisted(page, session.UserId, '6.123456');
  const committed = Promise.withResolvers();
  const create = `**${salesPath}/Create`;
  await page.route(create, async (route) => {
    try {
      const [pending] = await records(page, session.UserId);
      assert.ok(pending.marker?.operationId && pending.marker.kind === 'draft');
      const actual = await route.fetch({ maxRetries: 0, maxRedirects: 0 });
      assert.equal(actual.status(), 200);
      committed.resolve(await actual.json());
      await route.abort('connectionreset');
    } catch (error) {
      committed.reject(error);
      await route.abort().catch(() => {});
    }
  });
  try {
    const [saved] = await Promise.all([
      deadline(committed.promise, 'No real Create commit to inject ACK loss.'), save(page).click(),
    ]);
    assert.match(saved.Id, /^[1-9]\d{0,18}$/);
    assert.equal(saved.Revision, '1');
    await expect(page.getByRole('heading', { name: 'Chưa rõ kết quả lưu', exact: true })).toBeVisible();
    await reload(page);
    await expect(locked(page)).toBeVisible();
    await expect(save(page)).toBeDisabled();
    await clearSavedDraft(page);
    await expect.poll(async () => {
      const [row] = await records(page, session.UserId);
      return Boolean(row?.marker?.operationId && !row.draft);
    }).toBe(true);
    await reload(page);
    await expect(locked(page)).toBeVisible();
    await expect(save(page)).toBeDisabled();
    const order = await post(env, `${salesPath}/Retrieve`, { Id: saved.Id });
    assert.equal(order.Entity.Revision, '1');
    assert.equal(order.Lines[0].Quantity, '6.123456');
    assert.deepEqual(writes, [`${salesPath}/Create`]);
    note('IMW-RECOVERY-06 lost Create ACK', { Id: saved.Id, Revision: '1', DiscardKeptUnknownLock: true, CreateAttempts: 1 });
  } finally {
    await page.unroute(create);
  }
}

async function reconcileUpdate(env) {
  const { page, session, writes } = env;
  const order = await makeSavedDraft(env);
  await page.goto(`${orders}/${order.Id}`);
  await quantity(page).fill('9.123456');
  await persisted(page, session.UserId, '9.123456');
  const committed = Promise.withResolvers();
  const update = `**${salesPath}/Update`;
  await page.route(update, async (route) => {
    try {
      const actual = await route.fetch({ maxRetries: 0, maxRedirects: 0 });
      assert.equal(actual.status(), 200);
      committed.resolve(await actual.json());
      await route.abort('connectionreset');
    } catch (error) {
      committed.reject(error);
      await route.abort().catch(() => {});
    }
  });
  try {
    const [saved] = await Promise.all([
      deadline(committed.promise, 'No real Update commit to inject ACK loss.'), save(page).click(),
    ]);
    assert.deepEqual(saved, { Id: order.Id, State: 1, Revision: '2' });
    await expect(page.getByRole('heading', { name: 'Chưa rõ kết quả lưu', exact: true })).toBeVisible();
    await reload(page);
    await expect(locked(page)).toBeVisible();
    await expect(save(page)).toBeDisabled();
    const marker = (await records(page, session.UserId))[0]?.marker;
    assert.equal(marker?.documentId, order.Id);
    assert.equal(marker?.revision, '1');

    await page.getByRole('button', { name: 'Dùng bản hiện tại trên hệ thống', exact: true }).click();
    const current = page.waitForResponse((response) => pathname(response.url()) === `${salesPath}/Retrieve` && response.ok());
    await page.locator('ion-modal').getByRole('button', { name: 'Xác nhận dùng bản hiện tại', exact: true }).click();
    assert.equal((await (await current).json()).Entity.Revision, '2');
    await expect(locked(page)).toHaveCount(0);
    await expect(quantity(page)).toHaveValue('9.123456');
    await expect(save(page)).toBeEnabled();
    assert.deepEqual(writes, [`${salesPath}/Update`]);
    note('IMW-RECOVERY-06 lost Update ACK reconciliation', { Id: order.Id, OriginalRevision: '1', RetrievedRevision: '2', UpdateAttempts: 1 });
  } finally {
    await page.unroute(update);
  }
}

async function reconcileLifecycle(env) {
  const { page, session, writes } = env;
  const order = await makeSavedDraft(env);
  const detail = `${orders}/${order.Id}`;
  await page.goto(detail);
  await page.getByRole('button', { name: 'Hủy đơn', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Xác nhận thao tác', exact: true })).toBeVisible();
  const action = page.locator('ion-modal').getByRole('button', { name: 'Thực hiện lệnh', exact: true });
  const committed = Promise.withResolvers();
  const cancel = `**${salesPath}/Cancel`;
  await page.route(cancel, async (route) => {
    try {
      const [pending] = await records(page, session.UserId);
      assert.equal(pending.marker?.kind, 'lifecycle');
      assert.equal(pending.marker?.action, 'Cancel');
      assert.equal(pending.marker?.documentId, order.Id);
      const actual = await route.fetch({ maxRetries: 0, maxRedirects: 0 });
      assert.equal(actual.status(), 200);
      committed.resolve(await actual.json());
      await route.abort('connectionreset');
    } catch (error) {
      committed.reject(error);
      await route.abort().catch(() => {});
    }
  });
  try {
    const [cancelled] = await Promise.all([
      deadline(committed.promise, 'No real Cancel commit to inject ACK loss.'), action.click(),
    ]);
    assert.deepEqual(cancelled, { Id: order.Id, Revision: '2', State: 4 });
    await expect(text(page, 'Chưa rõ kết quả lệnh')).toBeVisible();
    await reload(page);
    const detailContent = page.locator('main.imw-content').filter({
      has: page.getByRole('heading', { name: 'Chi tiết đơn', exact: true }), visible: true,
    });
    await expect(detailContent.getByText('Đã hủy', { exact: true })).toBeVisible();
    await expect(locked(page)).toBeVisible();
    const [stored] = await records(page, session.UserId);
    assert.equal(stored?.marker?.documentId, order.Id);
    assert.equal(stored?.marker?.revision, '1');
    assert.equal(stored?.marker?.kind, 'lifecycle');

    await page.getByRole('button', { name: 'Dùng bản hiện tại trên hệ thống', exact: true }).click();
    const read = page.waitForResponse((response) => pathname(response.url()) === `${salesPath}/Retrieve` && response.ok());
    await page.locator('ion-modal').getByRole('button', { name: 'Xác nhận dùng bản hiện tại', exact: true }).click();
    assert.equal((await (await read).json()).Entity.Revision, '2');
    await expect(locked(page)).toHaveCount(0);
    await expect(detailContent.getByText('Đã hủy', { exact: true })).toBeVisible();
    assert.deepEqual(writes, [`${salesPath}/Cancel`]);
    assert.ok(!(await records(page, session.UserId))[0].marker);
    note('IMW-RECOVERY-06 lifecycle marker after reload', { Id: order.Id, OriginalRevision: '1', RetrievedRevision: '2', State: 4, CancelAttempts: 1 });
  } finally {
    await page.unroute(cancel);
  }
}

async function cleanupFailure(env) {
  const { page, session, writes } = env;
  const order = await makeSavedDraft(env);
  await page.goto(`${orders}/${order.Id}`);
  await quantity(page).fill('8.123456');
  await persisted(page, session.UserId, '8.123456');
  await injectWriteFailure(page, 'cleanup');
  try {
    const sent = page.waitForResponse((response) => pathname(response.url()) === `${salesPath}/Update`);
    await save(page).click();
    const response = await sent;
    assert.equal(response.status(), 200);
    assert.deepEqual(await response.json(), { Id: order.Id, Revision: '2', State: 1 });
    await expect.poll(() => writeFailures(page)).toBeGreaterThan(0);
    await expect(text(page, 'Hệ thống đã lưu đơn. Chưa hoàn tất dọn bản nhập trên trình duyệt.')).toBeVisible();
    await expect(cleanRetry(page)).toBeVisible();
    await expect(save(page)).toBeDisabled();
  } finally {
    await restoreWrites(page);
  }
  await cleanRetry(page).click();
  await expect(cleanRetry(page)).toHaveCount(0);
  await expect(save(page)).toBeEnabled();
  await expect(quantity(page)).toHaveValue('8.123456');
  const server = await post(env, `${salesPath}/Retrieve`, { Id: order.Id });
  assert.equal(server.Entity.Revision, '2');
  assert.equal(server.Lines[0].Quantity, '8.123456');
  assert.deepEqual(writes, [`${salesPath}/Update`]);
  note('IMW-RECOVERY-04 acknowledged Update cleanup', { Id: order.Id, Revision: '2', RetryWasLocal: true, UpdateAttempts: 1 });
}

const cases = {
  'flag-off': defaultOff, owner: reloadAndOwner, revision: savedRevision, scope: savedWarehouse, expiry, 'two-tabs': twoTabs,
  'pending-failure': pendingWriteFailure, 'schema-failure': damagedRecord, 'lost-ack': lostAck,
  'update-reconcile': reconcileUpdate, 'lifecycle-reconcile': reconcileLifecycle, 'cleanup-failure': cleanupFailure,
};

async function main() {
  assert.ok(writer.password, 'Supply the isolated trial writer password.');
  const mode = process.argv[2] ?? 'all';
  assert.ok(mode === 'all' || cases[mode], `Choose all or one of: ${Object.keys(cases).join(', ')}`);
  if (mode === 'owner' || mode === 'all') assert.ok(other.password, 'Supply the second isolated account password.');
  if (mode === 'scope' || mode === 'all') assert.ok(adminPassword, 'Supply the isolated admin password to rotate the trial-only writer grant.');
  if (mode === 'lifecycle-reconcile' || mode === 'all') assert.ok(operator.password, 'Supply the isolated lifecycle operator password.');
  const origin = loopback(process.env.IMW01B_HTTP_ORIGIN ?? 'http://127.0.0.1:8081', false);
  const browser = await openChromium();
  try {
    console.log(`Chromium ${browser.version()} / IMW-03 ${mode} at ${origin}`);
    const checks = mode === 'all' ? Object.entries(cases).filter(([name]) => name !== 'flag-off').map(([, exercise]) => exercise) : [cases[mode]];
    for (const exercise of checks) await withWriter(browser, origin, exercise);
  } finally {
    await browser.close();
  }
}

main().catch((error) => reportFailure(error, [writer.password, other.password, adminPassword, operator.password]));
