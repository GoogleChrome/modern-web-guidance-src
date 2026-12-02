import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  findMissingRedirects,
  getPublishedGuideSlugs,
  isPublishedGuideContent,
  loadRedirects,
  SLUG_PATTERN,
  validateRedirects,
} from './redirects.ts';

describe('guides/redirects.json repository check', () => {
  it('has valid redirect entries resolving to active published guides without chains or cycles', () => {
    const redirects = loadRedirects();
    const published = getPublishedGuideSlugs();
    assert.deepStrictEqual(validateRedirects(redirects, published), []);
  });
});

describe('SLUG_PATTERN', () => {
  it('matches <category>/<id> slugs and rejects paths or extensions', () => {
    assert.strictEqual(SLUG_PATTERN.test('visual-design/teaser'), true);
    assert.strictEqual(SLUG_PATTERN.test('retired-category/old-guide'), true);
    assert.strictEqual(SLUG_PATTERN.test('/visual-design/teaser'), false);
    assert.strictEqual(SLUG_PATTERN.test('visual-design/teaser.md'), false);
    assert.strictEqual(SLUG_PATTERN.test('guides'), false);
  });
});

describe('loadRedirects', () => {
  it('returns empty object when missing and rejects non-object or non-string entries', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mwg-redirects-'));
    try {
      assert.deepStrictEqual(loadRedirects(path.join(tmpDir, 'missing.json')), {});

      const badArray = path.join(tmpDir, 'array.json');
      fs.writeFileSync(badArray, '[]');
      assert.throws(() => loadRedirects(badArray), /JSON object/);

      const badValue = path.join(tmpDir, 'bad-val.json');
      fs.writeFileSync(badValue, '{"css/old": 123}');
      assert.throws(() => loadRedirects(badValue), /must be a string/);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('validateRedirects', () => {
  const published = new Set(['visual-design/teaser', 'js/js', 'css/css-layout']);

  it('accepts active guide, guides index, and retired-category source slugs', () => {
    assert.deepStrictEqual(
      validateRedirects(
        {
          'visual-design/soft-edge-content-fade': 'visual-design/teaser',
          'retired-category/moved-guide': 'css/css-layout',
          'js/removed-guide': 'guides',
        },
        published,
      ),
      [],
    );
  });

  it('rejects bad source shape, active source, unknown target, self-redirect, chains, and cycles', () => {
    const errs = validateRedirects(
      {
        '/bad/leading-slash': 'css/css-layout',
        'visual-design/teaser': 'css/css-layout',
        'css/missing-target': 'css/does-not-exist',
        'css/self': 'css/self',
        'css/hop-a': 'css/hop-b',
        'css/hop-b': 'css/css-layout',
        'js/cycle-a': 'js/cycle-b',
        'js/cycle-b': 'js/cycle-a',
      },
      published,
    );

    assert.ok(errs.some((e) => e.includes('Invalid redirect source')));
    assert.ok(errs.some((e) => e.includes('still a published guide')));
    assert.ok(errs.some((e) => e.includes('does not resolve to a published guide')));
    assert.ok(errs.some((e) => e.includes('Self-redirect')));
    assert.ok(errs.some((e) => e.includes('chain/cycle') && e.includes('css/hop-a')));
    assert.ok(errs.some((e) => e.includes('chain/cycle') && e.includes('js/cycle-a')));
  });
});

describe('findMissingRedirects and isPublishedGuideContent', () => {
  it('ignores unpublished stubs and nested files, and flags removed published guides missing redirects', () => {
    const publishedMd = '---\nname: teaser\ndescription: d\nweb-feature-ids: []\n---\n# Teaser\n\nBody.\n';
    const stubMd = '---\nname: stub\ndescription: d\n---\n';
    const draftMd = '---\nname: wip\ndraft: wip\n---\n# WIP\n\nBody.\n';

    assert.strictEqual(isPublishedGuideContent('guides/visual-design/teaser/guide.md', publishedMd), true);
    assert.strictEqual(isPublishedGuideContent('guides/visual-design/stub/guide.md', stubMd), false);
    assert.strictEqual(isPublishedGuideContent('guides/visual-design/wip/guide.md', draftMd), false);
    assert.strictEqual(isPublishedGuideContent('guides/performance/nested/deep/guide.md', publishedMd), false);
    assert.strictEqual(isPublishedGuideContent('guides/visual-design/teaser/guide.md', null), false);

    const base = new Set(['visual-design/old-one', 'visual-design/old-two', 'css/css-layout']);
    const head = new Set(['visual-design/new-one', 'css/css-layout']);
    assert.deepStrictEqual(
      findMissingRedirects(base, head, { 'visual-design/old-one': 'visual-design/new-one' }),
      ['visual-design/old-two'],
    );
  });
});
