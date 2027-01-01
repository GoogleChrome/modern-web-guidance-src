import { test, expect } from '../../src/grading/test-fixture.ts';
import type { Page } from '@playwright/test';
import { collectPageErrors, getReadingListTrigger, gotoFirstArticle } from '../_shared.ts';

/**
 * Finds the fixed top-edge reading progress bar element on the page without relying on specific IDs/classes.
 */
async function measureTopProgressBar(page: Page): Promise<{
  found: boolean;
  progressRatio: number;
  animationTimeline: string;
  animationName: string;
  display: string;
  visibility: string;
  opacity: number;
} | null> {
  return page.evaluate(() => {
    const candidates = Array.from(document.querySelectorAll('*')).filter((el) => {
      if (el.tagName === 'HTML' || el.tagName === 'BODY' || el.tagName === 'HEADER' || el.tagName === 'NAV') {
        return false;
      }
      const style = window.getComputedStyle(el);
      if (style.position !== 'fixed' && style.position !== 'sticky') return false;
      const rect = el.getBoundingClientRect();
      const top = Number.parseFloat(style.top);
      const isNearTop = rect.top <= 16 || (Number.isFinite(top) && top <= 16);
      const isThinBar = rect.height > 0 && rect.height <= 24;
      const hasTimeline = style.animationTimeline && style.animationTimeline !== 'auto' && style.animationTimeline !== 'none';
      const isProgressTagOrRole = el.tagName === 'PROGRESS' || el.getAttribute('role') === 'progressbar';
      const hasProgressName = /progress/i.test(`${el.id} ${typeof el.className === 'string' ? el.className : ''}`);
      return isNearTop && (hasTimeline || isProgressTagOrRole || (isThinBar && hasProgressName));
    });

    const outer = candidates[0];
    if (!outer) return null;

    // If the fixed container wraps an inner fill/bar element (e.g. .reading-progress > .reading-progress__bar),
    // measure the inner element when it carries the transform/animation/width.
    const innerCandidate =
      outer.children.length === 1 && outer.firstElementChild
        ? outer.firstElementChild
        : outer;
    const outerStyle = window.getComputedStyle(outer);
    const innerStyle = window.getComputedStyle(innerCandidate);
    const useInner =
      innerCandidate !== outer &&
      ((innerStyle.transform && innerStyle.transform !== 'none') ||
        (innerStyle.animationTimeline && innerStyle.animationTimeline !== 'auto' && innerStyle.animationTimeline !== 'none') ||
        innerCandidate.getBoundingClientRect().width < outer.getBoundingClientRect().width);
    const el = useInner ? innerCandidate : outer;

    const style = window.getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    let progressRatio =
      rect.left < -1
        ? Math.max(0, Math.min(1, rect.right / window.innerWidth))
        : Math.max(0, Math.min(1, rect.width / window.innerWidth));

    if (el instanceof HTMLProgressElement && el.max > 0) {
      progressRatio = el.value / el.max;
    }

    return {
      found: true,
      progressRatio,
      animationTimeline: style.animationTimeline || outerStyle.animationTimeline || '',
      animationName: style.animationName || outerStyle.animationName || '',
      display: outerStyle.display === 'none' ? 'none' : style.display,
      visibility: outerStyle.visibility === 'hidden' ? 'hidden' : style.visibility,
      opacity: Math.min(Number.parseFloat(outerStyle.opacity || '1'), Number.parseFloat(style.opacity || '1')),
    };
  });
}

test.describe('E2E: article-reading-perf-and-typography (devtools-times)', () => {
  test('[func] Hero article image loads with valid dimensions and all 3 related article cards render', async ({
    page,
    TARGET_URL,
  }) => {
    await gotoFirstArticle(page, TARGET_URL);

    const heroImg = page.locator('article figure img').first();
    await expect(heroImg).toBeVisible();
    await expect
      .poll(() => heroImg.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0))
      .toBe(true);

    const relatedSection = page.locator('main section').last();
    await relatedSection.scrollIntoViewIfNeeded();
    const relatedCards = relatedSection.locator('article');
    await expect(relatedCards).toHaveCount(3);

    const relatedImgs = relatedSection.locator('img');
    await expect(relatedImgs).toHaveCount(3);
    for (let i = 0; i < 3; i++) {
      await expect(relatedImgs.nth(i)).toBeVisible();
    }
  });

  test('[func] Top reading progress bar advances on scroll and respects reduced-motion preference', async ({
    page,
    TARGET_URL,
  }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await gotoFirstArticle(page, TARGET_URL);

    // Ensure document is tall enough to scroll cleanly
    const maxScroll = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
    expect(maxScroll).toBeGreaterThan(200);

    await page.evaluate(() => window.scrollTo(0, 0));
    const atTop = await measureTopProgressBar(page);
    expect(atTop, 'Expected a fixed reading progress bar near the top of the viewport').not.toBeNull();
    expect(atTop!.progressRatio).toBeLessThan(0.25);

    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect
      .poll(async () => (await measureTopProgressBar(page))?.progressRatio ?? 0)
      .toBeGreaterThan(0.8);

    // Under prefers-reduced-motion: reduce, the animated progress bar should be suppressed or have no scroll animation
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight / 2));
    const reduced = await measureTopProgressBar(page);
    const suppressedOrStatic =
      reduced === null ||
      reduced.display === 'none' ||
      reduced.visibility === 'hidden' ||
      reduced.opacity === 0 ||
      reduced.animationName === 'none' ||
      reduced.animationTimeline === 'auto' ||
      reduced.animationTimeline === 'none';
    expect(
      suppressedOrStatic,
      'Under prefers-reduced-motion: reduce, scroll-driven progress bar animation must be suppressed or disabled',
    ).toBe(true);
  });

  test('[func] Navigating to a related article works cleanly and resets the reading progress bar at the top', async ({
    page,
    TARGET_URL,
  }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    const firstArticle = await gotoFirstArticle(page, TARGET_URL);

    const relatedLink = page.locator('main section').last().locator('a[href*="/articles/"]').first();
    await relatedLink.scrollIntoViewIfNeeded();
    await expect(relatedLink).toBeVisible();
    await relatedLink.click();

    await expect(page).not.toHaveURL(new RegExp(`/articles/${firstArticle.slug}$`));
    await expect(page.locator('article h1')).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(50);

    const bar = await measureTopProgressBar(page);
    expect(bar, 'Expected reading progress bar on navigated article page').not.toBeNull();
    expect(bar!.progressRatio).toBeLessThan(0.25);
  });

  test('[mwg:optimize-image-priority] Hero image sets fetchpriority="high" without loading="lazy"; below-the-fold related images use loading="lazy" without fetchpriority="low"', async ({
    page,
    TARGET_URL,
  }) => {
    await gotoFirstArticle(page, TARGET_URL);

    const imgAttrs = await page.evaluate(() => {
      const hero = document.querySelector('article figure img');
      const relatedSection = Array.from(document.querySelectorAll('main section')).at(-1);
      const related = relatedSection ? Array.from(relatedSection.querySelectorAll('img')) : [];
      return {
        hero: hero
          ? {
              fetchpriority: hero.getAttribute('fetchpriority')?.toLowerCase() ?? null,
              loading: hero.getAttribute('loading')?.toLowerCase() ?? null,
            }
          : null,
        related: related.map((img) => ({
          fetchpriority: img.getAttribute('fetchpriority')?.toLowerCase() ?? null,
          loading: img.getAttribute('loading')?.toLowerCase() ?? null,
        })),
      };
    });

    expect(imgAttrs.hero, 'Expected hero <img> in article figure').not.toBeNull();
    expect(imgAttrs.hero!.fetchpriority, 'Hero LCP image must have fetchpriority="high"').toBe('high');
    expect(imgAttrs.hero!.loading, 'Hero LCP image must not use loading="lazy"').not.toBe('lazy');

    expect(imgAttrs.related.length).toBeGreaterThanOrEqual(3);
    for (const rel of imgAttrs.related) {
      expect(rel.loading, 'Below-the-fold related article images must use loading="lazy"').toBe('lazy');
      expect(
        rel.fetchpriority,
        'Standard below-the-fold lazy images must not set fetchpriority="low" or "high"',
      ).not.toBe('low');
      expect(rel.fetchpriority).not.toBe('high');
    }
  });

  test('[mwg:defer-rendering-heavy-content] Off-screen lower sections apply content-visibility: auto with contain-intrinsic-size while above-the-fold hero does not', async ({
    page,
    TARGET_URL,
  }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await gotoFirstArticle(page, TARGET_URL);

    const cvCheck = await page.evaluate(() => {
      const heroEl = document.querySelector('article h1, article figure');
      let heroOrAncestorHasCV = false;
      for (let cur: Element | null = heroEl; cur && cur !== document.body; cur = cur.parentElement) {
        if (window.getComputedStyle(cur).contentVisibility === 'auto') {
          heroOrAncestorHasCV = true;
          break;
        }
      }

      const deferredEls = Array.from(document.querySelectorAll('section, footer, article, div')).filter((el) => {
        const style = window.getComputedStyle(el);
        return style.contentVisibility === 'auto';
      });

      const validDeferred = deferredEls.filter((el) => {
        const style = window.getComputedStyle(el);
        const intrinsic = style.containIntrinsicSize || `${style.containIntrinsicWidth} ${style.containIntrinsicHeight}`;
        const hasIntrinsicSize = Boolean(intrinsic && intrinsic !== 'none' && intrinsic !== 'none none');
        return hasIntrinsicSize;
      });

      return {
        heroOrAncestorHasCV,
        deferredCount: deferredEls.length,
        validDeferredCount: validDeferred.length,
      };
    });

    expect(cvCheck.heroOrAncestorHasCV, 'Must not apply content-visibility: auto to above-the-fold hero content').toBe(false);
    expect(cvCheck.deferredCount, 'Expected at least one off-screen lower section with content-visibility: auto').toBeGreaterThan(0);
    expect(
      cvCheck.validDeferredCount,
      'Every content-visibility: auto element must pair with contain-intrinsic-size',
    ).toBe(cvCheck.deferredCount);
  });

  test('[mwg:scroll-progress-indicator] Progress bar uses CSS animation-timeline (scroll()) guarded with @supports and prefers-reduced-motion', async ({
    page,
    TARGET_URL,
  }) => {
    await gotoFirstArticle(page, TARGET_URL);

    const cssCheck = await page.evaluate(() => {
      let hasScrollTimeline = false;
      let hasSupportsGuard = false;
      let hasReducedMotionGuard = false;
      let hasReducedMotionRule = false;

      const walk = (rules: CSSRuleList, inSupports: boolean, inMotion: boolean): void => {
        for (const rule of Array.from(rules)) {
          const text = rule.cssText || '';
          const isMotionRule =
            rule instanceof CSSMediaRule && /prefers-reduced-motion/i.test(rule.conditionText || text);
          if (isMotionRule) {
            hasReducedMotionRule = true;
          }
          const nextSupports =
            inSupports ||
            (rule instanceof CSSSupportsRule && /animation-timeline/i.test(rule.conditionText || text));
          const nextMotion = inMotion || isMotionRule;

          if (rule instanceof CSSStyleRule) {
            const timeline = rule.style.getPropertyValue('animation-timeline') || '';
            if (timeline.includes('scroll(') || timeline.trim().startsWith('--')) {
              hasScrollTimeline = true;
              if (nextSupports) hasSupportsGuard = true;
              if (nextMotion) hasReducedMotionGuard = true;
            }
          }
          if ('cssRules' in rule) {
            walk((rule as CSSGroupingRule).cssRules, nextSupports, nextMotion);
          }
        }
      };

      for (const sheet of Array.from(document.styleSheets)) {
        try {
          walk(sheet.cssRules, false, false);
        } catch {
          // cross-origin sheet
        }
      }

      // Also verify computed animation-timeline on an active element
      const activeTimelineEl = Array.from(document.querySelectorAll('*')).some((el) => {
        const tl = window.getComputedStyle(el).animationTimeline || '';
        return tl.includes('scroll(') || tl.trim().startsWith('--');
      });

      return {
        hasScrollTimeline,
        hasSupportsGuard,
        hasReducedMotionGuard: hasReducedMotionGuard || (hasScrollTimeline && hasReducedMotionRule),
        activeTimelineEl,
      };
    });

    expect(cssCheck.activeTimelineEl, 'Expected an element with a scroll-driven animation-timeline').toBe(true);
    expect(cssCheck.hasScrollTimeline, 'Expected CSS rule setting animation-timeline for scroll progress').toBe(true);
    expect(cssCheck.hasSupportsGuard, 'Expected @supports (animation-timeline: ...) guard').toBe(true);
    expect(cssCheck.hasReducedMotionGuard, 'Expected @media (prefers-reduced-motion: ...) guard').toBe(true);
  });

  test('[mwg:visually-stable-font-fallbacks] Stabilizes the custom Grenze headline font fallback via font-size-adjust or @font-face metric overrides', async ({
    page,
    TARGET_URL,
  }) => {
    await gotoFirstArticle(page, TARGET_URL);

    const fontCheck = await page.evaluate(() => {
      const h1 = document.querySelector('article h1');
      if (!h1) return { fontSizeAdjust: 'none', hasMetricOverrideFallback: false };
      const style = window.getComputedStyle(h1);
      const fontSizeAdjust = style.fontSizeAdjust || 'none';
      const families = style.fontFamily
        .split(',')
        .map((f) => f.trim().replace(/^["']|["']$/g, '').toLowerCase())
        .filter(Boolean);

      let hasMetricOverrideFallback = false;
      const walk = (rules: CSSRuleList): void => {
        for (const rule of Array.from(rules)) {
          if (rule instanceof CSSFontFaceRule) {
            const fam = (rule.style.getPropertyValue('font-family') || '')
              .trim()
              .replace(/^["']|["']$/g, '')
              .toLowerCase();
            if (fam && families.includes(fam)) {
              const cssText = rule.cssText || '';
              const hasSizeAdjust = /size-adjust\s*:/i.test(cssText);
              const hasMetrics = /(ascent-override|descent-override|line-gap-override)\s*:/i.test(cssText);
              if (hasSizeAdjust || hasMetrics) {
                hasMetricOverrideFallback = true;
              }
            }
          }
          if ('cssRules' in rule) {
            walk((rule as CSSGroupingRule).cssRules);
          }
        }
      };

      for (const sheet of Array.from(document.styleSheets)) {
        try {
          walk(sheet.cssRules);
        } catch {
          // cross-origin sheet
        }
      }

      return { fontSizeAdjust, hasMetricOverrideFallback };
    });

    expect(
      fontCheck.fontSizeAdjust !== 'none' || fontCheck.hasMetricOverrideFallback,
      'Expected font-size-adjust (e.g. from-font) or @font-face metric overrides (size-adjust / ascent-override / descent-override) on the article headline font stack',
    ).toBe(true);
  });

  test('[mwg:improve-text-layout-and-legibility] Uses text-wrap: balance on article headings and text-wrap: pretty on body paragraphs', async ({
    page,
    TARGET_URL,
  }) => {
    await gotoFirstArticle(page, TARGET_URL);

    const wrapCheck = await page.evaluate(() => {
      const h1 = document.querySelector('article h1');
      const bodyParas = Array.from(document.querySelectorAll('article .prose p, article p')).filter(
        (p) => (p.textContent?.trim().length ?? 0) > 40,
      );
      return {
        h1Wrap: h1 ? window.getComputedStyle(h1).textWrap : null,
        paraCount: bodyParas.length,
        prettyCount: bodyParas.filter((p) => window.getComputedStyle(p).textWrap === 'pretty').length,
      };
    });

    expect(wrapCheck.h1Wrap, 'Article headline should use text-wrap: balance').toBe('balance');
    expect(wrapCheck.paraCount).toBeGreaterThan(0);
    expect(wrapCheck.prettyCount, 'Article body paragraphs should use text-wrap: pretty').toBeGreaterThan(0);
  });

  test('[reg] Header interactive islands remain functional on article pages', async ({ page, TARGET_URL }) => {
    await gotoFirstArticle(page, TARGET_URL);

    const readingListBtn = getReadingListTrigger(page);
    await expect(readingListBtn).toBeVisible();
    await readingListBtn.click();
    await expect(page.getByText('Your Reading List', { exact: false }).first()).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByText('Your Reading List', { exact: false }).first()).toBeHidden();
  });

  test('[reg] Zero console errors or uncaught page errors across article load and scroll', async ({
    page,
    TARGET_URL,
  }) => {
    const errors = collectPageErrors(page);

    await gotoFirstArticle(page, TARGET_URL);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(page.locator('footer')).toBeVisible();
    expect(errors).toEqual([]);
  });
});
