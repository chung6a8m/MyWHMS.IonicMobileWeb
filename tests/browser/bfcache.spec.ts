import { expect, test } from '@playwright/test';
import { fixtureAwayRoute, fixtureContextRoute, openNewDraft, quantity, resetFixtureAccount } from './sales-fixture';

type NavigationProbe = {
  pagehidePersisted: boolean;
  maskBeforeSuspend: boolean;
  inputVisibleBeforeSuspend: boolean;
  pageshowPersisted: boolean;
  maskOnReturn: boolean;
  sampledFrames: number;
  exposedOldInput: boolean;
};

declare global {
  interface Window {
    imwNavigationProbe?: NavigationProbe;
  }
}

for (const accountId of ['101', '202']) {
  test(`real bfcache masks the old document when returning as ${accountId}`, async ({ context, page, request }) => {
    await resetFixtureAccount(request);
    const cdp = await context.newCDPSession(page);
    const bfcacheReasons: string[] = [];
    await cdp.send('Page.enable');
    cdp.on('Page.backForwardCacheNotUsed', (event) => {
      bfcacheReasons.push(...event.notRestoredExplanations.map(({ reason }) => reason));
    });
    await openNewDraft(page);
    await quantity(page).fill('12345,');
    await page.getByRole('button', { name: 'Thêm sản phẩm' }).click();
    await expect(page.getByRole('dialog', { name: 'Chọn sản phẩm' })).toBeVisible();
    await expect(page.locator('ion-modal').getByRole('button', { name: /Sổ ghi chép mẫu/ })).toBeVisible();

    await page.evaluate(({ changed, raw }) => {
      const probe: NavigationProbe = {
        pagehidePersisted: false,
        maskBeforeSuspend: false,
        inputVisibleBeforeSuspend: true,
        pageshowPersisted: false,
        maskOnReturn: false,
        sampledFrames: 0,
        exposedOldInput: false,
      };
      window.imwNavigationProbe = probe;
      const masked = () => document.documentElement.hasAttribute('data-imw-masked');
      const oldInputVisible = () => [...document.querySelectorAll('ion-input')].some((host) => {
        const input = host.querySelector('input') ?? host.shadowRoot?.querySelector('input');
        return input?.value === raw && input.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true });
      });
      window.addEventListener('pagehide', (event) => {
        probe.pagehidePersisted = event.persisted;
        probe.maskBeforeSuspend = masked();
        probe.inputVisibleBeforeSuspend = oldInputVisible();
      }, { once: true });

      window.addEventListener('pageshow', (event) => {
        probe.pageshowPersisted = event.persisted;
        probe.maskOnReturn = masked();
        const sample = () => {
          probe.sampledFrames++;
          if (oldInputVisible() && (changed || masked())) probe.exposedOldInput = true;
          if (probe.sampledFrames < 30) requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      }, { once: true });
    }, { changed: accountId === '202', raw: '12345,' });

    page.once('dialog', (dialog) => void dialog.accept());
    await page.goto(fixtureAwayRoute);
    await expect(page.getByRole('heading', { name: 'Trang thử ngoài ứng dụng' })).toBeVisible();
    const otherTab = await context.newPage();
    await otherTab.goto(fixtureAwayRoute);
    const switchStatus = await otherTab.evaluate(async ({ account, route }) => {
      const response = await fetch(route, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountId: account }),
      });
      return response.status;
    }, { account: accountId, route: fixtureContextRoute });
    expect(switchStatus).toBe(200);
    await otherTab.close();
    await page.bringToFront();
    // Drive the native history traversal without waiting for a network navigation event.
    const history = await cdp.send('Page.getNavigationHistory');
    const previous = history.entries[history.currentIndex - 1];
    expect(previous?.url).toMatch(/\/im\/sales\/orders\/new$/);
    await cdp.send('Page.navigateToHistoryEntry', { entryId: previous!.id });

    await expect.poll(async () => {
      const response = await cdp.send('Runtime.evaluate', {
        expression: `JSON.stringify({
          persisted: window.imwNavigationProbe?.pageshowPersisted,
          reason: performance.getEntriesByType('navigation')[0]?.notRestoredReasons,
        })`,
        returnByValue: true,
      });
      const state: unknown = response.result.value ? JSON.parse(response.result.value) : {};
      return { chromiumReasons: bfcacheReasons, state };
    }, { message: 'The original document must receive pageshow.persisted === true' })
      .toMatchObject({ state: { persisted: true } });
    await expect.poll(async () => page.evaluate(() => window.imwNavigationProbe?.sampledFrames)).toBe(30);
    expect(await page.evaluate(() => window.imwNavigationProbe)).toMatchObject({
      pagehidePersisted: true,
      maskBeforeSuspend: true,
      inputVisibleBeforeSuspend: false,
      maskOnReturn: true,
      exposedOldInput: false,
    });
    await expect(page.getByRole('dialog', { name: 'Chọn sản phẩm' })).toBeHidden();
    if (accountId === '202') {
      await expect(quantity(page)).toBeHidden();
      await expect(page.getByRole('button', { name: 'Lưu nháp' })).toBeHidden();
    } else {
      await expect(quantity(page)).toHaveValue('12345,');
    }
  });
}
