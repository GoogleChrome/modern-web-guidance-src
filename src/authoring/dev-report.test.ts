import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {
  computeDevReportFlag,
  computeTargetSummary,
  buildInitialDevReport,
  findChangedGuideFiles,
  copyChangedGuideFiles,
  buildSuggestedEditsSection,
  findGraderCoverageWarnings,
  extractSuggestedEditsSection,
  HIGH_UNGUIDED_PASS_RATE_THRESHOLD,
  type TargetEvalSummary,
} from './dev-report.ts';
import { getGuideResultsDir } from '../core/paths.ts';
import { findSharedFailingTests, collectSpecs, isSpecSkipped } from '../grading/run-grader.ts';
import { Agents } from '../harness/config.ts';

test('computeDevReportFlag enforces strict priority ordering', () => {
  // 0. Calibration failure takes top priority
  const calibResult = computeDevReportFlag({
    guideName: 'size-aware-styling',
    hasCalibrationFailure: true,
    calibrationFailureMessage: 'All golden solutions failed assertion hasCard',
    hasEarlyFailure: true,
    earlyFailureMessage: 'Ignored early failure',
    toolsUsed: [],
    guidesConsumed: [],
    guidedPassRate: 0,
  });
  assert.strictEqual(calibResult.flag, 'CALIBRATION_FAILED');
  assert.ok(calibResult.flagDetails.includes('All golden solutions failed assertion hasCard'));

  // 1. Infrastructure error takes next priority
  const infraResult = computeDevReportFlag({
    guideName: 'size-aware-styling',
    hasEarlyFailure: true,
    earlyFailureMessage: 'Process exited with code 1',
    toolsUsed: [],
    guidesConsumed: [],
    guidedPassRate: 0,
  });
  assert.strictEqual(infraResult.flag, 'INFRASTRUCTURE_ERROR');
  assert.ok(infraResult.flagDetails.includes('Process exited with code 1'));

  // 2. Missing guidance tool takes second priority (even if guide missing and low pass rate)
  const missingToolResult = computeDevReportFlag({
    guideName: 'size-aware-styling',
    hasEarlyFailure: false,
    toolsUsed: [],
    guidesConsumed: [],
    guidedPassRate: 50,
  });
  assert.strictEqual(missingToolResult.flag, 'MISSING_GUIDANCE_TOOL');
  assert.ok(missingToolResult.flagDetails.includes('did not invoke modern-web-guidance'));

  // 3. Missing expected guide takes third priority (when tool is present, but expected guide is missing)
  const missingGuideResult = computeDevReportFlag({
    guideName: 'size-aware-styling',
    hasEarlyFailure: false,
    toolsUsed: ['modern-web-guidance'],
    guidesConsumed: ['some-other-guide'],
    guidedPassRate: 50,
  });
  assert.strictEqual(missingGuideResult.flag, 'MISSING_EXPECTED_GUIDE');
  assert.ok(missingGuideResult.flagDetails.includes("did not consume the expected guide 'size-aware-styling'"));

  // 4. High unguided pass rate (>= HIGH_UNGUIDED_PASS_RATE_THRESHOLD)
  const highUnguidedResult = computeDevReportFlag({
    guideName: 'size-aware-styling',
    hasEarlyFailure: false,
    toolsUsed: ['modern-web-guidance'],
    guidesConsumed: ['size-aware-styling'],
    guidedPassRate: 100,
    unguidedPassRate: HIGH_UNGUIDED_PASS_RATE_THRESHOLD,
  });
  assert.strictEqual(highUnguidedResult.flag, 'HIGH_UNGUIDED_PASS_RATE');
  assert.ok(highUnguidedResult.flagDetails.includes(`Unguided pass rate is ${HIGH_UNGUIDED_PASS_RATE_THRESHOLD}%`));

  // 5. Healthy even when guided pass rate is low (pass rate is informational)
  const lowGuidedHealthy = computeDevReportFlag({
    guideName: 'size-aware-styling',
    hasEarlyFailure: false,
    toolsUsed: ['modern-web-guidance'],
    guidesConsumed: ['size-aware-styling'],
    guidedPassRate: 50,
    unguidedPassRate: 25,
  });
  assert.strictEqual(lowGuidedHealthy.flag, 'HEALTHY');
  assert.ok(lowGuidedHealthy.flagDetails.includes('informational'));

  // 6. Healthy (unguided < 80%, and all tools/guides present)
  const healthyResult = computeDevReportFlag({
    guideName: 'size-aware-styling',
    hasEarlyFailure: false,
    toolsUsed: ['modern-web-guidance'],
    guidesConsumed: ['size-aware-styling'],
    guidedPassRate: 100,
    unguidedPassRate: 75,
  });
  assert.strictEqual(healthyResult.flag, 'HEALTHY');
  assert.ok(healthyResult.flagDetails.includes('below 80%'));
});

test('computeTargetSummary extracts metrics and flags from evals.json correctly', (t) => {
  const rootTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'test-dev-report-'));
  const tmpDir = path.join(rootTmp, 'size-aware-styling');
  const category = 'css';
  const name = 'size-aware-styling';
  const guideResultsDir = getGuideResultsDir({ category, name });
  const testResultsDir = path.join(guideResultsDir, 'daily-grind');
  fs.mkdirSync(testResultsDir, { recursive: true });

  const mockEvalsJson = {
    summary: {
      guidedPassRate: 50,
      unguidedPassRate: 50,
      guidedEarlyFailures: 0,
    },
    results: {
      'daily-grind - size-aware-styling - guided': [
        {
          results: [
            { passed: true, message: 'Check 1' },
            { passed: false, message: 'Check 2' },
          ],
          guidanceToolsUsed: ['modern-web-guidance'],
          guidesUsed: ['size-aware-styling'],
          expectedToolPrefixes: ['modern-web-guidance'],
          prompt: 'Update the app components.',
        },
      ],
      'daily-grind - size-aware-styling - unguided': [
        {
          results: [
            { passed: true, message: 'Check 1' },
            { passed: false, message: 'Check 2' },
          ],
          guidanceToolsUsed: [],
          guidesUsed: [],
          prompt: 'Update the app components.',
        },
      ],
    },
  };

  fs.writeFileSync(path.join(testResultsDir, 'evals.json'), JSON.stringify(mockEvalsJson));

  t.after(() => {
    fs.rmSync(rootTmp, { recursive: true, force: true });
    fs.rmSync(guideResultsDir, { recursive: true, force: true });
  });

  const summary = computeTargetSummary(tmpDir, 'daily-grind', { category, name });
  assert.ok(summary !== null);
  assert.strictEqual(summary?.baseApp, 'daily-grind');
  assert.strictEqual(summary?.guidedPassRate, 50);
  assert.strictEqual(summary?.unguidedPassRate, 50);
  assert.strictEqual(summary?.flag, 'HEALTHY');
});

test('buildInitialDevReport builds interleaved report with evals and diagnostic placeholders', (t) => {
  const rootTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'test-evals-interleaved-'));
  const tmpDir = path.join(rootTmp, 'size-aware-styling');
  const category = 'css';
  const name = 'size-aware-styling';
  const guideResultsDir = getGuideResultsDir({ category, name });
  const dgDir = path.join(guideResultsDir, 'daily-grind');
  const dtDir = path.join(guideResultsDir, 'devtools-times');
  fs.mkdirSync(dgDir, { recursive: true });
  fs.mkdirSync(dtDir, { recursive: true });

  fs.writeFileSync(path.join(dgDir, 'evals.md'), '| Run | Pass Rate |\n| guided | 100% |\n\n## DAILY-GRIND - GUIDED\n\n### Run 1 Details\n| ✅ | Check 1 |');
  fs.writeFileSync(path.join(dtDir, 'evals.md'), '| Run | Pass Rate |\n| guided | 50% |\n\n## DEVTOOLS-TIMES - GUIDED\n\n### Run 1 Details\n| ❌ | Check 2 |');

  t.after(() => {
    fs.rmSync(rootTmp, { recursive: true, force: true });
    fs.rmSync(guideResultsDir, { recursive: true, force: true });
  });

  const summaries: TargetEvalSummary[] = [
    {
      baseApp: 'daily-grind',
      flag: 'HEALTHY',
      flagDetails: 'Healthy run',
      guidedPassRate: 100,
      unguidedPassRate: 50,
    },
    {
      baseApp: 'devtools-times',
      flag: 'HIGH_UNGUIDED_PASS_RATE',
      flagDetails: 'Unguided pass rate is 85%',
      guidedPassRate: 100,
      unguidedPassRate: 85,
    },
  ];

  const report = buildInitialDevReport(tmpDir, summaries, { category, name });
  assert.ok(report.includes('# Evaluation Report: size-aware-styling'));
  assert.ok(report.includes('> [!NOTE]'));
  assert.ok(report.includes('Nothing in this report has been applied to the PR'));
  assert.ok(report.includes('needs-dev-rerun'));
  assert.ok(report.includes('## Summary'));
  assert.ok(report.includes('<!-- TODO: Complete overall summary across all targets -->'));
  assert.ok(report.indexOf('## Summary') < report.indexOf('## Target: `daily-grind`'));
  assert.ok(report.includes('## Target: `daily-grind` (Status: `HEALTHY`)'));
  assert.ok(report.includes('### Evaluation Results'));
  assert.ok(report.includes('#### DAILY-GRIND - GUIDED'));
  assert.ok(report.includes('##### Run 1 Details'));
  assert.ok(report.includes('Check 1'));
  assert.ok(report.includes('### Diagnostic Analysis & Actionable Recommendations'));
  assert.ok(report.includes('## Target: `devtools-times` (Status: `HIGH_UNGUIDED_PASS_RATE`)'));
  assert.ok(report.includes('#### DEVTOOLS-TIMES - GUIDED'));
  assert.ok(report.includes('Check 2'));

  const healthyReport = buildInitialDevReport(tmpDir, [summaries[0]!], { category, name });
  assert.ok(!healthyReport.includes('> [!NOTE]'));
  assert.ok(!healthyReport.includes('needs-dev-rerun'));
});

test('computeTargetSummary creates CALIBRATION_FAILED summary directly from calibration error details', () => {
  const summary = computeTargetSummary('/tmp/fake-guide', 'daily-grind', undefined, 'All golden solutions failed test 3');
  assert.ok(summary !== null);
  assert.strictEqual(summary.baseApp, 'daily-grind');
  assert.strictEqual(summary.flag, 'CALIBRATION_FAILED');
  assert.strictEqual(summary.guidedPassRate, 0);
  assert.ok(summary.flagDetails.includes('All golden solutions failed test 3'));
});

test('buildInitialDevReport formats CALIBRATION_FAILED targets with calibration details', () => {
  const summaries: TargetEvalSummary[] = [
    {
      baseApp: 'daily-grind',
      flag: 'CALIBRATION_FAILED',
      flagDetails: 'Calibration failed: shared test assertion failure on card styling',
      guidedPassRate: 0,
      unguidedPassRate: null,
    },
  ];

  const report = buildInitialDevReport('/tmp/fake-guide', summaries);
  assert.ok(report.includes('## Target: `daily-grind` (Status: `CALIBRATION_FAILED`)'));
  assert.ok(report.includes('Calibration failed prior to evaluation run:'));
  assert.ok(report.includes('shared test assertion failure on card styling'));
});

test('findSharedFailingTests extracts intersection of failing tests across active agents', () => {
  const activeAgents = [Agents.JETSKI_CLI, Agents.CLAUDE_CODE, Agents.CODEX_CLI];

  // Case 1: All 3 fail test-A and test-B
  const allFailResult = {
    [Agents.JETSKI_CLI]: { passed: 1, failed: 2, failingTests: ['test-A', 'test-B', 'test-C'] },
    [Agents.CLAUDE_CODE]: { passed: 1, failed: 2, failingTests: ['test-A', 'test-B', 'test-D'] },
    [Agents.CODEX_CLI]: { passed: 2, failed: 2, failingTests: ['test-A', 'test-B'] },
  };
  assert.deepStrictEqual(
    findSharedFailingTests(allFailResult, activeAgents),
    ['test-A', 'test-B']
  );

  // Case 2: One agent passed all tests (no failing tests)
  const onePassResult = {
    [Agents.JETSKI_CLI]: { passed: 3, failed: 0, failingTests: [] },
    [Agents.CLAUDE_CODE]: { passed: 1, failed: 2, failingTests: ['test-A', 'test-B'] },
    [Agents.CODEX_CLI]: { passed: 1, failed: 2, failingTests: ['test-A'] },
  };
  assert.deepStrictEqual(
    findSharedFailingTests(onePassResult, activeAgents),
    []
  );

  // Case 3: Disjoint failures across agents
  const disjointResult = {
    [Agents.JETSKI_CLI]: { passed: 2, failed: 1, failingTests: ['test-A'] },
    [Agents.CLAUDE_CODE]: { passed: 2, failed: 1, failingTests: ['test-B'] },
    [Agents.CODEX_CLI]: { passed: 2, failed: 1, failingTests: ['test-C'] },
  };
  assert.deepStrictEqual(
    findSharedFailingTests(disjointResult, activeAgents),
    []
  );

  // Case 4: No active agents
  assert.deepStrictEqual(findSharedFailingTests({}, []), []);
});

test('collectSpecs ignores skipped Playwright tests during calibration reporting', () => {
  const suite = {
    title: 'Target Grader',
    specs: [
      {
        title: 'Passing test',
        ok: true,
        tests: [{ status: 'expected', results: [{ status: 'passed' }] }],
      },
      {
        title: 'Skipped fallback test',
        ok: true,
        tests: [{ status: 'skipped', results: [{ status: 'skipped' }] }],
      },
      {
        title: 'Failing test',
        ok: false,
        tests: [{ status: 'unexpected', results: [{ status: 'failed' }] }],
      },
    ],
  };

  assert.strictEqual(isSpecSkipped(suite.specs[1]!), true);
  assert.strictEqual(isSpecSkipped(suite.specs[0]!), false);
  assert.deepStrictEqual(collectSpecs(suite, true), ['Passing test']);
  assert.deepStrictEqual(collectSpecs(suite, false), ['Failing test']);
});

test('computeTargetSummary flags target when any baseline variant hits high unguided pass rate', (t) => {
  const rootTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'test-dev-report-multi-baseline-'));
  const tmpDir = path.join(rootTmp, 'switch');
  const category = 'forms';
  const name = 'switch';
  const guideResultsDir = getGuideResultsDir({ category, name });
  const testResultsDir = path.join(guideResultsDir, 'daily-grind');
  fs.mkdirSync(testResultsDir, { recursive: true });

  const mockEvalsJson = {
    summary: {
      guidedPassRate: 100,
      unguidedPassRate: 50,
      guidedEarlyFailures: 0,
    },
    stats: {
      'daily-grind - switch - guided': { medianPassRate: 100 },
      'daily-grind - switch - unguided': { medianPassRate: 50 },
      'daily-grind-limited - switch - guided': { medianPassRate: 80 },
      'daily-grind-limited - switch - unguided': { medianPassRate: 90 },
    },
    results: {
      'daily-grind - switch - guided': [
        {
          results: [{ passed: true, message: 'Check 1' }],
          guidanceToolsUsed: ['modern-web-guidance'],
          guidesUsed: ['switch'],
        },
      ],
      'daily-grind-limited - switch - guided': [
        {
          results: [
            { passed: true, message: 'Check 1' },
            { passed: false, message: 'Check 2' },
          ],
          guidanceToolsUsed: ['modern-web-guidance'],
          guidesUsed: ['switch'],
        },
      ],
    },
  };

  fs.writeFileSync(path.join(testResultsDir, 'evals.json'), JSON.stringify(mockEvalsJson));

  t.after(() => {
    fs.rmSync(rootTmp, { recursive: true, force: true });
    fs.rmSync(guideResultsDir, { recursive: true, force: true });
  });

  const summary = computeTargetSummary(tmpDir, 'daily-grind', { category, name });
  assert.ok(summary !== null);
  assert.strictEqual(summary?.flag, 'HIGH_UNGUIDED_PASS_RATE');
  assert.strictEqual(summary?.unguidedPassRate, 90);
  assert.ok(summary?.flagDetails.startsWith('[daily-grind-limited] '));
});

test('findChangedGuideFiles, copyChangedGuideFiles, and buildSuggestedEditsSection preserve untouched files and flag grader coverage drops', (t) => {
  const rootTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'test-suggestions-'));
  t.after(() => fs.rmSync(rootTmp, { recursive: true, force: true }));

  const orig = path.join(rootTmp, 'orig');
  const edited = path.join(rootTmp, 'edited');
  fs.mkdirSync(path.join(orig, 'targets', 'daily-grind', 'patches'), { recursive: true });
  fs.mkdirSync(path.join(edited, 'targets', 'daily-grind', 'patches'), { recursive: true });

  fs.writeFileSync(path.join(orig, 'guide.md'), '# Guide\nOriginal\n');
  fs.writeFileSync(path.join(orig, 'targets', 'daily-grind', 'task.md'), '- Task\n');
  fs.writeFileSync(path.join(orig, 'targets', 'daily-grind', 'patches', 'claude-solution.patch'), 'patch-1');

  fs.writeFileSync(path.join(edited, 'guide.md'), '# Guide\nUpdated\n');
  fs.writeFileSync(path.join(edited, 'targets', 'daily-grind', 'task.md'), '- Task\n');
  fs.writeFileSync(path.join(edited, 'targets', 'daily-grind', 'patches', 'claude-solution.patch'), 'patch-2');
  fs.writeFileSync(path.join(edited, 'report.md'), 'ignored');

  const changes = findChangedGuideFiles(orig, edited, { includePatches: false });
  assert.deepStrictEqual(changes.map(c => c.file), ['guide.md']);

  const diffs = changes.map(c => ({ file: `guides/css/x/${c.file}`, diff: `--- a/${c.file}\n+++ b/${c.file}\n` }));
  const section = buildSuggestedEditsSection(diffs, [], 'results/guides/css/x/suggestions.patch');
  assert.ok(section.includes('## Suggested Edits'));
  assert.ok(extractSuggestedEditsSection(`# Report\n${section}`)?.startsWith('## Suggested Edits'));

  const skipWarnings = findGraderCoverageWarnings([
    {
      file: 'targets/daily-grind/grader.ts',
      before: "test('a', () => {});\ntest('b', () => {});\n",
      after: "test('a', () => {});\ntest.skip('b', () => {});\n",
    },
  ]);
  assert.strictEqual(skipWarnings.length, 1);
  assert.ok(skipWarnings[0]!.includes('from 2 to 1'));

  const deleteWarnings = findGraderCoverageWarnings([
    { file: 'targets/daily-grind/grader.ts', before: "test('a', () => {});", after: null },
  ]);
  assert.strictEqual(deleteWarnings.length, 1);
  assert.ok(deleteWarnings[0]!.includes('deletes'));

  assert.deepStrictEqual(
    findGraderCoverageWarnings([
      { file: 'expectations.md', before: '- a\n- b', after: '- a' },
      { file: 'targets/daily-grind/grader.ts', before: "test('a', () => {});\ntest('b', () => {});", after: "test('a', () => {});" },
    ]),
    []
  );

  // copyChangedGuideFiles only rewrites changed files
  const past = new Date(Date.now() - 60_000);
  fs.utimesSync(path.join(orig, 'targets', 'daily-grind', 'task.md'), past, past);
  const taskMtimeBefore = fs.statSync(path.join(orig, 'targets', 'daily-grind', 'task.md')).mtimeMs;
  copyChangedGuideFiles(edited, orig);
  assert.strictEqual(fs.readFileSync(path.join(orig, 'guide.md'), 'utf8'), '# Guide\nUpdated\n');
  assert.strictEqual(fs.statSync(path.join(orig, 'targets', 'daily-grind', 'task.md')).mtimeMs, taskMtimeBefore);
});


test('buildSuggestedEditsSection fences survive code fences inside the diff, and the section is found in a CRLF body', () => {
  const diff = ['--- a/guide.md', '+++ b/guide.md', '@@ -1,5 +1,5 @@', ' ```css', '-a { color: red }', '+a { color: blue }', ' ```', ' After the snippet.'].join('\n');
  const section = buildSuggestedEditsSection([{ file: 'guides/css/x/guide.md', diff }], [], 'results/guides/css/x/suggestions.patch');
  assert.ok(section.includes(`\`\`\`\`diff\n${diff}\n\`\`\`\`\n`), 'a four-backtick fence wraps a diff that contains triple backticks');

  // GitHub returns PR bodies with CRLF line endings.
  const crlfBody = `# Report\n${section}`.replace(/\n/g, '\r\n');
  assert.ok(extractSuggestedEditsSection(crlfBody)?.startsWith('## Suggested Edits'));
});

test('findGraderCoverageWarnings ignores commented-out tests', () => {
  const file = 'targets/daily-grind/grader.ts';
  const active = "test('a', () => {});\ntest('b', () => {});\n";

  // Deleting commented-out examples removes no coverage.
  const withExamples = `// test('example', () => {});\n/*\ntest('old', () => {});\n*/\n${active}`;
  assert.deepStrictEqual(findGraderCoverageWarnings([{ file, before: withExamples, after: active }]), []);

  // Commenting a test out does.
  const disabled = findGraderCoverageWarnings([{ file, before: active, after: "test('a', () => {});\n// test('b', () => {});\n" }]);
  assert.strictEqual(disabled.length, 1);
  assert.ok(disabled[0]!.includes('from 2 to 1'));
});
