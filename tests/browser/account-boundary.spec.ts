import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { fixtureContextRoute, openNewDraft, originalOrderCode, quantity, resetFixtureAccount } from './sales-fixture';

test.beforeEach(async ({ request }) => {
  await resetFixtureAccount(request);
});

async function switchToReader(page: Page, request: APIRequestContext) {
  const change = await request.post(fixtureContextRoute, { data: { accountId: '202' } });
  expect(change.ok()).toBe(true);
  const mismatch = page.waitForResponse((response) =>
    response.status() === 409 && new URL(response.url()).pathname === fixtureContextRoute);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await mismatch;
}

test('a changed account removes cached draft and open lookup from the visible UI', async ({ page, request }) => {
  await openNewDraft(page);
  await quantity(page).fill('12345,');
  await page.getByRole('button', { name: 'Thêm sản phẩm' }).click();
  const lookup = page.getByRole('dialog', { name: 'Chọn sản phẩm' });
  await expect(lookup).toBeVisible();

  await switchToReader(page, request);
  await expect(lookup).toBeHidden();
  await expect(quantity(page)).toBeHidden();
  await expect(page.getByRole('button', { name: 'Lưu nháp' })).toBeHidden();
  await page.goBack();
  await expect(page).toHaveURL(/\/im\/sales\/orders\/new$/);
  await expect(page.getByText('Tài khoản hiện không có quyền thực hiện thao tác này.')).toBeVisible();
  await expect(lookup).toBeHidden();
  await expect(quantity(page)).toBeHidden();
  await expect(page.getByRole('button', { name: 'Lưu nháp' })).toBeHidden();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Đơn bán hàng' })).toBeVisible();
  await expect(page.getByText(originalOrderCode, { exact: true })).toBeHidden();
  await expect(page.getByText('Tài khoản mẫu B', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Tạo đơn nháp' })).toBeHidden();
});

test('a changed account retires the controller-created warehouse popover', async ({ page, request }) => {
  await page.goto('/im/sales/orders');
  await expect(page.getByText('Tài khoản mẫu A', { exact: true })).toBeVisible();
  await page.locator('ion-select').click();
  const warehouses = page.locator('ion-popover');
  await expect(warehouses).toBeVisible();
  await expect(warehouses.getByText('Kho mẫu Hà Nội', { exact: true })).toBeVisible();

  await switchToReader(page, request);
  await expect(page.getByText('Tài khoản mẫu B', { exact: true })).toBeVisible();
  await expect(warehouses).toHaveCount(0);
  await expect(page.getByText('Kho mẫu Hà Nội', { exact: true })).toBeHidden();
  await page.locator('ion-select').click();
  await expect(warehouses.getByText('Kho mẫu Đà Nẵng', { exact: true })).toBeVisible();
});
