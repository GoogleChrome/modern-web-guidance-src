import { test, expect } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';

const targetFile = process.env.TARGET_FILE || path.resolve('demo.html');
const filePath = path.resolve(targetFile);
const targetDir = path.dirname(filePath);
const demoName = path.basename(filePath);
const demoUrl = `http://localhost/${demoName}`;

test.describe(`persistent-toast-notifications Expectations: ${demoName}`, () => {
  test.beforeEach(async ({ page }) => {
    await page.route('http://localhost/*', async (route) => {
      const requestPath = new URL(route.request().url()).pathname;
      const localFilePath = path.join(targetDir, requestPath === '/' ? demoName : requestPath);

      if (fs.existsSync(localFilePath)) {
        await route.fulfill({ path: localFilePath });
      } else {
        await route.continue();
      }
    });

    await page.goto(demoUrl);

    // Speed up transitions and animations to ensure instant E2E style checks without breaking transitionend events
    await page.evaluate(() => {
      const style = document.createElement('style');
      style.innerHTML = '* { transition-duration: 0.001s !important; animation-duration: 0.001s !important; }';
      document.head.appendChild(style);
    });
  });

  test('Toasts appear on top of all other page content', async ({ page }) => {
    await page.locator('.toast-trigger').first().evaluate((btn: HTMLElement) => btn.click());
    
    const toast = page.locator('.toast:visible').first();
    await toast.waitFor({ state: 'visible' });

    await expect.poll(async () => toast.evaluate((el) => el.matches(':popover-open'))).toBe(true);
  });

  test('Clicking on DOM content outside of the popover does not dismiss the toast notification', async ({ page }) => {
    await page.locator('.toast-trigger').first().evaluate((btn: HTMLElement) => btn.click());
    const toast = page.locator('.toast:visible').first();
    await toast.waitFor({ state: 'visible' });

    await page.mouse.click(0, 0);
    await expect(toast).toBeVisible();
  });

  test('Multiple toasts can be open at the same time without closing one another', async ({ page }) => {
    await expect(page.locator('.toast:visible')).toHaveCount(0);

    const triggers = page.locator('.toast-trigger');
    const triggerCount = await triggers.count();
    expect(triggerCount).toBeGreaterThan(0);

    await triggers.nth(0).evaluate((btn: HTMLElement) => btn.click());
    const secondTrigger = triggerCount > 1 ? triggers.nth(1) : triggers.nth(0);
    await secondTrigger.evaluate((btn: HTMLElement) => btn.click());
    
    const visibleToasts = page.locator('.toast:visible');
    await expect.poll(async () => visibleToasts.count()).toBeGreaterThanOrEqual(2);
    
    // Also check that open toasts use popover=manual and are open in the Top Layer
    const allManual = await visibleToasts.evaluateAll((els) =>
      els.length >= 2 &&
      els.every((el) => el.getAttribute('popover') === 'manual' && el.matches(':popover-open'))
    );
    expect(allManual).toBe(true);
  });

  test('The toast correctly removes itself from the Top Layer once dismissed', async ({ page }) => {
    await page.locator('.toast-trigger').first().evaluate((btn: HTMLElement) => btn.click());
    const toast = page.locator('.toast:visible').first();
    await toast.waitFor({ state: 'visible' });
    await expect.poll(async () => toast.evaluate((el) => el.matches(':popover-open'))).toBe(true);

    const closeBtn = toast.locator('button, .toast-close').first();
    await closeBtn.evaluate((btn: HTMLElement) => btn.click()).catch(() => {});

    await expect(page.locator('.toast:visible')).toHaveCount(0, { timeout: 4000 });
    await expect(page.locator('.toast:popover-open')).toHaveCount(0, { timeout: 4000 });
  });
});
