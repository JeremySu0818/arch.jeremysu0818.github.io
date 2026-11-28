import { test, expect } from '@playwright/test';

test('terminal fills the viewport and settings remain accessible offline', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await page.waitForFunction(
    () => navigator.serviceWorker.controller && crossOriginIsolated,
  );
  const terminal = page.getByRole('region', { name: 'Linux 終端機' });
  await expect(terminal).toBeVisible();
  const desktop = await terminal.boundingBox();
  expect(desktop.height).toBeGreaterThan(page.viewportSize().height * 0.8);

  const settings = page.getByRole('button', { name: '設定', exact: true });
  await settings.click();
  const dialog = page.getByRole('dialog', { name: '終端機設定' });
  await expect(dialog.getByLabel('本機磁碟', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
  await expect(
    page.getByRole('button', { name: 'Ctrl', exact: true }),
  ).toBeVisible();
  await context.setOffline(true);
  await page.reload();
  await settings.click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: '關閉設定' }).click();
  await expect(terminal).toBeVisible();
  expect(await page.evaluate(() => crossOriginIsolated)).toBeTruthy();
});
