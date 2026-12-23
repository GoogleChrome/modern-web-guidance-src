import fs from 'node:fs/promises';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import ghpages from 'gh-pages';
import { buildDist } from './build-dist.ts';
import { processGuides } from './build-guides.ts';
import { updateReadmeWithFeaturesAndUseCases, getFeaturesAndUseCases } from './build-readme.ts';
import { fileURLToPath } from 'node:url';
import { minimatch } from 'minimatch';
import { generateReleaseNotes } from './generate-release-notes.ts';
import { rootDir } from '../core/paths.ts';
import { embedGuideChunks } from '../rag/embed-guide-chunks.ts';

const ROOT_DIR = rootDir; // modern-web-guidance-src/

const DIST_DIR = path.join(ROOT_DIR, "dist");

// This controls what is published to https://github.com/GoogleChrome/modern-web-guidance.
export const GH_PUBLISH_PATTERNS = [
  '**/*',
  '!**/.cache/**',
  '!**/tfjs-model-minilm/**',
  '!**/static-model/**',
  '!**/gen/**',
  '!**/*.{js,mjs,ts,bin,map,gz,i8,f32}',
  '!**/guides.json',
  '!**/skill-version.txt',
  '!THIRD_PARTY_NOTICES',
  '!skills/modern-web-guidance/package.json',
];

// This controls what is published to the `devsite` branch of
// https://github.com/GoogleChrome/modern-web-guidance for Copybara DevSite sync.
export const GH_DEVSITE_PUBLISH_PATTERNS = [
  'guides/**/*',
];

// Stripped allowlist for the `claude` branch tracked by claude.ai/directory/manage.
// Unverified organizations are rejected if the branch contains non-allowed file types
// (.toml, .svg) or non-Claude manifests/keys (package.json, .codex-plugin, etc.).
export const GH_CLAUDE_PUBLISH_PATTERNS = [
  '.claude-plugin/plugin.json',
  'skills/**/*.md',
  '!**/.cache/**',
  '!**/tfjs-model-minilm/**',
  '!**/static-model/**',
  '!**/gen/**',
  'README.md',
  'CONTRIBUTING.md',
  'LICENSE',
  '.gitignore',
  'assets/logo.png',
];

/**
 * Mirrors globby's positive/negative pattern matching for dry-run previews and tests.
 */
export function filterPublishFiles(files: string[], patterns: string[]): string[] {
  const positivePatterns = patterns.filter((p) => !p.startsWith('!'));
  const negativePatterns = patterns.filter((p) => p.startsWith('!')).map((p) => p.slice(1));

  return files
    .filter((file) =>
      positivePatterns.some((pattern) => minimatch(file, pattern, { dot: true })) &&
      negativePatterns.every((pattern) => !minimatch(file, pattern, { dot: true })),
    )
    .sort((a, b) => a.localeCompare(b));
}

const isDryRun = process.argv.includes('--dry-run');

export interface PublishOptions {
  explicitVersion?: string;
}

export function parsePublishOptions(
  argv: string[] = process.argv.slice(2),
  env: NodeJS.ProcessEnv = process.env,
): PublishOptions {
  const { values } = parseArgs({
    args: argv,
    options: {
      version: { type: 'string' },
    },
    strict: false,
  });

  const rawVersion = (typeof values.version === 'string' ? values.version : env.RELEASE_VERSION)?.trim();
  const explicitVersion = rawVersion ? rawVersion.replace(/^v/, '') : undefined;
  if (explicitVersion !== undefined && !/^\d+\.\d+\.\d+$/.test(explicitVersion)) {
    throw new Error(`Invalid explicit version "${rawVersion}". Expected X.Y.Z semver (e.g. 1.0.0).`);
  }

  return { explicitVersion };
}

function incrementVersion(version: string): string {
  const parts = version.split('.');
  const patch = parseInt(parts[2], 10) + 1;
  return `${parts[0]}.${parts[1]}.${patch}`;
}

const getLatestGitTag = (target = 'HEAD') => {
  const output = execSync(`git tag --merged ${target} -l "v*.*.*" --sort=-v:refname`, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] }).trim();
  if (!output) {
    throw new Error(`No tag matching v*.*.* found reachable from ${target}`);
  }
  return output.split('\n')[0].trim();
};

const DIST_REPO_URL = 'https://github.com/GoogleChrome/modern-web-guidance.git';

function gitTagExists(version: string, targetRepos = ['origin', DIST_REPO_URL]): boolean {
  const localCheck = execSync(`git tag -l "v${version}"`, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] }).trim();
  if (localCheck) return true;

  for (const targetRepo of targetRepos) {
    try {
      const remoteCheck = execSync(`git ls-remote --tags ${targetRepo} "refs/tags/v${version}"`, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] }).trim();
      if (remoteCheck) return true;
    } catch (err) {
      console.log(`Warning: Failed to check remote tags on ${targetRepo}:`, err instanceof Error ? err.message : err);
    }
  }

  return false;
}

export async function getNextVersion(getLatestTag = getLatestGitTag): Promise<string> {
  console.log("Determining next version...");

  const target = isDryRun ? 'origin/main' : 'HEAD';
  console.log(`Checking latest tag against ${target}...`);
  
  let latestTag: string;
  try {
    latestTag = getLatestTag(target);
  } catch (err) {
    if (isDryRun) {
      console.log(`Could not find tags on ${target}. Falling back to HEAD.`);
      latestTag = getLatestTag('HEAD');
    } else {
      throw err;
    }
  }

  console.log(`Found latest tag: ${latestTag}`);
  const currentVersion = latestTag.startsWith('v') ? latestTag.slice(1) : latestTag;

  const newVersion = incrementVersion(currentVersion);
  console.log(`Next version will be: ${newVersion}`);
  return newVersion;
}

export async function withGitHubPackageManifest(
  publishCliDir: string,
  publish: () => Promise<void>,
) {
  const packagePath = path.join(publishCliDir, 'package.json');
  const original = await fs.readFile(packagePath, 'utf8');
  const manifest: Record<string, unknown> = JSON.parse(original);
  // GitHub distributions omit the CLI runtime; npm still needs its bin entry.
  delete manifest.bin;
  try {
    await fs.writeFile(packagePath, JSON.stringify(manifest, null, 2) + '\n');
    await publish();
  } finally {
    await fs.writeFile(packagePath, original);
  }
}

async function publishBranchToDistributionRepo(
  publishDir: string,
  branch: 'main' | 'claude' | 'devsite',
  message: string,
  opts: { tag?: string; src?: string[] } = {},
) {
  const { tag, src = GH_PUBLISH_PATTERNS } = opts;
  // gh-pages keeps one clone per repo URL (it has no per-branch clone option) and that clone
  // is single-branch, so a second publish to another branch in the same run pushes a commit
  // based on the wrong branch and gets rejected. Start every publish from a fresh clone.
  ghpages.clean();
  await withGitHubPackageManifest(publishCliDir, () => new Promise<void>((resolve, reject) => {
    ghpages.publish(
      publishDir,
      {
        branch,
        repo: 'git@github.com:GoogleChrome/modern-web-guidance.git',
        dotfiles: true,
        remove: '{**/*,**/.*/**/*,**/.[!.]*}',
        message,
        ...(tag ? { tag } : {}),
        src,
      },
      (err) => {
        if (err) {
          reject(err);
        } else {
          resolve();
        }
      },
    );
  }));
}

function getLatestDistributionReleaseTag(fallbackTag: string): string {
  try {
    const ghLatestRelease = execSync(
      'gh release view -R GoogleChrome/modern-web-guidance --json tagName -q .tagName',
      { encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] },
    ).trim();
    if (ghLatestRelease) {
      execSync(`git rev-parse -q --verify "refs/tags/${ghLatestRelease}"`, { stdio: 'ignore' });
      return ghLatestRelease;
    }
  } catch {
    // Fall back to git ls-remote when gh CLI is unavailable or unauthenticated
  }
  try {
    const remoteTags = execSync(
      `git ls-remote --tags --refs --sort=-v:refname ${DIST_REPO_URL} "v*.*.*"`,
      { encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] },
    ).trim();
    const firstLine = remoteTags.split('\n')[0];
    const match = firstLine?.match(/refs\/tags\/(v\S+)$/);
    if (match) {
      execSync(`git rev-parse -q --verify "refs/tags/${match[1]}"`, { stdio: 'ignore' });
      return match[1];
    }
  } catch {
    // Fall back to local git tag if offline
  }
  return fallbackTag;
}

async function publishToDistributionRepo(
  publishCliDir: string,
  newVersion: string,
  latestTag: string,
) {
  const previousReleaseTag = getLatestDistributionReleaseTag(latestTag);
  console.log(`\nPublishing new dist/skills-cli/ to GoogleChrome/modern-web-guidance (main branch)...`);
  await publishBranchToDistributionRepo(
    publishCliDir,
    'main',
    `Release v${newVersion}`,
    { tag: `v${newVersion}` },
  );

  console.log(`\nPublishing stripped Claude plugin to GoogleChrome/modern-web-guidance (claude branch)...`);
  await publishBranchToDistributionRepo(
    publishCliDir,
    'claude',
    `Release v${newVersion} (claude)`,
    { src: GH_CLAUDE_PUBLISH_PATTERNS },
  );

  const releaseNotes = await generateReleaseNotes({
    previousTag: previousReleaseTag,
    newVersion,
    publishCliDir,
  });

  // Attempt to create formal GitHub release on the distribution repo if gh CLI is authenticated
  try {
    console.log(`Creating GitHub release v${newVersion} on GoogleChrome/modern-web-guidance...`);
    execSync(`gh release create "v${newVersion}" -R GoogleChrome/modern-web-guidance --title "v${newVersion}" --notes-file -`, {
      input: releaseNotes,
      stdio: ['pipe', 'inherit', 'pipe'],
    });
    console.log(`✅ GitHub release v${newVersion} created successfully!`);
  } catch (err: any) {
    console.log(`Note: Could not automatically create GitHub release via gh CLI: ${err?.message || err}`);
  }

  console.log(`\nPublishing built DevSite guides to GoogleChrome/modern-web-guidance (devsite branch)...`);
  await publishBranchToDistributionRepo(
    path.join(DIST_DIR, 'devsite'),
    'devsite',
    `Release v${newVersion} (devsite)`,
    { src: GH_DEVSITE_PUBLISH_PATTERNS },
  );

  console.log('\n--- Release Notes ---');
  console.log(releaseNotes);

  console.log(`\n✅ Successfully published v${newVersion} to GoogleChrome/modern-web-guidance!`);
}

/**
 * Validate using the local build.
 */
export interface ValidateDeps {
  dryRun?: boolean;
  embedChunks?: typeof embedGuideChunks;
  runBuildDist?: typeof buildDist;
  runBuildDevsite?: (outputDir: string) => Promise<unknown>;
  runDistTests?: () => void;
  runRagBenchmark?: () => void;
}

export async function validate(newVersion: string, deps: ValidateDeps = {}) {
  const {
    dryRun = isDryRun,
    embedChunks = embedGuideChunks,
    runBuildDist = buildDist,
    runBuildDevsite = (outputDir) => processGuides({ target: 'devsite', outputDir }),
    runDistTests = () =>
      execSync('node --test src/build/dist.test.ts', {
        cwd: ROOT_DIR,
        stdio: 'inherit',
        env: { ...process.env, TEST_REPORTER: 'spec' },
      }),
    runRagBenchmark = () =>
      execSync('node src/rag/benchmarks/bench-rag.ts --ci', {
        cwd: ROOT_DIR,
        stdio: 'inherit',
      }),
  } = deps;
  const publishCliDir = path.join(DIST_DIR, "skills-cli");

  if (dryRun) {
    console.log(`\nChecking cached teacher vectors (dry run)...`);
    const checkResult = await embedChunks({ check: true });
    if (checkResult.missing.length > 0) {
      const missingGuides = [...new Set(checkResult.missing.map((c) => c.guideId))];
      console.warn(
        `⚠️  [Dry Run] ${checkResult.missing.length} chunk(s) across ${missingGuides.length} guide(s) lack cached teacher vectors ` +
          `(indexed for BM25 only, vector: []; real publish will embed them):\n` +
          missingGuides.map((g) => `  - ${g}`).join("\n")
      );
    }
  } else {
    console.log(`\nEnsuring all guide chunks have cached teacher vectors...`);
    const embedResult = await embedChunks({ prune: true });
    if (embedResult.newEmbeds > 0 || embedResult.prunedCount > 0) {
      console.log(`✅ Updated static chunk vector cache (+${embedResult.newEmbeds} embedded, -${embedResult.prunedCount} pruned).`);
    }
  }

  console.log(`\nRebuilding distribution with version ${newVersion}...`);
  const result = await runBuildDist({
    publishRoot: publishCliDir,
    version: newVersion,
    failOnMissingVectors: !dryRun,
  });
  if (!result) {
    throw new Error("Build failed or was already in progress.");
  }

  // Note: processGuides() returns true on cache hit and false on a fresh build (throws on error).
  console.log(`\nBuilding DevSite guides...`);
  await runBuildDevsite(path.join(DIST_DIR, 'devsite'));

  console.log(`\nVerifying built distribution with dist.test.ts suite...`);
  runDistTests();

  if (!dryRun) {
    console.log(`\nVerifying retrieval quality on public RAG benchmarks...`);
    runRagBenchmark();
  }

  return result;
}

async function main() {
  const { explicitVersion } = parsePublishOptions();
  const latestTag = getLatestGitTag();
  let newVersion: string;

  if (explicitVersion) {
    if (gitTagExists(explicitVersion)) {
      throw new Error(`Version v${explicitVersion} has already been tagged!`);
    }
    newVersion = explicitVersion;
    console.log(`Using explicit version override: ${newVersion}`);
  } else {
    newVersion = await getNextVersion();
    // Self-healing loop: ensure the version tag doesn't exist locally or on remote repos
    while (gitTagExists(newVersion)) {
      console.log(`⚠️ Version v${newVersion} has already been tagged! Bumping version to next patch...`);
      newVersion = incrementVersion(newVersion);
    }
  }

  const { skillsCount, skillNames } = await validate(newVersion);
  const publishCliDir = path.join(DIST_DIR, "skills-cli");

  if (isDryRun) {
    const { allFeatureIds, readyGuides } = getFeaturesAndUseCases();
    const featuresCount = allFeatureIds.size;
    const useCasesCount = readyGuides.length;

    const files = await fs.readdir(publishCliDir, {recursive: true, withFileTypes: true});
    const allRelativeFiles = files
      .filter(f => !f.parentPath.includes('node_modules') && f.isFile())
      .map(f => path.relative(publishCliDir, path.join(f.parentPath, f.name)));
    const filteredFiles = filterPublishFiles(allRelativeFiles, GH_PUBLISH_PATTERNS);
    const claudeFiles = filterPublishFiles(allRelativeFiles, GH_CLAUDE_PUBLISH_PATTERNS);

    console.log(`\n[Dry Run] Skipping GitHub publishing. Would push to main:\n - ${filteredFiles.join('\n - ')}`);
    console.log(`\n[Dry Run] Would push to claude (${claudeFiles.length} files):\n - ${claudeFiles.join('\n - ')}`);
    console.log(`\n[Dry Run] ✅ Successfully verified v${newVersion} build pipeline offline!`);
    console.log(`\n[Dry Run] Skills: ${skillsCount} (${skillNames.join(', ')})`);
    console.log(`\n[Dry Run] Features: ${featuresCount}, Use cases: ${useCasesCount}`);

    const previousReleaseTag = getLatestDistributionReleaseTag(latestTag);
    console.log(`\n[Dry Run] Generating release notes using Gemini for v${newVersion} (diff against ${previousReleaseTag})...`);
    const releaseNotes = await generateReleaseNotes({
      previousTag: previousReleaseTag,
      newVersion,
      publishCliDir,
    });

    console.log('\n============================== [DRY RUN] RELEASE NOTES ==============================');
    console.log(releaseNotes);
    console.log('====================================================================================\n');

    console.log(`\n💡 Tip: Run thorough pre-flight verification with FULL=1 to include heavy agent tests:`);
    console.log(`   env FULL=1 TEST_REPORTER=spec pnpm test`);
  } else {
    console.log(`\n💡 Tip: Run thorough pre-flight verification with FULL=1 to include heavy agent tests:`);
    console.log(`   env FULL=1 TEST_REPORTER=spec pnpm test`);

    const ref = process.env.GITHUB_REF || 'main';
    const branch = ref.replace(/^refs\/heads\//, '');
    execSync(`git pull --rebase --autostash origin "${branch}"`, { stdio: 'inherit', cwd: ROOT_DIR });

    // Update both the distribution bundle README and the source repo README
    const { featuresCount, useCasesCount } = updateReadmeWithFeaturesAndUseCases([ROOT_DIR, publishCliDir]);

    await publishToDistributionRepo(publishCliDir, newVersion, latestTag);

    console.log('Committing automated documentation updates to source repo...');
    try {
      execSync('git diff --quiet README.md src/build/eval-results-summary.json src/rag/gen/guide-chunk-cache.json src/rag/gen/guide-chunk-cache.i8 src/rag/gen/guide-chunk-cache.scale.f32', { cwd: ROOT_DIR });
      console.log("No changes in README.md, src/build/eval-results-summary.json, or static chunk cache to commit.");
    } catch (err) {
      console.log("Changes found in README.md, eval-results-summary.json, or static chunk cache, committing...");
      execSync('git add README.md src/build/eval-results-summary.json src/rag/gen/guide-chunk-cache.json src/rag/gen/guide-chunk-cache.i8 src/rag/gen/guide-chunk-cache.scale.f32', { stdio: 'inherit', cwd: ROOT_DIR });
      execSync('git commit -m "docs: auto-update recent evals and skill coverage in README.md [skip ci]"', { stdio: 'inherit', cwd: ROOT_DIR });
      execSync(`git pull --rebase origin "${branch}"`, { stdio: 'inherit', cwd: ROOT_DIR });
      execSync(`git push origin HEAD:"${ref}"`, { stdio: 'inherit', cwd: ROOT_DIR });
    }

    // Create and push tag on current repo
    console.log(`Creating and pushing Git tag v${newVersion}...`);
    execSync(`git tag v${newVersion}`, { stdio: 'inherit', cwd: ROOT_DIR });
    execSync(`git push origin v${newVersion}`, { stdio: 'inherit', cwd: ROOT_DIR });

    console.log(`\nv${newVersion} published.  https://github.com/GoogleChrome/modern-web-guidance  and [GoB repo](https://user.git.corp.google.com/rviscomi/modern-web-guidance/)`);
    console.log(`${useCasesCount} usecases.`);
    console.log(`${featuresCount} features`);
    console.log(`${skillsCount} skills (${skillNames.join(', ')})`);

    console.log('\nPerhaps also:\n    pushd ~/code/modern-web-guidance && git pull gh && git push gob && popd');
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error("Publishing failed!", err);
    process.exit(1);
  });
}
