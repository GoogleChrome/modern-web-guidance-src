import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { describe, test } from 'node:test';
import { dashboardDir, rootDir } from '../../core/paths.ts';
import { findForbiddenCodeKeys } from '../../harness/public/publish-legacy-scan.ts';
import type { LegacyScanData } from './explorer-model.js';

const legacyScanDir = path.join(dashboardDir, 'legacy-scan');

const FORBIDDEN_GENERIC_PATTERNS: ReadonlyArray<{ readonly label: string; readonly regex: RegExp }> = [
  {
    label: 'absolute workstation path',
    regex: /(?:^|[\s"'(=])(?:\/Users\/|\/home\/|\/usr\/local\/[a-z]+\/home\/)[a-z0-9._-]+/i,
  },
  { label: 'corporate domain', regex: /\.corp\.[a-z0-9-]+\.[a-z]{2,}\b/i },
  { label: 'internal shortlink', regex: /\b(?:go|b|cl)\/[a-z0-9_-]{3,}/i },
];

// Mirror the real exporter allowlists so synthetic fixtures cannot drift from PublicLegacyScanExport
// or SignedInLegacyScanExport.
const ALLOWED_BAR_KEYS = new Set(['postVerifierPrecision', 'standard', 'rarePattern']);
const ALLOWED_BAR_PATH_KEYS = new Set(['minN', 'staticMatcherPrecision']);
const ALLOWED_HEADLINE_KEYS = new Set([
  'qualifiedRules',
  'qualifiedGuides',
  'shippingRules',
  'shippingGuides',
  'shippingClearingBarRules',
  'shippingBelowBarRules',
  'candidateRules',
  'candidateGuides',
  'candidatePr',
  'experimentalRules',
  'totalActiveRules',
  'judgedRules',
  'clearingBarRules',
  'totalFeatureGuides',
  'publishedFeatureGuides',
]);
const ALLOWED_PUBLIC_CORPUS_KEYS = new Set(['heldOutRepos', 'heldOutFiles', 'heldOutFindings']);
const ALLOWED_SIGNED_IN_CORPUS_KEYS = new Set([
  ...ALLOWED_PUBLIC_CORPUS_KEYS,
  'ruleWritingRepos',
  'ruleWritingFiles',
  'ruleWritingFindings',
]);
const ALLOWED_SPARKLINE_KEYS = new Set([
  'guidanceCommit',
  'shortSha',
  'commitDate',
  'timestamp',
  'qualifiedRulesCount',
  'qualifiedGuidesCount',
]);
const ALLOWED_RUBRIC_KEYS = new Set(['keepWhen', 'dropWhen']);
const ALLOWED_PROVENANCE_KEYS = new Set([
  'ruleHash',
  'commit',
  'date',
  'matchesMainOrPr',
  'changedSinceMeasuredNote',
]);
const ALLOWED_PRECISION_KEYS = new Set(['value', 'lower', 'upper']);
const ALLOWED_WILSON_KEYS = new Set(['lower', 'upper']);
const ALLOWED_PUBLIC_JUDGED_KEYS = new Set([
  'n',
  'legit',
  'staticMatcher',
  'kept',
  'keptLegit',
  'postVerifier',
  'legitDropped',
  'nonLegitDropped',
]);
const ALLOWED_SIGNED_IN_JUDGED_KEYS = new Set([
  ...ALLOWED_PUBLIC_JUDGED_KEYS,
  'judgeDisagreements',
]);
const ALLOWED_PUBLIC_TOP_KEYS = new Set([
  'schemaVersion',
  'tier',
  'generatedAt',
  'guidanceCommit',
  'bar',
  'headline',
  'corpusSummary',
  'guides',
  'sparkline',
  'rules',
]);
const ALLOWED_PUBLIC_RULE_KEYS = new Set([
  'id',
  'guideId',
  'guideLink',
  'publicStatus',
  'isShippingOnMain',
  'isCandidate',
  'candidatePr',
  'summary',
  'verifierRubric',
  'barApplied',
  'smallSample',
  'clearsQualificationBar',
  'barDisposition',
  'heldOutYield',
  'provenance',
  'judged',
]);
const ALLOWED_SIGNED_IN_TOP_KEYS = new Set([
  'schemaVersion',
  'tier',
  'generatedAt',
  'guidanceCommit',
  'internalCommit',
  'bar',
  'headline',
  'corpusSummary',
  'guides',
  'contradictions',
  'panelCalibrationCaveat',
  'sparkline',
  'rules',
  'findingsByRule',
]);
const ALLOWED_SIGNED_IN_RULE_KEYS = new Set([
  ...ALLOWED_PUBLIC_RULE_KEYS,
  'measurementStatus',
  'statusDisposition',
  'wave',
  'ruleWritingYield',
  'yieldFlag',
  'ledgerNote',
  'disagreement',
  'humanCalibration',
  'trail',
  'triage',
  'timeline',
]);
const ALLOWED_EXPLORER_GUIDES_KEYS = new Set([
  'stubs',
  'untriaged',
  'triaged',
  'detection',
  'backlog',
  'retired',
]);
const ALLOWED_RETIRED_GUIDE_KEYS = new Set(['guideId', 'reason']);
const ALLOWED_PANEL_CALIBRATION_CAVEAT_KEYS = new Set([
  'deckId',
  'lastCheckedDate',
  'panelLean',
  'qualifiedJudgeNotLegitDrop',
  'qualifiedJudgeLegitDrop',
]);
const ALLOWED_STRATUM_RATE_KEYS = new Set([
  'totalCards',
  'humanRightCount',
  'humanRightRate',
  'humanRightWilson95',
  'humanNonTargetCount',
  'humanNonTargetRate',
  'humanNonTargetWilson95',
]);
const ALLOWED_HUMAN_RULE_CALIBRATION_KEYS = new Set([
  'ruleId',
  'deckId',
  'checkedDate',
  'gradedWave',
  'currentWave',
  'waveMatchesCurrentMeasurement',
  'ruleHashMatchesCurrentMeasurement',
  'totalGradedDrops',
  'humanRightCount',
  'humanNonTargetCount',
  'overturnedPanel',
  'gradedWaveTotalN',
  'gradedWavePanelStaticLegit',
  'gradedWavePanelStaticPrecision',
  'gradedWavePanelStaticWilson95',
  'gradedWaveWithHumanStaticLegit',
  'gradedWaveWithHumanStaticPrecision',
  'gradedWaveWithHumanStaticWilson95',
]);
const ALLOWED_TRAIL_KEYS = new Set([
  'staticPrecision',
  'postVerifierPrecision',
  'n',
  'wave',
  'date',
]);
const ALLOWED_TRIAGE_KEYS = new Set([
  'guideId',
  'detection',
  'modernFeature',
  'targetSubPattern',
  'replaces',
  'doesNotReplace',
  'falsePositiveTraps',
]);
const ALLOWED_TIMELINE_KEYS = new Set([
  'type',
  'date',
  'title',
  'description',
  'citation',
  'from',
  'to',
  'publicCommitSha',
]);
const ALLOWED_FINDING_POINTER_KEYS = new Set([
  'cardId',
  'waveFile',
  'repo',
  'commit',
  'file',
  'line',
  'fileFindingsAtMeasurement',
  'githubUrl',
  'rawUrl',
  'consensusVerdict',
  'isLegitConsensus',
  'verifierDecision',
  'disagreed',
  'humanVerdict',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function assertOnlyAllowedKeys(value: unknown, allowed: ReadonlySet<string>, label: string): void {
  assert.ok(isRecord(value), `${label} must be an object`);
  const extra = Object.keys(value).filter((k) => !allowed.has(k));
  assert.deepEqual(extra, [], `${label} contains unallowlisted key(s): ${extra.join(', ')}`);
}

async function getFreePort(): Promise<number> {
  return await new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close(() => reject(new Error('Failed to allocate ephemeral port')));
        return;
      }
      const { port } = addr;
      srv.close(() => resolve(port));
    });
  });
}

describe('legacy-scan public leak guard', () => {
  test('no public file in src/dashboard/legacy-scan/ contains workstation paths, corporate domains, shortlinks, or em dashes', () => {
    const entries = fs
      .readdirSync(legacyScanDir, { withFileTypes: true })
      .filter((d) => d.isFile() && !d.name.endsWith('.test.ts') && !d.name.endsWith('.spec.js'))
      .map((d) => d.name);

    assert.ok(entries.includes('index.html'));
    assert.ok(entries.includes('pipeline-overview.html'));
    assert.ok(entries.includes('legacy-scan.js'));
    assert.ok(entries.includes('explorer-model.js'));
    assert.ok(entries.includes('legacy-scan.css'));

    const fixtureDataFile = path.join(legacyScanDir, 'fixtures', 'data.json');
    assert.ok(fs.existsSync(fixtureDataFile), 'expected fixtures/data.json to exist');
    const signedInFixtureFile = path.join(legacyScanDir, 'fixtures', 'signed-in.json');
    assert.ok(fs.existsSync(signedInFixtureFile), 'expected fixtures/signed-in.json to exist');

    const publishFiles = [
      path.join(rootDir, 'src', 'harness', 'public', 'publish-legacy-scan.ts'),
      path.join(rootDir, 'src', 'harness', 'public', 'publish-legacy-scan-cli.ts'),
    ];
    for (const fullPath of publishFiles) {
      assert.ok(fs.existsSync(fullPath), `expected ${fullPath} to exist`);
    }

    const filesToCheck = [
      ...entries.map((f) => path.join(legacyScanDir, f)),
      fixtureDataFile,
      signedInFixtureFile,
      ...publishFiles,
    ];

    for (const fullPath of filesToCheck) {
      const file = path.relative(legacyScanDir, fullPath);
      const content = fs.readFileSync(fullPath, 'utf8');
      for (const { label, regex } of FORBIDDEN_GENERIC_PATTERNS) {
        const match = regex.exec(content);
        assert.equal(
          match,
          null,
          `${file} leaked ${label}: matched "${match?.[0] ?? ''}"`,
        );
      }
      if (file.endsWith('.html') || file.endsWith('.js') || file.endsWith('.css')) {
        const emDashMatch = /\u2014|&mdash;/i.exec(content);
        assert.equal(
          emDashMatch,
          null,
          `${file} contains forbidden em dash: matched "${emDashMatch?.[0] ?? ''}"`,
        );
      }
    }
  });

  test('synthetic public fixture matches PublicLegacyScanExport schema, uses synthetic example-* rules, and has valid origin/* SHAs', () => {
    const fixtureDataPath = path.join(legacyScanDir, 'fixtures', 'data.json');
    const raw = fs.readFileSync(fixtureDataPath, 'utf8');
    const parsed: LegacyScanData = JSON.parse(raw);

    assertOnlyAllowedKeys(parsed, ALLOWED_PUBLIC_TOP_KEYS, 'public fixture');
    assert.equal(parsed.schemaVersion, 1);
    assert.equal(parsed.tier, 'public');
    assertOnlyAllowedKeys(parsed.bar, ALLOWED_BAR_KEYS, 'public fixture $.bar');
    assertOnlyAllowedKeys(parsed.bar.standard, ALLOWED_BAR_PATH_KEYS, 'public fixture $.bar.standard');
    assertOnlyAllowedKeys(parsed.bar.rarePattern, ALLOWED_BAR_PATH_KEYS, 'public fixture $.bar.rarePattern');
    assertOnlyAllowedKeys(parsed.headline, ALLOWED_HEADLINE_KEYS, 'public fixture $.headline');
    assertOnlyAllowedKeys(parsed.corpusSummary, ALLOWED_PUBLIC_CORPUS_KEYS, 'public fixture $.corpusSummary');
    assert.ok(Array.isArray(parsed.guides), 'public fixture guides must be an array of guide IDs');
    parsed.sparkline?.forEach((pt, idx) => {
      assertOnlyAllowedKeys(pt, ALLOWED_SPARKLINE_KEYS, `public fixture $.sparkline[${idx}]`);
    });

    assert.ok(parsed.rules.length > 0 && parsed.rules.length <= 10, 'public fixture should stay a small synthetic fixture');
    for (const [idx, r] of parsed.rules.entries()) {
      const p = `public fixture $.rules[${idx}]`;
      assertOnlyAllowedKeys(r, ALLOWED_PUBLIC_RULE_KEYS, p);
      assert.ok(
        r.id.startsWith('example-'),
        `public fixture rule "${r.id}" must use synthetic example-* naming (never check in real snapshots)`,
      );
      assert.equal(r.publicStatus, 'qualified');
      if (r.verifierRubric !== null) {
        assertOnlyAllowedKeys(r.verifierRubric, ALLOWED_RUBRIC_KEYS, `${p}.verifierRubric`);
      }
      assertOnlyAllowedKeys(r.provenance, ALLOWED_PROVENANCE_KEYS, `${p}.provenance`);
      if (r.judged !== null) {
        assertOnlyAllowedKeys(r.judged, ALLOWED_PUBLIC_JUDGED_KEYS, `${p}.judged`);
        assertOnlyAllowedKeys(r.judged.staticMatcher, ALLOWED_PRECISION_KEYS, `${p}.judged.staticMatcher`);
        assertOnlyAllowedKeys(r.judged.postVerifier, ALLOWED_PRECISION_KEYS, `${p}.judged.postVerifier`);
      }
    }

    assert.deepEqual(
      findForbiddenCodeKeys(parsed),
      [],
      'fixtures/data.json must not contain forbidden code-snippet keys',
    );
  });

  test('every 40-char commit SHA in fixtures/data.json is reachable from refs/remotes/origin/', (t) => {
    let isShallow = '';
    let originRefList = '';
    try {
      isShallow = execFileSync('git', ['rev-parse', '--is-shallow-repository'], {
        cwd: rootDir,
        encoding: 'utf8',
      }).trim();
      originRefList = execFileSync('git', ['for-each-ref', '--format=%(refname)', 'refs/remotes/origin/'], {
        cwd: rootDir,
        encoding: 'utf8',
      }).trim();
    } catch {
      t.skip('Skipping origin/* SHA reachability check: not a git checkout');
      return;
    }

    if (isShallow === 'true') {
      t.skip('Skipping origin/* SHA reachability check in shallow clone');
      return;
    }
    if (!originRefList) {
      t.skip('Skipping origin/* SHA reachability check: no refs/remotes/origin/ refs present');
      return;
    }

    const fixtureDataPath = path.join(legacyScanDir, 'fixtures', 'data.json');
    const raw = fs.readFileSync(fixtureDataPath, 'utf8');
    const shas = new Set<string>(raw.match(/\b[0-9a-f]{40}\b/g) ?? []);
    assert.ok(shas.size > 0, 'fixtures/data.json should contain at least one 40-char commit SHA');
    for (const sha of shas) {
      const type = execFileSync('git', ['cat-file', '-t', sha], {
        cwd: rootDir,
        encoding: 'utf8',
      }).trim();
      assert.equal(type, 'commit', `SHA ${sha} in fixtures/data.json must be a valid commit in the public repo`);
      const originRefs = execFileSync('git', ['for-each-ref', '--contains', sha, 'refs/remotes/origin/'], {
        cwd: rootDir,
        encoding: 'utf8',
      }).trim();
      assert.ok(
        originRefs.length > 0,
        `SHA ${sha} in fixtures/data.json must be reachable from an origin/* ref (not a local-only commit)`,
      );
    }
  });

  test('synthetic signed-in fixture matches SignedInLegacyScanExport schema and contains only synthetic example/ repos', () => {
    const signedInPath = path.join(legacyScanDir, 'fixtures', 'signed-in.json');
    const parsed: LegacyScanData = JSON.parse(fs.readFileSync(signedInPath, 'utf8'));

    assertOnlyAllowedKeys(parsed, ALLOWED_SIGNED_IN_TOP_KEYS, 'signed-in fixture');
    assert.equal(parsed.schemaVersion, 1);
    assert.equal(parsed.tier, 'signed-in');
    assertOnlyAllowedKeys(parsed.bar, ALLOWED_BAR_KEYS, 'signed-in fixture $.bar');
    assertOnlyAllowedKeys(parsed.bar.standard, ALLOWED_BAR_PATH_KEYS, 'signed-in fixture $.bar.standard');
    assertOnlyAllowedKeys(parsed.bar.rarePattern, ALLOWED_BAR_PATH_KEYS, 'signed-in fixture $.bar.rarePattern');
    assertOnlyAllowedKeys(parsed.headline, ALLOWED_HEADLINE_KEYS, 'signed-in fixture $.headline');
    assertOnlyAllowedKeys(parsed.corpusSummary, ALLOWED_SIGNED_IN_CORPUS_KEYS, 'signed-in fixture $.corpusSummary');

    assert.ok(!Array.isArray(parsed.guides) && isRecord(parsed.guides), 'signed-in fixture guides must be an object');
    assertOnlyAllowedKeys(parsed.guides, ALLOWED_EXPLORER_GUIDES_KEYS, 'signed-in fixture $.guides');
    parsed.guides.retired.forEach((ret, idx) => {
      assertOnlyAllowedKeys(ret, ALLOWED_RETIRED_GUIDE_KEYS, `signed-in fixture $.guides.retired[${idx}]`);
    });

    assert.ok(parsed.panelCalibrationCaveat, 'signed-in fixture should include panelCalibrationCaveat');
    assertOnlyAllowedKeys(
      parsed.panelCalibrationCaveat,
      ALLOWED_PANEL_CALIBRATION_CAVEAT_KEYS,
      'signed-in fixture $.panelCalibrationCaveat',
    );
    for (const key of ['qualifiedJudgeNotLegitDrop', 'qualifiedJudgeLegitDrop'] as const) {
      const stratum = parsed.panelCalibrationCaveat[key];
      assertOnlyAllowedKeys(stratum, ALLOWED_STRATUM_RATE_KEYS, `signed-in fixture $.panelCalibrationCaveat.${key}`);
      assertOnlyAllowedKeys(stratum.humanRightWilson95, ALLOWED_WILSON_KEYS, `${key}.humanRightWilson95`);
      assertOnlyAllowedKeys(stratum.humanNonTargetWilson95, ALLOWED_WILSON_KEYS, `${key}.humanNonTargetWilson95`);
    }

    parsed.sparkline?.forEach((pt, idx) => {
      assertOnlyAllowedKeys(pt, ALLOWED_SPARKLINE_KEYS, `signed-in fixture $.sparkline[${idx}]`);
    });

    assert.ok(parsed.rules.length > 0 && parsed.rules.length <= 12, 'signed-in fixture should stay a small synthetic fixture');
    for (const [idx, r] of parsed.rules.entries()) {
      const p = `signed-in fixture $.rules[${idx}]`;
      assertOnlyAllowedKeys(r, ALLOWED_SIGNED_IN_RULE_KEYS, p);
      assert.ok(
        r.id.startsWith('example-'),
        `signed-in fixture rule "${r.id}" must use synthetic example-* naming (never check in real snapshots)`,
      );
      if (r.verifierRubric !== null) {
        assertOnlyAllowedKeys(r.verifierRubric, ALLOWED_RUBRIC_KEYS, `${p}.verifierRubric`);
      }
      assertOnlyAllowedKeys(r.provenance, ALLOWED_PROVENANCE_KEYS, `${p}.provenance`);
      if (r.judged !== null) {
        assertOnlyAllowedKeys(r.judged, ALLOWED_SIGNED_IN_JUDGED_KEYS, `${p}.judged`);
        assertOnlyAllowedKeys(r.judged.staticMatcher, ALLOWED_PRECISION_KEYS, `${p}.judged.staticMatcher`);
        assertOnlyAllowedKeys(r.judged.postVerifier, ALLOWED_PRECISION_KEYS, `${p}.judged.postVerifier`);
      }
      if (r.humanCalibration) {
        assertOnlyAllowedKeys(r.humanCalibration, ALLOWED_HUMAN_RULE_CALIBRATION_KEYS, `${p}.humanCalibration`);
        if (r.humanCalibration.gradedWavePanelStaticWilson95) {
          assertOnlyAllowedKeys(
            r.humanCalibration.gradedWavePanelStaticWilson95,
            ALLOWED_WILSON_KEYS,
            `${p}.humanCalibration.gradedWavePanelStaticWilson95`,
          );
        }
        assertOnlyAllowedKeys(
          r.humanCalibration.gradedWaveWithHumanStaticWilson95,
          ALLOWED_WILSON_KEYS,
          `${p}.humanCalibration.gradedWaveWithHumanStaticWilson95`,
        );
      }
      r.trail?.forEach((pt, tIdx) => {
        assertOnlyAllowedKeys(pt, ALLOWED_TRAIL_KEYS, `${p}.trail[${tIdx}]`);
      });
      if (r.triage) {
        assertOnlyAllowedKeys(r.triage, ALLOWED_TRIAGE_KEYS, `${p}.triage`);
      }
      r.timeline?.forEach((ev, eIdx) => {
        assertOnlyAllowedKeys(ev, ALLOWED_TIMELINE_KEYS, `${p}.timeline[${eIdx}]`);
      });
    }

    assert.ok(parsed.findingsByRule && isRecord(parsed.findingsByRule), 'signed-in fixture must include findingsByRule');
    let pointerCount = 0;
    for (const [ruleId, pointers] of Object.entries(parsed.findingsByRule)) {
      assert.ok(ruleId.startsWith('example-'), `findingsByRule key "${ruleId}" must be synthetic`);
      for (const [idx, ptr] of pointers.entries()) {
        pointerCount++;
        const label = `signed-in fixture $.findingsByRule[${ruleId}][${idx}]`;
        assertOnlyAllowedKeys(ptr, ALLOWED_FINDING_POINTER_KEYS, label);
        assert.ok(
          ptr.repo.startsWith('example/'),
          `${label}.repo "${ptr.repo}" must start with "example/" (never check in real held-out repos)`,
        );
        assert.ok(
          ptr.githubUrl.startsWith('https://github.com/example/'),
          `${label}.githubUrl "${ptr.githubUrl}" must point to https://github.com/example/`,
        );
        assert.ok(
          ptr.rawUrl.startsWith('https://raw.githubusercontent.com/example/'),
          `${label}.rawUrl "${ptr.rawUrl}" must point to https://raw.githubusercontent.com/example/`,
        );
        assert.match(
          ptr.commit,
          /^([0-9a-f])\1{39}$/,
          `${label}.commit "${ptr.commit}" must be a synthetic repeated-hex placeholder SHA`,
        );
      }
    }
    assert.ok(pointerCount > 0, 'signed-in fixture should include synthetic finding pointers');

    assert.deepEqual(
      findForbiddenCodeKeys(parsed),
      [],
      'fixtures/signed-in.json must not contain forbidden code-snippet keys',
    );
  });

  test('local dev server fails with a clear 404 config message when LEGACY_SCAN_DATA_PATH is not configured', async () => {
    const port = await getFreePort();
    const childEnv: NodeJS.ProcessEnv = { ...process.env };
    delete childEnv.LEGACY_SCAN_DATA_PATH;
    delete childEnv.LEGACY_SCAN_SIGNED_IN_PATH;
    delete childEnv.LEGACY_SCAN_FIXTURE_PATH;
    childEnv.PORT = String(port);
    childEnv.NO_OPEN = 'true';
    childEnv.USE_MOCK_RESULTS = 'true';

    const child = spawn(process.execPath, [path.join(dashboardDir, 'server.js'), '--local'], {
      cwd: rootDir,
      env: childEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    try {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Timed out waiting for dashboard server startup')), 8000);
        child.stdout.on('data', (chunk: Buffer) => {
          if (chunk.toString('utf8').includes(`http://localhost:${port}/`)) {
            clearTimeout(timer);
            resolve();
          }
        });
        child.once('exit', (code) => {
          clearTimeout(timer);
          reject(new Error(`Dashboard server exited prematurely with code ${String(code)}`));
        });
      });

      for (const routePath of ['/api/legacy-scan', '/legacy-scan/data.json']) {
        const res = await fetch(`http://127.0.0.1:${port}${routePath}`);
        assert.equal(res.status, 404, `${routePath} should return 404 without configured legacy-scan data`);
        const body: unknown = await res.json();
        assert.ok(isRecord(body) && typeof body.error === 'string', `${routePath} must return JSON { error }`);
        assert.match(body.error, /--legacy-scan-data/);
        assert.match(body.error, /LEGACY_SCAN_DATA_PATH/);
      }
    } finally {
      child.kill('SIGTERM');
      await new Promise<void>((resolve) => {
        child.once('exit', () => resolve());
        setTimeout(resolve, 2000);
      });
    }
  });
});
