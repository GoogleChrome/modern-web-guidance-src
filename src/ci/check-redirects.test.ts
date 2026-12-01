import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gitExec } from '../core/git-utils.ts';
import { getPublishedGuideSlugs } from '../core/redirects.ts';
import { getRemovedPublishedSlugsSince, parseCandidateGuidePaths } from './check-redirects.ts';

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
  fs.writeFileSync(path.join(repoDir, 'guides/redirects.json'), '{}\n');
  git(['add', '.']);
  git(['commit', '-m', 'base guides']);
  return repoDir;
}

describe('parseCandidateGuidePaths', () => {
  it('handles D, M, rename, and CRLF line endings while ignoring A and non-guide paths', () => {
    const renamePrefix = ['R', '100'].join('');
    const output = [
      'A\tguides/css/new-guide/guide.md\r',
      'D\tguides/css/deleted-guide/guide.md\r',
      'M\tguides/css/drafted-guide/guide.md',
      `${renamePrefix}\tguides/css/old-name/guide.md\tguides/js/new-name/guide.md`,
      'M\tguides/css/kept-guide/demo.html',
    ].join('\n');

    assert.deepStrictEqual(
      [...parseCandidateGuidePaths(output)].sort(),
      [
        'guides/css/deleted-guide/guide.md',
        'guides/css/drafted-guide/guide.md',
        'guides/css/old-name/guide.md',
      ],
    );
  });
});

describe('getRemovedPublishedSlugsSince', () => {
  it('flags committed and uncommitted guide removals/demotions lacking redirects and ignores stubs', () => {
    const repoDir = setupTempGitRepo();
    const git = (args: string[]) => gitExec(args, { cwd: repoDir, isolated: true });

    try {
      // Uncommitted changes directly on branch matching base HEAD (`mergeBase === headSha` case):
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
        getRemovedPublishedSlugsSince('main', workingSlugs, { repoDir }),
        ['css/demoted-guide', 'css/renamed-guide'],
      );

      // Adding redirects on disk resolves them even before committing
      fs.writeFileSync(
        path.join(repoDir, 'guides/redirects.json'),
        JSON.stringify({
          'css/renamed-guide': 'js/new-name',
          'css/demoted-guide': 'guides',
        }),
      );
      assert.deepStrictEqual(
        getRemovedPublishedSlugsSince('main', workingSlugs, { repoDir }),
        [],
      );

      // Committed removal on a feature branch vs main still fires if redirects are absent
      git(['checkout', '-b', 'pr-branch']);
      fs.writeFileSync(path.join(repoDir, 'guides/redirects.json'), '{}\n');
      git(['add', '-A']);
      git(['commit', '-m', 'remove without redirects']);
      assert.deepStrictEqual(
        getRemovedPublishedSlugsSince('main', workingSlugs, { repoDir }),
        ['css/demoted-guide', 'css/renamed-guide'],
      );
    } finally {
      fs.rmSync(repoDir, { recursive: true, force: true });
    }
  });
});
