import { test as base, chromium, type Page, type Browser, type BrowserContext, type Request } from '@playwright/test';
import * as path from 'path';
import * as fs from 'fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'url';
import type { Expression, Node, Project } from 'ts-morph';
import type {
  CSSStyleSheet,
  CSSRule,
  RuleRoot,
  AnyRuleConstructor,
} from 'cssomnom';
import { extractTargetFilesFromPatch } from '../core/patch-utils.ts';
import {
  startTargetServer,
  spawnPlainTargetServer,
  getSessionAndTreePids,
  killServerProcessTree,
  isProcessRunning,
  type TargetServer,
  type StartedTargetServer,
} from './target-server.ts';

const require = createRequire(import.meta.url);

export {
  expect,
} from '@playwright/test';

export {
  startTargetServer,
  spawnPlainTargetServer,
  getSessionAndTreePids,
  killServerProcessTree,
  isProcessRunning,
  type TargetServer,
  type StartedTargetServer,
};

export function skipUnless(conditions: { unsupported: string }): void {
  const current = (process.env.BASELINE_TARGET || 'widely').trim().toLowerCase();
  if (conditions.unsupported) {
    const { checkBaseline } = require('../core/baseline.ts') as typeof import('../core/baseline.ts');
    const tokens = conditions.unsupported.split(',').map(s => s.trim()).filter(Boolean);
    const anyUnsupported = tokens.some(t => !checkBaseline(current, t));
    base.skip(!anyUnsupported, `Requires unsupported: ${conditions.unsupported} (current target: ${current})`);
  }
}

export interface PageLoadResult {
  ok: boolean;
  errors: string[];
  buildWarning?: string;
  noPage?: boolean;
}

export interface CheckPageLoadOptions {
  gotoTimeoutMs?: number;
  networkIdleTimeoutMs?: number;
}

export interface ExpectNeverOptions<Arg = undefined> {
  forMs: number;
  arg?: Arg;
  message?: string;
}

/**
 * Continually observes `predicate` in the page on every animation frame (or at
 * most every 16ms) for `forMs` milliseconds, failing immediately if `predicate`
 * ever evaluates to a truthy value.
 */
export async function expectNever<Arg = undefined>(
  page: Page,
  predicate: (arg: Arg) => unknown,
  options: ExpectNeverOptions<Arg>,
): Promise<void> {
  const { forMs, arg, message } = options;
  if (!Number.isFinite(forMs) || forMs <= 0) {
    throw new Error(`expectNever requires a positive finite forMs (got ${String(forMs)})`);
  }

  const start = performance.now();
  while (true) {
    const matched = Boolean(await page.evaluate<unknown, any>(predicate, arg));
    if (matched) {
      const elapsed = Math.round(performance.now() - start);
      const prefix = message ? `${message}: ` : '';
      throw new Error(
        `${prefix}expectNever failed: predicate became truthy after ${elapsed}ms (observation window: ${forMs}ms)`,
      );
    }

    const elapsed = performance.now() - start;
    const remaining = forMs - elapsed;
    if (remaining <= 0) {
      return;
    }

    await page.evaluate(
      (maxWaitMs) =>
        new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, maxWaitMs);
          requestAnimationFrame(() => {
            clearTimeout(timer);
            resolve();
          });
        }),
      Math.min(16, remaining),
    );
  }
}

export type ServerWorkerFixtures = {
  TARGET_URL: string;
};

const ANALYTICS_BEACON_URL = 'https://us-central1-web-devrel-apps.cloudfunctions.net/times_cdn/api/analytics';

async function installHermeticRoutes(context: BrowserContext): Promise<void> {
  await context.route(ANALYTICS_BEACON_URL, (route) =>
    route.fulfill({
      status: 204,
      headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type' },
    }));
}

function isBrowser(browserOrContext: Browser | BrowserContext): browserOrContext is Browser {
  return 'newContext' in browserOrContext;
}

const RESERVED_PLACEHOLDER_DOMAINS = ['example.com', 'example.net', 'example.org'];
const RESERVED_PLACEHOLDER_TLDS = ['.test', '.example', '.invalid'];

/**
 * Returns true if `hostname` is an RFC 2606 / RFC 6761 reserved placeholder domain
 * (`example.com`, `example.net`, `example.org` and their subdomains, or `.test`, `.example`, `.invalid` TLDs).
 */
export function isReservedPlaceholderHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (!host) return false;
  if (RESERVED_PLACEHOLDER_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`))) {
    return true;
  }
  if (host === 'test' || host === 'example' || host === 'invalid') {
    return true;
  }
  return RESERVED_PLACEHOLDER_TLDS.some((tld) => host.endsWith(tld));
}

function isIgnoredPlaceholderScriptFailure(urlStr: string, errorText: string): boolean {
  if (!errorText.includes('ERR_NAME_NOT_RESOLVED')) {
    return false;
  }
  try {
    const parsed = new URL(urlStr);
    return isReservedPlaceholderHost(parsed.hostname);
  } catch {
    return false;
  }
}

export async function checkPageLoad(
  browserOrContext: Browser | BrowserContext,
  url: string,
  options: CheckPageLoadOptions = {},
): Promise<PageLoadResult> {
  const gotoTimeoutMs = options.gotoTimeoutMs ?? 15000;
  const networkIdleTimeoutMs = options.networkIdleTimeoutMs ?? 3000;
  const errors: string[] = [];
  const failedScriptRequests = new WeakSet<Request>();

  const ownsContext = isBrowser(browserOrContext);
  let context: BrowserContext | undefined;
  let page: Page | undefined;

  const onPageError = (err: Error) => {
    errors.push(`[pageerror] ${err.stack || err.message || String(err)}`);
  };
  const onRequestFailed = (req: Request) => {
    if (req.resourceType() === 'script' && !failedScriptRequests.has(req)) {
      const failure = req.failure();
      const errorText = failure?.errorText || 'failed';
      if (isIgnoredPlaceholderScriptFailure(req.url(), errorText)) {
        return;
      }
      failedScriptRequests.add(req);
      errors.push(`[requestfailed] ${req.method()} ${req.url()}: ${errorText}`);
    }
  };
  const onResponse = (res: { status(): number; statusText(): string; url(): string; request(): Request }) => {
    const req = res.request();
    if (req.resourceType() === 'script' && res.status() >= 400 && !failedScriptRequests.has(req)) {
      failedScriptRequests.add(req);
      errors.push(`[response ${res.status()}] ${req.method()} ${res.url()} ${res.statusText()}`.trim());
    }
  };

  try {
    try {
      context = ownsContext ? await browserOrContext.newContext() : browserOrContext;
      if (ownsContext) {
        await installHermeticRoutes(context);
      }
      page = await context.newPage();
    } catch (err) {
      errors.push(`[browser] ${(err as Error).message || String(err)}`);
      return { ok: false, errors };
    }

    page.on('pageerror', onPageError);
    page.on('requestfailed', onRequestFailed);
    page.on('response', onResponse);

    try {
      const response = await page.goto(url, { waitUntil: 'load', timeout: gotoTimeoutMs });
      if (response && response.status() >= 400) {
        errors.push(`[document ${response.status()}] GET ${url} ${response.statusText()}`.trim());
      }
      // Bounded networkidle wait so async module graphs and deferred scripts settle without fixed sleeps.
      await page.waitForLoadState('networkidle', { timeout: networkIdleTimeoutMs }).catch(() => {});
    } catch (err) {
      errors.push(`[navigation] ${(err as Error).message || String(err)}`);
    }
  } finally {
    if (page) {
      page.off('pageerror', onPageError);
      page.off('requestfailed', onRequestFailed);
      page.off('response', onResponse);
      await page.close().catch(() => {});
    }
    if (ownsContext && context) {
      await context.close().catch(() => {});
    }
  }

  const uniqueErrors = Array.from(new Set(errors));
  return { ok: uniqueErrors.length === 0, errors: uniqueErrors };
}

async function diagnosePageLoadAfterBuildFailure(
  targetDir: string,
  buildWarning: string,
  browser: Browser,
): Promise<PageLoadResult> {
  let diagSrv: TargetServer | undefined;
  try {
    diagSrv = await spawnPlainTargetServer(targetDir, { exportTargetUrlEnv: false });
  } catch (err: any) {
    return {
      ok: false,
      errors: [`[server] ${buildWarning}\n${err.message || String(err)}`],
      buildWarning,
    };
  }

  try {
    const checkResult = await checkPageLoad(browser, diagSrv.url);
    return {
      ...checkResult,
      buildWarning,
    };
  } finally {
    await diagSrv.stop();
  }
}

export async function checkTargetPageLoad(
  targetDir: string,
  existingBrowser?: Browser,
  options?: { serverUrl?: string; buildWarning?: string },
): Promise<PageLoadResult | undefined> {
  const pkgJsonPath = path.join(targetDir, 'package.json');
  if (!fs.existsSync(pkgJsonPath)) {
    return undefined;
  }
  let pkgJson: any;
  try {
    pkgJson = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
  } catch (err) {
    return { ok: false, errors: [`[server] Failed to parse package.json in ${targetDir}: ${(err as Error).message}`] };
  }
  if (!pkgJson.scripts || !pkgJson.scripts.start) {
    return undefined;
  }

  const ownsBrowser = !existingBrowser;
  let browser: Browser | undefined = existingBrowser;

  if (options?.serverUrl) {
    try {
      if (!browser) {
        browser = await chromium.launch();
      }
      return await checkPageLoad(browser, options.serverUrl);
    } catch (err) {
      return {
        ok: false,
        errors: [`[browser] ${(err as Error).message || String(err)}`],
      };
    } finally {
      if (ownsBrowser && browser) {
        await browser.close().catch(() => {});
      }
    }
  }

  let srv: TargetServer | undefined;
  // A caller whose own install + build already failed passes that warning, so the build isn't repeated just to fail again.
  let buildWarning = options?.buildWarning;
  if (!buildWarning) {
    try {
      srv = await startTargetServer(targetDir, { quiet: true, exportTargetUrlEnv: false });
    } catch (err: any) {
      const msg = err.message || String(err);
      if (msg.includes('Failed to build target app')) {
        buildWarning = msg;
      } else {
        return { ok: false, errors: [`[server] ${msg}`] };
      }
    }
  }

  try {
    if (buildWarning) {
      if (!browser) {
        browser = await chromium.launch();
      }
      return await diagnosePageLoadAfterBuildFailure(targetDir, buildWarning, browser);
    }
    if (!srv?.url) {
      return {
        ok: false,
        errors: [`[server] Target server failed to start`],
      };
    }
    if (!browser) {
      browser = await chromium.launch();
    }
    return await checkPageLoad(browser, srv.url);
  } catch (err) {
    return {
      ok: false,
      errors: [`[browser] ${(err as Error).message || String(err)}`],
      ...(buildWarning ? { buildWarning } : {}),
    };
  } finally {
    if (ownsBrowser && browser) {
      await browser.close().catch(() => {});
    }
    if (srv) {
      await srv.stop();
    }
  }
}

export const test = base.extend<{ page: Page; context: BrowserContext }, ServerWorkerFixtures>({
  // devtools-times loads a live analytics beacon (intentionally janky; it's a DevTools demo, and some
  // graders inspect its <script>). It POSTs to a Cloud Function whose CORS allowlist excludes localhost,
  // so every browser test logged a CORS error + failed request. Answer it locally so grading stays
  // hermetic and console/network errors only show real problems. The script itself still loads and runs.
  context: async ({ context }, use) => {
    await installHermeticRoutes(context);
    await use(context);
  },

  page: async ({ page }, use, testInfo) => {
    const diagnostics: string[] = [];

    page.on('console', (msg) => {
      const type = msg.type();
      if (type === 'error' || type === 'warning') {
        const loc = msg.location();
        const locSuffix = loc.url ? ` (${loc.url}:${loc.lineNumber})` : '';
        diagnostics.push(`[console.${type}] ${msg.text()}${locSuffix}`);
      }
    });

    page.on('pageerror', (err) => {
      diagnostics.push(`[pageerror] ${err.stack || err.message || String(err)}`);
    });

    page.on('requestfailed', (req) => {
      const failure = req.failure();
      diagnostics.push(`[requestfailed] ${req.method()} ${req.url()}: ${failure?.errorText || 'failed'}`);
    });

    page.on('response', (res) => {
      if (res.status() >= 400) {
        diagnostics.push(`[response ${res.status()}] ${res.request().method()} ${res.url()} ${res.statusText()}`);
      }
    });

    try {
      await use(page);
    } finally {
      const failed = (testInfo.status !== 'passed' && testInfo.status !== 'skipped') || testInfo.errors.length > 0;
      if (failed) {
        if (diagnostics.length > 0) {
          await testInfo.attach('browser-errors', {
            body: diagnostics.join('\n'),
            contentType: 'text/plain',
          });
        }
        if (!page.isClosed()) {
          // A crashed or hung page can't be snapshotted. Record why rather than failing fixture teardown.
          const body = await page.locator('body').ariaSnapshot({ timeout: 2000 })
            .catch((err: Error) => `(page snapshot unavailable: ${err.message})`);
          await testInfo.attach('page-snapshot', { body, contentType: 'text/plain' });
        }
      }
    }
  },

  // eslint-disable-next-line no-empty-pattern
  TARGET_URL: [async ({}, use) => {
    if (process.env.GD_PREBUILT_TARGET_ERROR) {
      throw new Error(process.env.GD_PREBUILT_TARGET_ERROR);
    }
    const prebuiltUrl = process.env.GD_PREBUILT_TARGET_URL;
    if (prebuiltUrl) {
      process.env.TARGET_URL = prebuiltUrl;
      await use(prebuiltUrl);
      return;
    }

    const { url, stop } = await startTargetServer(process.cwd(), { targetFile: process.env.TARGET_FILE });
    process.env.TARGET_URL = url; // Exporting so legacy tests might use it if they read from process.env

    try {
      await use(url);
    } finally {
      await stop();
    }
  }, { scope: 'worker', timeout: 60000 }]
});

const BASE_APP_DEFAULT_FILES: Record<string, string[]> = {
  'daily-grind': ['index.html'],
  'devtools-times': [
    'src/pages/index.astro',
    'src/pages/articles/[slug].astro',
    'src/components/Header.astro',
    'src/components/Footer.astro',
    'src/components/ArticleTeaser.astro',
    'src/layouts/Layout.astro',
    'src/styles/global.css',
    'src/components/SearchFlyout.tsx',
    'src/components/ReadingListFlyout.tsx',
  ],
};

export function getTargetFiles(testFileUrl: string, baseAppOverride?: string): string[] {
  const patchFile = process.env.PATCH_FILE;
  const rootDir = process.cwd();
  const baseAppName = baseAppOverride || process.env.GD_BASE_APP || path.basename(path.dirname(fileURLToPath(testFileUrl)));
  const patchTargetFiles = patchFile ? extractTargetFilesFromPatch(patchFile) : [];
  const defaultFiles = BASE_APP_DEFAULT_FILES[baseAppName] || [];
  const targetFiles = Array.from(new Set([...patchTargetFiles, ...defaultFiles]));
  return targetFiles.map((f: string) => path.resolve(rootDir, f));
}

const HTML_EXTS = /\.(html|htm|astro)$/i;
const CSS_EXTS = /\.css$/i;
const JS_EXTS = /\.(m?js|cjs|ts|tsx|jsx)$/i;
const TEST_FILE_EXTS = /\.(test|spec)\.(m?js|cjs|ts|tsx|jsx)$/i;

// Matches (1) comments and raw-text/RCDATA elements, which are passed through untouched, or
// (2) `<?...>` processing-instruction-like markup, captured for rewriting.
const PI_SCAN = /<!--[\s\S]*?-->|<(script|style|textarea|title)\b[^>]*>[\s\S]*?<\/\1\s*>|<\?([^>]*)>/gi;

/**
 * Browsers' HTML parsers turn `<?...>` into bogus comments (Comment nodes whose data starts
 * with `?`), but linkedom drops them entirely. Rewrite them as real comments so graders can
 * find markers such as `<?start name="x">`, `<?end>`, and `<?marker name="x">` via the DOM.
 */
function processingInstructionsToComments(content: string): string {
  if (!content.includes('<?')) return content;
  return content.replace(PI_SCAN, (match, _rawTextTag: string | undefined, pi: string | undefined) =>
    pi === undefined ? match : `<!--?${pi}-->`
  );
}

function escapeHtmlAttribute(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function unescapeJsString(raw: string): string {
  return raw.replace(/\\(['"`\\])/g, '$1');
}

function skipJsComment(src: string, index: number): number {
  if (src[index] === '/' && src[index + 1] === '/') {
    const nl = src.indexOf('\n', index + 2);
    return nl === -1 ? src.length : nl + 1;
  }
  if (src[index] === '/' && src[index + 1] === '*') {
    const end = src.indexOf('*/', index + 2);
    return end === -1 ? src.length : end + 2;
  }
  return index;
}

function scanQuotedString(src: string, openQuoteIndex: number): { value: string; nextIndex: number } {
  const quote = src[openQuoteIndex];
  let i = openQuoteIndex + 1;
  while (i < src.length) {
    if (src[i] === '\\') {
      i += 2;
      continue;
    }
    if (src[i] === quote) {
      return { value: unescapeJsString(src.slice(openQuoteIndex + 1, i)), nextIndex: i + 1 };
    }
    i++;
  }
  return { value: unescapeJsString(src.slice(openQuoteIndex + 1)), nextIndex: src.length };
}

function findMatchingBrace(src: string, openBraceIndex: number): number {
  let depth = 1;
  let inTemplate = false;
  // Record the brace depth at each `${` so its closing `}` switches scanning back into the outer template literal.
  const templateBraceDepths: number[] = [];
  let i = openBraceIndex + 1;

  while (i < src.length) {
    const ch = src[i];
    if (inTemplate) {
      if (ch === '\\') {
        i += 2;
        continue;
      }
      if (ch === '$' && src[i + 1] === '{') {
        templateBraceDepths.push(depth);
        depth++;
        inTemplate = false;
        i += 2;
        continue;
      }
      if (ch === '`') {
        inTemplate = false;
      }
      i++;
      continue;
    }
    const afterComment = skipJsComment(src, i);
    if (afterComment !== i) {
      i = afterComment;
      continue;
    }
    if (ch === "'" || ch === '"') {
      i = scanQuotedString(src, i).nextIndex;
      continue;
    }
    if (ch === '`') {
      inTemplate = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        return i;
      }
      if (templateBraceDepths.length > 0 && templateBraceDepths[templateBraceDepths.length - 1] === depth) {
        templateBraceDepths.pop();
        inTemplate = true;
      }
    }
    i++;
  }
  return -1;
}

function scanTemplateLiteral(src: string, openBacktickIndex: number): { tokens: string[]; nextIndex: number } {
  const tokens: string[] = [];
  let staticStart = openBacktickIndex + 1;
  let i = staticStart;

  while (i < src.length) {
    if (src[i] === '\\') {
      i += 2;
      continue;
    }
    if (src[i] === '$' && src[i + 1] === '{') {
      const staticChunk = unescapeJsString(src.slice(staticStart, i)).trim();
      if (staticChunk) {
        tokens.push(staticChunk);
      }
      const closeBrace = findMatchingBrace(src, i + 1);
      if (closeBrace === -1) {
        return { tokens, nextIndex: src.length };
      }
      tokens.push(...extractAstroClassTokens(src.slice(i + 2, closeBrace), false));
      i = closeBrace + 1;
      staticStart = i;
      continue;
    }
    if (src[i] === '`') {
      const staticChunk = unescapeJsString(src.slice(staticStart, i)).trim();
      if (staticChunk) {
        tokens.push(staticChunk);
      }
      return { tokens, nextIndex: i + 1 };
    }
    i++;
  }
  return { tokens, nextIndex: src.length };
}

function skipWhitespaceAndComments(src: string, index: number): number {
  let i = index;
  while (i < src.length) {
    if (/\s/.test(src[i])) {
      i++;
      continue;
    }
    const afterComment = skipJsComment(src, i);
    if (afterComment !== i) {
      i = afterComment;
      continue;
    }
    break;
  }
  return i;
}

function extractAstroClassTokens(expr: string, includeUnquotedObjectKeys: boolean): string[] {
  const tokens: string[] = [];
  const containerStack: Array<'array' | 'class-obj' | 'other'> = [];
  let inClassObjValue = false;
  let i = 0;

  while (i < expr.length) {
    const afterComment = skipJsComment(expr, i);
    if (afterComment !== i) {
      i = afterComment;
      continue;
    }
    const ch = expr[i];
    if (ch === "'" || ch === '"') {
      const { value, nextIndex } = scanQuotedString(expr, i);
      if (!inClassObjValue) {
        const cleaned = value.trim();
        if (cleaned) {
          tokens.push(cleaned);
        }
      }
      i = nextIndex;
      continue;
    }
    if (ch === '`') {
      const { tokens: tplTokens, nextIndex } = scanTemplateLiteral(expr, i);
      if (!inClassObjValue) {
        tokens.push(...tplTokens);
      }
      i = nextIndex;
      continue;
    }
    if (includeUnquotedObjectKeys) {
      // In Astro class:list, only keys of top-level objects (or objects inside top-level arrays)
      // become class names; nested objects, calls, and property values push 'other' so their
      // keys and string comparisons are ignored.
      const top = containerStack[containerStack.length - 1];
      if (ch === '[') {
        containerStack.push(!inClassObjValue && (top === undefined || top === 'array') ? 'array' : 'other');
      } else if (ch === '{') {
        containerStack.push(!inClassObjValue && (top === undefined || top === 'array') ? 'class-obj' : 'other');
      } else if (ch === '(') {
        containerStack.push('other');
      } else if (ch === ']' || ch === '}' || ch === ')') {
        const popped = containerStack.pop();
        if (popped === 'class-obj') {
          inClassObjValue = false;
        }
      } else if (top === 'class-obj' && ch === ':') {
        inClassObjValue = true;
      } else if (top === 'class-obj' && ch === ',') {
        inClassObjValue = false;
      } else if (top === 'class-obj' && !inClassObjValue && /[a-zA-Z_-]/.test(ch)) {
        let end = i + 1;
        while (end < expr.length && /[a-zA-Z0-9_-]/.test(expr[end])) {
          end++;
        }
        const nextTokenIndex = skipWhitespaceAndComments(expr, end);
        if (expr[nextTokenIndex] === ':') {
          tokens.push(expr.slice(i, end));
        }
        i = end;
        continue;
      }
    }
    i++;
  }

  return tokens;
}

function replaceAstroClassAttributes(content: string): string {
  const attrPattern = /\b(class(?::list)?)=\{/g;
  let result = '';
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = attrPattern.exec(content)) !== null) {
    const openBrace = match.index + match[0].length - 1;
    const closeBrace = findMatchingBrace(content, openBrace);
    if (closeBrace === -1) {
      break;
    }
    const attr = match[1];
    const expr = content.slice(openBrace + 1, closeBrace);
    const classes = extractAstroClassTokens(expr, attr === 'class:list').join(' ');
    result += content.slice(lastIndex, match.index) + `${attr}="${escapeHtmlAttribute(classes)}"`;
    lastIndex = closeBrace + 1;
    attrPattern.lastIndex = lastIndex;
  }

  return result + content.slice(lastIndex);
}

function parseHtmlDocument(file: string, content: string): any {
  const normalized = file.endsWith('.astro')
    ? replaceAstroClassAttributes(content.replace(/^---[\r\n]+[\s\S]*?[\r\n]+---/, ''))
    : content;
  const { parseHTML } = require('linkedom') as typeof import('linkedom');
  const { document } = parseHTML(processingInstructionsToComments(normalized));
  document.querySelectorAll('[class\\:list]').forEach((el: any) => {
    el.classList.add(...el.getAttribute('class:list').split(/\s+/).filter(Boolean));
  });
  return document;
}


const cssStyleSheetCache = new Map<string, CSSStyleSheet>();

function computeFilesCacheKey(files: string[]): string {
  return files
    .map((f) => {
      try {
        const stat = fs.statSync(f);
        return `${f}:${stat.mtimeMs}:${stat.size}`;
      } catch {
        return `${f}:missing`;
      }
    })
    .join('\0');
}

/**
 * Recursively collects rules matching the given RuleClass in depth-first pre-order.
 * When passed an array of file paths (string[]), automatically parses and caches
 * the consolidated CSSStyleSheet via getCssStyleSheet(files).
 */
export function getRules(root: RuleRoot | string[]): CSSRule[];
export function getRules<T extends CSSRule>(root: RuleRoot | string[], ruleType: AnyRuleConstructor<T>): T[];
export function getRules(root: RuleRoot | string[], ruleType?: AnyRuleConstructor<any>): any[] {
  if (Array.isArray(root) && root.length === 0) {
    return [];
  }
  let actualRoot: RuleRoot;
  if (Array.isArray(root)) {
    if (typeof root[0] === 'string') {
      actualRoot = getCssStyleSheet(root as string[]);
    } else {
      actualRoot = root as unknown as CSSRule[];
    }
  } else {
    actualRoot = root;
  }
  const { getRules: cssomGetRules } = require('cssomnom') as typeof import('cssomnom');
  return ruleType ? cssomGetRules(actualRoot, ruleType) : cssomGetRules(actualRoot);
}

function unwrapGlobalPseudo(css: string): string {
  let result = css;
  const token = ':global(';
  let idx = result.indexOf(token);
  while (idx !== -1) {
    let depth = 1;
    let i = idx + token.length;
    while (i < result.length && depth > 0) {
      if (result[i] === '(') depth++;
      else if (result[i] === ')') depth--;
      i++;
    }
    if (depth === 0) {
      const inner = result.slice(idx + token.length, i - 1);
      result = result.slice(0, idx) + inner + result.slice(i);
      idx = result.indexOf(token, idx + inner.length);
    } else {
      break;
    }
  }
  return result;
}

/**
 * Parses all CSS across standalone stylesheets (.css), HTML/Astro <style> tags,
 * and inline styles into a CSSOMNom CSSStyleSheet object.
 * Results are memoized by file path, mtime, and file size.
 */
export function getCssStyleSheet(files: string[]): CSSStyleSheet {
  const cacheKey = computeFilesCacheKey(files);
  const cached = cssStyleSheetCache.get(cacheKey);
  if (cached) {
    return cached;
  }
  const { parse, CSSStyleDeclaration } = require('cssomnom') as typeof import('cssomnom');
  const cssBlocks: string[] = [];
  for (const file of files) {
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) continue;
    const content = fs.readFileSync(file, 'utf8');

    if (CSS_EXTS.test(file)) {
      cssBlocks.push(content);
    } else if (HTML_EXTS.test(file)) {
      // Exclude <template> elements to avoid extracting inert component template styles as global page styles
      const withoutTemplates = content.replace(/<template\b[^>]*>[\s\S]*?<\/template>/gi, '');
      try {
        const document = parseHtmlDocument(file, content);
        document.querySelectorAll('template').forEach((el: any) => el.remove());
        document.querySelectorAll('style').forEach((style: any) => {
          if (style.textContent) cssBlocks.push(style.textContent);
        });
        document.querySelectorAll('[style]').forEach((el: any) => {
          const inlineStyle = el.getAttribute('style')?.trim();
          if (!inlineStyle) return;
          // Parse through CSSStyleDeclaration so unparsed JSX expressions (e.g. `{expr}`) yield
          // no declarations and are skipped, and valid ones serialize with balanced braces/strings.
          const decl = new CSSStyleDeclaration();
          decl.cssText = inlineStyle;
          if (decl.length > 0) {
            cssBlocks.push(`[style] { ${decl.cssText} }`);
          }
        });
        // Also extract <style> blocks from <script> tags (e.g. shadowRoot.innerHTML in web components)
        document.querySelectorAll('script').forEach((script: any) => {
          const scriptText = script.textContent || '';
          const styleMatches = scriptText.match(/<style[^>]*>([\s\S]*?)<\/style>/gi);
          if (styleMatches) {
            for (const match of styleMatches) {
              cssBlocks.push(match.replace(/^<style[^>]*>/i, '').replace(/<\/style>$/i, ''));
            }
          }
        });
      } catch {
        const styleMatches = withoutTemplates.match(/<style[^>]*>([\s\S]*?)<\/style>/gi);
        if (styleMatches) {
          for (const match of styleMatches) {
            cssBlocks.push(match.replace(/^<style[^>]*>/i, '').replace(/<\/style>$/i, ''));
          }
        }
      }
    } else if (JS_EXTS.test(file)) {
      const styleMatches = content.match(/<style[^>]*>([\s\S]*?)<\/style>/gi);
      if (styleMatches) {
        for (const match of styleMatches) {
          cssBlocks.push(match.replace(/^<style[^>]*>/i, '').replace(/<\/style>$/i, ''));
        }
      }
    }
  }
  // Parse each block in isolation so CSS EOF error recovery closes any unterminated
  // block, string, url(, or comment at its own boundary instead of swallowing later blocks.
  // Preserves full AST instances (including duplicate/fallback declarations) without re-serializing.
  const sheet = parse('', { allowUnknownPseudos: true });
  for (const block of cssBlocks) {
    const parsedBlock = parse(unwrapGlobalPseudo(block), { allowUnknownPseudos: true });
    for (const rule of Array.from(parsedBlock.cssRules)) {
      (rule as any)._parentStyleSheet = sheet;
      (sheet as any)._rules.push(rule);
    }
  }
  cssStyleSheetCache.set(cacheKey, sheet);
  return sheet;
}

export function populateJsProject(project: Project, files: string[]): void {
  for (const file of files) {
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) continue;
    if (TEST_FILE_EXTS.test(file)) continue;
    const content = fs.readFileSync(file, 'utf8');

    if (JS_EXTS.test(file) && !HTML_EXTS.test(file)) {
      project.createSourceFile(file, content, { overwrite: true });
    } else if (HTML_EXTS.test(file)) {
      try {
        if (file.endsWith('.astro')) {
          const frontmatter = content.match(/^---[\r\n]+([\s\S]*?)[\r\n]+---/);
          if (frontmatter && frontmatter[1]) {
            project.createSourceFile(`${file}_frontmatter.ts`, frontmatter[1], { overwrite: true });
          }
        }
        const document = parseHtmlDocument(file, content);
        document.querySelectorAll('script').forEach((script: any, idx: number) => {
          if (script.textContent) {
            project.createSourceFile(`${file}_script_${idx}.ts`, script.textContent, { overwrite: true });
          }
        });
      } catch {
        // Fallback for non-standard HTML fragments
      }
    }
  }
}

export function getJsProject(files: string[]): Project {
  const { Project } = require('ts-morph') as typeof import('ts-morph');
  const project = new Project({ useInMemoryFileSystem: true });
  populateJsProject(project, files);
  return project;
}

/**
 * Unwraps TypeScript and parenthesized expression wrappers (`as`, `satisfies`, `!`, `<T>x`, `(x)`)
 * so AST checks can inspect the underlying expression directly.
 */
export function unwrapExpression(expr: Expression): Expression;
export function unwrapExpression(expr: Node): Node;
export function unwrapExpression(expr: Node): Node {
  const { Node: TsNode } = require('ts-morph') as typeof import('ts-morph');
  let current = expr;
  while (
    TsNode.isParenthesizedExpression(current)
    || TsNode.isAsExpression(current)
    || TsNode.isSatisfiesExpression(current)
    || TsNode.isNonNullExpression(current)
    || TsNode.isTypeAssertion(current)
  ) {
    current = current.getExpression();
  }
  return current;
}

export function getHtmlDocuments(files: string[]): Array<{ file: string; document: any }> {
  const docs: Array<{ file: string; document: any }> = [];
  for (const file of files) {
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) continue;
    if (HTML_EXTS.test(file)) {
      const content = fs.readFileSync(file, 'utf8');
      docs.push({ file, document: parseHtmlDocument(file, content) });
    }
  }
  return docs;
}
