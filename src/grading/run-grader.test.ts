import { describe, it, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  stageGradingWorkspace,
  PatchApplyError,
  runPlaywright,
  testTargetGrader,
  validateTargetGraderHygiene,
} from './run-grader.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

describe('stageGradingWorkspace', () => {
  it('throws PatchApplyError and cleans up temp dir when a patch fails to apply', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'run-grader-test-'));
    const badPatch = path.join(tmpDir, 'bad.patch');
    fs.writeFileSync(
      badPatch,
      'diff --git a/index.html b/index.html\n--- a/index.html\n+++ b/index.html\n@@ -1,3 +1,3 @@\n-THIS_LINE_DOES_NOT_EXIST\n+REPLACEMENT\n'
    );

    const beforeTmpEntries = new Set(
      fs.readdirSync(os.tmpdir()).filter((name) => name.startsWith('grade-run-'))
    );

    try {
      await assert.rejects(
        () => stageGradingWorkspace('daily-grind', badPatch),
        (err: unknown) => {
          assert.ok(err instanceof PatchApplyError, 'Expected PatchApplyError');
          assert.equal(err.patchPath, badPatch);
          assert.match(err.message, /Failed to apply bad\.patch/);
          return true;
        }
      );

      const afterTmpEntries = fs
        .readdirSync(os.tmpdir())
        .filter((name) => name.startsWith('grade-run-') && !beforeTmpEntries.has(name));
      assert.deepEqual(afterTmpEntries, [], 'Failed staging should clean up its temp HOME dir');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('runPlaywright stdio handling', () => {
  for (const stdio of ['ignore', 'pipe'] as const) {
    test(`does not deadlock when stdio is '${stdio}' and grader writes >1 MB to stdout`, { timeout: 20_000 }, async () => {
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), `run-grader-stdout-${stdio}-`));
      try {
        const fixtureImportPath = path.join(__dirname, 'test-fixture.ts');
        const graderFile = path.join(tempDir, 'grader.ts');
        fs.writeFileSync(
          graderFile,
          [
            `import { test, expect } from ${JSON.stringify(fixtureImportPath)};`,
            `test('writes large stdout then fails', () => {`,
            `  process.stdout.write('x'.repeat(1024 * 1024) + '\\n');`,
            `  expect(1).toBe(2);`,
            `});`,
          ].join('\n'),
          'utf8',
        );
        fs.writeFileSync(
          path.join(tempDir, 'package.json'),
          JSON.stringify({ name: 'stdout-deadlock-repro', type: 'module', scripts: {} }),
          'utf8',
        );

        const res = await runPlaywright(tempDir, graderFile, stdio);
        assert.strictEqual(res.stats.expected, 0);
        assert.strictEqual(res.stats.unexpected, 1);
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });
  }
});

describe('testTargetGrader static lint and expectation coverage gate', () => {
  function setupGuideFixture(
    t: import('node:test').TestContext,
    relGuideDir: string,
    expectations: string,
    graderCode: string
  ) {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'run-grader-gate-'));
    t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));
    const guideDir = path.join(tmpRoot, relGuideDir);
    const patchesDir = path.join(guideDir, 'targets', 'daily-grind', 'patches');
    fs.mkdirSync(patchesDir, { recursive: true });
    fs.writeFileSync(path.join(guideDir, 'expectations.md'), expectations, 'utf8');
    fs.writeFileSync(path.join(guideDir, 'targets', 'daily-grind', 'grader.ts'), graderCode, 'utf8');
    for (const patch of [
      'antigravity-solution.patch',
      'claude-solution.patch',
      'codex-solution.patch',
      'zero-passrate.patch',
    ]) {
      fs.writeFileSync(path.join(patchesDir, patch), '', 'utf8');
    }
    return guideDir;
  }

  it('fails fast before Playwright when grader.ts has lint violations and leaves sharedFailingTests unset for retries', async (t) => {
    const guideDir = setupGuideFixture(
      t,
      path.join('guides', 'css', 'sample-guide'),
      '- Clicking the toggle button opens the popover panel.\n',
      [
        `import { test, expect } from '@playwright/test';`,
        `test('Clicking the toggle button opens the popover panel', async ({ page }) => {`,
        `  await page.waitForTimeout(300);`,
        `  expect(true).toBe(true);`,
        `});`,
      ].join('\n')
    );

    const res = await testTargetGrader(guideDir, 'daily-grind', { enforceHygiene: true });
    assert.strictEqual(res.success, false);
    assert.strictEqual(res.sharedFailingTests, undefined);
    assert.ok(res.errorDetails?.includes('no-fixed-timeout'), `Expected no-fixed-timeout in: ${res.errorDetails}`);
    assert.ok(
      res.errorDetails?.includes('no-vacuous-boolean-expect'),
      `Expected no-vacuous-boolean-expect in: ${res.errorDetails}`
    );
  });

  it('does not block on static hygiene checks by default when enforceHygiene is omitted', async (t) => {
    const guideDir = setupGuideFixture(
      t,
      path.join('guides', 'css', 'sample-guide'),
      '- Clicking the toggle button opens the popover panel.\n',
      [
        `import { test, expect } from '@playwright/test';`,
        `test('unrelated title', async ({ page }) => {`,
        `  await page.waitForTimeout(300);`,
        `  expect(true).toBe(true);`,
        `});`,
      ].join('\n')
    );
    // Put an invalid patch so calibration fails quickly at patch-apply without needing a browser run,
    // proving the static hygiene gate did not short-circuit when enforceHygiene is omitted.
    const badPatch =
      'diff --git a/index.html b/index.html\n--- a/index.html\n+++ b/index.html\n@@ -1,3 +1,3 @@\n-THIS_LINE_DOES_NOT_EXIST\n+REPLACEMENT\n';
    const patchesDir = path.join(guideDir, 'targets', 'daily-grind', 'patches');
    for (const patch of [
      'antigravity-solution.patch',
      'claude-solution.patch',
      'codex-solution.patch',
      'zero-passrate.patch',
    ]) {
      fs.writeFileSync(path.join(patchesDir, patch), badPatch, 'utf8');
    }

    const res = await testTargetGrader(guideDir, 'daily-grind');
    assert.strictEqual(res.success, false);
    assert.ok(
      !res.errorDetails?.includes('no-fixed-timeout') && !res.errorDetails?.includes('Uncovered expectation(s)'),
      `Expected default testTargetGrader to skip hygiene gate, got: ${res.errorDetails}`
    );
    assert.ok(
      /Failed to apply .+\.patch/.test(res.errorDetails ?? ''),
      `Expected default testTargetGrader to reach patch staging, got: ${res.errorDetails}`
    );
  });

  it('fails fast before Playwright when expectations.md has uncovered expectations', async (t) => {
    const guideDir = setupGuideFixture(
      t,
      path.join('guides', 'css', 'sample-guide'),
      [
        '- Clicking the toggle button opens the popover panel.',
        '- Pressing Escape dismisses the popover and returns focus to the trigger.',
      ].join('\n'),
      [
        `import { test, expect } from '@playwright/test';`,
        `test('unrelated database schema migration check', () => {`,
        `  const rows = [1];`,
        `  expect(rows.length).toBeGreaterThan(0);`,
        `});`,
      ].join('\n')
    );

    const res = await testTargetGrader(guideDir, 'daily-grind', { enforceHygiene: true });
    assert.strictEqual(res.success, false);
    assert.strictEqual(res.sharedFailingTests, undefined);
    assert.ok(
      res.errorDetails?.includes('Uncovered expectation(s)'),
      `Expected coverage failure message in: ${res.errorDetails}`
    );
  });

  it('returns a clear error from validateTargetGraderHygiene when grader.ts does not exist', async (t) => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'run-grader-missing-'));
    t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));
    const guideDir = path.join(tmpRoot, 'guides', 'css', 'sample-guide');
    fs.mkdirSync(path.join(guideDir, 'targets', 'daily-grind'), { recursive: true });

    const errors = await validateTargetGraderHygiene(guideDir, 'daily-grind');
    assert.strictEqual(errors.length, 1);
    assert.ok(errors[0].includes('Grader file not found:'));
  });

  it('skips expectation coverage for discipline guides while still enforcing grader lint', async (t) => {
    const cleanDisciplineDir = setupGuideFixture(
      t,
      path.join('guides', 'css', 'css'),
      '- Pressing Escape dismisses the popover and returns focus to the trigger.\n',
      [
        `import { test, expect } from '@playwright/test';`,
        `test('unrelated layout check', () => {`,
        `  const count = 1;`,
        `  expect(count).toBeGreaterThan(0);`,
        `});`,
      ].join('\n')
    );

    const cleanErrors = await validateTargetGraderHygiene(cleanDisciplineDir, 'daily-grind');
    assert.deepStrictEqual(cleanErrors, []);

    const badLintDisciplineDir = setupGuideFixture(
      t,
      path.join('guides', 'css', 'css'),
      '- Pressing Escape dismisses the popover and returns focus to the trigger.\n',
      [
        `import { test, expect } from '@playwright/test';`,
        `test('unrelated layout check', async ({ page }) => {`,
        `  await page.waitForTimeout(250);`,
        `  expect(1).toBe(1);`,
        `});`,
      ].join('\n')
    );

    const lintErrors = await validateTargetGraderHygiene(badLintDisciplineDir, 'daily-grind');
    assert.strictEqual(lintErrors.length, 1);
    assert.ok(lintErrors[0].includes('no-fixed-timeout'));
  });
});
