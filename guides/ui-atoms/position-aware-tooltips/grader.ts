/// <reference types="node" />
import { test, expect } from '@playwright/test';
import * as path from 'path';
import * as fs from 'fs';
import process from 'process';

const targetFilePath = path.resolve(process.env.TARGET_FILE || 'demo.html');
const targetUrl = 'file://' + targetFilePath;

test.describe('Position-Aware Tooltips Grader', () => {

  test('uses Popover API with popovertarget and the popover attribute', async ({ page }) => {
    await page.goto(targetUrl);
    const hasPopoverAttrs = await page.evaluate(() => {
      const trigger = document.querySelector('[popovertarget]');
      if (!trigger) return false;
      const targetId = trigger.getAttribute('popovertarget');
      if (!targetId) return false;
      const popover = document.getElementById(targetId);
      if (!popover) return false;
      return popover.hasAttribute('popover');
    });
    expect(hasPopoverAttrs).toBe(true);
  });

  test('sets role="tooltip" on popover and aria-describedby on trigger pointing to popover ID', async ({ page }) => {
    await page.goto(targetUrl);
    const isValid = await page.evaluate(() => {
      const triggers = Array.from(document.querySelectorAll('[aria-describedby]'));
      return triggers.some((trigger) => {
        const ids = (trigger.getAttribute('aria-describedby') || '').trim().split(/\s+/).filter(Boolean);
        return ids.some((id) => document.getElementById(id)?.getAttribute('role') === 'tooltip');
      });
    });
    expect(isValid).toBe(true);
  });

  test('conditionally polyfills the Popover API or provides a manual fallback', async ({ page }) => {
    await page.addInitScript(() => {
      delete (HTMLElement.prototype as any).popover;
      delete (HTMLElement.prototype as any).showPopover;
      delete (HTMLElement.prototype as any).hidePopover;
      delete (HTMLElement.prototype as any).togglePopover;
    });
    await page.goto(targetUrl);

    // 1. Check if the solution conditionally loaded a polyfill that restored popover
    const hasPolyfill = await page
      .waitForFunction(
        () => HTMLElement.prototype.hasOwnProperty('popover') || 'showPopover' in HTMLElement.prototype,
        undefined,
        { timeout: 800 }
      )
      .then(() => true)
      .catch(() => false);

    if (hasPolyfill) {
      expect(hasPolyfill).toBe(true);
      return;
    }

    // 2. Otherwise accept a working manual fallback:
    // It must feature detect popover support and toggle the tooltip
    const fileContent = fs.existsSync(targetFilePath) ? fs.readFileSync(targetFilePath, 'utf8') : '';
    const hasFeatureCheck = await page.evaluate((source) => {
      const scripts = Array.from(document.querySelectorAll('script')).map(s => s.textContent || '');
      const allText = [source, ...scripts].join('\n');
      return (
        /['"]popover['"]\s*in\s*HTMLElement\.prototype/.test(allText) ||
        /Object\.hasOwn\s*\(\s*HTMLElement\.prototype\s*,\s*['"]popover['"]\s*\)/.test(allText) ||
        allText.includes('hasOwnProperty("popover")') ||
        allText.includes("hasOwnProperty('popover')") ||
        allText.includes('showPopover')
      );
    }, fileContent);
    expect(hasFeatureCheck).toBe(true);

    const trigger = page.locator('#anchor, [popovertarget], [aria-describedby]').first();
    const tooltip = page.locator('#latte-tooltip, #maple-tooltip, #tooltip, [role="tooltip"], [popover]').first();

    const isVisible = async () => {
      return await tooltip.evaluate((el) => {
        const style = window.getComputedStyle(el);
        const isHidden = (el instanceof HTMLElement && el.hidden) || el.hasAttribute('hidden');
        return style.display !== 'none' && style.visibility !== 'hidden' && !isHidden && style.opacity !== '0';
      }).catch(() => false);
    };

    // Try showing via click, then hover/focus
    await trigger.click().catch(() => {});
    let shown = await isVisible();
    if (!shown) {
      await trigger.hover().catch(() => {});
      await trigger.focus().catch(() => {});
      shown = await isVisible();
    }

    // Verify it hides again
    let hidden = false;
    if (shown) {
      await trigger.click().catch(() => {});
      hidden = !(await isVisible());
      if (!hidden) {
        await page.mouse.move(0, 0);
        await page.evaluate(() => (document.activeElement as HTMLElement)?.blur?.());
        await page.mouse.click(10, 10).catch(() => {});
        hidden = !(await isVisible());
      }
    }

    expect(shown && hidden).toBe(true);
  });

  test('uses position-area to define default placement', async ({ page }) => {
    await page.goto(targetUrl);
    const positionArea = await page.evaluate(() => {
      const popover = document.querySelector('[popover]');
      if (!popover) return '';
      const style = window.getComputedStyle(popover) as any;
      return style.positionArea || style.getPropertyValue('position-area') || '';
    });
    expect(positionArea).toMatch(/^(block-start|block-end|inline-start|inline-end|top|bottom|left|right|center)/);
  });

  test('defines fallback positions using position-try-fallbacks', async ({ page }) => {
    await page.goto(targetUrl);
    const fallbacks = await page.evaluate(() => {
      const popover = document.querySelector('[popover]');
      if (!popover) return '';
      const style = window.getComputedStyle(popover) as any;
      return style.positionTryFallbacks || style.getPropertyValue('position-try-fallbacks') || style.positionTry || style.getPropertyValue('position-try') || '';
    });
    expect(fallbacks).not.toBe('');
  });

  test('sets container-type: anchored on the tooltip element', async ({ page }) => {
    await page.goto(targetUrl);
    const containerType = await page.evaluate(() => {
      const popover = document.querySelector('[popover]');
      if (!popover) return '';
      const style = window.getComputedStyle(popover);
      return style.containerType || style.getPropertyValue('container-type') || '';
    });
    expect(containerType).toBe('anchored');
  });

  test('uses @container anchored with fallback to update styles', async ({ page }) => {
    await page.goto(targetUrl);
    const hasContainerRule = await page.evaluate(() => {
      let found = false;
      function processRules(rules: CSSRuleList) {
        for (let i = 0; i < rules.length; i++) {
          const rule = rules[i];
          // Check for container rule or custom CSS rule type 17
          if (rule instanceof CSSContainerRule || rule.type === 17) {
            const containerRule = rule as any;
            if (containerRule.conditionText.includes('anchored') && containerRule.conditionText.includes('fallback')) {
              found = true;
            }
          } else if ((rule as any).cssRules) {
            processRules((rule as any).cssRules);
          }
        }
      }
      for (let j = 0; j < document.styleSheets.length; j++) {
        try {
          const sheet = document.styleSheets[j];
          if (sheet.cssRules) processRules(sheet.cssRules);
        } catch (e) {}
      }
      return found;
    });
    expect(hasContainerRule).toBe(true);
  });

  test('does not style the container element itself directly inside the @container block', async ({ page }) => {
    await page.goto(targetUrl);
    const stylesContainerItself = await page.evaluate(() => {
      const popover = document.querySelector('[popover]');
      if (!popover) return true; // Fail if no popover
      
      let hasContainerRule = false;
      let stylesContainer = false;
      
      function processRules(rules: CSSRuleList) {
        for (let i = 0; i < rules.length; i++) {
          const rule = rules[i];
          if (rule instanceof CSSContainerRule || rule.type === 17) {
            const containerRule = rule as any;
            if (containerRule.conditionText.includes('anchored')) {
              hasContainerRule = true;
              for (let j = 0; j < containerRule.cssRules.length; j++) {
                const subRule = containerRule.cssRules[j];
                if (subRule instanceof CSSStyleRule) {
                  const selector = subRule.selectorText.trim();
                  try {
                    const elements = document.querySelectorAll(selector);
                    for (let k = 0; k < elements.length; k++) {
                      if (elements[k] === popover) {
                        stylesContainer = true;
                      }
                    }
                  } catch (e) {}
                }
              }
            }
          } else if ((rule as any).cssRules) {
            processRules((rule as any).cssRules);
          }
        }
      }
      
      for (let j = 0; j < document.styleSheets.length; j++) {
        try {
          const sheet = document.styleSheets[j];
          if (sheet.cssRules) processRules(sheet.cssRules);
        } catch (e) {}
      }
      
      // If there is no container rule, we return true (fails) because the feature is missing.
      // If there is container rule and it styles the container, return true (fails).
      // Otherwise, return false (passes).
      return !hasContainerRule || stylesContainer;
    });
    expect(stylesContainerItself).toBe(false);
  });

  test('uses pseudo-elements for decorative arrows', async ({ page }) => {
    await page.goto(targetUrl);
    const hasPseudoArrow = await page.evaluate(() => {
      const popover = document.querySelector('[popover]');
      if (!popover) return false;
      
      const elements = [popover, ...Array.from(popover.querySelectorAll('*'))];
      for (const el of elements) {
        const beforeContent = window.getComputedStyle(el, '::before').getPropertyValue('content');
        const afterContent = window.getComputedStyle(el, '::after').getPropertyValue('content');
        
        if ((beforeContent && beforeContent !== 'none' && beforeContent !== 'normal') ||
            (afterContent && afterContent !== 'none' && afterContent !== 'normal')) {
          return true;
        }
      }

      // Check stylesheets as well because headless Chromium may not evaluate CSS anchor-position pseudo-elements dynamically
      for (let j = 0; j < document.styleSheets.length; j++) {
        try {
          const sheet = document.styleSheets[j];
          const checkRules = (rules: CSSRuleList): boolean => {
            for (let i = 0; i < rules.length; i++) {
              const rule = rules[i];
              if (rule instanceof CSSStyleRule && /::(before|after)/.test(rule.selectorText)) {
                const baseSel = rule.selectorText.replace(/::?(before|after).*$/, '').trim();
                if (rule.selectorText.includes('popover') || rule.selectorText.includes('tooltip') || rule.selectorText.includes('arrow') || (popover && baseSel && (() => { try { return popover.matches(baseSel) || !!popover.querySelector(baseSel); } catch { return false; } })())) {
                  return true;
                }
              }
              if ((rule as any).cssRules && checkRules((rule as any).cssRules)) {
                return true;
              }
            }
            return false;
          };
          if (sheet.cssRules && checkRules(sheet.cssRules)) return true;
        } catch {}
      }

      return false;
    });
    expect(hasPseudoArrow).toBe(true);
  });

  test('updates the visual styling and layout when the tooltip flips to a fallback position purely via CSS without JS', async ({ page }) => {
    // Intercept scroll/resize event listeners to verify no JS-based positioning updates are used
    await page.addInitScript(() => {
      (window as any).__jsFlipListenerRegistered = false;
      const originalAddEventListener = window.addEventListener;
      window.addEventListener = function(type: string, _listener: any, _options?: any) {
        if (type === 'scroll' || type === 'resize') {
          (window as any).__jsFlipListenerRegistered = true;
        }
        return originalAddEventListener.apply(this, arguments as any);
      };
    });

    await page.goto(targetUrl);

    expect(await page.locator('[popover]').count()).toBeGreaterThan(0);

    // Ensure enough vertical scroll room above and below the anchor so scrolling
    // it to both viewport edges triggers anchor-position flipping on short pages.
    await page.evaluate(() => {
      const anchor = document.querySelector('#anchor, [popovertarget]') as HTMLElement | null;
      if (!anchor) return;
      const vh = window.innerHeight;
      const initialRect = anchor.getBoundingClientRect();
      const initialAbsTop = initialRect.top + window.scrollY;
      if (initialAbsTop < vh) {
        const currentTop = parseFloat(getComputedStyle(document.body).paddingBlockStart) || 0;
        document.body.style.paddingBlockStart = `${currentTop + Math.ceil(vh - initialAbsTop)}px`;
      }
      const rect = anchor.getBoundingClientRect();
      const absTop = rect.top + window.scrollY;
      const spaceBelow = document.documentElement.scrollHeight - (absTop + rect.height);
      if (spaceBelow < vh) {
        const currentBottom = parseFloat(getComputedStyle(document.body).paddingBlockEnd) || 0;
        document.body.style.paddingBlockEnd = `${currentBottom + Math.ceil(vh - spaceBelow)}px`;
      }
    });

    const readState = () =>
      page.evaluate(() => {
        const popover = document.querySelector('[popover]') as HTMLElement | null;
        const anchor = document.querySelector('#anchor, [popovertarget]') as HTMLElement | null;
        if (!popover || !anchor) return null;

        const pRect = popover.getBoundingClientRect();
        const aRect = anchor.getBoundingClientRect();
        const side =
          pRect.top + pRect.height / 2 < aRect.top + aRect.height / 2 ? 'above' : 'below';

        const readPseudo = (el: Element, pseudo: '::before' | '::after') => {
          const cs = getComputedStyle(el, pseudo);
          if (cs.content === 'none' || cs.content === 'normal') return '';
          return [
            cs.content,
            cs.clipPath,
            cs.transform,
            cs.rotate,
            cs.top,
            cs.bottom,
            cs.left,
            cs.right,
            cs.insetBlockStart,
            cs.insetBlockEnd,
            cs.insetInlineStart,
            cs.insetInlineEnd,
            cs.borderColor,
            cs.borderWidth,
            cs.borderRadius,
            cs.marginBlockStart,
            cs.marginBlockEnd,
            cs.marginInlineStart,
            cs.marginInlineEnd,
          ].join(',');
        };

        const descendants = Array.from(popover.querySelectorAll('*'));
        const pseudoSig = [popover, ...descendants]
          .map((el) => `${readPseudo(el, '::before')};${readPseudo(el, '::after')}`)
          .join('||');
        const innerSig = descendants
          .map((el) => {
            const s = getComputedStyle(el);
            return [
              s.borderRadius,
              s.marginBlockStart,
              s.marginBlockEnd,
              s.marginInlineStart,
              s.marginInlineEnd,
              s.paddingBlockStart,
              s.paddingBlockEnd,
              s.transform,
              s.clipPath,
            ].join(',');
          })
          .join('||');

        const hasRunningTransition =
          typeof popover.getAnimations === 'function' &&
          popover
            .getAnimations({ subtree: true })
            .some(
              (a) =>
                a.playState === 'running' &&
                a.effect?.getComputedTiming().iterations !== Infinity,
            );

        return {
          side,
          styleSig: `${pseudoSig}###${innerSig}`,
          hasRunningTransition,
        };
      });

    const isOpen = await page
      .locator('[popover]')
      .first()
      .evaluate((el) => el.matches(':popover-open'))
      .catch(() => false);
    if (!isOpen) {
      await page.locator('[popovertarget]').first().click();
    }

    await page
      .locator('#anchor, [popovertarget]')
      .first()
      .evaluate((el) => el.scrollIntoView({ block: 'end', behavior: 'instant' }));

    let prevBefore: { side: string; styleSig: string } | null = null;
    let before: { side: string; styleSig: string } | null = null;
    await expect.poll(async () => {
      const current = await readState();
      if (!current || current.hasRunningTransition) {
        prevBefore = null;
        return false;
      }
      const settled =
        prevBefore !== null &&
        current.side === prevBefore.side &&
        current.styleSig === prevBefore.styleSig;
      prevBefore = { side: current.side, styleSig: current.styleSig };
      if (settled) before = prevBefore;
      return settled;
    }, { intervals: [50, 50, 100] }).toBe(true);
    expect(before).not.toBeNull();

    await page
      .locator('#anchor, [popovertarget]')
      .first()
      .evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
    await expect.poll(async () => {
      const after = await readState();
      return Boolean(after && before && after.side !== before.side && after.styleSig !== before.styleSig);
    }).toBe(true);

    const jsListenerRegistered = await page.evaluate(() =>
      Boolean((window as any).__jsFlipListenerRegistered),
    );
    expect(jsListenerRegistered).toBe(false);
  });

});
