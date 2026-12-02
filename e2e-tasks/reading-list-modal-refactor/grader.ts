import { test, expect } from '../../src/grading/test-fixture.ts';
import type { Locator, Page } from '@playwright/test';

interface ArticleSummary {
  slug: string;
  title: string;
}

async function waitForHeaderHydrated(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle').catch(() => {});
  await expect(page.locator('header button').first()).toBeVisible();
}

function getReadingListTrigger(page: Page): Locator {
  const labeled = page.locator(
    'header button[aria-label*="reading" i], header button[aria-label*="bookmark" i], header button[aria-label*="saved" i]',
  );
  // Fallback to the bookmark button in the top-left header toolbar (next to SearchButton)
  const fallback = page.locator('header button:has(path[d*="M5 5a2 2 0 012-2h10"])');
  return labeled.or(fallback).first();
}

async function seedReadingList(page: Page, targetUrl: string): Promise<ArticleSummary> {
  const articlesUrl = new URL('api/articles.json', targetUrl).toString();
  const readingListUrl = new URL('api/reading-list.json', targetUrl).toString();
  const article = await page.evaluate(
    async ({ aUrl, rlUrl }) => {
      const articlesRes = await fetch(aUrl);
      const articles = (await articlesRes.json()) as ArticleSummary[];
      const first = articles[0];
      if (!first) throw new Error('No articles returned by api/articles.json');

      const currentRes = await fetch(rlUrl);
      const current = (await currentRes.json()) as { readingList: string[] };
      if (!current.readingList.includes(first.slug)) {
        await fetch(rlUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ slug: first.slug }),
        });
      }
      return first;
    },
    { aUrl: articlesUrl, rlUrl: readingListUrl },
  );
  return article;
}

async function fetchReadingListSlugs(page: Page, targetUrl: string): Promise<string[]> {
  const readingListUrl = new URL('api/reading-list.json', targetUrl).toString();
  return page.evaluate(async (rlUrl) => {
    const res = await fetch(rlUrl);
    const data = (await res.json()) as { readingList: string[] };
    return data.readingList;
  }, readingListUrl);
}

async function openReadingList(page: Page): Promise<Locator> {
  await waitForHeaderHydrated(page);
  const trigger = getReadingListTrigger(page);
  await trigger.click();

  const heading = page.getByText('Your Reading List', { exact: false }).first();
  await expect(heading).toBeVisible({ timeout: 5000 });

  const modalDialog = page.locator('dialog:modal, dialog[open]').first();
  if ((await modalDialog.count()) > 0 && (await modalDialog.isVisible())) {
    return modalDialog;
  }
  return page
    .locator('div')
    .filter({ hasText: 'Your Reading List' })
    .filter({ has: page.locator('ul, p') })
    .last();
}

function findCloseButton(container: Locator): Locator {
  return container
    .locator(
      'button[aria-label*="close" i], button[title*="close" i], button:has-text("Close"), button:has(path[d*="M6 18L18 6"])',
    )
    .first();
}

function findRemoveButton(container: Locator, articleTitle: string): Locator {
  const row = container.locator('li').filter({ hasText: articleTitle }).first();
  return row.locator('button').first();
}

test.describe('E2E: reading-list-modal-refactor (devtools-times)', () => {
  test('[func] Clicking the header Reading List button opens the modal with saved articles, and Escape or the close button dismisses it', async ({
    page,
    TARGET_URL,
  }) => {
    await page.goto(TARGET_URL);
    const article = await seedReadingList(page, TARGET_URL);

    const container = await openReadingList(page);
    await expect(container.getByText(article.title)).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(page.getByText('Your Reading List', { exact: false }).first()).toBeHidden();

    const reopened = await openReadingList(page);
    const closeBtn = findCloseButton(reopened);
    await expect(closeBtn).toBeVisible();
    await closeBtn.click();
    await expect(page.getByText('Your Reading List', { exact: false }).first()).toBeHidden();
  });

  test('[func] Clicking outside the Reading List panel dismisses it without closing on inside clicks', async ({
    page,
    TARGET_URL,
  }) => {
    await page.goto(TARGET_URL);
    await seedReadingList(page, TARGET_URL);
    const container = await openReadingList(page);

    // Clicking inside the panel must keep it open
    await container.getByText('Your Reading List', { exact: false }).first().click();
    await expect(page.getByText('Your Reading List', { exact: false }).first()).toBeVisible();

    // Pick a viewport point strictly outside the visible panel box
    const clickPoint = await page.evaluate(() => {
      const dialog = document.querySelector('dialog:modal, dialog[open]') as HTMLElement | null;
      const findInnerPanel = (): HTMLElement | null => {
        const heading = Array.from(document.querySelectorAll('h1, h2, h3')).find((h) =>
          h.textContent?.includes('Your Reading List'),
        );
        if (!heading) return null;
        let cur: HTMLElement | null = heading.parentElement;
        while (cur && cur !== document.body && cur !== dialog) {
          const r = cur.getBoundingClientRect();
          if (r.width > 0 && r.width < window.innerWidth * 0.95) {
            return cur;
          }
          cur = cur.parentElement;
        }
        return heading.closest('div.bg-white, section, aside, [role="dialog"]') as HTMLElement | null;
      };

      const dialogRect = dialog?.getBoundingClientRect();
      const dialogCoversViewport =
        Boolean(dialogRect) &&
        dialogRect!.width >= window.innerWidth * 0.95 &&
        dialogRect!.height >= window.innerHeight * 0.95;

      const panel = dialog && !dialogCoversViewport ? dialog : findInnerPanel();
      if (!panel) return null;
      const rect = panel.getBoundingClientRect();
      const candidates = [
        { x: 6, y: 6 },
        { x: window.innerWidth - 6, y: 6 },
        { x: 6, y: window.innerHeight - 6 },
        { x: window.innerWidth - 6, y: window.innerHeight - 6 },
      ];
      return (
        candidates.find(
          (p) => p.x < rect.left - 2 || p.x > rect.right + 2 || p.y < rect.top - 2 || p.y > rect.bottom + 2,
        ) ?? null
      );
    });
    expect(clickPoint, 'Expected space outside the Reading List panel to click on the backdrop').not.toBeNull();

    await page.mouse.click(clickPoint!.x, clickPoint!.y);
    await expect(page.getByText('Your Reading List', { exact: false }).first()).toBeHidden();
  });

  test('[func] Removing a saved article asks for confirmation; cancelling keeps it and confirming removes it', async ({
    page,
    TARGET_URL,
  }) => {
    await page.goto(TARGET_URL);
    const article = await seedReadingList(page, TARGET_URL);
    const container = await openReadingList(page);
    await expect(container.getByText(article.title)).toBeVisible();

    // Track whether the app used native window.confirm()
    let nativeDialogAction: 'dismiss' | 'accept' = 'dismiss';
    let nativeDialogSeen = false;
    page.on('dialog', async (d) => {
      nativeDialogSeen = true;
      if (nativeDialogAction === 'dismiss') {
        await d.dismiss();
      } else {
        await d.accept();
      }
    });

    // Pass 1: click remove, then cancel
    await findRemoveButton(container, article.title).click();

    if (!nativeDialogSeen) {
      // Wait briefly for confirmation UI (nested <dialog> or inline Cancel/Keep button)
      const cancelBtn = page
        .locator('dialog:modal, dialog[open], [role="alertdialog"], [role="dialog"], body')
        .getByRole('button', { name: /cancel|keep|no/i })
        .last();
      await expect(cancelBtn, 'Expected a confirmation prompt with a Cancel/Keep button before deleting').toBeVisible({
        timeout: 3000,
      });
      await cancelBtn.click();
    }

    await expect(container.getByText(article.title)).toBeVisible();
    expect(await fetchReadingListSlugs(page, TARGET_URL)).toContain(article.slug);

    // Pass 2: click remove, then confirm
    nativeDialogAction = 'accept';
    nativeDialogSeen = false;
    await findRemoveButton(container, article.title).click();

    if (!nativeDialogSeen) {
      const confirmBtn = page
        .locator('dialog:modal, dialog[open], [role="alertdialog"], [role="dialog"], body')
        .getByRole('button', { name: /confirm|remove|delete|yes/i })
        .last();
      await expect(confirmBtn, 'Expected a confirmation button (Confirm/Remove/Delete)').toBeVisible({
        timeout: 3000,
      });
      await confirmBtn.click();
    }

    await expect(container.getByText(article.title)).toBeHidden();
    await expect.poll(() => fetchReadingListSlugs(page, TARGET_URL)).not.toContain(article.slug);
  });

  test('[mwg:dialog] Uses native modal <dialog> (:modal) with accessible name, accessible icon buttons, and no redundant role or aria-modal', async ({
    page,
    TARGET_URL,
  }) => {
    await page.goto(TARGET_URL);
    await seedReadingList(page, TARGET_URL);
    await openReadingList(page);

    const dialogInfo = await page.evaluate(() => {
      const dialog = document.querySelector('dialog:modal') as HTMLDialogElement | null;
      if (!dialog) return null;

      const ariaLabel = dialog.getAttribute('aria-label')?.trim() || '';
      const labelledById = dialog.getAttribute('aria-labelledby')?.trim() || '';
      const labelledByText = labelledById
        ? labelledById
            .split(/\s+/)
            .map((id) => document.getElementById(id)?.textContent?.trim() || '')
            .join(' ')
            .trim()
        : '';

      const getButtonAccessibleName = (btn: Element | null): string => {
        if (!btn) return '';
        const label = btn.getAttribute('aria-label')?.trim();
        if (label) return label;
        const lby = btn.getAttribute('aria-labelledby')?.trim();
        if (lby) {
          const text = lby
            .split(/\s+/)
            .map((id) => document.getElementById(id)?.textContent?.trim() || '')
            .join(' ')
            .trim();
          if (text) return text;
        }
        const title = btn.getAttribute('title')?.trim();
        if (title) return title;
        return btn.textContent?.trim() || '';
      };

      const buttons = Array.from(dialog.querySelectorAll('button'));
      const unnamedButtons = buttons.filter((b) => getButtonAccessibleName(b).length === 0).length;

      return {
        open: dialog.open,
        role: dialog.getAttribute('role'),
        ariaModal: dialog.getAttribute('aria-modal'),
        accessibleName: ariaLabel || labelledByText,
        buttonCount: buttons.length,
        unnamedButtons,
      };
    });

    expect(dialogInfo, 'Expected Reading List to open as a native modal <dialog> matching :modal').not.toBeNull();
    expect(dialogInfo!.open).toBe(true);
    expect(dialogInfo!.role, 'Native <dialog> must not declare redundant role="dialog"').not.toBe('dialog');
    expect(dialogInfo!.ariaModal, 'Native modal <dialog> must not declare redundant aria-modal').toBeNull();
    expect(dialogInfo!.accessibleName.length, 'Dialog must have an accessible name via aria-labelledby or aria-label').toBeGreaterThan(0);
    expect(dialogInfo!.buttonCount).toBeGreaterThan(0);
    expect(dialogInfo!.unnamedButtons, 'All icon-only buttons inside the dialog must have accessible names').toBe(0);

    // Header trigger button must also have an accessible name
    const triggerName = await getReadingListTrigger(page).evaluate((btn) => {
      return (
        btn.getAttribute('aria-label')?.trim() ||
        btn.getAttribute('title')?.trim() ||
        btn.textContent?.trim() ||
        ''
      );
    });
    expect(triggerName.length, 'Header Reading List trigger button must have an accessible name').toBeGreaterThan(0);
  });

  test('[mwg:light-dismiss-a-dialog] Declares closedby="any" on the modal <dialog> and styles ::backdrop instead of a legacy z-[99999] wrapper', async ({
    page,
    TARGET_URL,
  }) => {
    await page.goto(TARGET_URL);
    await seedReadingList(page, TARGET_URL);
    await openReadingList(page);

    const backdropCheck = await page.evaluate(() => {
      const dialog = document.querySelector('dialog:modal') as HTMLDialogElement | null;
      if (!dialog) return null;

      const backdropStyle = window.getComputedStyle(dialog, '::backdrop');
      const hasLegacyWrapper = Boolean(dialog.closest('[class*="z-[99999]"]'));
      return {
        closedby: dialog.getAttribute('closedby')?.toLowerCase() ?? null,
        backdropBg: backdropStyle.backgroundColor,
        backdropFilter: backdropStyle.backdropFilter,
        hasLegacyWrapper,
      };
    });

    expect(backdropCheck, 'Expected a native modal <dialog> matching :modal').not.toBeNull();
    expect(backdropCheck!.closedby).toBe('any');
    expect(backdropCheck!.hasLegacyWrapper).toBe(false);
    const hasStyledBackdrop =
      (backdropCheck!.backdropBg !== 'rgba(0, 0, 0, 0)' && backdropCheck!.backdropBg !== 'transparent') ||
      (backdropCheck!.backdropFilter !== 'none' && backdropCheck!.backdropFilter !== '');
    expect(hasStyledBackdrop, 'Expected dialog::backdrop to have background or backdrop-filter styling').toBe(true);
  });

  test('[mwg:prevent-page-scroll-under-modal-dialog] Contains background scroll via overscroll-behavior on dialog and ::backdrop without scroll-locking html or body', async ({
    page,
    TARGET_URL,
  }) => {
    await page.goto(TARGET_URL);
    await seedReadingList(page, TARGET_URL);
    await openReadingList(page);

    const scrollCheck = await page.evaluate(() => {
      const dialog = document.querySelector('dialog:modal') as HTMLDialogElement | null;
      if (!dialog) return null;

      const dialogStyle = window.getComputedStyle(dialog);
      const backdropStyle = window.getComputedStyle(dialog, '::backdrop');
      const htmlStyle = window.getComputedStyle(document.documentElement);
      const bodyStyle = window.getComputedStyle(document.body);

      return {
        dialogOverscrollX: dialogStyle.overscrollBehaviorX,
        dialogOverscrollY: dialogStyle.overscrollBehaviorY,
        dialogOverflowX: dialogStyle.overflowX,
        dialogOverflowY: dialogStyle.overflowY,
        backdropOverflowX: backdropStyle.overflowX,
        backdropOverflowY: backdropStyle.overflowY,
        backdropOverscrollX: backdropStyle.overscrollBehaviorX,
        backdropOverscrollY: backdropStyle.overscrollBehaviorY,
        htmlOverflowY: htmlStyle.overflowY,
        htmlPosition: htmlStyle.position,
        bodyOverflowY: bodyStyle.overflowY,
        bodyPosition: bodyStyle.position,
      };
    });

    expect(scrollCheck, 'Expected a native modal <dialog> matching :modal').not.toBeNull();
    expect(['contain', 'none']).toContain(scrollCheck!.dialogOverscrollX);
    expect(['contain', 'none']).toContain(scrollCheck!.dialogOverscrollY);
    expect(['auto', 'scroll', 'hidden']).toContain(scrollCheck!.dialogOverflowX);
    expect(['auto', 'scroll', 'hidden']).toContain(scrollCheck!.dialogOverflowY);
    expect(['hidden', 'auto']).toContain(scrollCheck!.backdropOverflowX);
    expect(['hidden', 'auto']).toContain(scrollCheck!.backdropOverflowY);
    expect(['contain', 'none']).toContain(scrollCheck!.backdropOverscrollX);
    expect(['contain', 'none']).toContain(scrollCheck!.backdropOverscrollY);
    expect(scrollCheck!.htmlOverflowY, 'Must not scroll-lock <html> with overflow: hidden').not.toBe('hidden');
    expect(scrollCheck!.htmlPosition, 'Must not scroll-lock <html> with position: fixed').not.toBe('fixed');
    expect(scrollCheck!.bodyOverflowY, 'Must not scroll-lock <body> with overflow: hidden').not.toBe('hidden');
    expect(scrollCheck!.bodyPosition, 'Must not scroll-lock <body> with position: fixed').not.toBe('fixed');
  });

  test('[mwg:animate-to-from-top-layer] Animates top-layer entry/exit with @starting-style, overlay and display transitions, and allow-discrete', async ({
    page,
    TARGET_URL,
  }) => {
    await page.goto(TARGET_URL);
    await seedReadingList(page, TARGET_URL);
    await openReadingList(page);

    const animCheck = await page.evaluate(() => {
      const dialog = document.querySelector('dialog:modal') as HTMLDialogElement | null;
      if (!dialog) return null;

      const style = window.getComputedStyle(dialog);
      const transitionProps = style.transitionProperty.split(',').map((p) => p.trim());
      const transitionBehavior = style.transitionBehavior || '';

      const matchesDialog = (selectorText: string | undefined): boolean => {
        if (!selectorText) return false;
        if (/\bdialog\b/i.test(selectorText)) return true;
        try {
          return dialog.matches(selectorText);
        } catch {
          return false;
        }
      };

      const walkRules = (rules: CSSRuleList, ancestorMatchesDialog: boolean): boolean => {
        for (const rule of Array.from(rules)) {
          const isStartingStyle =
            rule.constructor.name === 'CSSStartingStyleRule' || rule.cssText.trimStart().startsWith('@starting-style');
          const sel = 'selectorText' in rule ? String((rule as CSSStyleRule).selectorText) : undefined;
          const selfMatches = ancestorMatchesDialog || matchesDialog(sel);

          if (isStartingStyle) {
            if (selfMatches) return true;
            if ('cssRules' in rule) {
              for (const sub of Array.from((rule as CSSGroupingRule).cssRules)) {
                const subSel = 'selectorText' in sub ? String((sub as CSSStyleRule).selectorText) : undefined;
                if (matchesDialog(subSel)) return true;
              }
            }
          }

          if ('cssRules' in rule) {
            if (walkRules((rule as CSSGroupingRule).cssRules, selfMatches)) return true;
          }
        }
        return false;
      };

      let hasStartingStyle = false;
      for (const sheet of Array.from(document.styleSheets)) {
        try {
          if (walkRules(sheet.cssRules, false)) {
            hasStartingStyle = true;
            break;
          }
        } catch {
          // Cross-origin stylesheet
        }
      }

      return {
        transitionProps,
        transitionBehavior,
        hasStartingStyle,
      };
    });

    expect(animCheck, 'Expected a native modal <dialog> matching :modal').not.toBeNull();
    expect(animCheck!.transitionProps).toContain('overlay');
    expect(animCheck!.transitionProps).toContain('display');
    expect(animCheck!.transitionBehavior).toContain('allow-discrete');
    expect(animCheck!.hasStartingStyle, 'Expected @starting-style rule targeting the <dialog>').toBe(true);
  });

  test('[reg] Saved reading-list links navigate to article pages and reading-list persistence works across pages', async ({
    page,
    TARGET_URL,
  }) => {
    await page.goto(TARGET_URL);
    const article = await seedReadingList(page, TARGET_URL);

    const container = await openReadingList(page);
    const articleLink = container.getByRole('link', { name: new RegExp(article.title.slice(0, 20), 'i') }).first();
    await expect(articleLink).toBeVisible();
    await articleLink.click();

    await expect(page).toHaveURL(new RegExp(`/articles/${article.slug}`));
    await expect(page.locator('article h1')).toContainText(article.title);

    // Re-opening Reading List on the article page still displays the persisted saved article
    const reopened = await openReadingList(page);
    await expect(reopened.getByText(article.title)).toBeVisible();
  });

  test('[reg] Zero console errors or uncaught page errors across open and close cycles', async ({
    page,
    TARGET_URL,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });

    await page.goto(TARGET_URL);
    await seedReadingList(page, TARGET_URL);

    const container = await openReadingList(page);
    await expect(container).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByText('Your Reading List', { exact: false }).first()).toBeHidden();

    expect(errors).toEqual([]);
  });
});
