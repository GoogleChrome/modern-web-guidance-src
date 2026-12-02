import fs from 'node:fs';
import path from 'node:path';
import { isBundledGuide, parseGuideMetadata, scanAllGuides } from './guide-validation.ts';
import { guidesDir } from './paths.ts';

export const REDIRECTS_FILE = path.join(guidesDir, 'redirects.json');
export const GUIDES_INDEX_TARGET = 'guides';
export const SLUG_PATTERN = /^[a-z0-9-]+\/[a-z0-9-]+$/;

/**
 * Loads and type-checks `guides/redirects.json`. Returns `{}` if the file does not exist.
 */
export function loadRedirects(filePath = REDIRECTS_FILE): Record<string, string> {
  if (!fs.existsSync(filePath)) return {};
  const raw = fs.readFileSync(filePath, 'utf8');
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`Invalid JSON in ${filePath}: ${(err as Error).message}`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`${filePath} must be a JSON object mapping "<category>/<id>" to "<category>/<id>" or "${GUIDES_INDEX_TARGET}".`);
  }
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (typeof value !== 'string') {
      throw new Error(`${filePath}: redirect target for "${key}" must be a string.`);
    }
    result[key] = value;
  }
  return result;
}

/**
 * Returns `<category>/<id>` slugs for every guide eligible for publishing.
 */
export function getPublishedGuideSlugs(scanDir = guidesDir): Set<string> {
  const slugs = new Set<string>();
  for (const inv of scanAllGuides(scanDir)) {
    if (isBundledGuide(inv)) {
      slugs.add(`${inv.category}/${inv.name}`);
    }
  }
  return slugs;
}

/**
 * Checks whether a single `guides/<cat>/<id>/guide.md` file represents a published guide.
 * Returns false (without throwing) on malformed legacy draft metadata or non-guide paths.
 */
export function isPublishedGuideContent(relativePath: string, content: string | null): boolean {
  if (content === null) return false;
  const parts = relativePath.split('/');
  if (parts.length !== 4 || parts[0] !== 'guides' || parts[3] !== 'guide.md') {
    return false;
  }
  const [, category, name] = parts;
  if (category.startsWith('.') || name.startsWith('.') || category === 'node_modules' || name === 'node_modules') {
    return false;
  }
  try {
    const meta = parseGuideMetadata(content, relativePath);
    return isBundledGuide({ category, name, isPublished: meta.hasGuide && !meta.draft });
  } catch {
    return false;
  }
}

/**
 * Validates `guides/redirects.json` entries against the active published guide set:
 * - `from` has `<category>/<id>` shape (allowing retired categories) and is not currently published
 * - `to` resolves to an active published guide or `"guides"` (preventing chains and cycles)
 */
export function validateRedirects(
  redirects: Record<string, string>,
  publishedSlugs: ReadonlySet<string> = getPublishedGuideSlugs(),
): string[] {
  const errors: string[] = [];

  for (const [from, to] of Object.entries(redirects)) {
    if (!SLUG_PATTERN.test(from)) {
      errors.push(`Invalid redirect source "${from}": expected "<category>/<id>".`);
      continue;
    }
    if (publishedSlugs.has(from)) {
      errors.push(`Redirect source "${from}" is still a published guide (DevSite ignores _redirects.yaml when the origin page exists).`);
    }
    if (from === to) {
      errors.push(`Self-redirect on "${from}".`);
      continue;
    }
    if (Object.hasOwn(redirects, to)) {
      errors.push(`Redirect chain/cycle detected: "${from}" -> "${to}" -> "${redirects[to]}". Point "${from}" directly to the final destination.`);
      continue;
    }
    if (to !== GUIDES_INDEX_TARGET && !publishedSlugs.has(to)) {
      errors.push(`Redirect target "${to}" for "${from}" does not resolve to a published guide (or "${GUIDES_INDEX_TARGET}").`);
    }
  }

  return errors;
}

/**
 * Finds previously published guide slugs that are no longer published and lack a redirect entry.
 */
export function findMissingRedirects(
  basePublishedSlugs: ReadonlySet<string>,
  headPublishedSlugs: ReadonlySet<string>,
  redirects: Record<string, string>,
): string[] {
  const missing: string[] = [];
  for (const slug of basePublishedSlugs) {
    if (!headPublishedSlugs.has(slug) && !Object.hasOwn(redirects, slug)) {
      missing.push(slug);
    }
  }
  return missing.sort();
}
