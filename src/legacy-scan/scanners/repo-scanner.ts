import { execFile } from 'node:child_process';
import type { Dirent } from 'node:fs';
import { open, readdir } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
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
  buildSortedExtensionCounts,
  classifyFile,
  createScanSession,
  recordUnsupportedFile,
  scanLoadedFile,
  type ScanOptions,
  type ScanSession,
} from './index.ts';

export const DEFAULT_MAX_FILES = 5000;
const FILE_READ_CONCURRENCY = 64;

export interface RepoScanStats {
  skippedDocsAndTestsCount?: number;
  skippedUnsupportedFiles?: Readonly<Record<string, number>>;
  scannedFileCount?: number;
  eligibleFileCount?: number;
  truncatedByMaxFiles?: boolean;
  parseErrorCount?: number;
}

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

interface ReadCandidateResult {
  readonly kind: 'source' | 'vendored';
  readonly content: string;
}

async function tryReadFileContent(
  fullPath: string,
  relPath: string,
  session: ScanSession,
): Promise<ReadCandidateResult | undefined> {
  try {
    const handle = await open(fullPath, 'r');
    try {
      const fileStat = await handle.stat();
      if (!fileStat.isFile() || fileStat.size > MAX_SOURCE_FILE_BYTES) {
        return undefined;
      }
      const content = await handle.readFile('utf8');
      const disposition = classifyFile(relPath, content, session);
      if (disposition === 'source' || disposition === 'vendored') {
        return { kind: disposition, content };
      }
      return undefined;
    } finally {
      await handle.close();
    }
  } catch {
    // Missing/deleted file (ENOENT), unreadable, or binary file
    return undefined;
  }
}

async function collectDirectoryPaths(
  resolvedRoot: string,
  filterOpts: FileFilterOptions | undefined,
  currentDir = resolvedRoot,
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
    const fullPath = join(currentDir, entry.name);
    const relPath = relative(resolvedRoot, fullPath).replace(/\\/g, '/');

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
      await collectDirectoryPaths(resolvedRoot, filterOpts, fullPath, outPaths);
      continue;
    }

    if (entry.isFile()) {
      outPaths.push(relPath);
    }
  }

  return outPaths;
}

async function tryEnumerateGitFiles(resolvedRepoDir: string): Promise<string[] | null> {
  let stdout: string;
  try {
    const res = await execFileAsync(
      'git',
      ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
      {
        cwd: resolvedRepoDir,
        maxBuffer: 50 * 1024 * 1024,
        timeout: 10_000,
      },
    );
    stdout = res.stdout;
  } catch {
    return null;
  }

  const rawPaths = stdout.split('\0').filter(Boolean);
  return rawPaths.length > 0 ? rawPaths : null;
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

  if (session.activeEngines.size === 0) {
    if (options?.stats) {
      options.stats.skippedDocsAndTestsCount = 0;
      options.stats.skippedUnsupportedFiles = undefined;
      options.stats.scannedFileCount = 0;
      options.stats.eligibleFileCount = 0;
      options.stats.truncatedByMaxFiles = false;
      options.stats.parseErrorCount = 0;
    }
    return [];
  }

  const resolvedRepoDir = resolve(repoDirPath);
  const rawPaths =
    (await tryEnumerateGitFiles(resolvedRepoDir)) ??
    (await collectDirectoryPaths(resolvedRepoDir, session.filterOpts));

  const pkgCandidates: string[] = [];
  const otherCandidates: string[] = [];
  let skippedDocsAndTestsCount = 0;
  const unsupportedCounts = new Map<string, number>();

  for (const rawPath of rawPaths) {
    if (!rawPath) continue;
    const relPath = rawPath.replace(/\\/g, '/');
    const disposition = classifyFile(relPath, undefined, session);
    if (disposition === 'skipped-docs-tests') {
      skippedDocsAndTestsCount++;
      multiRoot?.skippedDocsAndTests.add(join(resolvedRepoDir, relPath));
    } else if (disposition === 'skipped-unsupported') {
      recordUnsupportedFile(unsupportedCounts, relPath);
      const ext = getUnsupportedFormatExtension(relPath);
      if (ext) {
        multiRoot?.skippedUnsupported?.set(join(resolvedRepoDir, relPath), ext);
      }
    } else if (disposition !== 'skip') {
      if (isPackageJsonPath(relPath)) {
        pkgCandidates.push(relPath);
      } else {
        otherCandidates.push(relPath);
      }
    }
  }

  const candidates = [...pkgCandidates, ...otherCandidates];
  const findings: ScanFinding[] = [];
  const budget = maxFiles - (multiRoot?.scanned.size ?? 0);
  const isAlreadyScanned = (relPath: string): boolean =>
    multiRoot?.scanned.has(join(resolvedRepoDir, relPath)) ?? false;
  let scannedFileCount = 0;
  let remainingCandidateCount = 0;
  let parseErrorCount = 0;
  let idx = 0;

  while (idx < candidates.length) {
    const batch: string[] = [];
    let newInBatch = 0;
    while (idx < candidates.length && batch.length < FILE_READ_CONCURRENCY) {
      const relPath = candidates[idx];
      if (relPath !== undefined && !isAlreadyScanned(relPath)) {
        if (scannedFileCount >= budget) {
          remainingCandidateCount++;
          multiRoot?.eligible.add(join(resolvedRepoDir, relPath));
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
      batch.map((relPath) =>
        tryReadFileContent(join(resolvedRepoDir, relPath), relPath, session),
      ),
    );
    for (let i = 0; i < batch.length; i++) {
      const relPath = batch[i];
      const read = reads[i];
      if (relPath !== undefined && read !== undefined) {
        const result = scanLoadedFile(session, relPath, read.content, read.kind);
        findings.push(...result.findings);
        if (result.hadParseError) {
          multiRoot?.parseErrors?.add(join(resolvedRepoDir, relPath));
        }
        if (!isAlreadyScanned(relPath)) {
          scannedFileCount++;
          multiRoot?.scanned.add(join(resolvedRepoDir, relPath));
          multiRoot?.eligible.add(join(resolvedRepoDir, relPath));
          if (result.hadParseError) {
            parseErrorCount++;
          }
        }
      }
    }
  }

  if (options?.stats) {
    options.stats.skippedDocsAndTestsCount = skippedDocsAndTestsCount;
    options.stats.skippedUnsupportedFiles = buildSortedExtensionCounts(unsupportedCounts);
    options.stats.scannedFileCount = scannedFileCount;
    options.stats.eligibleFileCount = scannedFileCount + remainingCandidateCount;
    options.stats.truncatedByMaxFiles = remainingCandidateCount > 0;
    options.stats.parseErrorCount = parseErrorCount;
  }

  return findings;
}
