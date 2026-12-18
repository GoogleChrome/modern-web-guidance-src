import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createTwoFilesPatch } from 'diff';
import { gitExec } from './git-utils.ts';

const MAX_BUFFER = 50 * 1024 * 1024; // 50MB buffer to handle large diffs/assets

const EXCLUDED_FILES_RE = /(?:^|\/)(?:node_modules\/|dist\/|(?:package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|guide\.md|expectations\.md|task\.md|pnpm-workspace\.yaml)$)/;

const EXCLUDED_PATCH_DIRS = ['node_modules', 'dist'] as const;

const EXCLUDED_PATCH_FILES = [
  'package-lock.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'bun.lockb',
  'bun.lock',
  'guide.md',
  'expectations.md',
  'task.md',
  'pnpm-workspace.yaml',
] as const;

const EXCLUDED_LS_ARGS = [
  ...EXCLUDED_PATCH_DIRS.map((dir) => `--exclude=${dir}`),
  ...EXCLUDED_PATCH_FILES.map((file) => `--exclude=${file}`),
];

const EXCLUDED_PATCH_PATHSPECS = [
  ...EXCLUDED_PATCH_DIRS.flatMap((dir) => [`:(exclude)${dir}`, `:(glob,exclude)**/${dir}`, `:(glob,exclude)**/${dir}/**`]),
  ...EXCLUDED_PATCH_FILES.flatMap((file) => [`:(exclude)${file}`, `:(glob,exclude)**/${file}`]),
];

/**
 * Extracts target modified file paths directly from unified diff headers (+++ b/<path>).
 * Ignores deleted files (/dev/null), package manager lockfiles, and authoring metadata files.
 */
export function extractTargetFilesFromPatch(patchPath: string): string[] {
  try {
    if (!fs.existsSync(patchPath)) return [];
    const content = fs.readFileSync(patchPath, 'utf8');
    const matches = Array.from(content.matchAll(/^\+\+\+ (?:b\/)?(.+)$/gm));
    return matches
      .map((m) => m[1].trim())
      .filter((filePath) => filePath && filePath !== '/dev/null' && !EXCLUDED_FILES_RE.test(filePath));
  } catch (e) {
    console.warn(`Failed to extract target files from patch ${patchPath}: ${e}`);
    return [];
  }
}

export interface PatchResult {
  success: boolean;
  error?: string;
}

function extractExecErrorMessage(err: unknown): string {
  if (typeof err === 'object' && err !== null) {
    const stderr = 'stderr' in err && err.stderr != null ? String(err.stderr).trim() : '';
    if (stderr) return stderr;
    const isEnobufs = 'code' in err && err.code === 'ENOBUFS';
    const stdout = !isEnobufs && 'stdout' in err && err.stdout != null ? String(err.stdout).trim() : '';
    if (stdout) return stdout;
    if ('message' in err && typeof err.message === 'string' && err.message.trim()) {
      return err.message.trim();
    }
  }
  return err instanceof Error ? err.message : String(err);
}

/**
 * Synchronously applies a unified diff patch file to a target directory.
 * Tries git apply first, falling back to standard patch -p1.
 */
export function applyPatchSync(targetDir: string, patchPath: string): PatchResult {
  const absPatchPath = path.resolve(patchPath);
  const absTargetDir = path.resolve(targetDir);
  if (!fs.existsSync(absPatchPath)) {
    return { success: false, error: `Patch file not found: ${absPatchPath}` };
  }
  if (!fs.existsSync(absTargetDir)) {
    return { success: false, error: `Target directory not found: ${absTargetDir}` };
  }

  try {
    gitExec(['apply', '--whitespace=nowarn', '--unsafe-paths', absPatchPath], {
      cwd: absTargetDir,
      isolated: true,
      stdio: 'pipe',
      maxBuffer: MAX_BUFFER,
      // Don't let git discover an enclosing repo (e.g. results/ inside the checkout). There, it reads
      // `diff --git` paths as relative to that repo's root, skips them all, and still exits 0.
      env: { GIT_CEILING_DIRECTORIES: path.dirname(fs.realpathSync(absTargetDir)) },
    });
    return { success: true };
  } catch (gitErr: unknown) {
    const gitMsg = extractExecErrorMessage(gitErr);
    // patch(1) cannot apply GIT binary diffs and leaves partial text hunks behind on failure.
    if (/^GIT binary patch$/m.test(fs.readFileSync(absPatchPath, 'utf8'))) {
      return { success: false, error: gitMsg ? `git apply: ${gitMsg}` : 'Unknown error applying patch' };
    }
    try {
      execFileSync('patch', ['-p1', '--no-backup-if-mismatch', '-i', absPatchPath], {
        cwd: absTargetDir,
        encoding: 'utf8',
        stdio: 'pipe',
        maxBuffer: MAX_BUFFER,
        env: { ...process.env, LC_ALL: 'C' },
      });
      return { success: true };
    } catch (patchErr: unknown) {
      const patchMsg = extractExecErrorMessage(patchErr);
      const errorMsg = [gitMsg ? `git apply: ${gitMsg}` : '', patchMsg ? `patch: ${patchMsg}` : '']
        .filter(Boolean)
        .join('\n');
      return { success: false, error: errorMsg || 'Unknown error applying patch' };
    }
  }
}

export interface CapturePatchResult extends PatchResult {
  diff: string;
}

/**
 * Captures git modifications (both tracked changes and untracked new files) from a working directory
 * into a relative patch file, excluding package manager lockfiles and build/dependency directories.
 */
export function capturePatchFromGit(
  workDir: string,
  destPatchPath: string,
  relativeSubdir?: string
): CapturePatchResult {
  try {
    const targetPath = relativeSubdir || '.';
    const gitOpts = { cwd: workDir, isolated: true, stdio: 'pipe' as const, maxBuffer: MAX_BUFFER };

    // List non-ignored, non-excluded untracked files first so `git add -N` never fails on
    // excluded paths that also appear in `.gitignore` (e.g. `node_modules/`, `dist/`).
    const untrackedFiles = gitExec(
      ['ls-files', '--others', '--exclude-standard', ...EXCLUDED_LS_ARGS, '-z', '--', targetPath],
      gitOpts
    );
    if (untrackedFiles) {
      gitExec(
        ['--literal-pathspecs', 'add', '-N', '--pathspec-from-file=-', '--pathspec-file-nul'],
        { ...gitOpts, input: untrackedFiles }
      );
    }

    // Diff against the initial root commit to include any commits made by the agent
    const rootCommit = gitExec(['rev-list', '--max-parents=0', 'HEAD'], gitOpts).trim();
    const diff = gitExec(
      [
        'diff',
        rootCommit,
        ...(relativeSubdir ? [`--relative=${relativeSubdir}`] : []),
        '--',
        targetPath,
        ...EXCLUDED_PATCH_PATHSPECS,
      ],
      gitOpts
    );

    if (!diff.trim()) {
      return { success: false, diff: '' };
    }

    fs.mkdirSync(path.dirname(destPatchPath), { recursive: true });
    fs.writeFileSync(destPatchPath, diff);
    return { success: true, diff };
  } catch (err: unknown) {
    const error = extractExecErrorMessage(err) || 'Unknown error capturing git patch';
    console.warn(`Failed to capture patch from git in ${workDir}: ${error}`);
    return { success: false, diff: '', error };
  }
}

/**
 * Initializes a clean git repository in the target directory with an initial commit.
 * Required so git diff / capturePatchFromGit can track modified and new files.
 */
export function initGitRepo(workDir: string): void {
  try {
    const opts = { cwd: workDir, isolated: true, stdio: 'ignore' as const };
    gitExec(['init', '-q'], opts);
    gitExec(['config', 'user.name', 'AI'], opts);
    gitExec(['config', 'user.email', 'ai@example.com'], opts);
    gitExec(['add', '.'], opts);
    gitExec(['commit', '-q', '--allow-empty', '-m', 'init'], opts);
  } catch (err) {
    console.warn(`Failed to initialize git in workDir ${workDir}: ${err}`);
  }
}

/**
 * Generates an aligned unified diff of two strings for LLM context and file comparison.
 */
export function generateUnifiedDiff(
  oldText: string,
  newText: string,
  oldLabel = 'Old',
  newLabel = 'New',
  contextLines = 3
): string {
  if (oldText === newText) {
    return 'No differences detected.';
  }

  const patch = createTwoFilesPatch(oldLabel, newLabel, oldText, newText, undefined, undefined, { context: contextLines });
  if (!patch.includes('@@')) {
    return 'No differences detected.';
  }
  return patch.trim();
}
