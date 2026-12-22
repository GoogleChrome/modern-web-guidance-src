import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gitExec } from '../core/git-utils.ts';
import { getPublishedGuideSlugs } from '../core/redirects.ts';
import { findMissingRedirectsSince } from './check-redirects.ts';

function setupTempGitRepo(): string {
  const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mwg-check-redirects-'));
  const git = (args: string[]) => gitExec(args, { cwd: repoDir, isolated: true });

  git(['init', '-b', 'main']);
  git(['config', 'user.name', 'Test']);
  git(['config', 'user.email', 'test@example.com']);

  const guides: Record<string, string> = {
    'guides/css/kept-guide/guide.md': '---\nname: kept-guide\ndescription: Kept\nweb-feature-ids: []\n---\n# Kept\n\nBody.\n',
    'guides/css/renamed-guide/guide.md': '---\nname: renamed-guide\ndescription: Renamed\nweb-feature-ids: []\n---\n# Renamed\n\nBody.\n',
    'guides/css/demoted-guide/guide.md': '---\nname: demoted-guide\ndescription: Demoted\nweb-feature-ids: []\n---\n# Demoted\n\nBody.\n',
    'guides/css/deleted-stub/guide.md': '---\nname: deleted-stub\ndescription: Stub\n---\n',
  };
  for (const [rel, content] of Object.entries(guides)) {
    const abs = path.join(repoDir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
  }
  fs.writeFileSync(
    path.join(repoDir, 'guides/redirects.json'),
    JSON.stringify({ 'css/existing-redirected': 'css/kept-guide' }) + '\n',
  );
  git(['add', '.']);
  git(['commit', '-m', 'base guides']);
  return repoDir;
}

describe('findMissingRedirectsSince', () => {
  it('flags committed/uncommitted removals, demotions, and dropped redirects unless republished', () => {
    const repoDir = setupTempGitRepo();
    const git = (args: string[]) => gitExec(args, { cwd: repoDir, isolated: true });

    try {
      // Uncommitted changes directly on branch matching base HEAD:
      // 1) Rename published guide -> replaced in working tree without redirect yet
      fs.mkdirSync(path.join(repoDir, 'guides/js/new-name'), { recursive: true });
      fs.writeFileSync(
        path.join(repoDir, 'guides/js/new-name/guide.md'),
        '---\nname: new-name\ndescription: New\nweb-feature-ids: []\n---\n# New\n\nBody.\n',
      );
      fs.rmSync(path.join(repoDir, 'guides/css/renamed-guide'), { recursive: true, force: true });
      // 2) Demote published guide to draft in working tree
      fs.writeFileSync(
        path.join(repoDir, 'guides/css/demoted-guide/guide.md'),
        '---\nname: demoted-guide\ndescription: Demoted\ndraft: wip\n---\n# Demoted\n\nBody.\n',
      );
      // 3) Delete unpublished stub (should NOT fire)
      fs.rmSync(path.join(repoDir, 'guides/css/deleted-stub'), { recursive: true, force: true });

      const workingSlugs = getPublishedGuideSlugs(path.join(repoDir, 'guides'));
      assert.deepStrictEqual(
        findMissingRedirectsSince(
          'main',
          workingSlugs,
          { 'css/existing-redirected': 'css/kept-guide' },
          { repoDir },
        ),
        ['css/demoted-guide', 'css/renamed-guide'],
      );

      // Dropping an existing redirect from redirects.json without touching any guide.md still fails
      assert.deepStrictEqual(
        findMissingRedirectsSince(
          'main',
          workingSlugs,
          { 'css/renamed-guide': 'js/new-name', 'css/demoted-guide': 'guides' },
          { repoDir },
        ),
        ['css/existing-redirected'],
      );

      // Keeping the existing redirect (or republishing that slug) satisfies the check
      assert.deepStrictEqual(
        findMissingRedirectsSince(
          'main',
          workingSlugs,
          {
            'css/existing-redirected': 'css/kept-guide',
            'css/renamed-guide': 'js/new-name',
            'css/demoted-guide': 'guides',
          },
          { repoDir },
        ),
        [],
      );
      const republishedSlugs = new Set([...workingSlugs, 'css/existing-redirected']);
      assert.deepStrictEqual(
        findMissingRedirectsSince(
          'main',
          republishedSlugs,
          { 'css/renamed-guide': 'js/new-name', 'css/demoted-guide': 'guides' },
          { repoDir },
        ),
        [],
      );

      // Committed removal on a feature branch vs main still fires
      git(['checkout', '-b', 'pr-branch']);
      git(['add', '-A']);
      git(['commit', '-m', 'remove without redirects']);
      assert.deepStrictEqual(
        findMissingRedirectsSince('main', workingSlugs, {}, { repoDir }),
        ['css/demoted-guide', 'css/existing-redirected', 'css/renamed-guide'],
      );
    } finally {
      fs.rmSync(repoDir, { recursive: true, force: true });
    }
  });
});
