import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { dashboardDir } from '../../core/paths.ts';

const GOOGLE_HOSTS = /https:\/\/[^/]*(googleapis\.com|cloud\.google\.com|accounts\.google\.com)\//;
const GSI_SCRIPT = 'https://accounts.google.com/gsi/client';

const fixtureDataPath = path.join(dashboardDir, 'legacy-scan', 'fixtures', 'data.json');
const signedInFixturePath = path.join(dashboardDir, 'legacy-scan', 'fixtures', 'signed-in.json');

const publicDataJson = JSON.parse(fs.readFileSync(fixtureDataPath, 'utf8'));
const signedInDataJson = JSON.parse(fs.readFileSync(signedInFixturePath, 'utf8'));

/**
 * Blocks Google hosts and records any outbound requests to them.
 * @param {import('@playwright/test').Page} page
 * @param {{ token?: string }} [options]
 */
async function setupGoogleGuard(page, options = {}) {
  /** @type {string[]} */
  const googleRequests = [];
  await page.context().addInitScript((t) => {
    if (t) localStorage.setItem('gcs_access_token', t);
    else localStorage.removeItem('gcs_access_token');
    /** @type {any} */ (window).google = {
      accounts: {
        oauth2: {
          initTokenClient: (/** @type {{ callback: (r: { access_token: string }) => void }} */ cfg) => ({
            requestAccessToken() {
              cfg.callback({ access_token: 'fresh-token' });
            },
          }),
        },
      },
    };
  }, options.token ?? '');

  await page.context().route(GOOGLE_HOSTS, (route) => {
    if (route.request().url() !== GSI_SCRIPT) {
      googleRequests.push(route.request().url());
    }
    return route.abort();
  });

  return { googleRequests };
}

test.describe('Legacy Code Scan dashboard page (/legacy-scan/)', () => {
  test('public view renders qualified rules, precision map, small-sample marks, and makes zero Google requests', async ({
    page,
  }) => {
    const { googleRequests } = await setupGoogleGuard(page);
    await page.goto('/legacy-scan/?source=public');

    await expect(page.locator('h1.hero-heading')).toContainText('Legacy code scan');
    await expect(page.locator('#tier-badge')).toHaveText('Public rules');
    await expect(page.locator('#auth-btn')).toBeHidden();

    // Headline distinguishes rules clearing the bar from rules shipping by default, and populates corpus counts from data
    await expect(page.locator('#stat-qualified')).toHaveText(
      `${publicDataJson.headline.shippingClearingBarRules} clear the bar · ${publicDataJson.headline.shippingRules} ship by default`,
    );
    await expect(page.locator('#stat-corpus')).toHaveText(
      `${publicDataJson.corpusSummary.heldOutFiles.toLocaleString()} files · ${publicDataJson.corpusSummary.heldOutRepos.toLocaleString()} repos`,
    );

    // All default-shipping rules render in the table and on the precision map
    await expect(page.locator('#xp-tbody tr[data-id]')).toHaveCount(publicDataJson.rules.length);
    await expect(page.locator('#xp-map circle.dot')).toHaveCount(publicDataJson.rules.length);

    // Below-the-bar shipping rules get a visible chip in the table and a distinct haloed dot on the map
    const expectedBelowBarCount = publicDataJson.rules.filter(
      (/** @type {any} */ r) => !r.clearsQualificationBar,
    ).length;
    expect(expectedBelowBarCount).toBeGreaterThan(0);
    await expect(page.locator('#xp-tbody .chip-below-bar')).toHaveCount(expectedBelowBarCount);
    await expect(page.locator('#xp-map circle.dot.below-bar')).toHaveCount(expectedBelowBarCount);
    await expect(page.locator('#xp-map circle.dot-halo')).toHaveCount(expectedBelowBarCount);

    // Small-sample badge renders on rare-pattern rules (n = 5..9)
    const smallSampleChips = page.locator('#xp-tbody .chip', { hasText: /small sample/ });
    const expectedSmallCount = publicDataJson.rules.filter(
      (/** @type {any} */ r) => r.smallSample,
    ).length;
    await expect(smallSampleChips).toHaveCount(expectedSmallCount);

    // Expand "How this is measured" and verify fact-checked sections
    const methodDetails = page.locator('#method-details');
    await expect(methodDetails).not.toHaveAttribute('open', '');
    await expect(methodDetails.locator('.method-summary-title')).toContainText(
      "How this is measured, and what it doesn't cover",
    );
    await methodDetails.locator('summary').click();
    await expect(methodDetails).toHaveAttribute('open', '');
    await expect(page.locator('#method-ho-files')).toHaveText(
      publicDataJson.corpusSummary.heldOutFiles.toLocaleString(),
    );
    await expect(page.locator('#method-ho-repos')).toHaveText(
      publicDataJson.corpusSummary.heldOutRepos.toLocaleString(),
    );
    await expect(methodDetails).toContainText(
      `${publicDataJson.headline.publishedFeatureGuides} published feature guides`,
    );
    await expect(methodDetails).toContainText('A shipping rule can fall below the bar on re-measurement');
    await expect(methodDetails).toContainText('Findings the verifier keeps have not been human-checked');
    await expect(methodDetails).toContainText('SCSS');

    // Clicking the "Below the bar" lens filters to only the below-bar shipping rules
    const expectedChangedCount = publicDataJson.rules.filter(
      (/** @type {any} */ r) => !r.provenance.matchesMainOrPr,
    ).length;
    if (expectedChangedCount === 0) {
      await expect(page.locator('#xp-lens-buttons button[data-lens="changed"]')).toHaveCount(0);
    }
    await page.locator('#xp-lens-buttons button[data-lens="belowBar"]').click();
    await expect(page.locator('#xp-tbody tr[data-id]')).toHaveCount(expectedBelowBarCount);
    await expect(page.locator('#xp-list-title')).toContainText(
      `Below the bar · ${expectedBelowBarCount} rules`,
    );

    expect(googleRequests).toEqual([]);
  });

  test('clicking a rule guide link resolves HTTP 200 to guide.html?guide=<id>', async ({ page }) => {
    const { googleRequests } = await setupGoogleGuard(page);
    await page.goto('/legacy-scan/?source=public&rules=example-toggle');

    const guideLink = page.locator('#xp-selected-detail a[href="../guide.html?guide=example-toggle"]');
    await expect(guideLink).toBeVisible();

    const [response] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/guide.html?guide=example-toggle')),
      guideLink.click(),
    ]);
    expect(response.status()).toBe(200);
    await expect(page).toHaveURL(/\/guide\.html\?guide=example-toggle$/);
    await expect(page.locator('#guide-name-header')).toHaveText('example-toggle');
    expect(googleRequests).toEqual([]);
  });

  test('?show_login=true reveals Sign in with Google button on /legacy-scan/', async ({ page }) => {
    await setupGoogleGuard(page);
    await page.goto('/legacy-scan/?source=public&show_login=true');
    await expect(page.locator('#auth-btn')).toBeVisible();
    await expect(page.locator('#auth-btn')).toContainText('Sign in');
  });

  test('addressable URL state (?rules=example-toggle,example-scroll/js and ?guide=example-scroll) filters rules and shows inline detail + provenance', async ({
    page,
  }) => {
    const { googleRequests } = await setupGoogleGuard(page);
    await page.goto('/legacy-scan/?source=public&rules=example-toggle,example-scroll/js');

    await expect(page.locator('#xp-url-banner')).toBeVisible();
    await expect(page.locator('#xp-url-banner')).toContainText('Filtered to 2 rules');
    await expect(page.locator('#xp-tbody tr[data-id]')).toHaveCount(2);

    // Inline selected detail panel is automatically visible for PR links
    const selectedPanel = page.locator('#xp-selected-detail');
    await expect(selectedPanel).toBeVisible();
    await expect(selectedPanel.locator('[data-selected-rule="example-toggle"]')).toContainText('✓ Matches main');
    await expect(selectedPanel.locator('[data-selected-rule="example-scroll/js"]')).toContainText(
      '✓ Matches main',
    );
    await expect(selectedPanel.locator('[data-selected-rule="example-scroll/js"]')).toContainText(
      'Below the bar',
    );
    await expect(selectedPanel.locator('[data-selected-rule="example-scroll/js"]')).toContainText(
      'post-verifier 85.7% < 90% bar',
    );

    // Clicking "Show all rules" restores the full table
    await page.locator('#xp-clear-url-filter').click();
    await expect(page.locator('#xp-url-banner')).toBeHidden();
    await expect(page.locator('#xp-tbody tr[data-id]')).toHaveCount(publicDataJson.rules.length);

    // Filtering by ?guide=example-scroll shows the guide's rules and inline detail
    await page.goto('/legacy-scan/?source=public&guide=example-scroll');
    await expect(page.locator('#xp-url-banner')).toBeVisible();
    await expect(page.locator('#xp-url-banner')).toContainText('example-scroll');
    await expect(page.locator('#xp-selected-detail')).toBeVisible();

    // Clicking a lens clears the active guide filter
    await page.locator('#xp-lens-buttons button[data-lens="all"]').click();
    await expect(page.locator('#xp-url-banner')).toBeHidden();
    await expect(page.locator('#xp-tbody tr[data-id]')).toHaveCount(publicDataJson.rules.length);

    // Clicking a row opens the <dialog id="rule-detail"> modal
    await page.locator('#xp-tbody tr[data-id="example-scroll/js"]').click();
    const dialog = page.locator('#rule-detail');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Keep when');
    await expect(dialog).toContainText('Drop when');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    expect(googleRequests).toEqual([]);
  });

  test('signed-in mode renders SignedInLegacyScanExport shape (KEEP/DROP, timeline, calibration, zero-rule guides, disagreement badge, map tooltip)', async ({
    page,
  }) => {
    await setupGoogleGuard(page, { token: 'googler-token' });
    /** @type {string[]} */
    const authHeaders = [];

    await page.context().route(/storage\.googleapis\.com/, (route) => {
      authHeaders.push(route.request().headers()['authorization'] ?? '');
      const url = new URL(route.request().url());
      const object = decodeURIComponent(url.pathname.replace(/^.*\/o\//, ''));
      if (object === 'legacy-scan/signed-in.json') {
        return route.fulfill({ json: signedInDataJson });
      }
      return route.fulfill({ status: 404, body: 'not found' });
    });

    await page.goto('/legacy-scan/?source=remote');
    await expect(page.locator('#tier-badge')).toHaveText('Signed-in view');
    await expect(page.locator('#xp-units')).toBeVisible();
    await expect(page.locator('#xp-tree-section')).toBeVisible();
    expect(authHeaders).toContain('Bearer googler-token');

    // Experimental rules render in signed-in view
    await expect(page.locator('#xp-tbody tr[data-id="example-exp-close"]')).toBeVisible();
    await expect(page.locator('#xp-tbody tr[data-id="example-exp-zero"]')).toBeVisible();

    // Hovering a map dot displays next-step text in the tooltip
    await page.locator('#xp-map circle.dot[data-id="example-toggle"]').focus();
    await expect(page.locator('#xp-tip')).toContainText(/Margin|Thin margin/);

    // Shipping rule with statusDisposition='disagrees' displays Status disagreement badge in detail dialog
    await page.locator('#xp-tbody tr[data-id="example-scroll/js"]').click();
    const dialog = page.locator('#rule-detail');
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('.detail-badges')).toContainText('Status disagreement');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    // KEEP + DROP + disagreed + humanVerdict + timeline commit link + ledger description/citation render on example-toggle
    await page.locator('#xp-tbody tr[data-id="example-toggle"]').click();
    await expect(dialog).toBeVisible();
    const evidence = dialog.locator('#rule-detail-evidence');
    await expect(evidence).toContainText('verifier kept');
    await expect(evidence).toContainText('verifier dropped');
    await expect(evidence).toContainText('judges disagreed');
    await expect(evidence).toContainText('human check: right');
    await expect(
      evidence.locator('.evidence-timeline a[href*="/commit/24975dc8dc6dee22ce477b5b5bcbe0251b4ab5e8"]'),
    ).toBeVisible();
    await expect(evidence.locator('.evidence-timeline')).toContainText('Promoted to qualified');
    await expect(evidence.locator('.evidence-timeline')).toContainText('Citation:');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    // Calibrated rule with waveMatchesCurrentMeasurement=false shows wave mismatch warning
    await page.locator('#xp-tbody tr[data-id="example-dialog"]').click();
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Scoped to Wave');
    await expect(dialog).toContainText('(not mixed)');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    // Funnel tree node click clears an active guide filter
    await page.locator('#xp-guide-select').selectOption('example-toggle');
    await expect(page.locator('#xp-url-banner')).toBeVisible();
    await page.locator('#xp-tree button[data-node="rules-all"]').click();
    await expect(page.locator('#xp-url-banner')).toBeHidden();

    // Guides view: #xp-guide-filter is hidden and clicking a zero-rule retired guide opens the guide detail dialog
    await expect(page.locator('#xp-guide-filter')).toBeVisible();
    await page.locator('#xp-units button[data-unit="guides"]').click();
    await expect(page.locator('#xp-guide-filter')).toBeHidden();
    const retiredGuideId = signedInDataJson.guides.retired[0].guideId;
    await page.locator(`#xp-tbody tr[data-guide="${retiredGuideId}"]`).click();
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('#rule-detail-title')).toHaveText(retiredGuideId);
    await expect(dialog.locator('#rule-detail-body')).toContainText('Retired');
    await expect(dialog.locator('#rule-detail-body')).toContainText('Rules');
    await expect(dialog.locator('#rule-detail-body')).toContainText('none');
    await expect(dialog.locator(`#rule-detail-body a[href="../guide.html?guide=${retiredGuideId}"]`)).toBeVisible();
    await page.keyboard.press('Escape');
    // Still in Guides view, not dumped to an empty Rules table
    await expect(page.locator('#xp-units button[data-unit="guides"]')).toHaveAttribute('aria-pressed', 'true');

    // Selecting a guide via #xp-guide-select while in Guides view switches back to Rules and filters the table
    await page.locator('#xp-guide-select').evaluate((el) => {
      const sel = /** @type {HTMLSelectElement} */ (el);
      sel.value = 'example-toggle';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await expect(page.locator('#xp-units button[data-unit="rules"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#xp-guide-filter')).toBeVisible();
    await expect(page.locator('#xp-tbody tr[data-id="example-toggle"]')).toBeVisible();
    await expect(page.locator('#xp-tbody tr[data-guide]')).toHaveCount(0);
  });

  test('remote mode surfaces non-auth 404 visibly instead of silently falling back, while 403 falls back to public', async ({
    page,
  }) => {
    await setupGoogleGuard(page, { token: 'googler-token' });

    // Non-auth 404 must surface visibly via #xp-load-error
    await page.context().route(/storage\.googleapis\.com/, (route) => {
      return route.fulfill({ status: 404, body: 'not found' });
    });

    await page.goto('/legacy-scan/?source=remote');
    const errBanner = page.locator('#xp-load-error');
    await expect(errBanner).toBeVisible();
    await expect(errBanner).toContainText('Could not load legacy-scan data');
    await expect(errBanner).toContainText('404');
    await expect(page.locator('#stat-qualified')).toHaveText('–');
    await expect(page.locator('#explorer')).toBeHidden();

    // Auth rejection (403) falls back cleanly to public ./data.json
    await page.context().unroute(/storage\.googleapis\.com/);
    await page.context().route(/storage\.googleapis\.com/, (route) => {
      return route.fulfill({ status: 403, body: 'forbidden' });
    });

    await page.goto('/legacy-scan/?source=remote');
    await expect(page.locator('#xp-load-error')).toHaveCount(0);
    await expect(page.locator('#tier-badge')).toHaveText('Public rules');
    await expect(page.locator('#xp-tbody tr[data-id]')).toHaveCount(publicDataJson.rules.length);

    // Fallback network error or malformed JSON after 403 renders #xp-load-error cleanly without unhandled rejection
    /** @type {string[]} */
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(String(err)));
    await page.route(/\/legacy-scan\/data\.json\b/, (route) => {
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{bad-json' });
    });

    await page.goto('/legacy-scan/?source=remote');
    await expect(page.locator('#xp-load-error')).toBeVisible();
    await expect(page.locator('#xp-load-error')).toContainText('Could not load legacy-scan data');
    expect(pageErrors).toEqual([]);
  });

  test('local mode throws immediately when /api/legacy-scan fails instead of falling through to ./data.json', async ({
    page,
  }) => {
    await setupGoogleGuard(page);
    let dataJsonRequested = false;
    await page.route(/\/api\/legacy-scan\b/, (route) => {
      return route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'local signed-in endpoint failed' }),
      });
    });
    await page.route(/\/legacy-scan\/data\.json\b/, (route) => {
      dataJsonRequested = true;
      return route.fulfill({ json: publicDataJson });
    });

    await page.goto('/legacy-scan/?source=local');
    const errBanner = page.locator('#xp-load-error');
    await expect(errBanner).toBeVisible();
    await expect(errBanner).toContainText('local signed-in endpoint failed');
    await expect(page.locator('#explorer')).toBeHidden();
    expect(dataJsonRequested).toBe(false);
  });

  test('hover-card fallback cancels pending showTimer when clicking a rule opens the modal', async ({
    page,
  }) => {
    await setupGoogleGuard(page);
    // Force the JS hover-card fallback path (browsers without interestForElement)
    await page.addInitScript(() => {
      delete /** @type {any} */ (HTMLButtonElement.prototype).interestForElement;
    });

    await page.goto('/legacy-scan/?source=public');
    const trigger = page.locator('#xp-tbody tr[data-id="example-toggle"] .rule-link');
    await trigger.hover();
    await trigger.click();

    const dialog = page.locator('#rule-detail');
    await expect(dialog).toBeVisible();
    // Wait past the 300ms fallback SHOW_DELAY_MS; the hover popover must stay closed over the modal
    await page.waitForTimeout(450);
    const cardOpen = await page.locator('#rule-card').evaluate((el) => el.matches(':popover-open'));
    expect(cardOpen).toBe(false);
  });

  test('renders cleanly in both light and dark color schemes without horizontal overflow, and serves pipeline-overview.html', async ({
    page,
  }) => {
    const { googleRequests } = await setupGoogleGuard(page);

    for (const scheme of /** @type {const} */ (['light', 'dark'])) {
      await page.emulateMedia({ colorScheme: scheme });
      for (const viewport of [
        { width: 1280, height: 800 },
        { width: 390, height: 844 },
      ]) {
        await page.setViewportSize(viewport);
        await page.goto('/legacy-scan/?source=public');
        await expect(page.locator('#xp-map')).toBeVisible();
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth,
        );
        expect(overflow, `horizontal overflow in ${scheme} mode at ${viewport.width}px`).toBe(false);
      }
    }

    // Navigate to pipeline-overview.html via header link
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/legacy-scan/?source=public');
    await page.locator('a.header-link[href="pipeline-overview.html"]').click();
    await expect(page).toHaveURL(/\/legacy-scan\/pipeline-overview\.html$/);
    await expect(page.locator('h1')).toContainText('How a guide becomes a finding you can trust');
    expect(googleRequests).toEqual([]);
  });
});
