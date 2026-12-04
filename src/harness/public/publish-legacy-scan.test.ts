import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cloneDir, remoteHead } from './publish.ts';
import {
  FORBIDDEN_CODE_KEYS,
  LEGACY_SCAN_GCS_BUCKET,
  LEGACY_SCAN_GCS_PROJECT_ID,
  LEGACY_SCAN_SIGNED_IN_OBJECT,
  publishLegacyScan,
  resolveLegacyScanPublishPaths,
  uploadLegacyScanSignedIn,
  validateLegacyScanExportFile,
  type SignedInGcsUploadRequest,
} from './publish-legacy-scan.ts';

const TEST_USER = { name: 'Example Publisher', email: 'publisher@example.invalid' };
const cleanupDirs: string[] = [];

after(() => {
  for (const dir of cleanupDirs) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  cleanupDirs.push(dir);
  return dir;
}

function makeBareRemote(): string {
  const bare = makeTempDir('legacy-scan-bare-');
  execFileSync('git', ['init', '--bare', '--quiet', bare]);
  cleanupDirs.push(cloneDir(bare));
  return bare;
}

function writeExportFixtures(dir: string): { publicPath: string; signedInPath: string } {
  fs.mkdirSync(dir, { recursive: true });
  const publicPath = path.join(dir, 'legacy-scan-public.json');
  const signedInPath = path.join(dir, 'legacy-scan-signed-in.json');
  fs.writeFileSync(
    publicPath,
    JSON.stringify({
      schemaVersion: 1,
      tier: 'public',
      generatedAt: '2026-11-19T00:00:00.000Z',
      rules: [{ id: 'switch' }],
    }),
  );
  fs.writeFileSync(
    signedInPath,
    JSON.stringify({
      schemaVersion: 1,
      tier: 'signed-in',
      generatedAt: '2026-11-19T00:00:00.000Z',
      rules: [{ id: 'switch' }, { id: 'card/css' }],
      findingsByRule: { switch: [] },
    }),
  );
  return { publicPath, signedInPath };
}

describe('publish-legacy-scan', () => {
  test('resolveLegacyScanPublishPaths requires explicit paths or --exports-dir', () => {
    assert.throws(
      () => resolveLegacyScanPublishPaths({}),
      /Specify --public <path>, --signed-in <path>, or --exports-dir <dir>/,
    );

    const dir = makeTempDir('legacy-scan-resolve-');
    const resolved = resolveLegacyScanPublishPaths({ exportsDir: dir });
    assert.equal(resolved.publicPath, path.join(dir, 'legacy-scan-public.json'));
    assert.equal(resolved.signedInPath, path.join(dir, 'legacy-scan-signed-in.json'));
  });

  test('publishes public export to bare gh-pages and uploads signed-in export via mocked GCS uploader', async () => {
    const bare = makeBareRemote();
    const fixtureDir = makeTempDir('legacy-scan-fixtures-');
    const { publicPath, signedInPath } = writeExportFixtures(fixtureDir);

    const uploads: SignedInGcsUploadRequest[] = [];
    const result = await publishLegacyScan({
      publicPath,
      signedInPath,
      repoUrl: bare,
      user: TEST_USER,
      message: 'legacy-scan: test publish',
      uploader: async (req) => {
        uploads.push(req);
      },
    });

    assert.equal(result.dryRun, false);
    assert.equal(result.publicResult?.published, true);
    assert.equal(result.publicResult?.ruleCount, 1);
    assert.equal(result.signedInResult?.uploaded, true);
    assert.equal(result.signedInResult?.ruleCount, 2);

    assert.equal(uploads.length, 1);
    assert.equal(uploads[0]?.bucketName, LEGACY_SCAN_GCS_BUCKET);
    assert.equal(uploads[0]?.projectId, LEGACY_SCAN_GCS_PROJECT_ID);
    assert.equal(uploads[0]?.objectPath, LEGACY_SCAN_SIGNED_IN_OBJECT);
    assert.equal(uploads[0]?.contentType, 'application/json');
    assert.equal(uploads[0]?.contents, fs.readFileSync(signedInPath, 'utf8'));

    const inspect = makeTempDir('legacy-scan-inspect-');
    execFileSync('git', ['clone', '--quiet', '--branch', 'gh-pages', bare, inspect]);
    assert.equal(
      fs.readFileSync(path.join(inspect, 'legacy-scan', 'data.json'), 'utf8'),
      fs.readFileSync(publicPath, 'utf8'),
    );
  });

  test('dry-run validates inputs without pushing to gh-pages or calling GCS uploader', async () => {
    const bare = makeBareRemote();
    const fixtureDir = makeTempDir('legacy-scan-dryrun-');
    const { publicPath, signedInPath } = writeExportFixtures(fixtureDir);

    let uploaderCalled = false;
    const result = await publishLegacyScan({
      publicPath,
      signedInPath,
      dryRun: true,
      repoUrl: bare,
      user: TEST_USER,
      uploader: async () => {
        uploaderCalled = true;
      },
    });

    assert.equal(result.dryRun, true);
    assert.equal(result.publicResult?.published, false);
    assert.equal(result.publicResult?.ruleCount, 1);
    assert.equal(result.signedInResult?.uploaded, false);
    assert.equal(result.signedInResult?.dryRun, true);
    assert.equal(uploaderCalled, false);
    assert.equal(remoteHead(bare), null, 'dry-run must not create or push gh-pages');
  });

  test('rejects wrong tier and rejects forbidden code-snippet keys in signed-in export', async () => {
    const dir = makeTempDir('legacy-scan-invalid-');
    const { publicPath } = writeExportFixtures(dir);
    await assert.rejects(
      () =>
        uploadLegacyScanSignedIn(publicPath, {
          uploader: async () => {
            throw new Error('uploader must not be called');
          },
        }),
      /not a valid schemaVersion=1 tier="signed-in"/,
    );

    for (const forbiddenKey of FORBIDDEN_CODE_KEYS) {
      const leakySignedIn = path.join(dir, `leaky-${forbiddenKey}.json`);
      fs.writeFileSync(
        leakySignedIn,
        JSON.stringify({
          schemaVersion: 1,
          tier: 'signed-in',
          rules: [{ id: 'switch' }],
          findingsByRule: {
            switch: [{ cardId: 'c1', [forbiddenKey]: '<input type="checkbox">' }],
          },
        }),
      );
      assert.throws(
        () => validateLegacyScanExportFile(leakySignedIn, 'signed-in'),
        new RegExp(`forbidden code-snippet key\\(s\\): .*\\.${forbiddenKey}`),
        `expected validateLegacyScanExportFile to reject "${forbiddenKey}"`,
      );
    }

    const leakyUpload = path.join(dir, 'leaky-upload.json');
    fs.writeFileSync(
      leakyUpload,
      JSON.stringify({
        schemaVersion: 1,
        tier: 'signed-in',
        rules: [{ id: 'switch' }],
        findingsByRule: {
          switch: [{ cardId: 'c1', sourceCode: '<input type="checkbox">' }],
        },
      }),
    );
    await assert.rejects(
      () =>
        uploadLegacyScanSignedIn(leakyUpload, {
          uploader: async () => {
            throw new Error('uploader must not be called');
          },
        }),
      /forbidden code-snippet key/,
    );
  });

  test('CLI supports --exports-dir with --dry-run and fails loudly without flags', () => {
    const cliPath = fileURLToPath(new URL('./publish-legacy-scan-cli.ts', import.meta.url));
    const emptyRun = spawnSync(process.execPath, [cliPath], { encoding: 'utf8' });
    assert.equal(emptyRun.status, 1);
    assert.match(emptyRun.stderr, /Specify --public <path>/);

    const fixtureDir = makeTempDir('legacy-scan-cli-');
    writeExportFixtures(fixtureDir);
    const dryRun = spawnSync(
      process.execPath,
      [cliPath, '--exports-dir', fixtureDir, '--dry-run'],
      { encoding: 'utf8' },
    );
    assert.equal(dryRun.status, 0, dryRun.stderr);
    assert.match(dryRun.stdout, /\[dry-run\] public:.*gh-pages:legacy-scan\/data\.json/);
    assert.match(dryRun.stdout, /\[dry-run\] signed-in:.*gs:\/\/guidance-evals\/legacy-scan\/signed-in\.json/);
    assert.match(dryRun.stdout, /dry run: nothing pushed or uploaded/);
  });
});
