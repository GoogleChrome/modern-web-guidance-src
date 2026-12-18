import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { spawnSync } from 'child_process';
import { IdempotencyStrategy, Storage } from '@google-cloud/storage';
import { createStorageOptions, reconcileAndUploadManifest, uploadDirectory } from './upload-suite.ts';
import { generateExportHtml } from './lib/trajectory-export.ts';
import { generateTransientPackage } from './run-suite.ts';

function withTempDir(fn: (dir: string) => Promise<void> | void): Promise<void> | void {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'upload-suite-test-'));
  const cleanup = () => fs.rmSync(dir, { recursive: true, force: true });
  try {
    const res = fn(dir);
    return res && typeof (res as Promise<void>).then === 'function'
      ? (res as Promise<void>).finally(cleanup)
      : (cleanup(), res);
  } catch (err) {
    cleanup();
    throw err;
  }
}

describe('uploadDirectory fail-closed & staging guard', () => {
  test('redacts text and frontend artifacts via staging without mutating local files', async () => {
    await withTempDir(async (dir) => {
      const taskDir = path.join(dir, 'guide-a', 'task-1', 'run-1', 'guided');
      fs.mkdirSync(taskDir, { recursive: true });

      const fakeKey = `sk-or-v1-${'c'.repeat(48)}`;
      const fakeYa29 = ['ya29', 'r', 'B'.repeat(40)].join('.');
      const hostNeedle = 'host-specific-secret-string-888';

      const files: Record<string, string> = {
        'chat_log.txt': `GEMINI_API_KEY=AIzaSy${'P'.repeat(33)}\n`,
        'agent_stderr.log': `//npm/:_authToken=${fakeYa29}\n`,
        'session-1.jsonl': `${JSON.stringify({ payload: fakeKey })}\n`,
        'modern-web.log': `saw ${hostNeedle}\n`,
        'Page.astro': `---\nconst key = "${fakeKey}";\n---\n`,
        'App.tsx': `export const key = "${fakeKey}";\n`,
      };
      for (const [name, content] of Object.entries(files)) {
        fs.writeFileSync(path.join(taskDir, name), content, 'utf8');
      }

      const benignDb = path.join(taskDir, 'session-1.db');
      fs.writeFileSync(benignDb, `DevSite "apiKey": "AIzaSy${'Q'.repeat(33)}"`, 'utf8');
      fs.writeFileSync(
        path.join(taskDir, 'session-1.html'),
        generateExportHtml(new Uint8Array(fs.readFileSync(benignDb)), 'session-1.db'),
        'utf8',
      );

      const uploaded = new Map<string, string>();
      const fakeBucket = {
        async upload(localPath: string, opts: { destination: string }) {
          uploaded.set(opts.destination, fs.readFileSync(localPath, 'utf8'));
        },
      };

      const stats = await uploadDirectory(fakeBucket, dir, 'suite-1', false, { extraSecrets: [hostNeedle] });
      assert.strictEqual(stats.uploaded, 8);
      assert.strictEqual(stats.redacted, 6);

      const prefix = 'suite-1/guide-a/task-1/run-1/guided';
      assert.ok(!uploaded.get(`${prefix}/chat_log.txt`)?.includes('AIzaSy'));
      assert.ok(!uploaded.get(`${prefix}/agent_stderr.log`)?.includes(fakeYa29));
      assert.ok(!uploaded.get(`${prefix}/session-1.jsonl`)?.includes(fakeKey));
      assert.ok(!uploaded.get(`${prefix}/modern-web.log`)?.includes(hostNeedle));
      assert.ok(!uploaded.get(`${prefix}/Page.astro`)?.includes(fakeKey));
      assert.ok(!uploaded.get(`${prefix}/App.tsx`)?.includes(fakeKey));

      assert.ok(fs.readFileSync(path.join(taskDir, 'chat_log.txt'), 'utf8').includes('AIzaSy'));
      assert.ok(fs.readFileSync(path.join(taskDir, 'Page.astro'), 'utf8').includes(fakeKey));
    });
  });

  test('fails closed before uploading anything when embedded HTML base64 contains secrets', async () => {
    await withTempDir(async (dir) => {
      fs.writeFileSync(path.join(dir, 'evals.json'), '{}', 'utf8');
      const leakyDbBytes = Buffer.from(`SQLite-stub sk-ant-${'d'.repeat(32)}`);
      fs.writeFileSync(
        path.join(dir, 'session-leak.html'),
        generateExportHtml(new Uint8Array(leakyDbBytes), 'session-leak.db'),
        'utf8',
      );

      let uploadCalls = 0;
      const fakeBucket = { async upload() { uploadCalls++; } };

      await assert.rejects(
        () => uploadDirectory(fakeBucket, dir, 'suite-leak', false, { extraSecrets: [] }),
        /Upload blocked: detected credentials/,
      );
      assert.strictEqual(uploadCalls, 0);
    });
  });

  test('bounds default upload concurrency to 16, sets chunkSize for >=5 MiB files, and uploads evals.json last', async () => {
    await withTempDir(async (dir) => {
      const runDir = path.join(dir, '1', 'guide-a', 'task', 'guided');
      fs.mkdirSync(runDir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'evals.json'), '{"results":{}}', 'utf8');
      for (let i = 0; i < 19; i++) {
        fs.writeFileSync(path.join(runDir, `file-${i}.txt`), `ok ${i}\n`, 'utf8');
      }
      fs.writeFileSync(path.join(runDir, 'large-session.bin'), Buffer.alloc(5 * 1024 * 1024));

      let inFlight = 0;
      let maxInFlight = 0;
      let primaryFinished = 0;
      let primaryFinishedWhenEvalsStarted = -1;
      let releaseFirstBatch!: () => void;
      const firstBatchBarrier = new Promise<void>(resolve => {
        releaseFirstBatch = resolve;
      });
      const recordedOpts = new Map<string, { resumable?: boolean; chunkSize?: number }>();

      const fakeBucket = {
        async upload(_localPath: string, opts: { destination: string; resumable?: boolean; chunkSize?: number }) {
          recordedOpts.set(opts.destination, { resumable: opts.resumable, chunkSize: opts.chunkSize });
          if (opts.destination === 'suite-cap/evals.json') {
            primaryFinishedWhenEvalsStarted = primaryFinished;
          }
          inFlight++;
          maxInFlight = Math.max(maxInFlight, inFlight);
          try {
            if (inFlight === 16) {
              releaseFirstBatch();
            }
            if (opts.destination !== 'suite-cap/evals.json') {
              await firstBatchBarrier;
              primaryFinished++;
            }
          } finally {
            inFlight--;
          }
        },
      };

      const stats = await uploadDirectory(fakeBucket, dir, 'suite-cap', false, { extraSecrets: [] });

      assert.strictEqual(stats.uploaded, 21);
      assert.strictEqual(maxInFlight, 16);
      assert.strictEqual(primaryFinishedWhenEvalsStarted, 20);
      assert.deepEqual(recordedOpts.get('suite-cap/1/guide-a/task/guided/file-0.txt'), { resumable: false, chunkSize: undefined });
      assert.deepEqual(recordedOpts.get('suite-cap/1/guide-a/task/guided/large-session.bin'), { resumable: undefined, chunkSize: 8 * 1024 * 1024 });
    });
  });

  test('does not upload evals.json when a primary file upload fails', async () => {
    await withTempDir(async (dir) => {
      const runDir = path.join(dir, '1', 'guide-a', 'task', 'guided');
      fs.mkdirSync(runDir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'evals.json'), '{"results":{}}', 'utf8');
      fs.writeFileSync(path.join(runDir, 'session-1.html'), '<html>ok</html>', 'utf8');

      const uploaded: string[] = [];
      const fakeBucket = {
        async upload(_localPath: string, opts: { destination: string }) {
          if (opts.destination.endsWith('session-1.html')) {
            throw new Error('socket hang up');
          }
          uploaded.push(opts.destination);
        },
      };

      await assert.rejects(
        () => uploadDirectory(fakeBucket, dir, 'suite-fail', false, { extraSecrets: [] }),
        /socket hang up/,
      );
      assert.deepEqual(uploaded, []);
    });
  });
});

describe('createStorageOptions', () => {
  test('configures GCS Storage with RetryAlways and maxRetries 3', () => {
    const storage = new Storage(createStorageOptions());
    assert.strictEqual(storage.retryOptions.autoRetry, true);
    assert.strictEqual(storage.retryOptions.idempotencyStrategy, IdempotencyStrategy.RetryAlways);
    assert.strictEqual(storage.retryOptions.maxRetries, 3);
  });
});

describe('run.mjs env allowlist isolation', () => {
  test('strips host API keys and arbitrary secrets from both agent wrapper and grader envs', () => {
    return withTempDir((dir) => {
      const graderPath = path.join(dir, 'grader.ts');
      const agentEnvOut = path.join(dir, 'agent-env.json');
      const graderEnvOut = path.join(dir, 'grader-env.json');
      const mockAgent = path.join(dir, 'mock-agent.js');

      fs.writeFileSync(graderPath, '// noop', 'utf8');
      fs.writeFileSync(mockAgent, `import fs from 'fs'; fs.writeFileSync(${JSON.stringify(agentEnvOut)}, JSON.stringify(process.env));`, 'utf8');
      generateTransientPackage(dir, mockAgent, 'prompt', 'unguided', dir, 'task', 'guide', graderPath);
      fs.writeFileSync(path.join(dir, 'grade.mjs'), `import fs from 'fs'; fs.writeFileSync(${JSON.stringify(graderEnvOut)}, JSON.stringify(process.env));`, 'utf8');

      const res = spawnSync(process.execPath, ['run.mjs'], {
        cwd: dir,
        encoding: 'utf8',
        env: {
          ...process.env,
          GEMINI_API_KEY: `AIzaSy${'H'.repeat(33)}`,
          OPENROUTER_API_KEY: `sk-or-v1-${'7'.repeat(48)}`,
          GITHUB_TOKEN: `ghp_${'K'.repeat(36)}`,
          ANTIGRAVITY_MODEL: 'gemini-test-model',
        },
      });
      assert.strictEqual(res.status, 0, res.stderr);

      const agentEnv = JSON.parse(fs.readFileSync(agentEnvOut, 'utf8'));
      const graderEnv = JSON.parse(fs.readFileSync(graderEnvOut, 'utf8'));
      for (const secretVar of ['GEMINI_API_KEY', 'OPENROUTER_API_KEY', 'GITHUB_TOKEN']) {
        assert.strictEqual(agentEnv[secretVar], undefined);
        assert.strictEqual(graderEnv[secretVar], undefined);
      }
      assert.strictEqual(agentEnv.ANTIGRAVITY_MODEL, 'gemini-test-model');
      assert.ok(graderEnv.PATCH_FILE?.endsWith('agent.patch'));
    });
  });
});

describe('reconcileAndUploadManifest', () => {
  const sampleEvals = (passed: boolean) => ({
    timestamp: '2026-10-20T00:00:00Z',
    agent: 'codex_cli',
    model: 'gpt-6-astra',
    results: {
      'app - accordion - guided': [{
        runNumber: 1,
        discipline: 'ui-components',
        results: [{ id: 'chk-1', passed, message: 'Trigger button sets aria-expanded="true" when open' }],
      }],
      'app - accordion - unguided': [{
        runNumber: 1,
        discipline: 'ui-components',
        results: [{ id: 'chk-1', passed: false, message: 'Trigger button sets aria-expanded="true" when open' }],
      }],
    },
  });

  function makeManifestBucket(initialManifest: unknown[] | null, suiteEvals: Record<string, unknown>) {
    let savedManifest: any[] | null = initialManifest ? structuredClone(initialManifest) : null;
    const downloadedSuites: string[] = [];
    return {
      downloadedSuites,
      getSavedManifest: () => savedManifest,
      bucket: {
        async getFiles() {
          return [[], null, { prefixes: Object.keys(suiteEvals).map(id => `${id}/`) }];
        },
        file(objectPath: string) {
          if (objectPath === 'suites.gen.json') {
            return {
              async exists() { return [savedManifest !== null]; },
              async download() { return [Buffer.from(JSON.stringify(savedManifest))]; },
              async save(body: string) { savedManifest = JSON.parse(body); },
            };
          }
          const suiteId = objectPath.replace(/\/evals\.json$/, '');
          return {
            async download() {
              downloadedSuites.push(suiteId);
              return [Buffer.from(JSON.stringify(suiteEvals[suiteId]))];
            },
          };
        },
      },
    };
  }

  test('backfills only suites missing headline stats by default and re-extracts all when reextractAll is set', async () => {
    const completeStaleEntry = {
      testId: 'nightly-2026-10-20_07-00-00-codex_cli',
      guidedStats: { passed: 0, total: 1 },
      a11yStats: { guidedPassed: 0, guidedTotal: 1, unguidedPassed: 0, unguidedTotal: 1, guidedRate: 0, unguidedRate: 0, uplift: 0, guideCount: 1, bySubCategory: {} },
      showcase: {},
    };
    const missingStatsEntry = {
      testId: 'nightly-2026-10-21_07-00-00-codex_cli',
      guidedStats: { passed: 1, total: 1 },
    };
    const store = makeManifestBucket(
      [completeStaleEntry, missingStatsEntry],
      {
        'nightly-2026-10-20_07-00-00-codex_cli': sampleEvals(true),
        'nightly-2026-10-21_07-00-00-codex_cli': sampleEvals(true),
      },
    );

    // Default reconciliation: backfills only the incomplete entry, leaving completeStaleEntry untouched.
    await reconcileAndUploadManifest(store.bucket, null, null);
    assert.deepEqual(store.downloadedSuites, ['nightly-2026-10-21_07-00-00-codex_cli']);
    assert.equal(store.getSavedManifest()?.[0].a11yStats.guidedPassed, 0);
    assert.equal(store.getSavedManifest()?.[1].a11yStats.guidedPassed, 1);

    // Full re-extraction (--reextract-manifest): refreshes already-populated entries too, skipping uploadedSuiteName if just provided.
    store.downloadedSuites.length = 0;
    await reconcileAndUploadManifest(
      store.bucket,
      'nightly-2026-10-21_07-00-00-codex_cli',
      sampleEvals(false),
      { reextractAll: true },
    );
    assert.deepEqual(store.downloadedSuites, ['nightly-2026-10-20_07-00-00-codex_cli']);
    assert.equal(store.getSavedManifest()?.[0].a11yStats.guidedPassed, 1);
    assert.equal(store.getSavedManifest()?.[1].a11yStats.guidedPassed, 0);
  });

  test('ignores non-suite prefixes like legacy-scan/ and single_task/', async () => {
    const store = makeManifestBucket([], {
      'nightly-2026-10-20_07-00-00-codex_cli': sampleEvals(true),
      'legacy-scan': { unexpected: true },
      single_task: { unexpected: true },
    });

    await reconcileAndUploadManifest(store.bucket, null, null);
    assert.deepEqual(store.downloadedSuites, ['nightly-2026-10-20_07-00-00-codex_cli']);
    assert.deepEqual(
      store.getSavedManifest()?.map((e: { testId: string }) => e.testId),
      ['nightly-2026-10-20_07-00-00-codex_cli'],
    );
  });
});

describe('upload-suite CLI validation guards', () => {
  const uploadSuiteScript = fileURLToPath(new URL('./upload-suite.ts', import.meta.url));

  test('exits non-zero when evals.json contains 0 evaluated tasks', () => {
    return withTempDir((dir) => {
      const suiteName = 'empty-suite';
      const suiteDir = path.join(dir, suiteName);
      fs.mkdirSync(suiteDir, { recursive: true });
      fs.writeFileSync(path.join(suiteDir, 'evals.json'), JSON.stringify({ results: {} }), 'utf8');

      const res = spawnSync(process.execPath, [uploadSuiteScript, suiteName, dir], {
        encoding: 'utf8',
      });

      assert.strictEqual(res.status, 1);
      assert.match(res.stderr, /0 tasks were run/);
    });
  });

  test('exits non-zero when evals.json has task keys with empty run arrays', () => {
    return withTempDir((dir) => {
      const suiteName = 'empty-runs-suite';
      const suiteDir = path.join(dir, suiteName);
      fs.mkdirSync(suiteDir, { recursive: true });
      fs.writeFileSync(
        path.join(suiteDir, 'evals.json'),
        JSON.stringify({ results: { 'some-task': [] } }),
        'utf8',
      );

      const res = spawnSync(process.execPath, [uploadSuiteScript, suiteName, dir], {
        encoding: 'utf8',
      });

      assert.strictEqual(res.status, 1);
      assert.match(res.stderr, /0 tasks were run/);
    });
  });
});
