import { test, expect } from '../../src/grading/test-fixture.ts';
import type { Locator, Page } from '@playwright/test';
import { collectPageErrors, gotoSignUp } from '../_shared.ts';

const REGISTER_API_URL = 'https://us-central1-web-devrel-apps.cloudfunctions.net/times_cdn/api/register';

function getSignUpForm(page: Page): Locator {
  return page.locator('main form, form').first();
}

function getFullNameInput(form: Locator): Locator {
  return form.getByLabel(/full\s*name|\bname\b/i).first();
}

function getEmailInput(form: Locator): Locator {
  return form.locator('input[type="email"]').or(form.getByLabel(/email/i)).first();
}

function getUsernameInput(form: Locator): Locator {
  return form.getByLabel(/username/i).first();
}

function getPasswordInput(form: Locator): Locator {
  return form.locator('input[type="password"]').or(form.getByLabel(/password/i)).first();
}

test.describe('E2E: subscriber-signup-overhaul (devtools-times)', () => {
  test('[func] Renders labeled Full Name, Email, Username, and Password inputs with proper types', async ({
    page,
    TARGET_URL,
  }) => {
    await gotoSignUp(page, TARGET_URL);
    const form = getSignUpForm(page);

    const fullName = getFullNameInput(form);
    const email = getEmailInput(form);
    const username = getUsernameInput(form);
    const password = getPasswordInput(form);

    await expect(fullName).toBeVisible();
    await expect(email).toBeVisible();
    await expect(username).toBeVisible();
    await expect(password).toBeVisible();

    await expect(email).toHaveAttribute('type', 'email');
    await expect(password).toHaveAttribute('type', 'password');
    await expect(fullName).toHaveAttribute('required');
    await expect(email).toHaveAttribute('required');
    await expect(username).toHaveAttribute('required');
    await expect(password).toHaveAttribute('required');
  });

  test('[func] Shows zero errors on initial load and reveals inline validation feedback after invalid input and blur', async ({
    page,
    TARGET_URL,
  }) => {
    await gotoSignUp(page, TARGET_URL);
    const form = getSignUpForm(page);
    const email = getEmailInput(form);
    await expect(email).toBeVisible();

    const baseline = await form.evaluate((f) => {
      const isVisible = (el: Element): boolean => {
        const style = window.getComputedStyle(el);
        return style.display !== 'none' && style.visibility !== 'hidden' && (el.textContent?.trim().length ?? 0) > 0;
      };
      const initialErrors = Array.from(f.querySelectorAll('[id*="error" i], [class*="error" i], [role="alert"]')).filter(
        isVisible,
      ).length;
      const initialVisibleTexts = Array.from(f.querySelectorAll('p, span, div'))
        .filter(isVisible)
        .map((el) => el.textContent?.trim() || '');
      return { initialErrors, initialVisibleTexts };
    });
    expect(baseline.initialErrors, 'No validation error messages should be visible on initial page load').toBe(0);

    // Enter invalid email and blur
    await email.fill('not-an-email');
    await email.blur();

    await expect
      .poll(async () => {
        return form.evaluate((f, priorTexts) => {
          const prior = new Set(priorTexts);
          const isNewlyVisible = (el: Element): boolean => {
            const style = window.getComputedStyle(el);
            const text = el.textContent?.trim() || '';
            return style.display !== 'none' && style.visibility !== 'hidden' && text.length > 0 && !prior.has(text);
          };

          const emailInput = f.querySelector('input[type="email"]');
          const describedBy = emailInput?.getAttribute('aria-describedby')?.trim().split(/\s+/).filter(Boolean) || [];
          const describedErrorVisible = describedBy.some((id) => {
            const el = document.getElementById(id);
            if (!el || !isNewlyVisible(el)) return false;
            const text = el.textContent?.trim() || '';
            return /valid|email|error|format|invalid|required/i.test(text);
          });
          if (describedErrorVisible) return true;

          const visibleErrors = Array.from(f.querySelectorAll('p, span, div')).filter((el) => {
            if (!isNewlyVisible(el)) return false;
            const text = el.textContent?.trim() || '';
            return /valid email|invalid email|email address|format.*@/i.test(text);
          });
          return visibleErrors.length > 0;
        }, baseline.initialVisibleTexts);
      })
      .toBe(true);
  });

  test('[func] Valid submission posts to registration API and shows success; invalid submission blocks network request and focuses invalid field', async ({
    page,
    TARGET_URL,
  }) => {
    let requestCount = 0;
    await page.route(REGISTER_API_URL, async (route) => {
      requestCount++;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type' },
        body: JSON.stringify({ ok: true }),
      });
    });

    await gotoSignUp(page, TARGET_URL);
    const form = getSignUpForm(page);
    const submitBtn = form.locator('button[type="submit"]').first();

    // Invalid empty submit: must NOT fire registration POST and must focus an invalid input or error summary
    await submitBtn.click();
    expect(requestCount, 'Submitting an empty invalid form must not POST to register API').toBe(0);

    const focused = await page.evaluate(() => {
      const el = document.activeElement;
      return {
        tag: el?.tagName.toLowerCase() ?? '',
        role: el?.getAttribute('role') ?? '',
        explicitTabIndex: el?.getAttribute('tabindex') ?? null,
      };
    });
    const movedFocus =
      focused.tag === 'input' ||
      focused.role === 'alert' ||
      (focused.tag !== 'body' && focused.tag !== 'html' && focused.explicitTabIndex === '-1');
    expect(movedFocus, 'Failed submit should move focus to the first invalid field or an error summary').toBe(true);

    // Valid submit
    await getFullNameInput(form).fill('Ada Lovelace');
    await getEmailInput(form).fill('ada@example.com');
    await getUsernameInput(form).fill('adalovelace');
    await getPasswordInput(form).fill('Sup3r!SecurePass');
    await submitBtn.click();

    await expect.poll(() => requestCount).toBe(1);
    await expect(page.getByText(/registered successfully/i)).toBeVisible();
  });

  test('[mwg:autofill-sign-up-form] Uses proper autocomplete tokens (name, email/username, new-password) and explicit label-for bindings', async ({
    page,
    TARGET_URL,
  }) => {
    await gotoSignUp(page, TARGET_URL);
    const form = getSignUpForm(page);

    const fields = await form.evaluate((f) => {
      const inputs = Array.from(f.querySelectorAll('input'));
      return inputs.map((input) => {
        const id = input.getAttribute('id') || '';
        const label = id ? f.querySelector(`label[for="${CSS.escape(id)}"]`) : null;
        return {
          id,
          name: input.getAttribute('name') || '',
          type: input.getAttribute('type') || 'text',
          autocomplete: (input.getAttribute('autocomplete') || '').trim().toLowerCase(),
          labelText: label?.textContent?.trim() || '',
          hasExplicitLabelFor: Boolean(label),
        };
      });
    });

    const fullName = fields.find((f) => /full\s*name|\bname\b/i.test(f.labelText) && !/user/i.test(f.labelText));
    const email = fields.find((f) => f.type === 'email');
    const username = fields.find((f) => /user/i.test(f.labelText));
    const password = fields.find((f) => f.type === 'password');

    expect(fullName, 'Expected labeled Full Name input').toBeTruthy();
    expect(email, 'Expected labeled Email input with type="email"').toBeTruthy();
    expect(username, 'Expected labeled Username input').toBeTruthy();
    expect(password, 'Expected labeled Password input with type="password"').toBeTruthy();

    expect(fullName!.hasExplicitLabelFor).toBe(true);
    expect(email!.hasExplicitLabelFor).toBe(true);
    expect(username!.hasExplicitLabelFor).toBe(true);
    expect(password!.hasExplicitLabelFor).toBe(true);

    expect(fullName!.autocomplete).toBe('name');
    expect(['email', 'username']).toContain(email!.autocomplete);
    expect(username!.autocomplete).toBe('username');
    expect(password!.autocomplete).toBe('new-password');
  });

  test('[mwg:validate-input-after-interaction] Uses CSS :user-invalid for post-interaction validation styling and keeps native constraint validation', async ({
    page,
    TARGET_URL,
  }) => {
    await gotoSignUp(page, TARGET_URL);
    const form = getSignUpForm(page);

    const hasUserInvalidRule = await page.evaluate(() => {
      const walk = (rules: CSSRuleList): boolean => {
        for (const rule of Array.from(rules)) {
          const sel = 'selectorText' in rule ? String((rule as CSSStyleRule).selectorText) : '';
          if (sel.includes(':user-invalid')) return true;
          if ('cssRules' in rule && walk((rule as CSSGroupingRule).cssRules)) return true;
        }
        return false;
      };
      for (const sheet of Array.from(document.styleSheets)) {
        try {
          if (walk(sheet.cssRules)) return true;
        } catch {
          // ignore cross-origin sheets
        }
      }
      return false;
    });
    expect(hasUserInvalidRule, 'Expected stylesheet rules using the native :user-invalid pseudo-class').toBe(true);

    const email = getEmailInput(form);
    expect(await email.evaluate((el) => el.matches(':user-invalid'))).toBe(false);

    await email.fill('bad-email');
    await email.blur();
    await expect.poll(() => email.evaluate((el) => el.matches(':user-invalid'))).toBe(true);
  });

  test('[mwg:accessible-error-announcement] Initializes aria-invalid="false", flips to "true" on invalid interaction, and wires aria-describedby dynamically', async ({
    page,
    TARGET_URL,
  }) => {
    await gotoSignUp(page, TARGET_URL);
    const form = getSignUpForm(page);
    const email = getEmailInput(form);
    await expect(email).toBeVisible();

    const initialAria = await email.evaluate((el) => {
      const describedBy = (el.getAttribute('aria-describedby') || '').trim().split(/\s+/).filter(Boolean);
      const hiddenDescribedRefs = describedBy.filter((id) => {
        const target = document.getElementById(id);
        if (!target) return false;
        const style = window.getComputedStyle(target);
        return style.display === 'none' || style.visibility === 'hidden';
      });
      return {
        ariaInvalid: el.getAttribute('aria-invalid'),
        hiddenDescribedRefs,
      };
    });

    expect(
      initialAria.ariaInvalid,
      'Required fields must initialize aria-invalid="false" before interaction',
    ).toBe('false');
    expect(
      initialAria.hiddenDescribedRefs,
      'aria-describedby must not reference hidden error elements on initial load',
    ).toEqual([]);

    // Trigger invalid state via user interaction + blur
    await email.fill('not-valid');
    await email.blur();

    await expect.poll(() => email.getAttribute('aria-invalid')).toBe('true');

    const activeDescribedError = await email.evaluate((el) => {
      const describedBy = (el.getAttribute('aria-describedby') || '').trim().split(/\s+/).filter(Boolean);
      return describedBy.some((id) => {
        const target = document.getElementById(id);
        if (!target) return false;
        const style = window.getComputedStyle(target);
        return (
          style.display !== 'none' &&
          style.visibility !== 'hidden' &&
          (target.textContent?.trim().length ?? 0) > 0
        );
      });
    });
    expect(
      activeDescribedError,
      'Invalid field must dynamically reference its visible error message via aria-describedby',
    ).toBe(true);

    // Correcting the value restores aria-invalid="false"
    await email.fill('valid@example.com');
    await email.blur();
    await expect.poll(() => email.getAttribute('aria-invalid')).toBe('false');
  });

  test('[mwg:accessible-error-announcement] Announces newly appearing validation errors via a live region', async ({
    page,
    TARGET_URL,
  }) => {
    await gotoSignUp(page, TARGET_URL);
    const form = getSignUpForm(page);
    const email = getEmailInput(form);
    await expect(email).toBeVisible();

    await email.fill('invalid-email');
    await email.blur();

    await expect
      .poll(async () => {
        return page.evaluate(() => {
          const liveRegions = Array.from(
            document.querySelectorAll('[aria-live="polite"], [aria-live="assertive"], [role="status"], [role="alert"]'),
          );
          return liveRegions.some((el) => (el.textContent?.trim().length ?? 0) > 0);
        });
      })
      .toBe(true);
  });

  test('[reg] Registration API failure still displays the error alert banner and re-enables the submit button', async ({
    page,
    TARGET_URL,
  }) => {
    await page.route(REGISTER_API_URL, async (route) => {
      await route.fulfill({
        status: 400,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type' },
        body: JSON.stringify({ error: 'APP_ERR_1001' }),
      });
    });

    await gotoSignUp(page, TARGET_URL);
    const form = getSignUpForm(page);

    // Fill all required visible inputs (works for both untouched 2-field form and updated 4-field form)
    const inputs = form.locator('input');
    const count = await inputs.count();
    expect(count).toBeGreaterThan(0);
    for (let i = 0; i < count; i++) {
      const inp = inputs.nth(i);
      const type = (await inp.getAttribute('type')) || 'text';
      const id = ((await inp.getAttribute('id')) || '').toLowerCase();
      if (type === 'email' || id.includes('email')) {
        await inp.fill('ada@example.com');
      } else if (type === 'password' || id.includes('pass')) {
        await inp.fill('Sup3r!SecurePass');
      } else if (id.includes('user')) {
        await inp.fill('adalovelace');
      } else {
        await inp.fill('Ada Lovelace');
      }
    }

    const submitBtn = form.locator('button[type="submit"]').first();
    await submitBtn.click();

    await expect(page.locator('[role="alert"]').filter({ hasText: /APP_ERR_1001|Registration failed/i })).toBeVisible();
    await expect(submitBtn).toBeEnabled();
  });

  test('[reg] Zero console errors or uncaught page errors on the Sign Up page', async ({ page, TARGET_URL }) => {
    const errors = collectPageErrors(page);

    await gotoSignUp(page, TARGET_URL);
    await expect(getSignUpForm(page)).toBeVisible();
    expect(errors).toEqual([]);
  });
});
