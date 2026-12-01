import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { gitExec } from '../core/git-utils.ts';
import { rootDir } from '../core/paths.ts';
import {
  findMissingRedirects,
  getPublishedGuideSlugs,
  isPublishedGuideContent,
  loadRedirects,
  REDIRECTS_FILE,
  validateRedirects,
} from '../core/redirects.ts';

function getFileAtRef(repoDir: string, ref: string, filePath: string): string | null {
  try {
    return gitExec(['show', `${ref}:${filePath}`], { cwd: repoDir, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return null;
  }
}

export interface CheckRedirectsOptions {
  repoDir?: string;
  redirectsPath?: string;
}

/**
 * Parses `git diff --name-status <mergeBase> -- guides/` output and returns `guides/<cat>/<id>/guide.md`
 * paths whose content or presence changed relative to the working tree.
 */
export function parseCandidateGuidePaths(diffOutput: string): Set<string> {
  const candidatePaths = new Set<string>();
  for (const line of diffOutput.split(/\r?\n/).filter(Boolean)) {
    const [status, filePath] = line.split('\t');
    if ((status === 'D' || status === 'M' || status?.startsWith('R') || status?.startsWith('C')) && filePath?.endsWith('/guide.md')) {
      candidatePaths.add(filePath);
    }
  }
  return candidatePaths;
}

export function getRemovedPublishedSlugsSince(
  baseRef: string,
  headSlugs: ReadonlySet<string>,
  options: CheckRedirectsOptions = {},
): string[] {
  const repoDir = options.repoDir ?? rootDir;
  const redirectsPath = options.redirectsPath ?? (options.repoDir ? path.join(repoDir, 'guides', 'redirects.json') : REDIRECTS_FILE);

  const mergeBase = gitExec(['merge-base', baseRef, 'HEAD'], { cwd: repoDir }).trim();
  const diffOutput = gitExec(['diff', '--name-status', mergeBase, '--', 'guides/'], { cwd: repoDir }).trim();
  if (!diffOutput) return [];

  const basePublished = new Set<string>();
  for (const filePath of parseCandidateGuidePaths(diffOutput)) {
    if (isPublishedGuideContent(filePath, getFileAtRef(repoDir, mergeBase, filePath))) {
      const [, category, id] = filePath.split('/');
      basePublished.add(`${category}/${id}`);
    }
  }

  const redirects = loadRedirects(redirectsPath);
  return findMissingRedirects(basePublished, headSlugs, redirects);
}

function main() {
  const { values } = parseArgs({
    options: {
      'base-ref': { type: 'string' },
    },
  });

  const baseRef = values['base-ref'] || (process.env.GITHUB_BASE_REF ? `origin/${process.env.GITHUB_BASE_REF}` : 'origin/main');
  const redirects = loadRedirects();
  const headPublished = getPublishedGuideSlugs();

  const validationErrors = validateRedirects(redirects, headPublished);
  const missingRedirects = getRemovedPublishedSlugsSince(baseRef, headPublished);

  if (validationErrors.length === 0 && missingRedirects.length === 0) {
    console.log(`✅ Redirects check passed (${Object.keys(redirects).length} redirect(s), 0 missing).`);
    return;
  }

  for (const err of validationErrors) {
    console.error(`❌ ${err}`);
  }
  for (const slug of missingRedirects) {
    console.error(`❌ Published guide "${slug}" was removed/unpublished vs ${baseRef} without an entry in guides/redirects.json.`);
  }
  process.exit(1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
