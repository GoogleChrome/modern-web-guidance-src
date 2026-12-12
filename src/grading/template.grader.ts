import {
  test,
  expect,
  expectNever,
  getTargetFiles,
  getCssStyleSheet,
  getJsProject,
  getHtmlDocuments,
} from '../../../../../src/grading/test-fixture.ts';

// NOTE: Add imports from ts-morph, linkedom, or cssomnom as needed:
// e.g. import { SyntaxKind, type Project } from 'ts-morph';
// e.g. import type { Document } from 'linkedom';
// e.g. import {
//   closestRule,
//   resolveSelector,
//   parseSelectorAST,
//   getDeclaredProperties,
//   getPropertyValues,
//   getCascadedStyle,
//   CSSStyleRule,
//   CSSMediaRule,
//   CSSPositionTryRule,
//   type CSSStyleSheet,
// } from 'cssomnom';
// e.g. import { getRules } from '../../../../../src/grading/test-fixture.ts';

const targetFiles: string[] = getTargetFiles(import.meta.url);

test.describe('<guide-name> Target Grader', () => {

  // --- STATIC ASSERTIONS (PARSERS: STRUCTURE & API USAGE) ---
  // Use static parsers (Linkedom, CSSOMNom, ts-morph, never regex on source) only for structural or API-usage checks not observable at runtime (e.g. declared CSS rules, at-rules, HTML attributes, or JS/TS syntax).
  // Prefer Playwright browser assertions below for layout, computed styles, and interactive behavior.
  
  test('Example test containing HTML checks (linkedom)', () => {
    // EXAMPLE: DOM parsing using linkedom across HTML & component templates:
    // const docs: Array<{ file: string; document: Document }> = getHtmlDocuments(targetFiles);
    // const targetEl = docs.map(d => d.document.querySelector('.target-element')).find(Boolean);
    // expect(targetEl).not.toBeUndefined();
  });

  test('Example test containing CSS checks (cssomnom)', () => {
    // EXAMPLE 1: Recursive rule lookup across stylesheets and nested rules (pre-order):
    // const styleRules = getRules(targetFiles, CSSStyleRule);
    // (Or getCssStyleSheet(targetFiles) if inspecting the stylesheet directly or using getCascadedStyle)
    // const targetRule = styleRules.find(r => r.selectorText === '.target-element');
    //
    // For nested rules and at-rules:
    // const parentMedia = closestRule(targetRule, CSSMediaRule);
    // const fullSelector = targetRule ? resolveSelector(targetRule) : null;
    //
    // For progressive enhancement fallbacks / multiple values on the same property:
    // const rowValues = targetRule ? getPropertyValues(targetRule, 'grid-template-rows') : [];
    //
    // For fast declaration checks:
    // const declaredProps = getDeclaredProperties(stylesheet);
    //
    // For utility-first apps (Tailwind), accept either CSS rules or exact/variant utility class tokens (avoid loose `[class*="..."]` substring selectors):
    // const docs: Array<{ file: string; document: Document }> = getHtmlDocuments(targetFiles);
    // const hasDisplay = targetRule?.style.getPropertyValue('display') === 'flex'
    //   || docs.some(d => Array.from(d.document.querySelectorAll('[class]')).some(el =>
    //     Array.from(el.classList).some(cls => /^(?:[^:\s]+:)*(?:inline-)?flex$/.test(cls))
    //   ));
    // expect(hasDisplay).toBe(true);
    //
    // EXAMPLE 2: Resolving cascaded declarations against a Linkedom element:
    // Note: getCascadedStyle resolves unitless values like `line-height` to `px`, so computed-style checks belong in Playwright.
    // const targetEl = docs.map(d => d.document.querySelector('.target-element')).find(Boolean);
    // expect(targetEl).toBeTruthy();
    // const cascaded = getCascadedStyle(targetEl!, stylesheet);
    // expect(cascaded.getPropertyValue('display')).toBe('flex');
  });

  test('Example test containing JS checks (ts-morph)', () => {
    // EXAMPLE: JavaScript AST parsing using ts-morph across JS/TS files and <script> tags:
    // const project: Project = getJsProject(targetFiles);
    // const functionDecls = project.getSourceFiles().flatMap(sf =>
    //   sf.getDescendantsOfKind(SyntaxKind.FunctionDeclaration)
    // );
    // const hasTargetFunction = functionDecls.some(fn => fn.getName() === 'yourFunctionName');
    // expect(hasTargetFunction).toBe(true);
  });

  // --- BROWSER ASSERTIONS (RUNTIME BEHAVIOR) ---
  // Prefer Playwright browser assertions for layout, computed styles, interaction, and state changes.
  // Locate elements through base-app markup, hooks that task.md names, or platform semantics (element types, ARIA roles, standard attributes); never invented routes, custom REST endpoints/payloads, or IDs/classes that exist only in the golden patches.
  // Poll to end state (`expect(locator)`, `expect.poll()`, `waitForFunction()`, or `expectNever`); never use fixed `waitForTimeout` waits.
  // Pair any `MUST NOT` check with a positive presence check so an unimplemented baseline fails; mock browser APIs faithfully (e.g. `toJSON()`).
  // Keep this `test.describe('Browser tests', ...)` section whenever any expectation is observable at runtime; omit it only for purely static/API-only tasks with no runtime-observable behavior.
  
  test.describe('Browser tests', () => {
    
    test.beforeEach(async ({ page, TARGET_URL }) => {
      await page.goto(TARGET_URL);
    });

    // EXAMPLE 1: Checking computed styles
    // test('Example browser test containing computed style check', async ({ page }) => {
    //   const color = await page.$eval('.target', el => window.getComputedStyle(el).color);
    //   expect(color).toBe('rgb(255, 0, 0)');
    // });

    // EXAMPLE 2: Layout / Position checks using getBoundingClientRect
    // test('Example browser test containing layout check', async ({ page }) => {
    //   const pos = await page.evaluate(() => {
    //     const a = document.getElementById('a')!.getBoundingClientRect();
    //     const b = document.getElementById('b')!.getBoundingClientRect();
    //     return { aBottom: a.bottom, bTop: b.top };
    //   });
    //   expect(pos.bTop).toBeGreaterThanOrEqual(pos.aBottom);
    // });

    // EXAMPLE 3: Interaction and state changes (via task.md hook or platform semantics)
    // test('Example browser test containing interaction and state check', async ({ page }) => {
    //   await page.getByRole('button', { name: 'Open' }).click();
    //   await expect(page.locator('#item-details')).toBeVisible();
    // });

    // EXAMPLE 4: Observation window for "never happens" / "remains in state" claims (never use waitForTimeout)
    // test('Example browser test observing a state remains unchanged', async ({ page }) => {
    //   await page.getByRole('button', { name: 'Open' }).click();
    //   await expect(page.locator('#item-details')).toBeVisible();
    //   await expectNever(page, () => document.getElementById('item-details')?.hidden === true, { forMs: 300 });
    // });
  });
});
