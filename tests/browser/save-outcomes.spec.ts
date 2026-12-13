import { expect, test } from '@playwright/test';
import { chooseDemoScenario, openExistingDraft, openNewDraft, pickOption, quantity, resetFixtureAccount } from './sales-fixture';

test.beforeEach(async ({ request }) => {
  await resetFixtureAccount(request);
});

test('a two-line mock draft saves and reopens with exact decimal text', async ({ page }) => {
  await openNewDraft(page);
  await page.getByRole('button', { name: 'Thêm sản phẩm' }).click();
  await pickOption(page, 'Chọn sản phẩm', 'Sổ ghi chép mẫu');
  await quantity(page).fill('0,125');
  await page.getByRole('textbox', { name: 'Đơn giá dòng 2' }).fill('9999999999999.999999');
  await page.getByRole('button', { name: 'Lưu nháp' }).click();

  await expect(page).toHaveURL(/\/im\/sales\/orders\/[0-9]+$/);
  await expect(quantity(page)).toHaveValue('0.125');
  await expect(page.getByRole('textbox', { name: 'Đơn giá dòng 2' })).toHaveValue('9999999999999.999999');
  await expect(page.getByText('Chưa chốt', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Xóa dòng 1' }).click();
  await expect(quantity(page)).toBeHidden();
  await expect(quantity(page, 2)).toBeVisible();
  await page.getByRole('button', { name: 'Lưu nháp' }).click();
  await expect(page.getByText('Đã lưu đơn nháp.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Về danh sách' }).click();
  await expect(page).toHaveURL(/\/im\/sales\/orders$/);
  await page.goBack();
  await expect(quantity(page)).toBeHidden();
  await expect(quantity(page, 2)).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Đơn giá dòng 2' })).toHaveValue('9999999999999.999999');
});

test('invalid quantity keeps raw input and focuses the failing Ionic control', async ({ page }) => {
  await openExistingDraft(page);
  const input = quantity(page, 2);
  await input.fill('0,');
  await page.getByRole('button', { name: 'Lưu nháp' }).click();
  await expect(input).toHaveValue('0,');
  await expect(input).toBeFocused();
  await expect(page.getByText('Kiểm tra các trường được đánh dấu.')).toBeVisible();
});

test('known offline leaves the draft in place after reconnect', async ({ context, page }) => {
  await openNewDraft(page);
  await quantity(page).fill('5.123456');
  const save = page.getByRole('button', { name: 'Lưu nháp' });
  await context.setOffline(true);
  await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(false);
  await save.click();
  await expect(page.getByText('Chưa thể gửi yêu cầu lưu. Hãy kiểm tra kết nối, quyền và phiên.')).toBeVisible();
  await context.setOffline(false);
  await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(true);
  await expect(page).toHaveURL(/\/im\/sales\/orders\/new$/);
  await expect(quantity(page)).toHaveValue('5.123456');
  await expect(page.getByText('Đã lưu đơn nháp.')).toBeHidden();
});

test('lost Create acknowledgment keeps one mock commit and the editor locked across history', async ({ page }) => {
  await openNewDraft(page);
  await page.getByLabel('Ngày đơn', { exact: true }).fill('2026-07-16');
  await chooseDemoScenario(page, 'commit-then-drop-ack');

  const save = page.getByRole('button', { name: 'Lưu nháp' });
  await save.evaluate((button) => {
    (button as HTMLElement).click();
    (button as HTMLElement).click();
  });
  await expect(page.getByText('Chưa rõ kết quả lưu', { exact: true })).toBeVisible();
  await expect(save).toBeDisabled();
  await expect(page).toHaveURL(/\/im\/sales\/orders\/new$/);

  await page.goBack();
  await expect(page).toHaveURL(/\/im\/sales\/orders$/);
  await expect(page.getByRole('button', { name: /Khách mẫu Bình Minh.*2026-07-16/ })).toHaveCount(1);
  await page.goForward();
  await expect(page.getByText('Chưa rõ kết quả lưu', { exact: true })).toBeVisible();
  await expect(save).toBeDisabled();
});
