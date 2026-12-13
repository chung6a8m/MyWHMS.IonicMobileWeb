import { expect, test } from '@playwright/test';

const origin = 'http://127.0.0.1:5175';
const accounts = {
  '101': { warehouse: 1, number: 'IMW-OLD-01', orderId: '9007199254740993', label: 'Phiên kiểm thử A', csrf: 'fixture-a' },
  '202': { warehouse: 2, number: 'IMW-NEW-02', orderId: '9007199254740994', label: 'Phiên kiểm thử B', csrf: 'fixture-b' },
} as const;
type AccountId = keyof typeof accounts;

test('live contract ignores an earlier account List response after bootstrap changes identity', async ({ page, context }) => {
  let accountId: AccountId = '101';
  const boundAccounts: (string | undefined)[] = [];
  const reads: { account?: string; csrf?: string; warehouse: number }[] = [];
  let sawOldRead = false;
  let oldReadSettled = false;
  let releaseOld!: () => void;
  const waitForNewAccount = new Promise<void>((resolve) => { releaseOld = resolve; });

  await context.addCookies([{ name: 'CSRF-TOKEN', value: accounts['101'].csrf, url: origin }]);
  await page.route('**/Services/Mobile/V1/Bootstrap', async (route) => {
    const account = accounts[accountId];
    const expected = route.request().headers()['x-mywhms-account'];
    boundAccounts.push(expected);
    if (expected && expected !== accountId) {
      await route.fulfill({
        status: 409,
        headers: { 'X-MyWHMS-Session-Error': 'AccountChanged' },
        json: { Error: { Code: 'AccountChanged' } },
      });
      return;
    }
    await route.fulfill({ json: {
      SchemaVersion: 1, ApiContractVersion: 'mobile-v1', UserId: accountId, Username: `fixture-${accountId}`,
      DisplayName: account.label, Permissions: ['Warehouse:View'],
      Capabilities: { CanReadSalesDrafts: true, CanCreateSalesDraft: false, CanUpdateSalesDraft: false },
      Warehouses: [{ Id: account.warehouse, Name: account.label }], IssuedUtc: null, ExpiresUtc: null,
    } });
  });

  await page.route('**/Services/Sales/SalesOrder/List', async (route) => {
    const request = route.request();
    const bound = request.headers()['x-mywhms-account'];
    const body = request.postDataJSON();
    reads.push({ account: bound, csrf: request.headers()['x-csrf-token'], warehouse: body.EqualityFilter.WarehouseId });
    const scope = bound === '101' ? accounts['101'] : accounts['202'];
    const response = { json: { Entities: [{
      Id: scope.orderId, Revision: '1', Number: scope.number, WarehouseId: scope.warehouse, WarehouseName: scope.label,
      OrderDate: '2026-12-14', State: 1, CustomerId: 1, CustomerName: `Khách tổng hợp ${scope.number}`,
    }], TotalCount: 1 } };

    if (bound === '101' && JSON.stringify(body.Criteria)?.includes('delay')) {
      sawOldRead = true;
      await waitForNewAccount;
      try {
        await route.fulfill(response);
      } catch {
        // The live gateway may already have cancelled the fetch on account invalidation.
      } finally {
        oldReadSettled = true;
      }
      return;
    }
    await route.fulfill(response);
  });

  try {
    await page.goto(`${origin}/im/sales/orders`);
    await expect(page.getByRole('button', { name: /IMW-OLD-01/ })).toBeVisible();
    await page.getByPlaceholder('Tìm đơn bán hàng').fill('delay');
    await expect.poll(() => sawOldRead).toBe(true);

    accountId = '202';
    await context.addCookies([{ name: 'CSRF-TOKEN', value: accounts['202'].csrf, url: origin }]);
    await page.evaluate(() => {
      const signal = new BroadcastChannel('MyWHMS.Session');
      signal.postMessage('changed');
      signal.close();
    });
    await expect(page.getByRole('button', { name: /IMW-NEW-02/ })).toBeVisible();
    expect(boundAccounts).toContain('101');
    expect(reads).toEqual(expect.arrayContaining([
      { account: '101', csrf: 'fixture-a', warehouse: 1 },
      { account: '202', csrf: 'fixture-b', warehouse: 2 },
    ]));

    releaseOld();
    await expect.poll(() => oldReadSettled).toBe(true);
    await expect(page.getByRole('button', { name: /IMW-OLD-01/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /IMW-NEW-02/ })).toBeVisible();
  } finally {
    releaseOld();
  }
});
