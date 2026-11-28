import { test, expect } from '@playwright/test';

test.describe('Linux terminal mouse, selection, copy and paste', () => {
  test('mouse drag selects text, Ctrl+Shift+C copies, Ctrl+Shift+V pastes, middle-click and context menu work', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/');
    await expect(page.locator('#status')).toContainText('準備就緒');

    await page.evaluate(async () => {
      const { terminal } = await import('/app.js');
      window.__sent = [];
      terminal.onData((data) => window.__sent.push(data));
      terminal.reset();
      terminal.writeln('gnu_grub_token_12345');
    });

    const screen = page.locator('.xterm-screen');
    await expect(screen).toBeVisible();
    const box = await screen.boundingBox();
    expect(box).not.toBeNull();

    // Drag across the first row to select 'gnu_grub_token_12345'.
    const rowY = box.y + 8;
    await page.mouse.move(box.x + 2, rowY);
    await page.mouse.down();
    await page.mouse.move(box.x + 260, rowY, { steps: 8 });
    await page.mouse.up();

    const selected = await page.evaluate(async () =>
      (await import('/app.js')).terminal.getSelection(),
    );
    expect(selected).toContain('gnu_grub_token_12345');

    // Ctrl+Shift+C copies selection to clipboard without sending ^C (\x03).
    await page.keyboard.press('Control+Shift+KeyC');
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toContain('gnu_grub_token_12345');
    expect(await page.evaluate(() => window.__sent)).not.toContain('\x03');

    // Ctrl+Shift+V pastes from clipboard without sending ^V (\x16).
    await page.evaluate(() => {
      window.__sent = [];
    });
    await page.keyboard.press('Control+Shift+KeyV');
    await expect
      .poll(async () => (await page.evaluate(() => window.__sent)).join(''))
      .toContain('gnu_grub_token_12345');
    expect(await page.evaluate(() => window.__sent)).not.toContain('\x16');

    // Middle-click pastes primary selection.
    await page.evaluate(() => {
      window.__sent = [];
    });
    await page.mouse.click(box.x + 20, rowY, { button: 'middle' });
    await expect
      .poll(async () => (await page.evaluate(() => window.__sent)).join(''))
      .toContain('gnu_grub_token_12345');

    // Right-click opens GNU context menu and Copy works.
    await page.mouse.move(box.x + 2, rowY);
    await page.mouse.down();
    await page.mouse.move(box.x + 260, rowY, { steps: 8 });
    await page.mouse.up();
    await page.mouse.click(box.x + 40, rowY, { button: 'right' });
    const menu = page.getByRole('menu', { name: '終端機操作' });
    await expect(menu).toBeVisible();
    await menu.getByRole('menuitem', { name: /複製/ }).click();
    await expect(menu).toBeHidden();
  });

  test('mouse tracking passes clicks to guest and Shift+drag forces local selection', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.locator('#status')).toContainText('準備就緒');

    await page.evaluate(async () => {
      const { terminal } = await import('/app.js');
      window.__sent = [];
      terminal.onData((data) => window.__sent.push(data));
      terminal.reset();
      terminal.writeln('mouse_mode_line_abc');
      // Enable VT200 + SGR mouse reporting.
      terminal.write('\x1b[?1000h\x1b[?1006h');
    });

    const screen = page.locator('.xterm-screen');
    const box = await screen.boundingBox();
    const rowY = box.y + 8;

    // Left-click reports SGR mouse press/release to guest.
    await page.mouse.click(box.x + 24, rowY);
    await expect
      .poll(async () => (await page.evaluate(() => window.__sent)).join(''))
      .toMatch(/\x1b\[<0;\d+;\d+[Mm]/);

    // Right-click in mouse tracking mode reports button 2 without opening local menu.
    await page.evaluate(() => {
      window.__sent = [];
    });
    await page.mouse.click(box.x + 24, rowY, { button: 'right' });
    await expect
      .poll(async () => (await page.evaluate(() => window.__sent)).join(''))
      .toMatch(/\x1b\[<2;\d+;\d+[Mm]/);
    await expect(page.getByRole('menu', { name: '終端機操作' })).toBeHidden();

    // Holding Shift forces local text selection even while mouse tracking is active.
    await page.keyboard.down('Shift');
    await page.mouse.move(box.x + 2, rowY);
    await page.mouse.down();
    await page.mouse.move(box.x + 240, rowY, { steps: 8 });
    await page.mouse.up();
    await page.keyboard.up('Shift');

    const selected = await page.evaluate(async () =>
      (await import('/app.js')).terminal.getSelection(),
    );
    expect(selected).toContain('mouse_mode_line_abc');
  });

  test('Unicode 11, Kitty keyboard query, OSC title/52, and TUI search bar work', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/');
    await expect(page.locator('#status')).toContainText('準備就緒');

    const unicodeVersion = await page.evaluate(async () => {
      const { terminal } = await import('/app.js');
      window.__sent = [];
      terminal.onData((data) => window.__sent.push(data));
      terminal.reset();
      terminal.writeln('alpha_line_01');
      terminal.writeln('kitty_search_target_99');
      // Query Kitty keyboard protocol state and set OSC 0 title + OSC 52 clipboard.
      terminal.write('\x1b[?u');
      terminal.write('\x1b]0;arch-tty-title\x07');
      terminal.write(`\x1b]52;c;${btoa('osc52_copied_value')}\x07`);
      return terminal.unicode.activeVersion;
    });

    expect(unicodeVersion).toBe('11');
    await expect
      .poll(async () => (await page.evaluate(() => window.__sent)).join(''))
      .toContain('\x1b[?0u');
    await expect(page).toHaveTitle(/arch-tty-title/);
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toContain('osc52_copied_value');

    // Ctrl+Shift+F opens the GNU TUI search bar and finds the target text.
    await page.locator('.xterm-screen').click();
    await page.keyboard.press('Control+Shift+KeyF');
    const searchInput = page.locator('#term-search-input');
    await expect(searchInput).toBeVisible();
    await searchInput.fill('kitty_search_target_99');
    await expect
      .poll(async () =>
        page.evaluate(async () =>
          (await import('/app.js')).terminal.getSelection(),
        ),
      )
      .toContain('kitty_search_target_99');
    await page.keyboard.press('Escape');
    await expect(page.locator('#term-search')).toBeHidden();
  });
});
