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

test('live failure keeps the session blocked without loading demo data', async ({ page }) => {
  const bootstrap = page.waitForRequest('**/Services/Mobile/V1/Bootstrap');
  await page.route('**/Services/Mobile/V1/Bootstrap', (route) => route.fulfill({ status: 502, body: 'Bad gateway' }));

  await page.goto('http://127.0.0.1:5175/im/');
  expect((await bootstrap).method()).toBe('GET');
  await expect(page.getByText('Không thể xác minh phiên.')).toBeVisible();
  await expect(page.getByText('Dữ liệu mô phỏng — không lưu vào MyWHMS')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Đơn bán hàng' })).toHaveCount(0);
});
