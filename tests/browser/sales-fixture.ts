import { expect, type APIRequestContext, type Locator, type Page } from '@playwright/test';

export const fixtureContextRoute = '/__imw_fixture__/context';
export const fixtureAwayRoute = '/__imw_fixture__/away';
export const originalOrderCode = 'DH-MAU-993';

export async function resetFixtureAccount(request: APIRequestContext) {
  const response = await request.post(fixtureContextRoute, { data: { accountId: '101' } });
  expect(response.ok()).toBe(true);
}

export async function chooseDemoScenario(page: Page, scenario: string) {
  const summary = page.getByText('Điều khiển mô phỏng', { exact: true });
  await summary.click();
  await page.getByRole('combobox', { name: 'Tình huống', exact: true }).selectOption(scenario);
  await summary.click();
}

export function quantity(page: Page, lineId: number | string = 1): Locator {
  return page.getByRole('textbox', { name: `Số lượng dòng ${lineId}`, exact: true });
}

export async function openExistingDraft(page: Page) {
  await page.goto('/im/sales/orders/9007199254740993');
  await expect(quantity(page, 2)).toBeVisible();
}

export async function pickOption(page: Page, dialogName: string, option: string) {
  const dialog = page.getByRole('dialog', { name: dialogName });
  await expect(dialog).toBeVisible();
  // Ionic's accessible wrapper is in shadow DOM while the controls are slotted light DOM.
  await page.locator('ion-modal').getByRole('button', { name: new RegExp(option) }).click();
  await expect(dialog).toBeHidden();
}

export async function openNewDraft(page: Page) {
  await page.goto('/im/sales/orders');
  await page.getByRole('button', { name: 'Tạo đơn nháp' }).click();
  await expect(page).toHaveURL(/\/im\/sales\/orders\/new$/);
  await page.getByRole('button', { name: 'Chọn khách hàng' }).click();
  await pickOption(page, 'Chọn khách hàng', 'Khách mẫu Bình Minh');
  await page.getByRole('button', { name: 'Thêm sản phẩm' }).click();
  await pickOption(page, 'Chọn sản phẩm', 'Bút bi xanh mẫu');
}
