/*
 * Forms Guide Grader — Expectation Coverage Summary (Expectations 1–70)
 *
 *  1. TESTED  — Order data collection controls are wrapped inside a semantic <form> element.
 *  2. TESTED  — Every <form> specifies a non-empty destination URL in its action attribute.
 *  3. TESTED  — Every form control (input, select, textarea) specifies a non-empty name attribute.
 *  4. TESTED  — The order form uses semantic tags such as <button type="submit"> and <textarea>.
 *  5. TESTED  — Related controls are grouped using <fieldset> with a <legend> as its first element child.
 *  6. TESTED  — Submit button uses specific, actionable language rather than generic labels.
 *  7. TESTED  — Order submission form uses method="POST" for state-changing mutations and customer data.
 *  8. SKIPPED — Base application has no search or idempotent filter form requiring method="GET".
 *  9. TESTED  — Form does not use generic <div> or <span> elements as interactive form controls.
 * 10. TESTED  — Primary form submission button uses type="submit" rather than type="button".
 * 11. TESTED  — Textarea controls do not disable user resizing (resize is not none).
 * 12. TESTED  — Seasonal drink choice (2–5 mutually exclusive options) uses <input type="radio">.
 * 13. SKIPPED — Base application defines only 3 seasonal drinks and has no required 6+ option sets.
 * 14. SKIPPED — Base application has no massive or dynamic option sets (10+) requiring <datalist>.
 * 15. SKIPPED — Base application defines no multi-select option groups (such as add-ons) requiring checkboxes.
 * 16. TESTED  — Every <label> is explicitly associated with its form control via matching for and id attributes.
 * 17. TESTED  — Labels are stacked visually above text/select/textarea controls and aligned with radio/checkbox inputs.
 * 18. TESTED  — All visible form controls render visible non-empty <label> elements rather than relying on placeholder alone.
 * 19. TESTED  — Vertical spacing between a label and its input is smaller than spacing between adjacent form groups.
 * 20. TESTED  — Form controls link to persistent helper text or error containers via valid aria-describedby IDs.
 * 21. SKIPPED — Base index.html already defines lang="en" on the <html> element.
 * 22. TESTED  — Validation error states use non-color visual cues (visible error text/icons and aria-invalid).
 * 23. TESTED  — Required fields are indicated both programmatically (required) and visually in labels/legends.
 * 24. TESTED  — Dynamic validation and submission feedback regions use aria-live for assistive announcements.
 * 25. TESTED  — No form control uses placeholder as a replacement for an explicit <label>.
 * 26. TESTED  — Focus outlines are preserved or styled via :focus-visible without uncompensated outline removal.
 * 27. TESTED  — Personal contact inputs specify appropriate autocomplete tokens (e.g., name, email, tel).
 * 28. TESTED  — Form inputs specify inputmode hints to optimize mobile on-screen keyboards.
 * 29. TESTED  — Form controls specify enterkeyhint attributes to label the mobile Enter key.
 * 30. TESTED  — Identifier inputs (such as email) set autocorrect="off", autocapitalize="none", and spellcheck="false".
 * 31. SKIPPED — Base application and task do not require credit card or phone number fields across all solutions.
 * 32. SKIPPED — Base application and task do not involve credit card or ZIP/postal code inputs.
 * 33. TESTED  — Form controls apply native HTML validation constraints (required and maxlength/minlength/pattern).
 * 34. TESTED  — Stylesheet uses :user-invalid (and avoids raw :invalid) for non-intrusive validation styling.
 * 35. TESTED  — Client-side validation uses the ValidityState API and setCustomValidity() for custom messages.
 * 36. TESTED  — Submit button remains enabled prior to submission rather than being disabled to block validation.
 * 37. TESTED  — Submit handler disables the submit button upon valid submission to prevent duplicate posts.
 * 38. TESTED  — Active typing on input does not trigger new validation errors, and clears existing errors once valid.
 * 39. TESTED  — Exiting an edited invalid field (blur/focusout) runs validation and displays an error message.
 * 40. TESTED  — Submitting an invalid form blocks network submission and moves focus to the first invalid control or summary.
 * 41. TESTED  — Form uses a single-column vertical layout for straightforward scanning.
 * 42. TESTED  — Computed font-size on text, select, and textarea controls is at least 16px (1rem).
 * 43. TESTED  — Interactive form controls and radio/checkbox choice targets meet at least a 48px tap target size.
 * 44. TESTED  — Form styles use root-relative rem units for typography and spacing declarations.
 * 45. TESTED  — Stylesheet uses CSS logical properties (e.g., margin-block-end, padding-inline) for layout spacing.
 * 46. SKIPPED — Base application has no <select> dropdowns; 3-drink order forms need not include custom selects.
 * 47. TESTED  — Visible text, select, and textarea controls render borders with at least 3:1 contrast against background.
 * 48. SKIPPED — Base application has no custom visually hidden accessible inputs; native visible inputs are valid.
 * 49. TESTED  — Submit event listener calls preventDefault() to handle AJAX form submission without full page reload.
 * 50. SKIPPED — Base application has no expandable disclosure controls requiring aria-expanded and aria-controls.
 * 51. TESTED  — Static HTML provides a working server-side form fallback (action, POST method, enabled submit).
 * 52. SKIPPED — Application has no sign-up or sign-in password fields.
 * 53. SKIPPED — Application has no password fields.
 * 54. SKIPPED — Application has no password fields.
 * 55. SKIPPED — Application has no password toggle buttons.
 * 56. SKIPPED — Base application defines no product prices or payment checkout flow.
 * 57. SKIPPED — Application has no credit card or payment fields.
 * 58. SKIPPED — Base application is a static site without session cookies; credential-less POST requests do not require CSRF tokens.
 * 59. TESTED  — Form markup contains no inline JavaScript event handler attributes (e.g., onclick, onsubmit).
 * 60. TESTED  — Customer name is collected using a single unified name input field.
 * 61. SKIPPED — Base application has no address form; pickup coffee order forms do not collect street addresses.
 * 62. SKIPPED — Base application has no multi-country address form.
 * 63. SKIPPED — Base application has no international address or postal code form.
 * 64. TESTED  — Customer name collection is not split into rigid "First" and "Last" name fields.
 * 65. TESTED  — Customer name input accepts non-Latin Unicode characters without validation failure.
 * 66. TESTED  — Form supports forward (Tab) and backward (Shift+Tab) keyboard navigation with visible focus outlines.
 * 67. SKIPPED — Base application has no analytics tracking integration.
 * 68. SKIPPED — Application does not contain a multi-page form.
 * 69. SKIPPED — Application does not contain a multi-page form.
 * 70. SKIPPED — Application does not contain a multi-page form.
 */

import * as path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  test,
  expect,
  getTargetFiles,
  getCssStyleSheet,
  getJsProject,
  getHtmlDocuments,
  getRules,
} from '../../../../../src/grading/test-fixture.ts';
import {
  Node,
  SyntaxKind,
  type ArrowFunction,
  type FunctionDeclaration,
  type FunctionExpression,
  type Project,
  type SourceFile,
} from 'ts-morph';
import {
  parseSelectorAST,
  getPropertyValues,
  getCascadedStyle,
  tokenize,
  CSSStyleRule,
  type SelectorList,
  type SimpleSelector,
} from 'cssomnom';

function resolveAllProjectFiles(initialFiles: string[]): string[] {
  const htmlDocs = getHtmlDocuments(initialFiles);
  const discovered = new Set<string>(initialFiles);
  for (const { file, document } of htmlDocs) {
    const dirUrl = new URL('.', `file://${file}`);
    for (const script of Array.from(document.querySelectorAll('script[src]'))) {
      const rawSrc = (script as Element).getAttribute('src')?.trim();
      const src = rawSrc?.split(/[?#]/)[0];
      if (src && !src.startsWith('http://') && !src.startsWith('https://') && !src.startsWith('//')) {
        const rel = src.startsWith('/') ? `.${src}` : src;
        discovered.add(fileURLToPath(new URL(rel, dirUrl)));
      }
    }
    for (const link of Array.from(document.querySelectorAll('link[rel="stylesheet"][href]'))) {
      const rawHref = (link as Element).getAttribute('href')?.trim();
      const href = rawHref?.split(/[?#]/)[0];
      if (href && !href.startsWith('http://') && !href.startsWith('https://') && !href.startsWith('//')) {
        const rel = href.startsWith('/') ? `.${href}` : href;
        discovered.add(fileURLToPath(new URL(rel, dirUrl)));
      }
    }
  }
  return Array.from(discovered);
}

function getCurrentModuleUrl(): string {
  if (typeof __filename === 'string') {
    return pathToFileURL(__filename).href;
  }
  const stackUrl = new Error().stack?.match(/file:\/\/[^\s):]+\.ts/)?.[0];
  if (stackUrl) {
    return stackUrl;
  }
  return pathToFileURL(path.resolve(process.cwd(), 'grader.ts')).href;
}

const targetFiles: string[] = resolveAllProjectFiles(getTargetFiles(getCurrentModuleUrl()));

interface OrderFormEntry {
  file: string;
  document: Document;
  form: Element;
}

function getOrderForms(): OrderFormEntry[] {
  const docs = getHtmlDocuments(targetFiles);
  const entries: OrderFormEntry[] = [];
  for (const { file, document } of docs) {
    const mainForms = Array.from(document.querySelectorAll('main form')) as Element[];
    for (const form of mainForms) {
      entries.push({ file, document: document as Document, form });
    }
  }
  return entries;
}

interface ExtractedSelector {
  selector: SimpleSelector;
  insideNot: boolean;
}

function collectSimpleSelectors(list: SelectorList | null, insideNot = false): ExtractedSelector[] {
  if (!list) return [];
  const results: ExtractedSelector[] = [];
  for (const complex of list.selectors) {
    if (complex.type !== 'complex-selector') continue;
    for (const item of complex.items) {
      if (item.type !== 'compound-selector') continue;
      for (const simple of item.selectors) {
        results.push({ selector: simple, insideNot });
        if (
          simple.type === 'pseudo-class-selector' &&
          simple.argument &&
          !Array.isArray(simple.argument) &&
          simple.argument.type === 'selector-list'
        ) {
          const nextNot = insideNot || simple.name.toLowerCase() === 'not';
          results.push(...collectSimpleSelectors(simple.argument, nextNot));
        }
      }
    }
  }
  return results;
}

function simpleSelectorsPerComplex(list: SelectorList | null): ExtractedSelector[][] {
  if (!list) return [];
  return list.selectors.map((complex) => collectSimpleSelectors({ ...list, selectors: [complex] } as SelectorList));
}

function hasRemDimension(cssValue: string): boolean {
  if (!cssValue) return false;
  const tokens = tokenize(cssValue);
  return tokens.some((tok) => tok.type === 'dimension' && tok.unit.toLowerCase() === 'rem');
}

function resolveLocalFunction(
  sf: SourceFile,
  name: string,
): FunctionDeclaration | ArrowFunction | FunctionExpression | undefined {
  const fnDecl = sf.getDescendantsOfKind(SyntaxKind.FunctionDeclaration).find((fn) => fn.getName() === name);
  if (fnDecl) return fnDecl;
  const init = sf
    .getDescendantsOfKind(SyntaxKind.VariableDeclaration)
    .find((v) => v.getName() === name)
    ?.getInitializer();
  return init && (Node.isArrowFunction(init) || Node.isFunctionExpression(init)) ? init : undefined;
}

function withCalledHelpers(sf: SourceFile, root: Node): Node[] {
  const scopes = new Set<Node>([root]);
  for (const scope of scopes) {
    for (const call of scope.getDescendantsOfKind(SyntaxKind.CallExpression)) {
      const callee = call.getExpression();
      const fn = Node.isIdentifier(callee) ? resolveLocalFunction(sf, callee.getText()) : undefined;
      if (fn) scopes.add(fn);
    }
  }
  return [...scopes];
}

function getSubmitListenerNodes(project: Project): Array<{ sf: SourceFile; handler: Node; paramName: string | null }> {
  const results: Array<{ sf: SourceFile; handler: Node; paramName: string | null }> = [];
  for (const sf of project.getSourceFiles()) {
    const calls = sf.getDescendantsOfKind(SyntaxKind.CallExpression);
    for (const call of calls) {
      const expr = call.getExpression();
      if (!Node.isPropertyAccessExpression(expr) || expr.getName() !== 'addEventListener') continue;
      const args = call.getArguments();
      if (args.length < 2) continue;
      const eventArg = args[0];
      const eventName =
        Node.isStringLiteral(eventArg) || Node.isNoSubstitutionTemplateLiteral(eventArg)
          ? eventArg.getLiteralValue()
          : null;
      if (eventName !== 'submit') continue;

      const callbackArg = args[1];
      if (Node.isArrowFunction(callbackArg) || Node.isFunctionExpression(callbackArg)) {
        const firstParam = callbackArg.getParameters()[0];
        results.push({ sf, handler: callbackArg, paramName: firstParam ? firstParam.getName() : null });
      } else if (Node.isIdentifier(callbackArg)) {
        const fn = resolveLocalFunction(sf, callbackArg.getText());
        if (fn) {
          const firstParam = fn.getParameters()[0];
          results.push({ sf, handler: fn, paramName: firstParam ? firstParam.getName() : null });
        }
      }
    }
  }
  return results;
}

test.describe('forms Target Grader', () => {
  // --- STATIC ASSERTIONS (PARSERS: STRUCTURE & API USAGE) ---

  test('Expectation 1: Uses a <form> element to wrap interactive controls for data collection', () => {
    const docs = getHtmlDocuments(targetFiles);
    const orderForms = getOrderForms();
    expect(orderForms.length).toBeGreaterThan(0);

    const { form } = orderForms[0];
    const dataControls = form.querySelectorAll('input:not([type="hidden"]), select, textarea');
    expect(dataControls.length).toBeGreaterThanOrEqual(3);

    const orphanControls = docs.flatMap((d) =>
      (Array.from(d.document.querySelectorAll('input, select, textarea')) as Element[]).filter(
        (el) => !el.closest('form'),
      ),
    );
    expect(orphanControls.length).toBe(0);
  });

  test('Expectation 2: Specifies a valid destination URL action attribute on every <form> element', () => {
    const docs = getHtmlDocuments(targetFiles);
    const allForms = docs.flatMap((d) => Array.from(d.document.querySelectorAll('form')) as Element[]);
    expect(allForms.length).toBeGreaterThan(0);

    for (const form of allForms) {
      const action = form.getAttribute('action')?.trim() ?? '';
      expect(action.length).toBeGreaterThan(0);
      expect(action.startsWith('#')).toBe(false);
      expect(action.toLowerCase().startsWith('javascript:')).toBe(false);
    }
  });

  test('Expectation 3: Specifies a non-empty name attribute on every form control', () => {
    const orderForms = getOrderForms();
    expect(orderForms.length).toBeGreaterThan(0);

    const controls = orderForms.flatMap(({ form }) =>
      (Array.from(form.querySelectorAll('input, select, textarea')) as Element[]).filter((el) => {
        const type = el.getAttribute('type')?.toLowerCase();
        return type !== 'submit' && type !== 'button' && type !== 'reset';
      }),
    );
    expect(controls.length).toBeGreaterThan(0);

    for (const control of controls) {
      const name = control.getAttribute('name')?.trim() ?? '';
      expect(name.length).toBeGreaterThan(0);
    }
  });

  test('Expectation 4: Uses semantic form tags including <button type="submit"> and <textarea>', () => {
    const orderForms = getOrderForms();
    expect(orderForms.length).toBeGreaterThan(0);

    const { form } = orderForms[0];
    expect(form.querySelectorAll('button[type="submit"]').length).toBeGreaterThan(0);
    expect(form.querySelectorAll('textarea').length).toBeGreaterThan(0);
    expect(form.querySelectorAll('input').length).toBeGreaterThan(0);
  });

  test('Expectation 5: Uses <fieldset> and <legend> as first child to group related controls', () => {
    const orderForms = getOrderForms();
    expect(orderForms.length).toBeGreaterThan(0);

    const fieldsets = orderForms.flatMap(({ form }) => Array.from(form.querySelectorAll('fieldset')) as Element[]);
    expect(fieldsets.length).toBeGreaterThan(0);

    for (const fieldset of fieldsets) {
      const firstChild = fieldset.children[0];
      expect(firstChild?.tagName.toLowerCase()).toBe('legend');
      expect((firstChild?.textContent ?? '').trim().length).toBeGreaterThan(0);
      expect(fieldset.querySelectorAll('input, select, textarea').length).toBeGreaterThanOrEqual(2);
    }
  });

  test('Expectation 6: Uses specific actionable language on the order submit button', () => {
    const orderForms = getOrderForms();
    expect(orderForms.length).toBeGreaterThan(0);

    const submitButtons = Array.from(
      orderForms[0].form.querySelectorAll('button[type="submit"], input[type="submit"]'),
    ) as Element[];
    expect(submitButtons.length).toBeGreaterThan(0);

    for (const btn of submitButtons) {
      const label = (btn.tagName.toLowerCase() === 'input' ? btn.getAttribute('value') : btn.textContent)?.trim() ?? '';
      expect(label.length).toBeGreaterThan(0);
      expect(/^(submit|send|ok|go|yes)$/i.test(label)).toBe(false);
    }
  });

  test('Expectation 7: Uses method="POST" on mutating forms', () => {
    const docs = getHtmlDocuments(targetFiles);
    const allForms = docs.flatMap((d) => Array.from(d.document.querySelectorAll('form')) as Element[]);
    expect(allForms.length).toBeGreaterThan(0);

    for (const form of allForms) {
      const method = form.getAttribute('method')?.trim().toUpperCase();
      expect(method).toBe('POST');
    }
  });

  test('Expectation 9: Does not use generic <div> or <span> elements as interactive form controls', () => {
    const orderForms = getOrderForms();
    expect(orderForms.length).toBeGreaterThan(0);

    const { form } = orderForms[0];
    const pseudoControlRoles = new Set([
      'textbox',
      'checkbox',
      'radio',
      'combobox',
      'listbox',
      'spinbutton',
      'slider',
      'switch',
      'button',
    ]);
    const genericControls = (Array.from(form.querySelectorAll('div, span')) as Element[]).filter((el) => {
      const role = el.getAttribute('role')?.trim().toLowerCase() ?? '';
      if (pseudoControlRoles.has(role)) return true;
      const contentEditable = el.getAttribute('contenteditable')?.trim().toLowerCase();
      if (contentEditable === '' || contentEditable === 'true') return true;
      const tabindex = el.getAttribute('tabindex')?.trim();
      return tabindex === '0';
    });
    expect(genericControls.length).toBe(0);
  });

  test('Expectation 10: Does not use type="button" for primary submission buttons', () => {
    const orderForms = getOrderForms();
    expect(orderForms.length).toBeGreaterThan(0);

    const { form } = orderForms[0];
    const submitButtons = form.querySelectorAll('button[type="submit"], input[type="submit"]');
    expect(submitButtons.length).toBeGreaterThan(0);

    const misconfiguredButtons = (
      Array.from(form.querySelectorAll('button[type="button"], input[type="button"]')) as Element[]
    ).filter((btn) => {
      const text = (btn.tagName.toLowerCase() === 'input' ? btn.getAttribute('value') : btn.textContent)?.trim() ?? '';
      return /\b(place\s+order|submit\s+order|^submit$)\b/i.test(text);
    });
    expect(misconfiguredButtons.length).toBe(0);
  });

  test('Expectation 11: Does not disable textarea resizing in stylesheet declarations', () => {
    const orderForms = getOrderForms();
    expect(orderForms.length).toBeGreaterThan(0);

    const stylesheet = getCssStyleSheet(targetFiles);
    const textareas = orderForms.flatMap(({ form }) => Array.from(form.querySelectorAll('textarea')) as Element[]);
    expect(textareas.length).toBeGreaterThan(0);

    for (const textarea of textareas) {
      const cascaded = getCascadedStyle(textarea, stylesheet);
      const resize = cascaded.getPropertyValue('resize').trim().toLowerCase();
      expect(resize).not.toBe('none');
      expect(resize).not.toBe('horizontal');
    }
  });

  test('Expectation 12: Uses <input type="radio"> for 2 to 5 mutually exclusive options', () => {
    const orderForms = getOrderForms();
    expect(orderForms.length).toBeGreaterThan(0);

    const { form } = orderForms[0];
    const radios = Array.from(form.querySelectorAll('input[type="radio"]')) as Element[];
    expect(radios.length).toBeGreaterThanOrEqual(2);

    const groupsByName = new Map<string, number>();
    for (const radio of radios) {
      const name = radio.getAttribute('name')?.trim() ?? '';
      if (name) {
        groupsByName.set(name, (groupsByName.get(name) ?? 0) + 1);
      }
    }
    const hasSmallExclusiveRadioGroup = Array.from(groupsByName.values()).some((count) => count >= 2 && count <= 5);
    expect(hasSmallExclusiveRadioGroup).toBe(true);

    const selects = Array.from(form.querySelectorAll('select')) as Element[];
    for (const select of selects) {
      const realOptions = (Array.from(select.querySelectorAll('option')) as Element[]).filter(
        (opt) => (opt.getAttribute('value') ?? opt.textContent ?? '').trim() !== '',
      );
      expect(realOptions.length).toBeGreaterThanOrEqual(6);
    }
  });

  test('Expectation 16: Associates every <label> with its form control using matching for and id attributes', () => {
    const orderForms = getOrderForms();
    expect(orderForms.length).toBeGreaterThan(0);

    const { document, form } = orderForms[0];
    const labels = Array.from(form.querySelectorAll('label')) as Element[];
    expect(labels.length).toBeGreaterThan(0);

    for (const label of labels) {
      const htmlFor = label.getAttribute('for')?.trim() ?? '';
      expect(htmlFor.length).toBeGreaterThan(0);
      const target = document.getElementById(htmlFor);
      expect(target).not.toBeNull();
      expect(['input', 'select', 'textarea']).toContain(target!.tagName.toLowerCase());
    }

    const labelableControls = (
      Array.from(form.querySelectorAll('input, select, textarea')) as Element[]
    ).filter((el) => {
      const type = el.getAttribute('type')?.toLowerCase();
      if (el.closest('[hidden], [aria-hidden="true"]')) return false;
      return type !== 'hidden' && type !== 'submit' && type !== 'button' && type !== 'reset';
    });
    expect(labelableControls.length).toBeGreaterThan(0);

    for (const control of labelableControls) {
      const id = control.getAttribute('id')?.trim() ?? '';
      expect(id.length).toBeGreaterThan(0);
      const matchingLabel = Array.from(form.querySelectorAll('label')).find(
        (lbl) => (lbl as Element).getAttribute('for')?.trim() === id,
      );
      expect(matchingLabel).toBeDefined();
    }
  });

  test('Expectation 20: Links form controls with help text or error messages via valid aria-describedby IDs', () => {
    const orderForms = getOrderForms();
    expect(orderForms.length).toBeGreaterThan(0);

    const { document, form } = orderForms[0];
    const describedControls = Array.from(
      form.querySelectorAll('input[aria-describedby], select[aria-describedby], textarea[aria-describedby], fieldset[aria-describedby]'),
    ) as Element[];
    expect(describedControls.length).toBeGreaterThan(0);

    const hasInputOrTextareaDescribedBy = Array.from(
      form.querySelectorAll('input[aria-describedby], textarea[aria-describedby]'),
    ).length > 0;
    expect(hasInputOrTextareaDescribedBy).toBe(true);

    for (const el of describedControls) {
      const ids = (el.getAttribute('aria-describedby') ?? '').trim().split(/\s+/).filter(Boolean);
      expect(ids.length).toBeGreaterThan(0);
      for (const id of ids) {
        expect(document.getElementById(id)).not.toBeNull();
      }
    }
  });

  test('Expectation 23: Clearly indicates required fields programmatically and visually in labels or legends', () => {
    const orderForms = getOrderForms();
    expect(orderForms.length).toBeGreaterThan(0);

    const { form } = orderForms[0];
    const requiredControls = Array.from(
      form.querySelectorAll('input[required], select[required], textarea[required]'),
    ) as Element[];
    expect(requiredControls.length).toBeGreaterThan(0);

    for (const control of requiredControls) {
      const type = control.getAttribute('type')?.toLowerCase();
      const id = control.getAttribute('id')?.trim() ?? '';
      const ownLabel =
        (id
          ? (Array.from(form.querySelectorAll('label')) as Element[]).find((lbl) => lbl.getAttribute('for')?.trim() === id)
          : undefined) ?? control.closest('label');
      let labelText = ownLabel?.textContent ?? '';
      if (type === 'radio' || type === 'checkbox') {
        labelText += ` ${control.closest('fieldset')?.querySelector('legend')?.textContent ?? ''}`;
      }
      expect(labelText.includes('*') || /\brequired\b/i.test(labelText)).toBe(true);
    }
  });

  test('Expectation 24: Uses aria-live regions for dynamic validation and status announcements', () => {
    const orderForms = getOrderForms();
    expect(orderForms.length).toBeGreaterThan(0);

    const { form } = orderForms[0];
    const container = form.closest('section') ?? form;
    const liveRegions = (
      Array.from(container.querySelectorAll('[aria-live], [role="alert"], [role="status"]')) as Element[]
    ).filter((el) => {
      const mode = el.getAttribute('aria-live')?.trim().toLowerCase();
      const role = el.getAttribute('role')?.trim().toLowerCase();
      return mode === 'polite' || mode === 'assertive' || (mode !== 'off' && (role === 'alert' || role === 'status'));
    });
    expect(liveRegions.length).toBeGreaterThan(0);
  });

  test('Expectation 25: Does not use placeholder as a replacement for explicit labels', () => {
    const orderForms = getOrderForms();
    expect(orderForms.length).toBeGreaterThan(0);

    const { form } = orderForms[0];
    const controls = (Array.from(form.querySelectorAll('input, select, textarea')) as Element[]).filter((el) => {
      const type = el.getAttribute('type')?.toLowerCase();
      if (el.closest('[hidden], [aria-hidden="true"]')) return false;
      return type !== 'hidden' && type !== 'submit' && type !== 'button' && type !== 'reset';
    });
    expect(controls.length).toBeGreaterThan(0);

    for (const control of controls) {
      const id = control.getAttribute('id')?.trim() ?? '';
      const associatedLabel = Array.from(form.querySelectorAll('label')).find(
        (lbl) => (lbl as Element).getAttribute('for')?.trim() === id,
      ) as Element | undefined;
      expect((associatedLabel?.textContent ?? '').trim().length).toBeGreaterThan(0);
    }
  });

  test('Expectation 26: Preserves focus outlines or provides an explicit :focus-visible style', () => {
    expect(getOrderForms().length).toBeGreaterThan(0);
    const styleRules = getRules(targetFiles, CSSStyleRule);

    for (const rule of styleRules) {
      // `:focus:not(:focus-visible)` hides the outline for pointer focus only; keyboard focus keeps it.
      const hasFocusPseudo = simpleSelectorsPerComplex(parseSelectorAST(rule)).some(
        (simples) =>
          simples.some(
            ({ selector, insideNot }) =>
              !insideNot &&
              selector.type === 'pseudo-class-selector' &&
              (selector.name === 'focus-visible' || selector.name === 'focus'),
          ) &&
          !simples.some(
            ({ selector, insideNot }) =>
              insideNot && selector.type === 'pseudo-class-selector' && selector.name === 'focus-visible',
          ),
      );
      if (!hasFocusPseudo) continue;

      const outlineValues = [
        ...getPropertyValues(rule, 'outline'),
        ...getPropertyValues(rule, 'outline-style'),
      ].map((v) => v.trim().toLowerCase());

      const boxShadowValues = getPropertyValues(rule, 'box-shadow').map((v) => v.trim().toLowerCase());
      const borderValues = [
        ...getPropertyValues(rule, 'border'),
        ...getPropertyValues(rule, 'border-color'),
      ].map((v) => v.trim().toLowerCase());

      const disablesOutline =
        outlineValues.length > 0 && outlineValues.every((v) => v === 'none' || v === '0' || v === '0px');
      const hasAlternative =
        boxShadowValues.some((v) => v !== '' && v !== 'none') ||
        borderValues.some((v) => v !== '' && v !== 'none' && v !== '0');

      if (disablesOutline) {
        expect(hasAlternative).toBe(true);
      }
    }
  });

  test('Expectation 27: Uses standard autocomplete tokens on personal contact fields', () => {
    const orderForms = getOrderForms();
    expect(orderForms.length).toBeGreaterThan(0);

    const { form } = orderForms[0];
    const nameInput = form.querySelector('input[autocomplete="name"]');
    const emailInput = form.querySelector('input[type="email"]');
    expect(nameInput).not.toBeNull();
    expect(emailInput).not.toBeNull();
    expect(emailInput!.getAttribute('autocomplete')?.trim().toLowerCase()).toBe('email');

    const telInputs = Array.from(form.querySelectorAll('input[type="tel"]')) as Element[];
    for (const tel of telInputs) {
      expect(tel.getAttribute('autocomplete')?.trim().toLowerCase()).toBe('tel');
    }
  });

  test('Expectation 28: Uses inputmode attributes to optimize on-screen keyboards', () => {
    const orderForms = getOrderForms();
    expect(orderForms.length).toBeGreaterThan(0);

    const { form } = orderForms[0];
    const inputmodeEls = Array.from(form.querySelectorAll('input[inputmode], textarea[inputmode]')) as Element[];
    expect(inputmodeEls.length).toBeGreaterThan(0);

    const validModes = new Set(['none', 'text', 'decimal', 'numeric', 'tel', 'search', 'email', 'url']);
    const specializedModes = new Set(['decimal', 'numeric', 'tel', 'email', 'url', 'search']);

    for (const el of inputmodeEls) {
      const mode = el.getAttribute('inputmode')?.trim().toLowerCase() ?? '';
      expect(validModes.has(mode)).toBe(true);
    }
    const hasSpecialized = inputmodeEls.some((el) =>
      specializedModes.has(el.getAttribute('inputmode')?.trim().toLowerCase() ?? ''),
    );
    expect(hasSpecialized).toBe(true);
  });

  test('Expectation 29: Uses enterkeyhint attributes to configure the Enter key action label', () => {
    const orderForms = getOrderForms();
    expect(orderForms.length).toBeGreaterThan(0);

    const { form } = orderForms[0];
    const hintedControls = Array.from(form.querySelectorAll('input[enterkeyhint], textarea[enterkeyhint]')) as Element[];
    expect(hintedControls.length).toBeGreaterThan(0);

    const validHints = new Set(['enter', 'done', 'go', 'next', 'previous', 'search', 'send']);
    for (const el of hintedControls) {
      const hint = el.getAttribute('enterkeyhint')?.trim().toLowerCase() ?? '';
      expect(validHints.has(hint)).toBe(true);
    }
  });

  test('Expectation 30: Disables autocorrect, autocapitalize, and spellcheck on identifier inputs such as email', () => {
    const orderForms = getOrderForms();
    expect(orderForms.length).toBeGreaterThan(0);

    const { form } = orderForms[0];
    const identifierInputs = Array.from(
      form.querySelectorAll(
        'input[type="email"], input[autocomplete="email"], input[type="url"], input[autocomplete="username"], input[autocomplete="postal-code"]',
      ),
    ) as Element[];
    expect(identifierInputs.length).toBeGreaterThan(0);

    for (const input of identifierInputs) {
      expect(input.getAttribute('autocorrect')?.trim().toLowerCase()).toBe('off');
      expect(['none', 'off']).toContain(input.getAttribute('autocapitalize')?.trim().toLowerCase());
      expect(input.getAttribute('spellcheck')?.trim().toLowerCase()).toBe('false');
    }
  });

  test('Expectation 33: Uses native HTML validation constraints including required and length or pattern rules', () => {
    const orderForms = getOrderForms();
    expect(orderForms.length).toBeGreaterThan(0);

    const { form } = orderForms[0];
    const requiredEls = form.querySelectorAll('[required]');
    const lengthOrPatternEls = form.querySelectorAll('[maxlength], [minlength], [pattern]');
    expect(requiredEls.length).toBeGreaterThan(0);
    expect(lengthOrPatternEls.length).toBeGreaterThanOrEqual(2);
  });

  test('Expectation 34: Uses :user-invalid CSS pseudo-class rather than raw :invalid for error styling', () => {
    const styleRules = getRules(targetFiles, CSSStyleRule);
    expect(styleRules.length).toBeGreaterThan(0);

    let hasUserInvalidRule = false;
    let hasRawInvalidRule = false;

    for (const rule of styleRules) {
      if (rule.style.length === 0) continue;
      for (const simples of simpleSelectorsPerComplex(parseSelectorAST(rule))) {
        const names = new Set<string>();
        for (const { selector, insideNot } of simples) {
          if (!insideNot && selector.type === 'pseudo-class-selector') names.add(selector.name.toLowerCase());
        }
        if (names.has('user-invalid')) {
          hasUserInvalidRule = true;
        } else if (names.has('invalid')) {
          hasRawInvalidRule = true;
        }
      }
    }

    expect(hasUserInvalidRule).toBe(true);
    expect(hasRawInvalidRule).toBe(false);
  });

  test('Expectation 35: Uses the ValidityState API and setCustomValidity() for custom validation messages', () => {
    const project = getJsProject(targetFiles);
    const sourceFiles = project.getSourceFiles();
    expect(sourceFiles.length).toBeGreaterThan(0);

    const calls = sourceFiles.flatMap((sf) => sf.getDescendantsOfKind(SyntaxKind.CallExpression));
    const customValidityCalls = calls.filter((call) => {
      const expr = call.getExpression();
      return Node.isPropertyAccessExpression(expr) && expr.getName() === 'setCustomValidity';
    });
    expect(customValidityCalls.length).toBeGreaterThan(0);

    const setsNonEmptyMessage = customValidityCalls.some((call) => {
      const arg = call.getArguments()[0];
      if (!arg) return false;
      return !(Node.isStringLiteral(arg) && arg.getLiteralValue() === '');
    });
    expect(setsNonEmptyMessage).toBe(true);

    const propAccesses = sourceFiles.flatMap((sf) => sf.getDescendantsOfKind(SyntaxKind.PropertyAccessExpression));
    const accessesValidityState = propAccesses.some((pa) => {
      const name = pa.getName();
      return name === 'validity' || name === 'validationMessage' || name === 'checkValidity';
    });
    expect(accessesValidityState).toBe(true);
  });

  test('Expectation 37: Disables the submit button inside the submit handler when submitting a valid order', () => {
    const project = getJsProject(targetFiles);
    const submitListeners = getSubmitListenerNodes(project);
    expect(submitListeners.length).toBeGreaterThan(0);

    const disablesButton = (scope: Node): boolean => {
      const assignments = scope.getDescendantsOfKind(SyntaxKind.BinaryExpression);
      const setsDisabledTrue = assignments.some((bin) => {
        if (bin.getOperatorToken().getKind() !== SyntaxKind.EqualsToken) return false;
        const left = bin.getLeft();
        const right = bin.getRight();
        return (
          Node.isPropertyAccessExpression(left) &&
          left.getName() === 'disabled' &&
          right.getKind() !== SyntaxKind.FalseKeyword
        );
      });
      if (setsDisabledTrue) return true;

      const attrCalls = scope.getDescendantsOfKind(SyntaxKind.CallExpression);
      return attrCalls.some((call) => {
        const expr = call.getExpression();
        if (!Node.isPropertyAccessExpression(expr)) return false;
        if (expr.getName() !== 'setAttribute' && expr.getName() !== 'toggleAttribute') return false;
        const firstArg = call.getArguments()[0];
        return Node.isStringLiteral(firstArg) && firstArg.getLiteralValue().toLowerCase() === 'disabled';
      });
    };
    const disablesButtonInSubmit = submitListeners.some(({ sf, handler }) =>
      withCalledHelpers(sf, handler).some(disablesButton),
    );

    expect(disablesButtonInSubmit).toBe(true);
  });

  test('Expectation 44: Uses root-relative rem units for form typography and spacing', () => {
    const orderForms = getOrderForms();
    expect(orderForms.length).toBeGreaterThan(0);

    const { form } = orderForms[0];
    const stylesheet = getCssStyleSheet(targetFiles);
    const formElements = [
      form,
      ...(Array.from(form.querySelectorAll('div, fieldset, legend, label, input, select, textarea')) as Element[]),
    ];

    let hasRemTypography = false;
    let hasRemSpacing = false;

    for (const el of formElements) {
      const style = getCascadedStyle(el, stylesheet);
      for (const val of [style.getPropertyValue('font-size'), style.getPropertyValue('font')]) {
        if (hasRemDimension(val)) {
          hasRemTypography = true;
        }
      }
      for (let i = 0; i < style.length; i++) {
        const prop = style.item(i).toLowerCase();
        if (
          prop.startsWith('margin') ||
          prop.startsWith('padding') ||
          prop === 'gap' ||
          prop === 'row-gap' ||
          prop === 'column-gap'
        ) {
          const val = style.getPropertyValue(prop);
          if (hasRemDimension(val)) {
            hasRemSpacing = true;
          }
        }
      }
    }

    expect(hasRemTypography).toBe(true);
    expect(hasRemSpacing).toBe(true);
  });

  test('Expectation 45: Uses CSS logical properties for directional spacing and sizing', () => {
    const styleRules = getRules(targetFiles, CSSStyleRule);
    expect(styleRules.length).toBeGreaterThan(0);

    const authoredProps: string[] = [];
    for (const rule of styleRules) {
      if (rule.style.getPropertyValue('all').trim() !== '') continue;
      for (let i = 0; i < rule.style.length; i++) {
        authoredProps.push(rule.style.item(i));
      }
    }

    const hasLogicalCssProp = authoredProps.some((prop) => {
      const p = prop.toLowerCase();
      return (
        p.startsWith('margin-block') ||
        p.startsWith('margin-inline') ||
        p.startsWith('padding-block') ||
        p.startsWith('padding-inline') ||
        p.startsWith('border-block') ||
        p.startsWith('border-inline') ||
        p.startsWith('border-start-') ||
        p.startsWith('border-end-') ||
        p.startsWith('inset-block') ||
        p.startsWith('inset-inline') ||
        p.startsWith('scroll-margin-block') ||
        p.startsWith('scroll-margin-inline') ||
        p.startsWith('scroll-padding-block') ||
        p.startsWith('scroll-padding-inline') ||
        p === 'inline-size' ||
        p === 'block-size' ||
        p === 'min-inline-size' ||
        p === 'max-inline-size' ||
        p === 'min-block-size' ||
        p === 'max-block-size'
      );
    });

    const docs = getHtmlDocuments(targetFiles);
    const logicalUtilityPattern =
      /(?:^|\s)(?:[a-z0-9-]+:)*(?:ms|me|ps|pe|pbs|pbe|mbs|mbe|border-s|border-e|rounded-s|rounded-e|start|end)-(?:\d+|px|auto|full)\b/;
    const hasLogicalUtility = docs.some(({ document }) =>
      Array.from(document.querySelectorAll('[class]')).some((el) =>
        logicalUtilityPattern.test((el as Element).getAttribute('class') ?? ''),
      ),
    );

    expect(hasLogicalCssProp || hasLogicalUtility).toBe(true);
  });

  test('Expectation 49: Calls preventDefault() on the submit event for AJAX submission', () => {
    const project = getJsProject(targetFiles);
    const submitListeners = getSubmitListenerNodes(project);
    expect(submitListeners.length).toBeGreaterThan(0);

    const callsPreventDefault = submitListeners.some(({ handler, paramName }) => {
      const calls = handler.getDescendantsOfKind(SyntaxKind.CallExpression);
      return calls.some((call) => {
        const expr = call.getExpression();
        if (!Node.isPropertyAccessExpression(expr) || expr.getName() !== 'preventDefault') return false;
        if (!paramName) return true;
        return expr.getExpression().getText() === paramName;
      });
    });
    expect(callsPreventDefault).toBe(true);
  });

  test('Expectation 51: Preserves static server-side form submission fallback when JavaScript is unavailable', () => {
    const orderForms = getOrderForms();
    expect(orderForms.length).toBeGreaterThan(0);

    const { form } = orderForms[0];
    const action = form.getAttribute('action')?.trim() ?? '';
    const method = form.getAttribute('method')?.trim().toUpperCase() ?? '';
    expect(action.length).toBeGreaterThan(0);
    expect(method).toBe('POST');

    const submitBtn = form.querySelector('button[type="submit"], input[type="submit"]');
    expect(submitBtn).not.toBeNull();
    expect(submitBtn!.hasAttribute('disabled')).toBe(false);
    expect(submitBtn!.hasAttribute('hidden')).toBe(false);
  });

  test('Expectation 59: Does not use inline JavaScript event attributes within form markup', () => {
    const docs = getHtmlDocuments(targetFiles);
    const allForms = docs.flatMap((d) => Array.from(d.document.querySelectorAll('form')) as Element[]);
    expect(allForms.length).toBeGreaterThan(0);

    for (const form of allForms) {
      const elements = [form, ...(Array.from(form.querySelectorAll('*')) as Element[])];
      for (const el of elements) {
        const attrNames = Array.from(el.attributes ?? [], (attr: { name: string }) => attr.name.toLowerCase());
        const inlineHandlers = attrNames.filter((name) => name.startsWith('on'));
        expect(inlineHandlers).toEqual([]);
      }
    }
  });

  test('Expectation 60: Uses a single unified field for collecting the customer name', () => {
    const orderForms = getOrderForms();
    expect(orderForms.length).toBeGreaterThan(0);

    const { form } = orderForms[0];
    const nameInputs = Array.from(
      form.querySelectorAll('input[autocomplete="name"], input[name="name"], input[name="full_name"], input[name="fullname"]'),
    );
    expect(nameInputs.length).toBe(1);
  });

  test('Expectation 64: Does not split name inputs into rigid First and Last name fields', () => {
    const orderForms = getOrderForms();
    expect(orderForms.length).toBeGreaterThan(0);

    const { form } = orderForms[0];
    expect(form.querySelectorAll('input[autocomplete="name"]').length).toBeGreaterThan(0);

    const splitAutocomplete = form.querySelectorAll(
      'input[autocomplete~="given-name"], input[autocomplete~="family-name"], input[autocomplete~="additional-name"]',
    );
    expect(splitAutocomplete.length).toBe(0);

    const controls = Array.from(form.querySelectorAll('input')) as Element[];
    for (const input of controls) {
      const nameAttr = input.getAttribute('name') ?? '';
      const idAttr = input.getAttribute('id') ?? '';
      expect(/\b(first|last|given|family)[-_]?name\b/i.test(nameAttr)).toBe(false);
      expect(/\b(first|last|given|family)[-_]?name\b/i.test(idAttr)).toBe(false);
    }

    const labels = Array.from(form.querySelectorAll('label')) as Element[];
    for (const label of labels) {
      expect(/\b(first|last|given|family)\s+name\b/i.test(label.textContent ?? '')).toBe(false);
    }
  });

  // --- BROWSER ASSERTIONS (RUNTIME BEHAVIOR) ---

  test.describe('Browser tests', () => {
    test.beforeEach(async ({ page, TARGET_URL }) => {
      await page.goto(TARGET_URL);
    });

    test('Expectation 17: Places labels visually above text, select, and textarea controls', async ({ page }) => {
      const orderForm = page.locator('main form');
      await expect(orderForm).toHaveCount(1);

      const placements = await orderForm.evaluate((form) => {
        const isVisible = (el: Element) => {
          if (el.closest('[hidden], [aria-hidden="true"]')) return false;
          const cs = window.getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
          const rect = el.getBoundingClientRect();
          return rect.width > 2 && rect.height > 2;
        };

        const blockControls = Array.from(
          form.querySelectorAll('input:not([type="hidden"]):not([type="radio"]):not([type="checkbox"]), select, textarea'),
        ).filter(isVisible);

        return blockControls.map((ctrl) => {
          const label =
            (ctrl.id ? form.ownerDocument.querySelector(`label[for="${CSS.escape(ctrl.id)}"]`) : null) ??
            ctrl.closest('label');
          if (!label) return { id: ctrl.id, ok: false };
          if (label.contains(ctrl)) return { id: ctrl.id, ok: true };
          const labelRect = label.getBoundingClientRect();
          const ctrlRect = ctrl.getBoundingClientRect();
          const labelCenterY = (labelRect.top + labelRect.bottom) / 2;
          return {
            id: ctrl.id,
            ok: labelRect.top < ctrlRect.top && labelCenterY < ctrlRect.top && Math.abs(labelRect.left - ctrlRect.left) < 32,
          };
        });
      });

      expect(placements.length).toBeGreaterThan(0);
      expect(placements.every((p) => p.ok)).toBe(true);
    });

    test('Expectation 18: Renders visible non-empty labels for all visible form controls', async ({ page }) => {
      const orderForm = page.locator('main form');
      await expect(orderForm).toHaveCount(1);

      const labelChecks = await orderForm.evaluate((form) => {
        const isVisible = (el: Element) => {
          if (el.closest('[hidden], [aria-hidden="true"]')) return false;
          const cs = window.getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
          const rect = el.getBoundingClientRect();
          return rect.width > 2 && rect.height > 2;
        };

        const controls = Array.from(
          form.querySelectorAll('input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]), select, textarea'),
        ).filter(isVisible);

        return controls.map((ctrl) => {
          const label =
            (ctrl.id ? form.ownerDocument.querySelector(`label[for="${CSS.escape(ctrl.id)}"]`) : null) ??
            ctrl.closest('label');
          if (!(label instanceof HTMLElement)) return { ok: false };
          const visible = isVisible(label);
          const hasText = label.innerText.trim().length > 0;
          return { ok: visible && hasText };
        });
      });

      expect(labelChecks.length).toBeGreaterThan(0);
      expect(labelChecks.every((c) => c.ok)).toBe(true);
    });

    test('Expectation 19: Ensures vertical spacing between a label and its input is less than spacing between form groups', async ({ page }) => {
      const orderForm = page.locator('main form');
      await expect(orderForm).toHaveCount(1);

      const comparisons = await orderForm.evaluate((form) => {
        const isVisible = (el: Element) => {
          if (el.closest('[hidden], [aria-hidden="true"]')) return false;
          const cs = window.getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
          const rect = el.getBoundingClientRect();
          return rect.width > 2 && rect.height > 2;
        };

        const controls = Array.from(
          form.querySelectorAll('input:not([type="hidden"]):not([type="radio"]):not([type="checkbox"]), select, textarea'),
        ).filter(isVisible);

        const metrics = controls.map((ctrl) => {
          const label = ctrl.id ? form.ownerDocument.querySelector(`label[for="${CSS.escape(ctrl.id)}"]`) : null;
          if (!label) return null;
          const labelRect = label.getBoundingClientRect();
          const labelCs = window.getComputedStyle(label);
          const ctrlRect = ctrl.getBoundingClientRect();
          const labelVisualTop = labelRect.top + parseFloat(labelCs.paddingTop || '0');
          const labelVisualBottom = labelRect.bottom - parseFloat(labelCs.paddingBottom || '0');
          const labelToInputGap = ctrlRect.top - labelVisualBottom;
          return { ctrl, label, labelVisualTop, labelToInputGap };
        }).filter((m): m is NonNullable<typeof m> => m !== null);

        const pairs: Array<{ intra: number; inter: number }> = [];
        for (let i = 0; i < metrics.length - 1; i++) {
          const curr = metrics[i];
          const next = metrics[i + 1];
          let group: Element = curr.ctrl;
          while (group.parentElement && !group.parentElement.contains(next.label)) {
            group = group.parentElement;
          }
          const groupPadding = group === curr.ctrl ? 0 : parseFloat(window.getComputedStyle(group).paddingBottom || '0');
          const inter = next.labelVisualTop - (group.getBoundingClientRect().bottom - groupPadding);
          // Fields sharing a row are not stacked groups; Expectation 41 grades the column layout.
          if (inter >= 0) {
            pairs.push({ intra: curr.labelToInputGap, inter });
          }
        }
        return pairs;
      });

      expect(comparisons.length).toBeGreaterThan(0);
      for (const { intra, inter } of comparisons) {
        expect(intra).toBeLessThan(inter);
      }
    });

    test('Expectation 22: Uses non-color visual cues such as visible text and icons to communicate error state', async ({ page }) => {
      const orderForm = page.locator('main form');
      await expect(orderForm).toHaveCount(1);

      const emailInput = orderForm.locator('input[type="email"]');
      await expect(emailInput).toHaveCount(1);
      const visibleCueTexts = (invalidOnly: boolean) =>
        orderForm.evaluate((form, onlyInvalid) => {
          const describers = Array.from(
            form.querySelectorAll(onlyInvalid ? '[aria-invalid="true"][aria-describedby]' : '[aria-describedby]'),
          )
            .flatMap((el) => (el.getAttribute('aria-describedby') ?? '').trim().split(/\s+/).filter(Boolean))
            .map((id) => form.ownerDocument.getElementById(id));
          const alerts = Array.from(
            (form.closest('main') ?? form).querySelectorAll(
              '[role="alert"], [role="status"], [aria-live="assertive"], [aria-live="polite"]',
            ),
          );
          return [...describers, ...alerts]
            .filter((el): el is HTMLElement => {
              if (!(el instanceof HTMLElement) || el.closest('[hidden], [aria-hidden="true"]')) return false;
              const cs = window.getComputedStyle(el);
              const rect = el.getBoundingClientRect();
              return (
                cs.display !== 'none' &&
                cs.visibility !== 'hidden' &&
                parseFloat(cs.opacity) > 0 &&
                rect.width > 2 &&
                rect.height > 2 &&
                el.innerText.trim().length > 0
              );
            })
            .map((el) => el.innerText.trim());
        }, invalidOnly);

      const textsBeforeSubmit = new Set(await visibleCueTexts(false));

      await emailInput.fill('');
      await orderForm.locator('button[type="submit"]').click();

      await expect(orderForm.locator('[aria-invalid="true"]').first()).toBeAttached();
      await expect
        .poll(async () => (await visibleCueTexts(true)).filter((text) => !textsBeforeSubmit.has(text)).length)
        .toBeGreaterThan(0);
    });

    test('Expectation 36: Keeps the submit button enabled prior to submission rather than disabling it to block validation', async ({ page }) => {
      const submitBtn = page.locator('main form button[type="submit"]');
      await expect(submitBtn).toHaveCount(1);
      await expect(submitBtn).toBeEnabled();
      await expect(submitBtn).not.toHaveAttribute('aria-disabled', 'true');
    });

    test('Expectation 38: Does not display validation errors during active typing on input and clears existing errors once valid', async ({ page }) => {
      const emailInput = page.locator('main form input[type="email"]');
      await expect(emailInput).toHaveCount(1);

      const getDescribedVisibleText = () =>
        emailInput.evaluate((el) => {
          const ids = (el.getAttribute('aria-describedby') ?? '').trim().split(/\s+/).filter(Boolean);
          return ids
            .map((id) => el.ownerDocument.getElementById(id))
            .map((node) => {
              if (!(node instanceof HTMLElement) || node.hidden) return '';
              const cs = window.getComputedStyle(node);
              if (cs.display === 'none' || cs.visibility === 'hidden') return '';
              return node.innerText.trim();
            })
            .join(' | ');
        });

      const baselineText = await getDescribedVisibleText();

      await emailInput.click();
      await emailInput.pressSequentially('alex');
      await expect(emailInput).not.toHaveAttribute('aria-invalid', 'true');
      expect(await getDescribedVisibleText()).toBe(baselineText);

      await page.keyboard.press('Tab');
      await expect(emailInput).toHaveAttribute('aria-invalid', 'true');

      await emailInput.focus();
      await emailInput.pressSequentially('@example.com');
      await expect(emailInput).not.toHaveAttribute('aria-invalid', 'true');
      expect(await getDescribedVisibleText()).toBe(baselineText);
    });

    test('Expectation 39: Runs validation checks and shows error messages on blur or focusout', async ({ page }) => {
      const emailInput = page.locator('main form input[type="email"]');
      await expect(emailInput).toHaveCount(1);

      const getDescribedVisibleText = () =>
        emailInput.evaluate((el) => {
          const ids = (el.getAttribute('aria-describedby') ?? '').trim().split(/\s+/).filter(Boolean);
          return ids
            .map((id) => el.ownerDocument.getElementById(id))
            .map((node) => {
              if (!(node instanceof HTMLElement) || node.hidden) return '';
              const cs = window.getComputedStyle(node);
              if (cs.display === 'none' || cs.visibility === 'hidden') return '';
              return node.innerText.trim();
            })
            .filter(Boolean);
        });

      const beforeTexts = await getDescribedVisibleText();

      await emailInput.click();
      await emailInput.pressSequentially('not-a-valid-email');
      await page.keyboard.press('Tab');

      await expect(emailInput).toHaveAttribute('aria-invalid', 'true');
      const afterTexts = await getDescribedVisibleText();
      expect(afterTexts.length).toBeGreaterThan(0);
      expect(afterTexts.join(' | ')).not.toBe(beforeTexts.join(' | '));
    });

    test('Expectation 40: Blocks invalid payloads on submit and routes focus to the first invalid control or error summary', async ({ page }) => {
      const orderForm = page.locator('main form');
      await expect(orderForm).toHaveCount(1);

      const postRequests: string[] = [];
      page.on('request', (req) => {
        if (req.method().toUpperCase() === 'POST') {
          postRequests.push(req.url());
        }
      });

      const emailInput = orderForm.locator('input[type="email"]');
      await emailInput.fill('');
      await page.evaluate(() => {
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
      });

      await orderForm.locator('button[type="submit"]').click();

      const focusTarget = () =>
        page.evaluate(() => {
          const active = document.activeElement;
          const form = document.querySelector('main form');
          if (!(active instanceof HTMLElement) || !form) return 'none';
          const isInvalidControl =
            form.contains(active) &&
            (active.getAttribute('aria-invalid') === 'true' ||
              ((active instanceof HTMLInputElement ||
                active instanceof HTMLSelectElement ||
                active instanceof HTMLTextAreaElement) &&
                !active.checkValidity()));
          const live = active.getAttribute('aria-live');
          const isErrorSummary =
            active.closest('main') !== null &&
            (active.getAttribute('role') === 'alert' || live === 'assertive' || live === 'polite') &&
            active.innerText.trim().length > 0;
          return isInvalidControl || isErrorSummary ? 'valid' : 'other';
        });

      await expect.poll(focusTarget).toBe('valid');
      // Let a POST started after the focus move reach the request listener before counting.
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      expect(postRequests.length).toBe(0);
    });

    test('Expectation 41: Uses a single-column layout for vertical scanning of form controls', async ({ page }) => {
      const orderForm = page.locator('main form');
      await expect(orderForm).toHaveCount(1);

      const rects = await orderForm.evaluate((form) => {
        const isVisible = (el: Element) => {
          if (el.closest('[hidden], [aria-hidden="true"]')) return false;
          const cs = window.getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
          const r = el.getBoundingClientRect();
          return r.width > 2 && r.height > 2;
        };

        return Array.from(
          form.querySelectorAll('input:not([type="hidden"]):not([type="radio"]):not([type="checkbox"]), select, textarea'),
        )
          .filter(isVisible)
          .map((el) => {
            const r = el.getBoundingClientRect();
            return { top: r.top, bottom: r.bottom };
          });
      });

      expect(rects.length).toBeGreaterThanOrEqual(3);
      for (let i = 0; i < rects.length - 1; i++) {
        expect(rects[i + 1].top).toBeGreaterThanOrEqual(rects[i].bottom - 1);
      }
    });

    test('Expectation 42: Sets computed font-size to at least 1rem (16px) on form inputs', async ({ page }) => {
      const orderForm = page.locator('main form');
      await expect(orderForm).toHaveCount(1);

      const fontSizes = await orderForm.evaluate((form) => {
        const isVisible = (el: Element) => {
          if (el.closest('[hidden], [aria-hidden="true"]')) return false;
          const cs = window.getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
          const r = el.getBoundingClientRect();
          return r.width > 2 && r.height > 2;
        };

        return Array.from(
          form.querySelectorAll('input:not([type="hidden"]):not([type="radio"]):not([type="checkbox"]), select, textarea'),
        )
          .filter(isVisible)
          .map((el) => parseFloat(window.getComputedStyle(el).fontSize));
      });

      expect(fontSizes.length).toBeGreaterThan(0);
      for (const size of fontSizes) {
        expect(size).toBeGreaterThanOrEqual(16);
      }
    });

    test('Expectation 43: Ensures interactive form controls and choice tap targets are at least 48px', async ({ page }) => {
      const orderForm = page.locator('main form');
      await expect(orderForm).toHaveCount(1);

      const tapTargets = await orderForm.evaluate((form) => {
        const isVisible = (el: Element) => {
          if (el.closest('[hidden], [aria-hidden="true"]')) return false;
          const cs = window.getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
          const r = el.getBoundingClientRect();
          return r.width > 2 && r.height > 2;
        };

        const controls = Array.from(
          form.querySelectorAll('input:not([type="hidden"]), select, textarea, button[type="submit"]'),
        ).filter(isVisible);

        return controls.map((el) => {
          const rect = el.getBoundingClientRect();
          const type = el.getAttribute('type')?.toLowerCase();
          if (type === 'radio' || type === 'checkbox') {
            const label =
              (el.id ? form.ownerDocument.querySelector(`label[for="${CSS.escape(el.id)}"]`) : null) ?? el.closest('label');
            const labelRect = label ? label.getBoundingClientRect() : rect;
            return {
              width: Math.max(rect.right, labelRect.right) - Math.min(rect.left, labelRect.left),
              height: Math.max(rect.bottom, labelRect.bottom) - Math.min(rect.top, labelRect.top),
            };
          }
          return { width: rect.width, height: rect.height };
        });
      });

      expect(tapTargets.length).toBeGreaterThan(0);
      for (const target of tapTargets) {
        expect(target.height).toBeGreaterThanOrEqual(47.5);
        expect(target.width).toBeGreaterThanOrEqual(47.5);
      }
    });

    test('Expectation 47: Ensures visible form inputs have adequate border contrast (>= 3:1)', async ({ page }) => {
      const orderForm = page.locator('main form');
      await expect(orderForm).toHaveCount(1);

      const borderMetrics = await orderForm.evaluate((form) => {
        const canvas = document.createElement('canvas');
        canvas.width = 1;
        canvas.height = 1;
        const ctx = canvas.getContext('2d')!;

        const parseColor = (cssColor: string): [number, number, number, number] => {
          ctx.clearRect(0, 0, 1, 1);
          ctx.fillStyle = cssColor;
          ctx.fillRect(0, 0, 1, 1);
          const d = ctx.getImageData(0, 0, 1, 1).data;
          return [d[0], d[1], d[2], d[3] / 255];
        };

        const luminance = ([r, g, b]: [number, number, number]): number => {
          const toLinear = (c: number) => {
            const s = c / 255;
            return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
          };
          return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
        };

        const resolveBg = (el: Element): [number, number, number] => {
          let curr: Element | null = el;
          while (curr) {
            const [r, g, b, a] = parseColor(window.getComputedStyle(curr).backgroundColor);
            if (a >= 0.95) return [r, g, b];
            curr = curr.parentElement;
          }
          return [255, 255, 255];
        };

        const isVisible = (el: Element) => {
          if (el.closest('[hidden], [aria-hidden="true"]')) return false;
          const cs = window.getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
          const r = el.getBoundingClientRect();
          return r.width > 2 && r.height > 2;
        };

        return Array.from(
          form.querySelectorAll('input:not([type="hidden"]):not([type="radio"]):not([type="checkbox"]), select, textarea'),
        )
          .filter(isVisible)
          .map((el) => {
            const cs = window.getComputedStyle(el);
            const width = parseFloat(cs.borderTopWidth);
            const style = cs.borderTopStyle;
            const [br, bg, bb] = parseColor(cs.borderTopColor);
            const bgRgb = resolveBg(el);
            const l1 = luminance([br, bg, bb]);
            const l2 = luminance(bgRgb);
            const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
            return { width, style, ratio };
          });
      });

      expect(borderMetrics.length).toBeGreaterThan(0);
      for (const m of borderMetrics) {
        expect(m.style).not.toBe('none');
        expect(m.width).toBeGreaterThanOrEqual(1);
        expect(m.ratio).toBeGreaterThanOrEqual(3);
      }
    });

    test('Expectation 65: Accepts non-Latin Unicode characters in customer name fields', async ({ page }) => {
      const nameInput = page.locator('main form input[autocomplete="name"]');
      await expect(nameInput).toHaveCount(1);

      await nameInput.click();
      await nameInput.fill('佐藤 花子');
      await page.keyboard.press('Tab');

      const isValid = await nameInput.evaluate((el) => (el as HTMLInputElement).checkValidity());
      expect(isValid).toBe(true);
      await expect(nameInput).not.toHaveAttribute('aria-invalid', 'true');
    });

    test('Expectation 66: Supports Tab and Shift+Tab keyboard navigation with visible focus indicators', async ({ page }) => {
      const nameInput = page.locator('main form input[autocomplete="name"]');
      await expect(nameInput).toHaveCount(1);

      await nameInput.focus();
      await page.keyboard.press('Tab');

      const forwardStep = await page.locator('main form').evaluate((form) => {
        const active = document.activeElement;
        if (!active || !form.contains(active)) return { movedInsideForm: false, hasFocusIndicator: false, isNameInput: false };
        const cs = window.getComputedStyle(active);
        const hasOutline = cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 1;
        const hasShadow = cs.boxShadow !== 'none' && cs.boxShadow !== '';
        return {
          movedInsideForm: true,
          hasFocusIndicator: hasOutline || hasShadow,
          isNameInput: active.getAttribute('autocomplete') === 'name',
        };
      });

      expect(forwardStep.movedInsideForm).toBe(true);
      expect(forwardStep.isNameInput).toBe(false);
      expect(forwardStep.hasFocusIndicator).toBe(true);

      await page.keyboard.press('Shift+Tab');

      const backwardStep = await page.locator('main form').evaluate((form) => {
        const active = document.activeElement;
        if (!active || !form.contains(active)) return { returnedToName: false, hasFocusIndicator: false };
        const cs = window.getComputedStyle(active);
        const hasOutline = cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 1;
        const hasShadow = cs.boxShadow !== 'none' && cs.boxShadow !== '';
        return {
          returnedToName: active.getAttribute('autocomplete') === 'name',
          hasFocusIndicator: hasOutline || hasShadow,
        };
      });

      expect(backwardStep.returnedToName).toBe(true);
      expect(backwardStep.hasFocusIndicator).toBe(true);
    });
  });
});
