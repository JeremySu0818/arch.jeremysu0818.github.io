import { test, expect } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
let dir, image;
test.beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'arch-ext4-'));
  image = join(dir, 'disk.raw');
  execFileSync('truncate', ['-s', '8M', image]);
  execFileSync('mkfs.ext4', ['-F', '-L', 'kwdata', image], { stdio: 'ignore' });
});
test.afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});
test('real OPFS import, persistence, cross-tab exclusion, resize and deletion', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await page.waitForFunction(
    () => navigator.serviceWorker.controller && crossOriginIsolated,
  );
  await page.getByRole('button', { name: '設定', exact: true }).click();
  await expect(page.locator('#import')).toBeEnabled();
  await page.locator('#file').setInputFiles(image);
  await expect(page.locator('#disk option')).toHaveText(/disk · 0.0 GiB/);
  const id = await page.locator('#disk').inputValue();
  await page.reload();
  await page.waitForFunction(
    () => navigator.serviceWorker.controller && crossOriginIsolated,
  );
  await page.getByRole('button', { name: '設定', exact: true }).click();
  // Import records live in OPFS and survive navigation; the runtime can be absent during shell-only development.
  const stored = await page.evaluate(async () => {
    const dir = await (
      await navigator.storage.getDirectory()
    ).getDirectoryHandle('arch-native-disks');
    const names = [];
    for await (const name of dir.keys()) names.push(name);
    return names;
  });
  expect(stored).toContain(`${id}.raw`);
  expect(stored).toContain(`${id}.json`);
  await expect(page.locator('#disk option')).toHaveCount(1);
  const active = id;
  const second = await context.newPage();
  await second.goto('/');
  await second.evaluate((id) => {
    void navigator.locks.request(
      `arch-disk:${id}`,
      () =>
        new Promise((resolve) => {
          window.unlock = resolve;
          window.held = true;
        }),
    );
  }, active);
  await second.waitForFunction(() => window.held);
  await page.locator('#resize').click();
  await page.locator('#tui-dialog-input').fill('1');
  await page.locator('#tui-dialog-ok').click();
  await expect(page.locator('#status')).toContainText('另一個分頁');
  await second.evaluate(() => window.unlock());
  await second.close();
  await page.locator('#resize').click();
  await page.locator('#tui-dialog-input').fill('1');
  await page.locator('#tui-dialog-ok').click();
  await expect(page.locator('#disk option:checked')).toContainText('1.0 GiB');
  await page.locator('#delete').click();
  await page.locator('#tui-dialog-ok').click();
  await expect(page.locator('#status')).toContainText('本機磁碟已刪除');
  await expect(page.locator('#disk option')).toHaveCount(1);
  const final = await page.evaluate(async (id) => {
    const d = await (
      await navigator.storage.getDirectory()
    ).getDirectoryHandle('arch-native-disks');
    try {
      await d.getFileHandle(`${id}.raw`);
      return true;
    } catch {
      return false;
    }
  }, active);
  expect(final).toBe(false);
});
test('invalid disk is rejected without leaving a disk or commit marker', async ({
  page,
}) => {
  await page.goto('/');
  await page.waitForFunction(
    () => navigator.serviceWorker.controller && crossOriginIsolated,
  );
  await page.getByRole('button', { name: '設定', exact: true }).click();
  await page.locator('#file').setInputFiles({
    name: 'broken.raw',
    mimeType: 'application/octet-stream',
    buffer: Buffer.alloc(4096),
  });
  await expect(page.locator('#status')).toContainText('ext4');
  const count = await page.evaluate(async () => {
    const d = await (
      await navigator.storage.getDirectory()
    ).getDirectoryHandle('arch-native-disks');
    let n = 0;
    for await (const _ of d.keys()) n++;
    return n;
  });
  expect(count).toBe(0);
});
