import fs from 'node:fs';
import path from 'node:path';
import { Storage } from '@google-cloud/storage';
import {
  LEGACY_SCAN_DATA_REL_PATH,
  originRemoteUrl,
  publishLegacyScanData,
  remoteHead,
  type PublishOptions,
} from './publish.ts';

export const LEGACY_SCAN_GCS_PROJECT_ID = 'chrome-kiwi-air-force-dev';
export const LEGACY_SCAN_GCS_BUCKET = 'guidance-evals';
export const LEGACY_SCAN_SIGNED_IN_OBJECT = 'legacy-scan/signed-in.json';

export const FORBIDDEN_CODE_KEYS: ReadonlySet<string> = new Set([
  'snippet',
  'codeSnippet',
  'lineContent',
  'contextSlice',
  'surroundingSlice',
  'SurroundingSlice',
  'sourceCode',
  'code',
  'before',
  'after',
  'target',
  'matchMessage',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function findForbiddenCodeKeys(value: unknown, prefix = '$'): string[] {
  const hits: string[] = [];
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      hits.push(...findForbiddenCodeKeys(value[i], `${prefix}[${i}]`));
    }
    return hits;
  }
  if (isRecord(value)) {
    for (const [key, val] of Object.entries(value)) {
      if (FORBIDDEN_CODE_KEYS.has(key)) {
        hits.push(`${prefix}.${key}`);
      }
      hits.push(...findForbiddenCodeKeys(val, `${prefix}.${key}`));
    }
  }
  return hits;
}

export interface ValidatedExportFile {
  readonly filePath: string;
  readonly rawText: string;
  readonly bytes: number;
  readonly tier: 'public' | 'signed-in';
  readonly ruleCount: number;
}

/**
 * Reads and validates a `legacy-scan` export JSON file for the expected tier.
 * Fails fast on missing files, malformed JSON, wrong tier, or code-snippet keys.
 */
export function validateLegacyScanExportFile(
  filePath: string,
  expectedTier: 'public' | 'signed-in',
): ValidatedExportFile {
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`legacy-scan ${expectedTier} export not found: ${resolved}`);
  }
  const rawText = fs.readFileSync(resolved, 'utf8');
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    throw new Error(
      `legacy-scan ${expectedTier} export is not valid JSON (${resolved}): ${err instanceof Error ? err.message : String(err)}`,
      { cause: err },
    );
  }
  if (
    !isRecord(parsed) ||
    parsed.schemaVersion !== 1 ||
    parsed.tier !== expectedTier ||
    !Array.isArray(parsed.rules)
  ) {
    throw new Error(
      `${resolved} is not a valid schemaVersion=1 tier="${expectedTier}" legacy-scan export`,
    );
  }
  const codeHits = findForbiddenCodeKeys(parsed);
  if (codeHits.length > 0) {
    throw new Error(
      `${resolved} contains forbidden code-snippet key(s): ${codeHits.slice(0, 8).join(', ')}`,
    );
  }
  return {
    filePath: resolved,
    rawText,
    bytes: Buffer.byteLength(rawText, 'utf8'),
    tier: expectedTier,
    ruleCount: parsed.rules.length,
  };
}

export interface SignedInGcsUploadRequest {
  readonly bucketName: string;
  readonly projectId: string;
  readonly objectPath: string;
  readonly contents: string;
  readonly contentType: string;
}

export type SignedInGcsUploader = (req: SignedInGcsUploadRequest) => Promise<void>;

/** Default GCS uploader writing directly to `gs://<bucket>/<objectPath>`. */
export const defaultGcsSignedInUploader: SignedInGcsUploader = async (req) => {
  const storage = new Storage({ projectId: req.projectId });
  const file = storage.bucket(req.bucketName).file(req.objectPath);
  await file.save(req.contents, {
    contentType: req.contentType,
    metadata: { cacheControl: 'no-cache' },
    resumable: false,
  });
};

export interface UploadSignedInOptions {
  readonly bucketName?: string;
  readonly projectId?: string;
  readonly objectPath?: string;
  readonly dryRun?: boolean;
  readonly uploader?: SignedInGcsUploader;
}

export interface UploadSignedInResult {
  readonly uploaded: boolean;
  readonly dryRun: boolean;
  readonly bucketName: string;
  readonly objectPath: string;
  readonly ruleCount: number;
  readonly bytes: number;
}

/**
 * Validates and uploads `legacy-scan-signed-in.json` to
 * `gs://guidance-evals/legacy-scan/signed-in.json` (or reports in `--dry-run` mode).
 */
export async function uploadLegacyScanSignedIn(
  signedInJsonPath: string,
  options: UploadSignedInOptions = {},
): Promise<UploadSignedInResult> {
  const validated = validateLegacyScanExportFile(signedInJsonPath, 'signed-in');
  const bucketName = options.bucketName ?? LEGACY_SCAN_GCS_BUCKET;
  const projectId = options.projectId ?? LEGACY_SCAN_GCS_PROJECT_ID;
  const objectPath = options.objectPath ?? LEGACY_SCAN_SIGNED_IN_OBJECT;
  const dryRun = Boolean(options.dryRun);

  if (!dryRun) {
    const uploader = options.uploader ?? defaultGcsSignedInUploader;
    await uploader({
      bucketName,
      projectId,
      objectPath,
      contents: validated.rawText,
      contentType: 'application/json',
    });
  }

  return {
    uploaded: !dryRun,
    dryRun,
    bucketName,
    objectPath,
    ruleCount: validated.ruleCount,
    bytes: validated.bytes,
  };
}

export interface ResolvePublishPathsInput {
  readonly publicPath?: string;
  readonly signedInPath?: string;
  readonly exportsDir?: string;
}

export interface ResolvedPublishPaths {
  readonly publicPath: string | null;
  readonly signedInPath: string | null;
}

/**
 * Resolves explicit export paths (or defaults inside `--exports-dir <dir>`, a directory
 * containing `legacy-scan-public.json` and `legacy-scan-signed-in.json`).
 * Refuses to guess any workstation path when no flags are provided.
 */
export function resolveLegacyScanPublishPaths(
  input: ResolvePublishPathsInput,
): ResolvedPublishPaths {
  const baseDir = input.exportsDir ? path.resolve(input.exportsDir) : null;
  const publicPath = input.publicPath
    ? path.resolve(input.publicPath)
    : baseDir
      ? path.join(baseDir, 'legacy-scan-public.json')
      : null;
  const signedInPath = input.signedInPath
    ? path.resolve(input.signedInPath)
    : baseDir
      ? path.join(baseDir, 'legacy-scan-signed-in.json')
      : null;

  if (!publicPath && !signedInPath) {
    throw new Error(
      'Specify --public <path>, --signed-in <path>, or --exports-dir <dir>.',
    );
  }
  return { publicPath, signedInPath };
}

export interface PublishLegacyScanOptions {
  readonly publicPath?: string | null;
  readonly signedInPath?: string | null;
  readonly dryRun?: boolean;
  readonly repoUrl?: string;
  readonly message?: string;
  readonly user?: PublishOptions['user'];
  readonly bucketName?: string;
  readonly projectId?: string;
  readonly objectPath?: string;
  readonly uploader?: SignedInGcsUploader;
}

export interface PublishLegacyScanResult {
  readonly dryRun: boolean;
  readonly publicResult: {
    readonly published: boolean;
    readonly targetPath: string;
    readonly ruleCount: number;
    readonly bytes: number;
  } | null;
  readonly signedInResult: UploadSignedInResult | null;
}

/**
 * Publishes the public legacy-scan export to `gh-pages:legacy-scan/data.json` (using
 * lease-protected `publishLegacyScanData`) and/or uploads the signed-in export to
 * `gs://guidance-evals/legacy-scan/signed-in.json`.
 */
export async function publishLegacyScan(
  options: PublishLegacyScanOptions,
): Promise<PublishLegacyScanResult> {
  const dryRun = Boolean(options.dryRun);
  const publicValidated = options.publicPath
    ? validateLegacyScanExportFile(options.publicPath, 'public')
    : null;
  const signedInValidated = options.signedInPath
    ? validateLegacyScanExportFile(options.signedInPath, 'signed-in')
    : null;

  if (!publicValidated && !signedInValidated) {
    throw new Error('Nothing to publish: provide publicPath and/or signedInPath.');
  }

  let publicResult: PublishLegacyScanResult['publicResult'] = null;
  if (publicValidated) {
    let published = false;
    if (!dryRun) {
      const repoUrl = options.repoUrl ?? originRemoteUrl();
      const expectedHead = remoteHead(repoUrl);
      published = await publishLegacyScanData(publicValidated.filePath, {
        repoUrl,
        expectedHead,
        message: options.message ?? 'legacy-scan: publish public data',
        ...(options.user ? { user: options.user } : {}),
      });
    }
    publicResult = {
      published,
      targetPath: LEGACY_SCAN_DATA_REL_PATH,
      ruleCount: publicValidated.ruleCount,
      bytes: publicValidated.bytes,
    };
  }

  let signedInResult: UploadSignedInResult | null = null;
  if (signedInValidated) {
    signedInResult = await uploadLegacyScanSignedIn(signedInValidated.filePath, {
      dryRun,
      ...(options.bucketName ? { bucketName: options.bucketName } : {}),
      ...(options.projectId ? { projectId: options.projectId } : {}),
      ...(options.objectPath ? { objectPath: options.objectPath } : {}),
      ...(options.uploader ? { uploader: options.uploader } : {}),
    });
  }

  return { dryRun, publicResult, signedInResult };
}
