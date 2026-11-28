import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';

async function consoleText(page) {
  return page.evaluate(async () => {
    const { terminal } = await import('/app.js');
    const buffer = terminal.buffer.active;
    return Array.from({ length: buffer.length }, (_, i) =>
      buffer.getLine(i).translateToString(true),
    ).join('\n');
  });
}

async function command(page, cmd, timeout = 90000) {
  const marker = randomUUID();
  // Two separate shell words prevent input echo from satisfying the assertion.
  await page.evaluate(
    async ({ cmd, marker }) => {
      const { terminal } = await import('/app.js');
      terminal.input(
        `${cmd}; printf '\\n%s%s=%s\\n' '${marker.slice(0, 18)}' '${marker.slice(18)}' "$?"\r`,
        true,
      );
    },
    { cmd, marker },
  );
  await expect
    .poll(
      async () => {
        const text = await consoleText(page);
        const match = text.match(new RegExp(marker + '=(\\d+)'));
        if (!match) return 'pending: ' + text.slice(-900);
        return match[1] === '0' ? 'passed' : text.slice(-1400);
      },
      { timeout, intervals: [500, 1200] },
    )
    .toBe('passed');
}

test('Arch x86-64 userspace, signed packages and offline persistent reboot', async ({
  page,
  context,
}) => {
  test.setTimeout(1800000);
  const nonce = randomUUID();
  page.on('pageerror', (error) => console.error(error));
  await page.goto('/');
  await expect(page.locator('#status')).toContainText('準備就緒');
  await page.locator('#help').click();
  await page.locator('#create').click();
  await page.locator('#tui-dialog-input').fill('Acceptance Arch');
  await page.locator('#tui-dialog-ok').click();
  await expect(page.locator('#boot')).toBeEnabled({ timeout: 300000 });
  if (process.env.E2E_PROXY)
    await page.locator('#proxy').fill(process.env.E2E_PROXY);
  await page.keyboard.press('Escape');
  async function boot() {
    const start = Date.now();
    await page.locator('#boot').click();
    await expect
      .poll(async () => (await consoleText(page)).slice(-1000), {
        timeout: 180000,
        intervals: [500],
      })
      .toMatch(/[#\$] ?$/m);
    console.log('Time to console prompt (ms)', Date.now() - start);
  }
  await boot();
  await command(
    page,
    `test "$(uname -m)" = x86_64 && pacman -Q bash pacman && printf '%s' '${nonce}' > /root/persistence-check && sync`,
  );
  if (process.env.E2E_PROXY) {
    await command(
      page,
      'curl --fail --silent --output /dev/null https://archlinux.org/',
      90000,
    );
    await command(
      page,
      'pacman -Sy --needed --noconfirm tree && tree --version',
      600000,
    );
  }
  async function shutdown() {
    await page.evaluate(async () =>
      (await import('/app.js')).terminal.input('exit\r', true),
    );
    await expect(page.locator('#status')).toContainText('環境已結束', {
      timeout: 90000,
    });
  }
  await shutdown();
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('#status')).toContainText('準備就緒');
  await page.locator('#help').click();
  await page.locator('#proxy').fill('');
  await page.keyboard.press('Escape');
  await boot();
  await command(page, `test "$(cat /root/persistence-check)" = '${nonce}'`);
  await shutdown();
});
