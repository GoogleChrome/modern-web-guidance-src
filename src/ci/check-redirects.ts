import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { gitExec } from '../core/git-utils.ts';
import { rootDir } from '../core/paths.ts';
import {
  findMissingRedirects,
  getPublishedGuideSlugs,
  isPublishedGuideContent,
  loadRedirects,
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
}

export function findMissingRedirectsSince(
  baseRef: string,
  headSlugs: ReadonlySet<string>,
  redirects: Record<string, string>,
  options: CheckRedirectsOptions = {},
): string[] {
  const repoDir = options.repoDir ?? rootDir;
  const mergeBase = gitExec(['merge-base', baseRef, 'HEAD'], { cwd: repoDir }).trim();
  const diffOutput = gitExec(
    ['diff', '--name-only', '--no-renames', '--diff-filter=DM', mergeBase, '--', 'guides/*/*/guide.md'],
    { cwd: repoDir },
  ).trim();

  const mustStayCovered = new Set<string>();
  if (diffOutput) {
    for (const filePath of diffOutput.split(/\r?\n/).filter(Boolean)) {
      if (isPublishedGuideContent(filePath, getFileAtRef(repoDir, mergeBase, filePath))) {
        const [, category, id] = filePath.split('/');
        mustStayCovered.add(`${category}/${id}`);
      }
    }
  }

  const baseRedirectsRaw = getFileAtRef(repoDir, mergeBase, 'guides/redirects.json');
  if (baseRedirectsRaw) {
    const baseRedirects = JSON.parse(baseRedirectsRaw) as Record<string, unknown>;
    for (const from of Object.keys(baseRedirects)) {
      mustStayCovered.add(from);
    }
  }

  return findMissingRedirects(mustStayCovered, headSlugs, redirects);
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
  const missingRedirects = findMissingRedirectsSince(baseRef, headPublished, redirects);

  if (missingRedirects.length === 0) {
    console.log(`✅ Redirects check passed (${Object.keys(redirects).length} redirect(s), 0 missing).`);
    return;
  }

  for (const slug of missingRedirects) {
    console.error(`❌ Published guide "${slug}" was removed/unpublished (or its redirect was dropped) vs ${baseRef} without an entry in guides/redirects.json.`);
  }
  process.exit(1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
