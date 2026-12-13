import { expect, test } from '@playwright/test';
import {
  chooseDemoScenario, fixtureContextRoute, openNewDraft, originalOrderCode, quantity, resetFixtureAccount,
} from './sales-fixture';

test.beforeEach(async ({ request }) => {
  await resetFixtureAccount(request);
});

test('Ionic lookup supports focus return, Back, and Escape at mobile widths', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  await openNewDraft(page);
  const addProduct = page.getByRole('button', { name: 'Thêm sản phẩm' });
  const lookup = page.getByRole('dialog', { name: 'Chọn sản phẩm' });
  const lookupControls = page.locator('ion-modal');
  const lookupSearch = lookupControls.getByPlaceholder('Tìm kiếm');

  await addProduct.click();
  await expect(lookupSearch).toBeFocused();
  await lookupSearch.fill('so ghi');
  await expect(lookupControls.getByRole('button', { name: /Sổ ghi chép mẫu/ })).toBeVisible();
  await expect(lookupControls.getByRole('button', { name: /Bút bi xanh mẫu/ })).toBeHidden();
  await lookupControls.getByRole('button', { name: 'Đóng' }).click();
  await expect(addProduct).toBeFocused();

  for (const raw of ['-', '0,', '0.1234567', '']) {
    await quantity(page).fill(raw);
    await addProduct.click();
    await expect(lookup).toBeVisible();
    await expect(lookupSearch).toBeFocused();
    await lookupControls.getByRole('button', { name: 'Đóng' }).click();
    await expect(lookup).toBeHidden();
    await expect(addProduct).toBeFocused();
    await expect(quantity(page)).toHaveValue(raw);
  }

  await addProduct.click();
  await expect(lookup).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(lookup).toBeHidden();
  await expect(addProduct).toBeFocused();

  await addProduct.click();
  await expect(lookup).toBeVisible();
  await page.goBack();
  await expect(lookup).toBeHidden();
  await expect(page).toHaveURL(/\/im\/sales\/orders\/new$/);
  await expect(addProduct).toBeFocused();

  const widths = await page.evaluate(async () => {
    const activeContent = document.querySelector<HTMLIonContentElement>('.ion-page:not(.ion-page-hidden) ion-content');
    const scroll = await activeContent?.getScrollElement();
    return {
      page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      content: scroll ? scroll.scrollWidth - scroll.clientWidth : undefined,
    };
  });
  expect(widths).toEqual({ page: 0, content: 0 });
  const box = await addProduct.boundingBox();
  expect(box?.height).toBeGreaterThanOrEqual(44);
  expect(box?.width).toBeGreaterThanOrEqual(44);
  expect(pageErrors).toEqual([]);
});

test('browser history preserves invalid raw quantities while app-controlled exit prompts', async ({ page }) => {
  await page.goto('/im/sales/orders');
  await page.getByRole('button', { name: new RegExp(originalOrderCode) }).click();
  await expect(page).toHaveURL(/\/im\/sales\/orders\/9007199254740993$/);
  await quantity(page, 2).fill('0,');

  await page.goBack();
  await expect(page).toHaveURL(/\/im\/sales\/orders$/);
  await page.goForward();
  await expect(quantity(page, 2)).toHaveValue('0,');

  await page.getByRole('button', { name: 'Về danh sách' }).click();
  await page.getByRole('button', { name: 'Ở lại' }).click();
  await expect(quantity(page, 2)).toHaveValue('0,');

  await page.getByRole('button', { name: 'Về danh sách' }).click();
  await page.getByRole('button', { name: 'Giữ bản nhập và rời đi' }).click();
  await expect(page).toHaveURL(/\/im\/sales\/orders$/);
  await page.goBack();
  await expect(quantity(page, 2)).toHaveValue('0,');
});

test('a slower old lookup does not replace results for the current keyword', async ({ page }) => {
  await page.clock.install();
  await openNewDraft(page);
  await chooseDemoScenario(page, 'slow');
  await expect(quantity(page)).toHaveValue('1');

  const initialLookup = page.waitForResponse((response) => response.ok()
    && new URL(response.url()).pathname === fixtureContextRoute);
  await page.getByRole('button', { name: 'Thêm sản phẩm' }).click();
  await initialLookup;
  const controls = page.locator('ion-modal');
  const oldMatch = controls.getByRole('button', { name: /Bút bi xanh mẫu/ });
  const currentMatch = controls.getByRole('button', { name: /Sổ ghi chép mẫu/ });
  await expect(oldMatch).toBeHidden();
  await controls.getByPlaceholder('Tìm kiếm').fill('so ghi');
  await expect(currentMatch).toBeVisible();
  await expect(oldMatch).toBeHidden();

  // Empty-keyword response has a 750 ms delay in the slow fixture.
  await page.clock.runFor(800);
  await expect(currentMatch).toBeVisible();
  await expect(oldMatch).toBeHidden();
});
