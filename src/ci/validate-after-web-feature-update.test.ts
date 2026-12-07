import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  replaceFeatureIdInGuideMarkdown,
  replaceFeatureIdInGraderTs,
  validateAfterWebFeatureUpdate,
} from './validate-after-web-feature-update.ts';

const tempDirs: string[] = [];

function seedRepo(files: Record<string, string | object>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-validate-test-'));
  tempDirs.push(dir);
  fs.mkdirSync(path.join(dir, 'features'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'guides'), { recursive: true });
  for (const [relPath, content] of Object.entries(files)) {
    const fullPath = path.join(dir, relPath);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, typeof content === 'string' ? content : JSON.stringify(content, null, 2) + '\n');
  }
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('replaceFeatureIdInGuideMarkdown', () => {
  it('replaces tmp ID in frontmatter and commented/active macros while preserving comments', () => {
    const input = [
      '---',
      'name: custom-text-decorations',
      'web-feature-ids:',
      '  - text-decoration',
      '  - tmp-text-decoration-inset # pending review',
      '---',
      '# Custom text decorations',
      '',
      '{# {{ BASELINE_STATUS("tmp-text-decoration-inset") }} #}',
      '{{ BASELINE_STATUS(\'tmp-text-decoration-inset\', "css.properties.text-decoration-inset") }}',
      'Prose mentioning tmp-text-decoration-inset stays untouched.',
      '',
    ].join('\n');

    assert.strictEqual(
      replaceFeatureIdInGuideMarkdown(input, 'tmp-text-decoration-inset', 'text-decoration-inset'),
      [
        '---',
        'name: custom-text-decorations',
        'web-feature-ids:',
        '  - text-decoration',
        '  - text-decoration-inset # pending review',
        '---',
        '# Custom text decorations',
        '',
        '{# {{ BASELINE_STATUS("text-decoration-inset") }} #}',
        '{{ BASELINE_STATUS(\'text-decoration-inset\', "css.properties.text-decoration-inset") }}',
        'Prose mentioning tmp-text-decoration-inset stays untouched.',
        '',
      ].join('\n'),
    );
  });

  it('deduplicates when newId is already in web-feature-ids', () => {
    const input = '---\nname: test-guide\nweb-feature-ids:\n  - text-decoration-inset\n  - tmp-text-decoration-inset\n---\n# Test\n';
    assert.strictEqual(
      replaceFeatureIdInGuideMarkdown(input, 'tmp-text-decoration-inset', 'text-decoration-inset'),
      '---\nname: test-guide\nweb-feature-ids:\n  - text-decoration-inset\n---\n# Test\n',
    );
  });
});

describe('validateAfterWebFeatureUpdate', () => {
  it('reports without editing when fix is false', () => {
    const originalGuide = '---\nname: custom-text-decorations\ndescription: d\nweb-feature-ids:\n  - tmp-text-decoration-inset\n---\n# Title\n';
    const dir = seedRepo({
      'features/pending-web-features.json': { 'tmp-text-decoration-inset': { group: 'css' } },
      'guides/visual-design/custom-text-decorations/guide.md': originalGuide,
    });

    const report = validateAfterWebFeatureUpdate({
      rootDir: dir,
      fix: false,
      featuresMap: { 'text-decoration-inset': { kind: 'feature', name: 'text-decoration-inset' } },
    });

    assert.strictEqual(report.hasError, true);
    assert.strictEqual(report.autoGraduated.length, 0);
    assert.strictEqual(report.expiredTemps[0].tmpId, 'tmp-text-decoration-inset');
    assert.match(report.commentBody, /tmp-text-decoration-inset.*text-decoration-inset/);
    assert.strictEqual(fs.readFileSync(path.join(dir, 'guides/visual-design/custom-text-decorations/guide.md'), 'utf8'), originalGuide);
  });

  it('auto-graduates clean 1-to-1 tmp-* features across guides, graders, and registries', () => {
    const dir = seedRepo({
      'features/pending-web-features.json': {
        'tmp-text-decoration-inset': {
          issue: 'https://github.com/web-platform-dx/web-features/issues/4462',
          group: 'css',
          compat_features: 'css.properties.text-decoration-inset',
        },
        'tmp-still-pending': { group: 'css' },
      },
      'features/volatile-features.json': { 'tmp-text-decoration-inset': { reason: 'recent-single-engine' } },
      '.github/atls.json': { web_features: { 'tmp-text-decoration-inset': 'LeaVerou' } },
      'guides/visual-design/custom-text-decorations/guide.md':
        '---\nname: custom-text-decorations\ndescription: d\nweb-feature-ids:\n  - tmp-text-decoration-inset\n---\n# Title\n\n{# {{ BASELINE_STATUS("tmp-text-decoration-inset") }} #}\n',
      'guides/visual-design/custom-text-decorations/targets/daily-grind/grader.ts':
        `test('check', () => {\n  skipUnless({ unsupported: 'tmp-text-decoration-inset, other-feat' });\n});\n`,
    });

    const report = validateAfterWebFeatureUpdate({
      rootDir: dir,
      fix: true,
      featuresMap: { 'text-decoration-inset': { kind: 'feature', name: 'text-decoration-inset' } },
    });

    assert.strictEqual(report.hasError, false);
    assert.strictEqual(report.commentBody, '');
    assert.strictEqual(report.expiredTemps.length, 0);
    assert.strictEqual(report.autoGraduated.length, 1);
    assert.match(report.prBodyNotes, /Auto-graduated Temporary Feature IDs/);

    assert.deepStrictEqual(
      Object.keys(JSON.parse(fs.readFileSync(path.join(dir, 'features/pending-web-features.json'), 'utf8'))),
      ['tmp-still-pending'],
    );
    assert.deepStrictEqual(
      JSON.parse(fs.readFileSync(path.join(dir, 'features/volatile-features.json'), 'utf8')),
      { 'text-decoration-inset': { reason: 'recent-single-engine' } },
    );
    assert.deepStrictEqual(
      JSON.parse(fs.readFileSync(path.join(dir, '.github/atls.json'), 'utf8')),
      { web_features: { 'text-decoration-inset': 'LeaVerou' } },
    );

    const updatedGuide = fs.readFileSync(path.join(dir, 'guides/visual-design/custom-text-decorations/guide.md'), 'utf8');
    assert.ok(updatedGuide.includes('  - text-decoration-inset\n'));
    assert.ok(updatedGuide.includes('{# {{ BASELINE_STATUS("text-decoration-inset") }} #}'));
    assert.ok(!updatedGuide.includes('tmp-text-decoration-inset'));

    const updatedGrader = fs.readFileSync(path.join(dir, 'guides/visual-design/custom-text-decorations/targets/daily-grind/grader.ts'), 'utf8');
    assert.ok(updatedGrader.includes(`skipUnless({ unsupported: 'text-decoration-inset, other-feat' });`));
    assert.strictEqual(replaceFeatureIdInGraderTs(`skipUnless({ unsupported: 'tmp-a, a' });`, 'tmp-a', 'a'), `skipUnless({ unsupported: 'a' });`);
  });

  it('auto-graduates compat_features match but leaves splits, partial landings, and snippets manual', () => {
    const dir = seedRepo({
      'features/pending-web-features.json': {
        'tmp-alias': { compat_features: 'css.properties.foo' },
        'tmp-with-snippet': { group: 'css' },
        'tmp-split-feat': { group: 'css' },
        'tmp-camera-microphone': { compat_features: ['html.elements.camera', 'html.elements.microphone'] },
        'tmp-partial': { compat_features: ['css.properties.a', 'css.properties.b'] },
      },
      'features/tmp-with-snippet.md': '# Snippet\n',
      'guides/css/sample-guide/guide.md':
        '---\nname: sample-guide\ndescription: test description\nweb-feature-ids:\n  - tmp-alias\n  - tmp-with-snippet\n  - tmp-split-feat\n---\n# Sample Guide\n',
    });

    const report = validateAfterWebFeatureUpdate({
      rootDir: dir,
      fix: true,
      featuresMap: {
        'official-foo': { kind: 'feature', compat_features: ['css.properties.foo'] },
        'with-snippet': { kind: 'feature' },
        'split-feat': { kind: 'split', redirect_targets: ['part-a', 'part-b'] },
        camera: { kind: 'feature', compat_features: ['html.elements.camera'] },
        microphone: { kind: 'feature', compat_features: ['html.elements.microphone'] },
        'feat-a': { kind: 'feature', compat_features: ['css.properties.a'] },
      },
    });

    assert.strictEqual(report.hasError, true);
    assert.strictEqual(report.autoGraduated.map((a) => a.realId).join(','), 'official-foo');
    assert.deepStrictEqual(
      report.expiredTemps.map((e) => e.tmpId),
      ['tmp-with-snippet', 'tmp-split-feat', 'tmp-camera-microphone', 'tmp-partial'],
    );
    assert.deepStrictEqual(report.expiredTemps[2].redirectTargets, ['camera', 'microphone']);
    assert.deepStrictEqual(report.expiredTemps[3].redirectTargets, ['feat-a']);
    assert.doesNotMatch(report.commentBody, /tmp-alias/);
  });

  it('skips auto-graduation when a registry already has the target key', () => {
    const dir = seedRepo({
      'features/pending-web-features.json': { 'tmp-foo': { group: 'css' } },
      'features/volatile-features.json': { 'tmp-foo': { reason: 'a' }, foo: { reason: 'b' } },
    });

    const report = validateAfterWebFeatureUpdate({
      rootDir: dir,
      fix: true,
      featuresMap: { foo: { kind: 'feature' } },
    });

    assert.strictEqual(report.hasError, true);
    assert.strictEqual(report.autoGraduated.length, 0);
    assert.strictEqual(report.expiredTemps.length, 1);
  });
});
