import { IdempotencyStrategy, Storage } from '@google-cloud/storage';
import type { StorageOptions } from '@google-cloud/storage';
import os from 'os';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { cRed, cGreen, cCyan, cBold } from '../core/colors.ts';
import { mapWithConcurrency } from '../core/concurrency.ts';
import { suitesDir as baseResultsDir } from '../core/paths.ts';
import { extractSuiteSummary } from '../dashboard/summary-extractor.js';
import {
  BASE64_TRAJECTORY_SCRIPT_RE,
  extractBase64TrajectoryPayloads,
  findSecretLeaks,
  getHostSecrets,
  sanitizeTextSecrets,
} from './lib/secret-guard.ts';

const PROJECT_ID = 'chrome-kiwi-air-force-dev';
const BUCKET_NAME = 'guidance-evals';
const UPLOAD_CONCURRENCY = 16;
const UPLOAD_MAX_RETRIES = 3;
const RESUMABLE_THRESHOLD_BYTES = 5 * 1024 * 1024;
const RESUMABLE_CHUNK_SIZE_BYTES = 8 * 1024 * 1024;

/** Top-level GCS prefixes in `guidance-evals` that are not eval suites. */
export const NON_SUITE_GCS_PREFIXES: ReadonlySet<string> = new Set([
  'legacy-scan',
  'single_task',
]);

const TEXT_UPLOAD_EXTENSIONS = new Set([
  '.txt', '.log', '.json', '.jsonl', '.patch', '.md', '.css', '.js', '.mjs', '.cjs',
  '.ts', '.mts', '.cts', '.tsx', '.jsx', '.astro', '.svelte', '.vue', '.htm',
  '.xml', '.svg', '.yaml', '.yml', '.csv',
]);

const BINARY_TRAJECTORY_EXTENSIONS = new Set(['.db', '.db-wal', '.db-shm', '.sqlite', '.pb']);

interface UploadPlanEntry {
  localPath: string;
  destinationPath: string;
  redacted: boolean;
}

function stageOrVerifyFile(
  fullPath: string,
  destinationPath: string,
  fileName: string,
  stagingDir: string,
  extraSecrets: readonly string[],
  entries: UploadPlanEntry[],
  leakErrors: string[],
): void {
  const ext = path.extname(fileName).toLowerCase();
  const lowerName = fileName.toLowerCase();
  const isBinaryTrajectory = BINARY_TRAJECTORY_EXTENSIONS.has(ext)
    || lowerName.endsWith('.db-wal')
    || lowerName.endsWith('.db-shm');

  if (ext === '.html' || TEXT_UPLOAD_EXTENSIONS.has(ext)) {
    const original = fs.readFileSync(fullPath, 'utf8');
    if (ext === '.html') {
      for (const payload of extractBase64TrajectoryPayloads(original)) {
        const payloadLeaks = findSecretLeaks(payload, extraSecrets);
        if (payloadLeaks.length > 0) {
          leakErrors.push(`${destinationPath} (embedded payload: ${payloadLeaks.join(', ')})`);
        }
      }
    }

    const redacted = sanitizeTextSecrets(original, extraSecrets, { preserveBase64Scripts: ext === '.html' });
    const textToVerify = ext === '.html' ? redacted.replace(BASE64_TRAJECTORY_SCRIPT_RE, '') : redacted;
    const remaining = findSecretLeaks(textToVerify, extraSecrets);
    if (remaining.length > 0) {
      leakErrors.push(`${destinationPath} (unredacted: ${remaining.join(', ')})`);
    }

    if (redacted !== original) {
      const stagedPath = path.join(stagingDir, destinationPath.replace(/^[/\\]+/, ''));
      fs.mkdirSync(path.dirname(stagedPath), { recursive: true });
      fs.writeFileSync(stagedPath, redacted, 'utf8');
      entries.push({ localPath: stagedPath, destinationPath, redacted: true });
    } else {
      entries.push({ localPath: fullPath, destinationPath, redacted: false });
    }
    return;
  }

  const leaks = findSecretLeaks(fs.readFileSync(fullPath), extraSecrets, { scanPatterns: isBinaryTrajectory });
  if (leaks.length > 0) {
    leakErrors.push(`${destinationPath} (${leaks.join(', ')})`);
    return;
  }
  entries.push({ localPath: fullPath, destinationPath, redacted: false });
}

/**
 * Suite uploads are overwrite-idempotent per suite prefix. `@google-cloud/storage`
 * defaults to `RetryConditional`, which forces `maxRetries = 0` on `bucket.upload()`
 * without `ifGenerationMatch` and mutates `autoRetry = false` on the shared `Storage`
 * instance. `RetryAlways` restores both whole-file `bucket.upload()` retries and
 * chunk-level resumable retries with backoff.
 */
export function createStorageOptions(): StorageOptions {
  return {
    projectId: PROJECT_ID,
    retryOptions: {
      autoRetry: true,
      maxRetries: UPLOAD_MAX_RETRIES,
      idempotencyStrategy: IdempotencyStrategy.RetryAlways,
    },
  };
}

export async function uploadDirectory(
  bucket: { upload: (localPath: string, opts: { destination: string; resumable?: boolean; chunkSize?: number }) => Promise<unknown> },
  dirPath: string,
  gcsPrefix: string,
  summaryOnly = false,
  options: { extraSecrets?: readonly string[] } = {},
): Promise<{ uploaded: number; redacted: number }> {
  const extraSecrets = options.extraSecrets ?? getHostSecrets();
  const stagingDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gd-upload-stage-'));
  const entries: UploadPlanEntry[] = [];
  const leakErrors: string[] = [];

  function collectFiles(currentDir: string, currentPrefix: string) {
    const files = fs.readdirSync(currentDir, { withFileTypes: true });

    for (const file of files) {
      const fullPath = path.join(currentDir, file.name);
      const destinationPath = path.join(currentPrefix, file.name);

      if (file.name === 'node_modules' || file.name === '.jetskicli') continue;

      if (file.isDirectory()) {
        if (!summaryOnly) {
          collectFiles(fullPath, destinationPath);
        }
      } else {
        if (file.name === '.DS_Store' || file.name === 'pnpm-workspace.yaml') continue;
        if (summaryOnly && file.name !== 'evals.json' && file.name !== 'evals.md') continue;
        stageOrVerifyFile(fullPath, destinationPath, file.name, stagingDir, extraSecrets, entries, leakErrors);
      }
    }
  }

  try {
    collectFiles(dirPath, gcsPrefix);

    if (leakErrors.length > 0) {
      throw new Error(`Upload blocked: detected credentials in ${leakErrors.length} file(s):\n  - ${leakErrors.join('\n  - ')}`);
    }

    const redactedCount = entries.filter(e => e.redacted).length;
    console.log(
      `Discovered ${entries.length} files to upload${redactedCount > 0 ? ` (${redactedCount} redacted)` : ''}. Uploading concurrently...`,
    );

    const uploadEntry = async (entry: UploadPlanEntry) => {
      console.log(`Uploading ${entry.destinationPath} to gs://${BUCKET_NAME}/${entry.destinationPath}...`);
      const size = fs.statSync(entry.localPath).size;
      const uploadOpts = size < RESUMABLE_THRESHOLD_BYTES
        ? { destination: entry.destinationPath, resumable: false }
        : { destination: entry.destinationPath, chunkSize: RESUMABLE_CHUNK_SIZE_BYTES };
      await bucket.upload(entry.localPath, uploadOpts);
    };

    // Upload evals.json last so failed runs don't leave partial suites visible as complete.
    const evalsDestination = path.join(gcsPrefix, 'evals.json');
    const deferredEntries = entries.filter(entry => entry.destinationPath === evalsDestination);
    const primaryEntries = entries.filter(entry => entry.destinationPath !== evalsDestination);

    await mapWithConcurrency(primaryEntries, UPLOAD_CONCURRENCY, uploadEntry);
    for (const entry of deferredEntries) {
      await uploadEntry(entry);
    }

    return { uploaded: entries.length, redacted: redactedCount };
  } finally {
    fs.rmSync(stagingDir, { recursive: true, force: true });
  }
}

export async function reconcileAndUploadManifest(
  bucket: any,
  uploadedSuiteName: string | null,
  evalsData: any,
  options: { reextractAll?: boolean } = {},
) {
  console.log(cCyan('🔄 Reconciling GCS suites manifest...'));
  
  let remoteManifest: any[] = [];
  const manifestFile = bucket.file('suites.gen.json');
  try {
    const [exists] = await manifestFile.exists();
    if (exists) {
      const [content] = await manifestFile.download();
      remoteManifest = JSON.parse(content.toString('utf8'));
    }
  } catch (e: any) {
    console.warn(`Could not fetch existing suites.gen.json from GCS: ${e.message}`);
  }

  // Fast prefix listing with pagination to detect all suites in GCS
  const gcsPrefixes: string[] = [];
  let pageToken: string | undefined = undefined;
  do {
    const res: [any, any, any] = await bucket.getFiles({ delimiter: '/', autoPaginate: false, pageToken });
    const nextQuery = res[1];
    const apiResponse = res[2];
    if (apiResponse && apiResponse.prefixes) {
      gcsPrefixes.push(...apiResponse.prefixes);
    }
    pageToken = nextQuery?.pageToken;
  } while (pageToken);

  const activeSuiteIds = new Set<string>(
    gcsPrefixes
      .map((p: string) => p.replace(/\/$/, ''))
      .filter((id: string) => id.length > 0 && !NON_SUITE_GCS_PREFIXES.has(id)),
  );
  if (uploadedSuiteName) {
    activeSuiteIds.add(uploadedSuiteName);
  }

  const manifestMap = new Map<string, any>();
  for (const entry of remoteManifest) {
    const id = typeof entry === 'string' ? entry : entry.testId;
    if (id && activeSuiteIds.has(id)) {
      manifestMap.set(id, typeof entry === 'string' ? { testId: id } : entry);
    }
  }

  // Update the uploaded suite's summary
  if (uploadedSuiteName && evalsData) {
    const uploadedSummary = extractSuiteSummary(uploadedSuiteName, evalsData);
    if (uploadedSummary) {
      manifestMap.set(uploadedSuiteName, uploadedSummary);
    }
  }

  // Backfill missing summaries (or re-extract all when --reextract-manifest is passed)
  const missingSuiteIds = Array.from(activeSuiteIds).filter(id => {
    if (options.reextractAll && id !== uploadedSuiteName) return true;
    const existing = manifestMap.get(id);
    return !existing || !existing.guidedStats || !existing.a11yStats || !existing.showcase;
  });

  if (missingSuiteIds.length > 0) {
    const concurrency = 10;
    for (let i = 0; i < missingSuiteIds.length; i += concurrency) {
      const chunk = missingSuiteIds.slice(i, i + concurrency);
      await Promise.all(chunk.map(async (suiteId) => {
        try {
          console.log(`${options.reextractAll ? 'Re-extracting' : 'Extracting'} summary for GCS suite: ${suiteId}...`);
          const evalsFile = bucket.file(`${suiteId}/evals.json`);
          const [fileContent] = await evalsFile.download();
          const parsed = JSON.parse(fileContent.toString('utf8'));
          const summary = extractSuiteSummary(suiteId, parsed);
          if (summary) {
            manifestMap.set(suiteId, summary);
          }
        } catch (e: any) {
          console.warn(`Could not fetch evals.json for ${suiteId}: ${e.message}`);
        }
      }));
    }
  }

  const updatedList = Array.from(manifestMap.values()).sort((a, b) => (a.testId || '').localeCompare(b.testId || ''));

  await manifestFile.save(JSON.stringify(updatedList, null, 2), {
    contentType: 'application/json',
    resumable: false,
  });

  console.log(cBold(cGreen(`✅ Reconciled and updated gs://${BUCKET_NAME}/suites.gen.json (${updatedList.length} suites)`)));
}

async function main() {
  const args = process.argv.slice(2);
  const summaryOnly = args.includes('--summary-only');
  const reextractManifest = args.includes('--reextract-manifest');

  // Remove flags to get positional arguments
  const positionalArgs = args.filter(a => !a.startsWith('--'));

  if (reextractManifest && positionalArgs.length === 0) {
    const storage = new Storage(createStorageOptions());
    const bucket = storage.bucket(BUCKET_NAME);
    await reconcileAndUploadManifest(bucket, null, null, { reextractAll: true });
    return;
  }

  let suiteName = positionalArgs[0];
  const customResultsDir = positionalArgs[1];

  if (!suiteName) {
    console.error('❌ Please provide a suite name (e.g. pnpm upload <suite-name>) or --reextract-manifest.');
    process.exit(1);
  }

  // Strip trailing slashes and normalize to just the suite ID
  suiteName = path.basename(suiteName);

  let resultsDir = path.join(baseResultsDir, suiteName);
  
  // Support custom results directory!
  if (customResultsDir) {
    resultsDir = path.join(path.resolve(customResultsDir), suiteName);
  }
  
  const evalsJsonPath = path.join(resultsDir, 'evals.json');

  if (!fs.existsSync(resultsDir)) {
    console.error(cRed(`❌ Results directory not found: ${resultsDir}`));
    process.exit(1);
  }

  if (!fs.existsSync(evalsJsonPath)) {
    console.error(cRed(`❌ evals.json not found in ${resultsDir}. Cannot upload incomplete or un-evaluated suite.`));
    process.exit(1);
  }

  let evalsData: any = null;
  try {
    const evalsContent = fs.readFileSync(evalsJsonPath, 'utf8');
    evalsData = JSON.parse(evalsContent);
    const results = evalsData.results || {};
    if (Object.values(results).every(runs => !Array.isArray(runs) || runs.length === 0)) {
      console.error(cRed(`❌ Error: No evaluation data found in evals.json (0 tasks were run). Upload blocked.`));
      process.exit(1);
    }

    // Guard: Prevent uploading runs with 100% early generation failures (catastrophic crash)
    const testNames = Object.keys(results);
    let totalRunsCount = 0;
    let earlyFailuresCount = 0;
    for (const testName of testNames) {
      const runs = results[testName] || [];
      for (const run of runs) {
        totalRunsCount++;
        const scenarioChecks = run.results || [];
        if (scenarioChecks.some((check: any) => check.isEarlyFailure)) {
          earlyFailuresCount++;
        }
      }
    }
    if (totalRunsCount > 0 && earlyFailuresCount === totalRunsCount) {
      console.error(cRed(`❌ Error: Catastrophic generation failures (100% early failure rate). Upload blocked to prevent trend contamination.`));
      process.exit(1);
    }
  } catch (e: any) {
    console.error(cRed(`❌ Failed to parse evals.json: ${e.message}`));
    process.exit(1);
  }

  console.log(cBold(cCyan(`Starting upload for suite: ${suiteName}${summaryOnly ? ' (Summary Only)' : ''}`)));

  const storage = new Storage(createStorageOptions());
  const bucket = storage.bucket(BUCKET_NAME);

  try {
    await uploadDirectory(bucket, resultsDir, suiteName, summaryOnly);
    console.log(cBold(cGreen(`\n✅ Successfully uploaded suite '${suiteName}' to gs://${BUCKET_NAME}/${suiteName}`)));
    await reconcileAndUploadManifest(bucket, suiteName, evalsData, { reextractAll: reextractManifest });
  } catch (error: any) {
    console.error(cRed(`❌ Upload failed: ${error.message}`));
    process.exit(1);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(console.error);
}
