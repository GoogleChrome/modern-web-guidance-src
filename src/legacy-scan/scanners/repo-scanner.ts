import { execFile } from 'node:child_process';
import { constants as fsConstants, type Dirent } from 'node:fs';
import { lstat, open, readdir, realpath } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { promisify } from 'node:util';
import type { ScanFinding, ScanRule } from '../schema.ts';
import {
  BUILD_OR_INSTALL_DIR_SEGMENTS,
  CORPUS_NON_APP_DIR_SEGMENTS,
  MAX_SOURCE_FILE_BYTES,
  type FileFilterOptions,
} from './file-filter.ts';
import { getUnsupportedFormatExtension, isPackageJsonPath } from './format-registry.ts';
import {
  classifyAndTallyFile,
  createScanSession,
  createStatsAccumulator,
  scanLoadedFile,
  type RepoScanStats,
  type ScanOptions,
  type ScanSession,
} from './scan-session.ts';

export const DEFAULT_MAX_FILES = 5000;
const FILE_READ_CONCURRENCY = 64;

/**
 * Files seen so far across the roots of one multi-root scan, as absolute paths.
 * `eligible` includes `scanned`; a file skipped under one root can be eligible under another.
 */
export interface MultiRootScanState {
  readonly scanned: Set<string>;
  readonly eligible: Set<string>;
  readonly skippedDocsAndTests: Set<string>;
  readonly parseErrors?: Set<string>;
  readonly skippedUnsupported?: Map<string, string>;
}

export interface RepoScanOptions extends ScanOptions {
  readonly maxFiles?: number;
  /**
   * Makes `maxFiles` one budget across every root scanned with the same state. A file an
   * earlier root already scanned is scanned again, since roots can classify it differently,
   * but is not charged to the budget or counted in `stats.scannedFileCount`.
   */
  readonly multiRoot?: MultiRootScanState;
}

export type { RepoScanStats } from './scan-session.ts';

/**
 * Resolves a programmatic `maxFiles` option (`undefined` -> `DEFAULT_MAX_FILES`,
 * `0` or `Infinity` -> unlimited / `Infinity`), throwing on invalid finite values.
 */
export function resolveMaxFiles(maxFiles?: number): number {
  if (maxFiles === undefined) {
    return DEFAULT_MAX_FILES;
  }
  if (maxFiles === 0 || maxFiles === Number.POSITIVE_INFINITY) {
    return Number.POSITIVE_INFINITY;
  }
  if (!Number.isSafeInteger(maxFiles) || maxFiles < 0) {
    throw new RangeError(
      `Invalid maxFiles value (${String(maxFiles)}): expected a non-negative safe integer (0 or Infinity for unlimited).`,
    );
  }
  return maxFiles;
}

const execFileAsync = promisify(execFile);

/**
 * Returns `true` when `candidatePath` resolves at or inside `rootPath`.
 */
export function isPathWithinRoot(candidatePath: string, rootPath: string): boolean {
  const resolvedCandidate = resolve(candidatePath);
  const resolvedRoot = resolve(rootPath);
  const prefix = resolvedRoot.endsWith(sep) ? resolvedRoot : `${resolvedRoot}${sep}`;
  return resolvedCandidate === resolvedRoot || resolvedCandidate.startsWith(prefix);
}

function setEmptyScanStats(stats: RepoScanStats | undefined): void {
  if (!stats) return;
  stats.skippedDocsAndTestsCount = 0;
  stats.skippedUnsupportedFiles = undefined;
  stats.scannedFileCount = 0;
  stats.eligibleFileCount = 0;
  stats.truncatedByMaxFiles = false;
  stats.parseErrorCount = 0;
}

interface ReadCandidateResult {
  readonly kind: 'source' | 'vendored';
  readonly content: string;
}

function isParentWithinRoot(
  parentDir: string,
  realRepoRoot: string,
  parentCache: Map<string, Promise<boolean>>,
): Promise<boolean> {
  if (parentDir === realRepoRoot) {
    return Promise.resolve(true);
  }
  const cached = parentCache.get(parentDir);
  if (cached) {
    return cached;
  }
  const pending = realpath(parentDir)
    .then((realParent) => isPathWithinRoot(realParent, realRepoRoot))
    .catch(() => false);
  parentCache.set(parentDir, pending);
  return pending;
}

async function tryReadFileContent(
  realRepoRoot: string,
  relPath: string,
  session: ScanSession,
  parentCache: Map<string, Promise<boolean>>,
): Promise<ReadCandidateResult | undefined> {
  const fullPath = resolve(realRepoRoot, relPath);
  if (!isPathWithinRoot(fullPath, realRepoRoot)) {
    return undefined;
  }
  try {
    if (!(await isParentWithinRoot(dirname(fullPath), realRepoRoot, parentCache))) {
      return undefined;
    }
    const entryStat = await lstat(fullPath);
    if (!entryStat.isFile() || entryStat.size > MAX_SOURCE_FILE_BYTES) {
      return undefined;
    }
    const handle = await open(fullPath, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0));
    try {
      const fileStat = await handle.stat();
      if (!fileStat.isFile() || fileStat.size > MAX_SOURCE_FILE_BYTES) {
        return undefined;
      }
      const content = await handle.readFile('utf8');
      const disposition = classifyAndTallyFile(relPath, content, session);
      if (disposition === 'source' || disposition === 'vendored') {
        return { kind: disposition, content };
      }
      return undefined;
    } finally {
      await handle.close();
    }
  } catch {
    // Missing/deleted file (ENOENT), symlink (ELOOP), unreadable, or binary file
    return undefined;
  }
}

async function collectDirectoryPaths(
  realRoot: string,
  filterOpts: FileFilterOptions | undefined,
  currentDir = realRoot,
  outPaths: string[] = [],
): Promise<string[]> {
  let entries: Dirent[];
  try {
    entries = await readdir(currentDir, { withFileTypes: true });
  } catch {
    return outPaths;
  }

  entries.sort((entryA, entryB) => entryA.name.localeCompare(entryB.name));

  for (const entry of entries) {
    if (entry.isSymbolicLink()) {
      continue;
    }

    const fullPath = join(currentDir, entry.name);
    const relPath = relative(realRoot, fullPath).replace(/\\/g, '/');

    if (entry.isDirectory()) {
      const dirLower = entry.name.toLowerCase();
      if (
        (dirLower !== '.' && dirLower !== '..' && dirLower.startsWith('.')) ||
        BUILD_OR_INSTALL_DIR_SEGMENTS.has(dirLower) ||
        filterOpts?.customIgnoredDirs?.has(dirLower) ||
        (filterOpts?.excludeCorpusNonAppDirs &&
          CORPUS_NON_APP_DIR_SEGMENTS.has(dirLower))
      ) {
        continue;
      }
      await collectDirectoryPaths(realRoot, filterOpts, fullPath, outPaths);
      continue;
    }

    if (entry.isFile()) {
      outPaths.push(relPath);
    }
  }

  return outPaths;
}

async function tryEnumerateGitFiles(realRepoRoot: string): Promise<string[] | null> {
  let stdout: string;
  try {
    const res = await execFileAsync(
      'git',
      ['ls-files', '-z', '-t', '-s', '--cached', '--others', '--exclude-standard'],
      {
        cwd: realRepoRoot,
        maxBuffer: 50 * 1024 * 1024,
        timeout: 10_000,
      },
    );
    stdout = res.stdout;
  } catch {
    return null;
  }

  if (!stdout) {
    // Walk an explicitly requested ignored sub-app, but respect an empty
    // listing when only the files inside a visible directory are ignored.
    try {
      await execFileAsync('git', ['check-ignore', '--quiet', '--', '.'], {
        cwd: realRepoRoot,
        timeout: 10_000,
      });
      return null;
    } catch (error) {
      // git check-ignore exits 1 for a visible path. Keep the fallback on Git errors.
      return error instanceof Error && 'code' in error && error.code === 1 ? [] : null;
    }
  }

  const paths = new Set<string>();
  for (const record of stdout.split('\0')) {
    if (!record) continue;
    if (record.startsWith('? ')) {
      const filePath = record.slice(2);
      if (filePath) paths.add(filePath);
      continue;
    }
    const tabIdx = record.indexOf('\t');
    if (tabIdx === -1) continue;
    const mode = record.slice(2, 8);
    if (mode === '100644' || mode === '100755') {
      const filePath = record.slice(tabIdx + 1);
      if (filePath) paths.add(filePath);
    }
  }
  return Array.from(paths);
}

/**
 * Traverses a repository directory on disk and scans all eligible files against ScanRules.
 */
export async function scanRepoFiles(
  repoDirPath: string,
  rules: readonly ScanRule[],
  options?: RepoScanOptions,
): Promise<ScanFinding[]> {
  const maxFiles = resolveMaxFiles(options?.maxFiles);
  const multiRoot = options?.multiRoot;
  const session = createScanSession(rules, options);
  const acc = createStatsAccumulator();

  if (session.activeEngines.size === 0) {
    setEmptyScanStats(options?.stats);
    return [];
  }

  const resolvedRepoDir = resolve(repoDirPath);
  let realRepoRoot: string;
  try {
    realRepoRoot = await realpath(resolvedRepoDir);
  } catch {
    setEmptyScanStats(options?.stats);
    return [];
  }

  const rawPaths =
    (await tryEnumerateGitFiles(realRepoRoot)) ??
    (await collectDirectoryPaths(realRepoRoot, session.filterOpts));

  const pkgCandidates: string[] = [];
  const otherCandidates: string[] = [];

  for (const rawPath of rawPaths) {
    if (!rawPath) continue;
    const relPath = rawPath.replace(/\\/g, '/');
    const disposition = classifyAndTallyFile(relPath, undefined, session, acc);
    if (disposition === 'skipped-docs-tests') {
      multiRoot?.skippedDocsAndTests.add(join(realRepoRoot, relPath));
    } else if (disposition === 'skipped-unsupported') {
      const ext = getUnsupportedFormatExtension(relPath);
      if (ext) {
        multiRoot?.skippedUnsupported?.set(join(realRepoRoot, relPath), ext);
      }
    } else if (disposition === 'source' || disposition === 'vendored') {
      if (isPackageJsonPath(relPath)) {
        pkgCandidates.push(relPath);
      } else {
        otherCandidates.push(relPath);
      }
    }
  }

  const candidates = [...pkgCandidates, ...otherCandidates];
  const parentCache = new Map<string, Promise<boolean>>();
  const findings: ScanFinding[] = [];
  const budget = maxFiles - (multiRoot?.scanned.size ?? 0);
  const isAlreadyScanned = (relPath: string): boolean =>
    multiRoot?.scanned.has(join(realRepoRoot, relPath)) ?? false;
  let scannedFileCount = 0;
  let remainingCandidateCount = 0;
  let idx = 0;

  while (idx < candidates.length) {
    const batch: string[] = [];
    let newInBatch = 0;
    while (idx < candidates.length && batch.length < FILE_READ_CONCURRENCY) {
      const relPath = candidates[idx];
      if (relPath !== undefined && !isAlreadyScanned(relPath)) {
        if (scannedFileCount >= budget) {
          remainingCandidateCount++;
          multiRoot?.eligible.add(join(realRepoRoot, relPath));
          idx++;
          continue;
        }
        // A read in this batch can still fail and free its slot, so decide in the next batch.
        if (scannedFileCount + newInBatch >= budget) break;
        newInBatch++;
      }
      idx++;
      if (relPath !== undefined) batch.push(relPath);
    }

    const reads = await Promise.all(
      batch.map((relPath) => tryReadFileContent(realRepoRoot, relPath, session, parentCache)),
    );
    for (let i = 0; i < batch.length; i++) {
      const relPath = batch[i];
      const read = reads[i];
      if (relPath !== undefined && read !== undefined) {
        const hadParseError = scanLoadedFile(session, relPath, read.content, read.kind, findings);
        if (hadParseError) {
          multiRoot?.parseErrors?.add(join(realRepoRoot, relPath));
        }
        if (!isAlreadyScanned(relPath)) {
          scannedFileCount++;
          multiRoot?.scanned.add(join(realRepoRoot, relPath));
          multiRoot?.eligible.add(join(realRepoRoot, relPath));
          acc.recordScannedFile(hadParseError);
        }
      }
    }
  }

  acc.finalize(options?.stats, remainingCandidateCount);
  return findings;
}
