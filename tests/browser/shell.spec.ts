import { expect, test } from '@playwright/test';
import { quantity, resetFixtureAccount } from './sales-fixture';

test('direct demo navigation stays under /im and identifies synthetic data', async ({ page, request }) => {
  await resetFixtureAccount(request);
  await page.goto('/im/');
  await expect(page).toHaveURL(/\/im\/sales\/orders$/);
  await expect(page.getByText('Dữ liệu mô phỏng — không lưu vào MyWHMS')).toBeVisible();

  await page.goto('/im/sales/orders/9007199254740993?from=direct');
  await expect(quantity(page, 2)).toBeVisible();
  await expect(quantity(page, '9007199254740993')).toHaveValue('0.125000');
  await page.reload();
  await expect(page).toHaveURL(/\/im\/sales\/orders\/9007199254740993\?from=direct$/);
  await expect(quantity(page, 2)).toBeVisible();
  await page.goto('/im/sales/orders/new');
  await expect(page.getByRole('button', { name: 'Chọn khách hàng' })).toBeVisible();
});

test('live foundation is disconnected and issues no MyWHMS requests', async ({ page }) => {
  const backendRequests: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (/^\/(Services|Account)\//.test(path)) backendRequests.push(path);
  });

  await page.goto('http://127.0.0.1:5175/im/');
  await expect(page.getByText('Chưa kết nối backend')).toBeVisible();
  await expect(page.getByText('Dữ liệu mô phỏng — không lưu vào MyWHMS')).toHaveCount(0);
  expect(backendRequests).toEqual([]);
});
