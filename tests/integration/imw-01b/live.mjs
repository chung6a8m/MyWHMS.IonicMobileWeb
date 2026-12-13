import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { connect as tlsConnect } from 'node:tls';
import { chromium, expect } from '@playwright/test';

const bootstrapPath = '/Services/Mobile/V1/Bootstrap';
const salesPath = '/Services/Sales/SalesOrder';
const html = { Accept: 'text/html' };
const javascript = /(?:java|ecma)script/i;

function fixture(role, defaultUser, defaultWarehouse) {
  const key = `IMW01B_${role}_`;
  const username = process.env[`${key}USER`] ?? defaultUser;
  const password = process.env[`${key}PASSWORD`];
  const orderId = process.env[`${key}ORDER_ID`];
  const warehouse = Number(process.env[`${key}WAREHOUSE`] ?? defaultWarehouse);
  assert.ok(password, `Provide ${key}PASSWORD for the synthetic trial account.`);
  assert.ok(orderId && /^[1-9]\d{0,18}$/.test(orderId), `Provide ${key}ORDER_ID as a positive decimal ID.`);
  assert.ok(Number.isInteger(warehouse) && warehouse > 0, `Provide ${key}WAREHOUSE as a positive integer.`);
  return { username, password, orderId, warehouse };
}

function loopback(origin, secure) {
  const url = new URL(origin);
  assert.equal(url.hostname, '127.0.0.1', 'Use the isolated loopback test server.');
  assert.equal(url.protocol, secure ? 'https:' : 'http:');
  assert.equal(url.href, `${url.origin}/`);
  return url.origin;
}

function localRequest(origin, path, { method = 'GET', headers = {}, ca } = {}) {
  const target = new URL(path, origin);
  assert.equal(target.origin, origin);
  const transport = target.protocol === 'https:' ? httpsRequest : httpRequest;
  return new Promise((resolve, reject) => {
    const request = transport(target, { method, headers, ca, rejectUnauthorized: true }, (response) => {
      response.setEncoding('utf8');
      let body = '';
      response.on('data', (chunk) => { body += chunk; });
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body }));
      response.on('error', reject);
    });
    request.setTimeout(15_000, () => request.destroy(new Error(`Loopback response timed out for ${path}`)));
    request.on('error', reject);
    request.end();
  });
}

function verifiedTlsLeaf(origin, ca) {
  const target = new URL(origin);
  return new Promise((resolve, reject) => {
    // A dedicated handshake avoids losing peer certificate metadata on resumed HTTP sockets.
    const socket = tlsConnect({ host: target.hostname, port: Number(target.port || 443), ca, rejectUnauthorized: true }, () => {
      const certificate = socket.getPeerX509Certificate();
      if (socket.authorized && certificate) resolve(certificate);
      else reject(new Error('Verified TLS connection did not provide a peer certificate.'));
      socket.end();
    });
    socket.setTimeout(10_000, () => socket.destroy(new Error('Local TLS handshake timed out.')));
    socket.once('error', reject);
  });
}

const shell = /<div id="root"><\/div>/;

async function checkRoutes(origin, ca) {
  const get = (path, headers = html) => localRequest(origin, path, { headers, ca });
  const slash = await get('/im?lang=vi&from=a%2Fb');
  assert.equal(slash.status, 308);
  assert.equal(slash.headers.location, '/im/?lang=vi&from=a%2Fb');
  const head = await localRequest(origin, '/im', { method: 'HEAD', headers: html, ca });
  assert.equal(head.status, 308);
  assert.equal(head.headers.location, '/im/');
  const shellDocument = await get('/im/sales/orders/example');
  assert.equal(shellDocument.status, 200);
  assert.match(shellDocument.headers['content-type'] ?? '', /^text\/html/);
  assert.match(shellDocument.body, shell);
  assert.match(shellDocument.body, /\/im\/@vite\/client/);
  const wrongMethod = await localRequest(origin, '/im/sales/orders/example', { method: 'POST', headers: html, ca });
  assert.equal(wrongMethod.status, 404);
  assert.doesNotMatch(wrongMethod.body, shell);

  for (const path of [
    '/im/assets/missing.js', '/im/assets/missing.css', '/im/assets/missing.svg', '/im/assets/missing.woff2',
    '/im/assets/missing', '/im/API/Missing', '/im/Services/Mobile/V1/Bootstrap',
  ]) {
    const missing = await get(path);
    assert.equal(missing.status, 404, path);
    assert.doesNotMatch(missing.headers['content-type'] ?? '', /^text\/html/, path);
    assert.doesNotMatch(missing.body, shell, path);
  }

  for (const [path, content, accept] of [
    ['/im/@vite/client', javascript, '*/*'],
    ['/im/src/main.tsx', javascript, '*/*'],
    ['/im/src/app/session.css?direct', /^text\/css/, 'text/css'],
    ['/im/node_modules/ionicons/dist/svg/add.svg', /^image\/svg\+xml/, 'image/svg+xml'],
    ['/esm/Modules/Membership/Account/Login/LoginPage.js', javascript, '*/*'],
  ]) {
    const asset = await get(path, { Accept: accept });
    assert.equal(asset.status, 200, path);
    assert.match(asset.headers['content-type'] ?? '', content, path);
    assert.doesNotMatch(asset.body, shell, path);
  }
  const unknownApi = await get('/Services/Mobile/V2/Bootstrap');
  assert.equal(unknownApi.status, 404);
  assert.doesNotMatch(unknownApi.body, shell);
  const mvc = await get('/');
  assert.equal(mvc.status, 302);
  assert.match(mvc.headers.location ?? '', /\/Account\/Login/i);
  const oldBase = await get('/m/');
  assert.doesNotMatch(oldBase.body, shell);

  const anonymous = await get(bootstrapPath, { Accept: 'application/json' });
  assert.equal(anonymous.status, 401);
  assert.match(anonymous.headers['content-type'] ?? '', /^application\/json/);
  assert.equal(JSON.parse(anonymous.body).Error.Code, 'NotLoggedIn');
  console.log(`PASS IMW-ROUTE-01 ${origin}: redirect/query, document-only fallback, assets, MVC, anonymous JSON 401`);
}

const pathname = (url) => new URL(url).pathname;

async function login(page, account) {
  await page.locator('input[name="Username"]').fill(account.username);
  await page.locator('input[name="Password"]').fill(account.password);
  await page.locator('#LoginPanel button[type="submit"]').click();
}

async function credentials(context, origin, secure) {
  const cookies = await context.cookies(origin);
  const auth = cookies.find(({ name }) => name === '.AspNetAuth');
  const csrf = cookies.find(({ name }) => name === 'CSRF-TOKEN');
  assert.ok(auth && csrf && csrf.value, 'Login and bootstrap must issue both cookies.');
  assert.equal(auth.httpOnly, true);
  assert.equal(csrf.httpOnly, false);
  for (const cookie of [auth, csrf]) {
    assert.equal(cookie.path, '/');
    assert.equal(cookie.domain, '127.0.0.1');
    assert.equal(cookie.sameSite, 'Lax');
    assert.equal(cookie.secure, secure);
  }
  return csrf.value;
}

function browserRequest(page, path, headers = {}, data) {
  return page.evaluate(async ({ path, headers, data }) => {
    const response = await fetch(path, {
      method: data === undefined ? 'GET' : 'POST',
      headers: { ...headers, ...(data === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: data === undefined ? undefined : JSON.stringify(data),
      credentials: 'same-origin',
      cache: 'no-store',
    });
    return { status: response.status, value: await response.json() };
  }, { path, headers, data });
}

async function writerReads(page, context, origin, account, secure) {
  const deepLink = `${salesPathToClient(account.orderId)}?lang=vi&return=keep%2Fslash`;
  const hmrUrl = origin.replace(/^http/, 'ws');
  await page.goto(deepLink);
  await page.waitForURL((url) => url.pathname.replace(/\/$/, '').toLowerCase() === '/account/login');
  assert.equal(new URL(page.url()).searchParams.get('returnUrl'), deepLink);

  const websocket = page.waitForEvent('websocket', {
    predicate: (socket) => socket.url().startsWith(`${hmrUrl}/im/`),
  }).then(async (socket) => {
    await socket.waitForEvent('framereceived', {
      predicate: ({ payload }) => payload.toString().includes('"type":"connected"'),
      timeout: 10_000,
    });
    return socket;
  });
  const bootstrap = page.waitForResponse((response) => pathname(response.url()) === bootstrapPath && response.ok());
  const retrieve = page.waitForResponse((response) => pathname(response.url()) === `${salesPath}/Retrieve` && response.ok());
  const [socket, sessionResponse, orderResponse] = await Promise.all([
    websocket, bootstrap, retrieve,
    (async () => {
      await login(page, account);
      await page.waitForURL(origin + deepLink);
    })(),
  ]);
  assert.equal(new URL(socket.url()).origin, hmrUrl);
  const session = await sessionResponse.json();
  assert.match((await sessionResponse.allHeaders())['cache-control'] ?? '', /no-store/i);
  assert.equal(session.ApiContractVersion, 'mobile-v1');
  assert.equal(session.SchemaVersion, 1);
  assert.deepEqual(session.Warehouses.map(({ Id }) => Id), [account.warehouse]);
  assert.equal(session.Capabilities.CanUpdateSalesDraft, true);
  const wire = await orderResponse.json();
  assert.equal(wire.Entity.Id, account.orderId);
  assert.match(wire.Entity.Revision, /^\d+$/);
  assert.ok(wire.Lines.length);
  for (const line of wire.Lines) {
    assert.match(line.LineId, /^\d+$/);
    assert.match(line.Quantity, /^\d+\.\d{6}$/);
    assert.match(line.UnitPrice, /^\d+\.\d{6}$/);
    await expect(page.getByText(`${line.Quantity} ${line.UnitName} × ${line.UnitPrice}`, { exact: true })).toBeVisible();
  }
  await expect(page.getByRole('heading', { name: 'Chi tiết đơn' })).toBeVisible();
  await expect(page.getByText('Chỉ xem', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Lưu nháp' })).toHaveCount(0);

  const csrf = await credentials(context, origin, secure);
  const headers = await orderResponse.request().allHeaders();
  assert.equal(new URL(orderResponse.url()).origin, origin);
  assert.equal(headers['x-mywhms-account'], session.UserId);
  assert.ok(headers['x-csrf-token'] === csrf, 'A protected read POST must include the current antiforgery token.');
  const badToken = await browserRequest(page, `${salesPath}/Retrieve`, {
    'X-MyWHMS-Account': session.UserId, 'X-CSRF-TOKEN': 'invalid',
  }, { Id: account.orderId });
  assert.equal(badToken.status, 400);
  assert.equal(badToken.value.Error.Code, 'AntiforgeryRejected');
  const mismatch = await browserRequest(page, bootstrapPath, { 'X-MyWHMS-Account': '0' });
  assert.equal(mismatch.status, 409);
  assert.equal(mismatch.value.Error.Code, 'AccountChanged');
  console.log(`PASS IMW-G03/G04 ${origin}: MVC deep return, HMR origin, bound read, exact DTO/decimals, 400/409`);
  return wire.Entity.Number;
}

function salesPathToClient(id) {
  return `/im/sales/orders/${id}`;
}

async function accountChange(page, context, origin, writer, reader, writerNumber, adminPassword) {
  await page.getByRole('button', { name: 'Về danh sách' }).click();
  await expect(page.getByRole('heading', { name: 'Đơn bán hàng' })).toBeVisible();
  const writerCard = page.getByRole('button').filter({ hasText: writerNumber });
  await expect(writerCard).toBeVisible();
  await expect(page.getByRole('button', { name: 'Tạo đơn nháp' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Danh mục khách hàng' }).click();
  const customers = page.getByRole('dialog', { name: 'Danh mục khách hàng' });
  await expect(customers).toBeVisible();
  await expect(page.locator('ion-modal ul li').first()).toBeVisible();
  await page.locator('ion-modal').getByRole('button', { name: 'Đóng' }).click();
  await expect(customers).toBeHidden();

  await page.getByRole('button', { name: 'Danh mục sản phẩm' }).click();
  const products = page.getByRole('dialog', { name: 'Danh mục sản phẩm' });
  await expect(products).toBeVisible();
  await expect(page.locator('ion-modal ul li').first()).toBeVisible();

  const other = await context.newPage();
  await other.goto(`/Account/Login?returnUrl=${encodeURIComponent(salesPathToClient(reader.orderId))}`);
  await login(other, reader);
  await expect(other.getByRole('heading', { name: 'Chi tiết đơn' })).toBeVisible();
  await expect(other.getByText('Chỉ xem', { exact: true })).toBeVisible();
  await page.bringToFront();
  const readerSession = await browserRequest(other, bootstrapPath);
  assert.equal(readerSession.status, 200);
  assert.deepEqual(readerSession.value.Warehouses.map(({ Id }) => Id), [reader.warehouse]);
  assert.equal(readerSession.value.Capabilities.CanReadSalesDrafts, true);
  assert.equal(readerSession.value.Capabilities.CanCreateSalesDraft, false);
  assert.equal(readerSession.value.Capabilities.CanUpdateSalesDraft, false);

  await expect(products).toHaveCount(0);
  await expect(page.getByText(readerSession.value.DisplayName, { exact: true })).toBeVisible();
  await expect(writerCard).toHaveCount(0);
  await page.goBack();
  await expect(writerCard).toHaveCount(0);
  const csrf = (await context.cookies(other.url())).find(({ name }) => name === 'CSRF-TOKEN');
  assert.ok(csrf?.value);
  const headers = { 'X-MyWHMS-Account': readerSession.value.UserId, 'X-CSRF-TOKEN': csrf.value };
  const denied = await browserRequest(other, `${salesPath}/Retrieve`, headers, { Id: writer.orderId });
  assert.ok(denied.status >= 400 && denied.status < 500);
  assert.equal(denied.value.Error.Code, 'DocumentUnavailable');
  const invalidUpdate = await browserRequest(other, `${salesPath}/Update`, headers, { Id: reader.orderId, Revision: '0' });
  assert.ok(invalidUpdate.status >= 400 && invalidUpdate.status < 500);
  assert.equal(invalidUpdate.value.Error.Code, 'AccessDenied');
  console.log('PASS IMW-AUTH-02 / IMW-SCOPE-01/02: MVC switch, hidden overlay/cache, separate warehouse, server denies writes');

  if (adminPassword) {
    await warehouseRevocation(other, context, origin, reader, readerSession.value.UserId, adminPassword);
  }
  await foreground(other);
  await context.clearCookies({ name: '.AspNetAuth' });
  const lostSession = other.waitForResponse((response) => pathname(response.url()) === bootstrapPath && response.status() === 401);
  await other.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  const anonymous = await lostSession;
  assert.equal(anonymous.headers()['x-mywhms-session-error'], 'NotLoggedIn');
  await expect(other.getByRole('button', { name: 'Đăng nhập lại' }).or(other.getByRole('link', { name: 'Đăng nhập lại' }))).toBeVisible();
  await expect(other.getByText('Chỉ xem', { exact: true })).toHaveCount(0);
  console.log('PASS IMW-G03: deleting the isolated browser auth cookie causes actual 401 and masks the reader view');
  await other.close();
}

async function foreground(page) {
  await page.bringToFront();
  await expect.poll(() => page.evaluate(() => document.visibilityState)).toBe('visible');
}

async function revalidateAs(page, accountId) {
  const check = page.waitForResponse((response) => pathname(response.url()) === bootstrapPath && response.ok()
    && response.request().headers()['x-mywhms-account'] === accountId);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  return (await check).json();
}

async function warehouseRevocation(readerPage, context, origin, reader, readerId, adminPassword) {
  const browser = context.browser();
  assert.ok(browser);
  const admin = await browser.newContext({ baseURL: origin });
  const page = await admin.newPage();
  const grantPath = '/Services/WarehouseSecurity/UserWarehouseGrant';
  try {
    await page.goto('/Account/Login');
    const loginToken = (await admin.cookies(origin)).find(({ name }) => name === 'CSRF-TOKEN');
    assert.ok(loginToken?.value, 'The admin fixture login page must issue antiforgery cookie.');
    const signedIn = await browserRequest(page, '/Account/Login', { 'X-CSRF-TOKEN': loginToken.value }, {
      Username: process.env.IMW01B_ADMIN_USER ?? 'admin', Password: adminPassword,
    });
    assert.equal(signedIn.status, 200);
    assert.ok(!signedIn.value.Error, 'The synthetic admin login must succeed.');
    const adminSession = await browserRequest(page, bootstrapPath);
    assert.equal(adminSession.status, 200);
    assert.notEqual(adminSession.value.UserId, readerId);
    const post = async (action, data) => {
      const token = (await admin.cookies(origin)).find(({ name }) => name === 'CSRF-TOKEN');
      assert.ok(token?.value);
      const response = await browserRequest(page, `${grantPath}/${action}`, {
        'X-MyWHMS-Account': adminSession.value.UserId, 'X-CSRF-TOKEN': token.value,
      }, data);
      assert.equal(response.status, 200, `Synthetic warehouse grant ${action} must succeed.`);
      assert.ok(!response.value.Error, `Synthetic warehouse grant ${action} must not return a service error.`);
      return response.value;
    };
    const grants = async () => (await post('List', { EqualityFilter: { UserId: Number(readerId) } })).Entities;
    const isFixture = (row) => String(row.UserId) === readerId && row.WarehouseId === reader.warehouse && !row.AllWarehouses;
    const original = (await grants()).filter(isFixture);
    assert.equal(original.length, 1, 'The reader must have a unique isolated trial grant.');
    await foreground(readerPage);
    await expect(readerPage.getByText('Chỉ xem', { exact: true })).toBeVisible();
    try {
      await post('Delete', { EntityId: original[0].Id });
      const revoked = await revalidateAs(readerPage, readerId);
      assert.equal(revoked.UserId, readerId);
      assert.deepEqual(revoked.Warehouses, []);
      await expect(readerPage.getByText('Chỉ xem', { exact: true })).toHaveCount(0);
      const csrf = (await context.cookies(origin)).find(({ name }) => name === 'CSRF-TOKEN');
      assert.ok(csrf?.value);
      const denied = await browserRequest(readerPage, `${salesPath}/Retrieve`, {
        'X-MyWHMS-Account': readerId, 'X-CSRF-TOKEN': csrf.value,
      }, { Id: reader.orderId });
      assert.ok(denied.status >= 400 && denied.status < 500);
      assert.equal(denied.value.Error.Code, 'DocumentUnavailable');
    } finally {
      if (!(await grants()).some(isFixture)) {
        await post('Create', { Entity: { UserId: Number(readerId), WarehouseId: reader.warehouse, AllWarehouses: false } });
      }
    }
    const restored = await revalidateAs(readerPage, readerId);
    assert.deepEqual(restored.Warehouses.map(({ Id }) => Id), [reader.warehouse]);
    await expect(readerPage.getByText('Chỉ xem', { exact: true })).toBeVisible();
    console.log('PASS IMW-SCOPE-01: same-account grant removal masks an open detail, server denies Retrieve, grant restored');
  } finally {
    await admin.close();
  }
}

async function browserSmoke(origin, certificate, writer, reader, full) {
  const secure = origin.startsWith('https:');
  assert.ok(!secure || certificate, 'The TLS host must first pass certificate validation against the trial CA.');
  const spki = certificate?.publicKey.export({ type: 'spki', format: 'der' });
  const pin = spki && createHash('sha256').update(spki).digest('base64');
  const browser = await chromium.launch({ channel: 'chromium', args: pin ? [`--ignore-certificate-errors-spki-list=${pin}`] : [] });
  try {
    console.log(`Chromium ${browser.version()} at ${origin}`);
    const context = await browser.newContext({ baseURL: origin, viewport: { width: 390, height: 844 }, hasTouch: true });
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    const clientWrites = [];
    page.on('request', (request) => {
      const path = pathname(request.url());
      if (request.method() === 'POST' && /\/SalesOrder\/(Create|Update|Confirm|Cancel|Close)$/i.test(path)) {
        clientWrites.push(path);
      }
    });
    const number = await writerReads(page, context, origin, writer, secure);
    if (full) await accountChange(page, context, origin, writer, reader, number, process.env.IMW01B_ADMIN_PASSWORD);
    assert.deepEqual(clientWrites, [], 'The live IMW-01B UI must never send a sales mutation.');
    if (secure) console.log('PASS IMW-TLS-01: Node verified the local CA and hostname; Chromium pinned the leaf; HTTPS cookies Secure.');
  } finally {
    await browser.close();
  }
}

async function main() {
  const writer = fixture('WRITER', 'demo-kho-tong', 1);
  const reader = fixture('READER', 'imw-reader', 2);
  assert.notEqual(writer.warehouse, reader.warehouse);
  const origin = loopback(process.env.IMW01B_HTTP_ORIGIN ?? 'http://127.0.0.1:8081', false);
  await checkRoutes(origin);
  await browserSmoke(origin, undefined, writer, reader, true);

  if (process.env.IMW01B_TLS_ROOT) {
    const httpsOrigin = loopback(process.env.IMW01B_HTTPS_ORIGIN ?? 'https://127.0.0.1:8444', true);
    const ca = readFileSync(process.env.IMW01B_TLS_ROOT);
    const certificate = await verifiedTlsLeaf(httpsOrigin, ca);
    await checkRoutes(httpsOrigin, ca);
    await browserSmoke(httpsOrigin, certificate, writer, reader, false);
  }
  if (process.env.IMW01B_UNAVAILABLE_ORIGIN) {
    const unavailable = loopback(process.env.IMW01B_UNAVAILABLE_ORIGIN, false);
    assert.notEqual(unavailable, origin);
    const document = await localRequest(unavailable, '/im/', { headers: html });
    assert.equal(document.status, 200);
    assert.match(document.body, shell);
    const api = await localRequest(unavailable, bootstrapPath, { headers: html });
    assert.equal(api.status, 502);
    assert.doesNotMatch(api.body, shell);
    console.log(`PASS IMW-ROUTE-01 ${unavailable}: backend 502 stays separate from SPA`);
  }
}

main().catch((error) => {
  let message = error instanceof Error ? error.stack ?? error.message : String(error);
  for (const secret of [process.env.IMW01B_WRITER_PASSWORD, process.env.IMW01B_READER_PASSWORD, process.env.IMW01B_ADMIN_PASSWORD]) {
    if (secret) message = message.replaceAll(secret, '[redacted]');
  }
  console.error(message);
  process.exitCode = 1;
});
