import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import * as esbuild from "esbuild";
import { config } from "../core/skills-config.ts";
import { gitExec } from "../core/git-utils.ts";
import { rootDir } from "../core/paths.ts";
import { processGuides } from "./build-guides.ts";
import { replaceMacros } from "../core/macros.ts";


const ROOT_DIST_DIR = path.join(rootDir, "dist");

interface BuildResult {
  skillsCount: number;
  skillNames: string[];
}

async function acquireLock(lockFilePath: string) {
  while (true) {
    try {
      fs.writeFileSync(lockFilePath, String(process.pid), { flag: 'wx' });
      return;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
    }

    let stale = false;
    try {
      const pid = parseInt(fs.readFileSync(lockFilePath, 'utf-8').trim(), 10);
      if (Number.isInteger(pid) && pid > 0) process.kill(pid, 0);
      else stale = true;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code === 'ESRCH' || code === 'ENOENT') stale = true;
    }

    if (!stale) {
      console.log(" Another build is in progress. Waiting...");
      await new Promise(resolve => setTimeout(resolve, 2000));
      continue;
    }
    try {
      fs.unlinkSync(lockFilePath);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
  }
}

function updateVersionsInDir(publishCliDir: string, newVersion: string) {
  // Gemini
  const geminiPath = path.join(publishCliDir, "gemini-extension.json");
  const geminiData = JSON.parse(fs.readFileSync(geminiPath, 'utf8'));
  geminiData.version = newVersion;
  fs.writeFileSync(geminiPath, JSON.stringify(geminiData, null, 2) + '\n');

  // VSCode
  const vscodePath = path.join(publishCliDir, "package.json");
  const vscodeData = JSON.parse(fs.readFileSync(vscodePath, 'utf8'));
  vscodeData.version = newVersion;
  fs.writeFileSync(vscodePath, JSON.stringify(vscodeData, null, 2) + '\n');

  // Claude Plugin
  const claudePluginPath = path.join(publishCliDir, ".claude-plugin/plugin.json");
  const claudePluginData = JSON.parse(fs.readFileSync(claudePluginPath, 'utf8'));
  claudePluginData.version = newVersion;
  fs.writeFileSync(claudePluginPath, JSON.stringify(claudePluginData, null, 2) + '\n');

  // Claude Marketplace
  const marketplacePath = path.join(publishCliDir, ".claude-plugin/marketplace.json");
  const marketplaceData = JSON.parse(fs.readFileSync(marketplacePath, 'utf8'));
  marketplaceData.plugins[0].version = newVersion;
  fs.writeFileSync(marketplacePath, JSON.stringify(marketplaceData, null, 2) + '\n');

  // Cursor Plugin
  const cursorPluginPath = path.join(publishCliDir, ".cursor-plugin/plugin.json");
  const cursorPluginData = JSON.parse(fs.readFileSync(cursorPluginPath, 'utf8'));
  cursorPluginData.version = newVersion;
  fs.writeFileSync(cursorPluginPath, JSON.stringify(cursorPluginData, null, 2) + '\n');

  // Copilot plugin
  const copilotPluginPath = path.join(publishCliDir, ".github/plugin/plugin.json");
  const copilotPluginData = JSON.parse(fs.readFileSync(copilotPluginPath, 'utf8'));
  copilotPluginData.version = newVersion;
  fs.writeFileSync(copilotPluginPath, JSON.stringify(copilotPluginData, null, 2) + '\n');

  // Kimi plugin
  const kimiPluginPath = path.join(publishCliDir, "kimi.plugin.json");
  const kimiPluginData = JSON.parse(fs.readFileSync(kimiPluginPath, 'utf8'));
  kimiPluginData.version = newVersion;
  fs.writeFileSync(kimiPluginPath, JSON.stringify(kimiPluginData, null, 2) + '\n');

  // Grok Marketplace
  const grokMarketplacePath = path.join(publishCliDir, ".grok-plugin/marketplace.json");
  const grokMarketplaceData = JSON.parse(fs.readFileSync(grokMarketplacePath, 'utf8'));
  grokMarketplaceData.plugins[0].version = newVersion;
  fs.writeFileSync(grokMarketplacePath, JSON.stringify(grokMarketplaceData, null, 2) + '\n');

  // Codex Plugin
  const codexPluginPath = path.join(publishCliDir, ".codex-plugin/plugin.json");
  const codexPluginData = JSON.parse(fs.readFileSync(codexPluginPath, 'utf8'));
  codexPluginData.version = newVersion;
  fs.writeFileSync(codexPluginPath, JSON.stringify(codexPluginData, null, 2) + '\n');

  // Codex Marketplace
  const codexMarketplacePath = path.join(publishCliDir, ".agents/plugins/marketplace.json");
  if (fs.existsSync(codexMarketplacePath)) {
    const codexMarketplaceData = JSON.parse(fs.readFileSync(codexMarketplacePath, 'utf8'));
    if (codexMarketplaceData.plugins?.[0]) {
      codexMarketplaceData.plugins[0].version = newVersion;
    }
    fs.writeFileSync(codexMarketplacePath, JSON.stringify(codexMarketplaceData, null, 2) + '\n');
  }

  // Agent Plugins
  const agentPluginPath = path.join(publishCliDir, "plugin.json");
  const agentPluginData = JSON.parse(fs.readFileSync(agentPluginPath, 'utf8'));
  agentPluginData.version = newVersion;
  fs.writeFileSync(agentPluginPath, JSON.stringify(agentPluginData, null, 2) + '\n');
}

export function processSkills(publishRoot: string) {
  console.log("Processing standalone skills from configuration...");
  const skills = config.standaloneSkills;

  for (const skill of skills) {
    const skillName = skill.name;
    const source = path.join(rootDir, skill.sourcePath);
    const skillDestDir = path.join(publishRoot, "skills", skillName);

    fs.mkdirSync(skillDestDir, { recursive: true });

    const target = 'skills-cli';

    // Copy sibling directories and files (e.g., references)
    const sourceDir = path.dirname(source);
    if (fs.existsSync(sourceDir)) {
      const entries = fs.readdirSync(sourceDir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.name === "SKILL.md") continue;
        const entrySrc = path.join(sourceDir, entry.name);
        const entryDest = path.join(skillDestDir, entry.name);
        fs.cpSync(entrySrc, entryDest, { recursive: true });
      }
    }

    // Versioning.
    //
    // - This identifier only changes when the SKILL.md does.
    // - skill-version.txt is published to npm, and the modern-web-guidance CLI uses
    //   it to know what version is the latest.
    // - We replace "--skill-version SKILL_VERSION" in SKILL.md, such that agents will
    //   call npx and pass along the agent's version.
    // - If they differ, the CLI tool logs a warning to stderr with instructions on how
    //   to update.
    // - --abbrev=8 keeps the short SHA a stable length as the repo grows.
    const skillVersion = gitExec(
      ['log', '-1', '--abbrev=8', '--date=format:%Y_%m_%d', '--pretty=format:%cd-%h', 'SKILL.md'],
      { stdio: ['pipe', 'pipe', 'ignore'], cwd: sourceDir }
    ).trim();
    fs.writeFileSync(path.join(skillDestDir, 'skill-version.txt'), skillVersion);

    const content = replaceMacros(fs.readFileSync(source, 'utf8'), source, { target })
      .replaceAll('SKILL_VERSION', skillVersion);
    fs.writeFileSync(path.join(skillDestDir, "SKILL.md"), content);
  }

  return { skillsCount: skills.length, skillNames: skills.map(s => s.name) };
}

async function main(opts: { publishRoot: string, version?: string, failOnMissingVectors?: boolean, chunkCacheDir?: string }): Promise<BuildResult | undefined> {
  const { publishRoot, version, failOnMissingVectors, chunkCacheDir } = opts;

  const DIST_DIR = path.join(publishRoot, "skills/modern-web-guidance");

  // TODO(paulirish): Refactor this build script to be less convoluted:
  // 1. Separate cache checking from execution in processGuides.
  // 2. Use better function names (e.g. prepareGuidesAndEmbeddings, isCacheValid).
  // 3. Avoid the double-call pattern to processGuides.

  fs.mkdirSync(ROOT_DIST_DIR, { recursive: true });
  const lockFilePath = path.join(ROOT_DIST_DIR, "build-dist.lock");

  await acquireLock(lockFilePath);

  try {
    // Wipe publishRoot completely to ensure a clean build.
    fs.rmSync(publishRoot, { recursive: true, force: true });
    fs.mkdirSync(publishRoot, { recursive: true });

    // Restore the fresh vectors/guides from .cache/ into DIST_DIR.
    await processGuides({
      outputDir: DIST_DIR,
      target: 'skills-cli',
      failOnMissingVectors,
      chunkCacheDir,
    });

    // Create a copy of language-model.md for prompt-api alias (regular file, not symlink, for archive compatibility)
    const promptApiLink = path.join(DIST_DIR, "guides/built-in-ai/prompt-api.md");
    const categoryDir = path.dirname(promptApiLink);
    if (fs.existsSync(categoryDir)) {
      if (fs.existsSync(promptApiLink)) {
        fs.unlinkSync(promptApiLink);
      }
      fs.copyFileSync(path.join(categoryDir, "language-model.md"), promptApiLink);
      console.log("Created prompt-api.md copy of language-model.md in distribution guides");
    }

    fs.cpSync(path.join(rootDir, "src/cli/template"), publishRoot, { recursive: true });
    fs.copyFileSync(path.join(rootDir, "LICENSE"), path.join(publishRoot, "LICENSE"));

    const srcImgDir = path.join(rootDir, ".github/img");
    const destImgDir = path.join(publishRoot, ".github/img");
    if (fs.existsSync(srcImgDir)) {
      fs.mkdirSync(destImgDir, { recursive: true });
      fs.cpSync(srcImgDir, destImgDir, { recursive: true });
    }

    if (version) {
      updateVersionsInDir(publishRoot, version);
    }

    const ragGenDir = path.join(rootDir, "src/rag/gen");
    const destGenDir = path.join(DIST_DIR, "gen");
    if (fs.existsSync(ragGenDir)) {
      fs.mkdirSync(destGenDir, { recursive: true });
      for (const file of ["query-words.json", "query-words.i8", "query-words.scale.f32"]) {
        fs.copyFileSync(path.join(ragGenDir, file), path.join(destGenDir, file));
      }
    }

    try {
      console.log("Bundling search.mjs...");
      const resultSearch = await esbuild.build({
        entryPoints: [path.join(rootDir, "src/rag/search.ts")],
        bundle: true,
        platform: "node",
        format: "esm",
        mainFields: ["module", "main"],
        outfile: path.join(publishRoot, "skills/modern-web-guidance/search.mjs"),
        sourcemap: true,
        sourcesContent: false,
        metafile: true,
        minify: true,
        legalComments: "none",
      });

      fs.writeFileSync(
        path.join(ROOT_DIST_DIR, "search.meta.json"),
        JSON.stringify(resultSearch.metafile)
      );

      console.log("Bundling legacy-scan.mjs...");
      const resultLegacyScan = await esbuild.build({
        entryPoints: [path.join(rootDir, "src/legacy-scan/cli.ts")],
        bundle: true,
        platform: "node",
        format: "esm",
        outfile: path.join(publishRoot, "skills/modern-web-guidance/legacy-scan.mjs"),
        banner: {
          js: `// @ts-nocheck
import { createRequire } from 'module';
import { fileURLToPath as __fileURLToPath } from 'url';
import { dirname as __dirnameFunction } from 'path';
const require = createRequire(import.meta.url);
const __filename = __fileURLToPath(import.meta.url);
const __dirname = __dirnameFunction(__filename);
`,
        },
        sourcemap: false,
        sourcesContent: false,
        metafile: true,
        minify: true,
        legalComments: "none",
        plugins: [createStripTsMorphLibFilesPlugin()],
      });

      fs.writeFileSync(
        path.join(ROOT_DIST_DIR, "legacy-scan.meta.json"),
        JSON.stringify(resultLegacyScan.metafile)
      );

      console.log("Bundling verify.mjs...");
      const browserAuditBuild = await esbuild.build({
        entryPoints: [path.join(rootDir, "src/verifying/browser-audit.ts")],
        bundle: true,
        platform: "browser",
        format: "iife",
        globalName: "__mwgAudit",
        minify: true,
        write: false,
        legalComments: "none",
      });
      const browserAuditCode = browserAuditBuild.outputFiles[0].text;

      const resultVerify = await esbuild.build({
        entryPoints: [path.join(rootDir, "src/verifying/cli.ts")],
        bundle: true,
        platform: "node",
        format: "esm",
        outfile: path.join(publishRoot, "skills/modern-web-guidance/verify.mjs"),
        sourcemap: false,
        sourcesContent: false,
        metafile: true,
        minify: true,
        legalComments: "none",
        plugins: [{
          name: 'verify-bundle-plugin',
          setup(build) {
            build.onResolve({ filter: /\/legacy-scan\/cli\.ts$/ }, _args => {
              return { path: './legacy-scan.mjs', external: true };
            });
            build.onLoad({ filter: /verifying[/\\]browser-bundle\.ts$/ }, () => ({
              contents: `const BUNDLE = ${JSON.stringify(browserAuditCode)};\nexport async function loadBrowserAuditBundle() { return BUNDLE; }\n`,
              loader: 'js',
            }));
          },
        }],
      });

      fs.writeFileSync(
        path.join(ROOT_DIST_DIR, "verify.meta.json"),
        JSON.stringify(resultVerify.metafile)
      );

      console.log("Bundling modern-web.mjs...");
      const resultModernWeb = await esbuild.build({
        entryPoints: [path.join(rootDir, "src/cli/modern-web.ts")],
        bundle: true,
        platform: "node",
        format: "esm",
        outfile: path.join(publishRoot, "skills/modern-web-guidance/modern-web.mjs"),
        banner: {
          js: `const [__mwg_major] = process.versions.node.split('.').map(Number);
if (__mwg_major < 22) {
  console.error(\`modern-web-guidance requires Node.js >= 22 (current: \${process.version}). Please upgrade: https://nodejs.org/\`);
  process.exit(1);
}
`,
        },
        plugins: [{
          name: 'external-cli-modules',
          setup(build) {
            build.onResolve({ filter: /search\.ts$/ }, _args => {
              return { path: './search.mjs', external: true }
            });
            build.onResolve({ filter: /\/legacy-scan\/cli\.ts$/ }, _args => {
              return { path: './legacy-scan.mjs', external: true }
            });
            build.onResolve({ filter: /verifying\/cli\.ts$/ }, _args => {
              return { path: './verify.mjs', external: true }
            });
          },
        }],
        metafile: true,
      });

      console.log("Bundling watchdog main.js...");
      const resultWatchdog = await esbuild.build({
        entryPoints: [path.join(rootDir, "src/cli/telemetry/watchdog/main.ts")],
        bundle: true,
        platform: "node",
        format: "esm",
        outfile: path.join(publishRoot, "skills/modern-web-guidance/watchdog/main.js"),
        metafile: true,
      });

      const modernWebMjsPath = path.join(publishRoot, "skills/modern-web-guidance/modern-web.mjs");
      const modernWebContent = fs.readFileSync(modernWebMjsPath, "utf8");
      const updatedModernWebContent = modernWebContent.replace(/^#!.*node.*--experimental-strip-types.*\n/, "#!/usr/bin/env node\n");
      fs.writeFileSync(modernWebMjsPath, updatedModernWebContent);

      generateThirdPartyNotices(
        [resultSearch.metafile, resultLegacyScan.metafile, resultVerify.metafile, resultModernWeb.metafile, resultWatchdog.metafile],
        path.join(publishRoot, "THIRD_PARTY_NOTICES")
      );

    } catch (error) {
      console.error("Failed to bundle with esbuild:", error);
      throw error;
    }

    const { skillsCount, skillNames } = processSkills(publishRoot);

    console.log(`\nSuccess! standalone distribution generated in ${publishRoot}`);
    return { skillsCount, skillNames };
  } finally {
    if (fs.existsSync(lockFilePath)) {
      fs.unlinkSync(lockFilePath);
    }
  }
}


function generateThirdPartyNotices(metafiles: esbuild.Metafile[], outputFilePath: string) {
  const allowedLicenses = ['MIT', 'Apache 2.0', 'Apache-2.0', 'BSD-3-Clause', 'BSD-2-Clause', 'ISC', '0BSD'];
  const paths = new Set<string>();

  for (const metafile of metafiles) for (const p of Object.keys(metafile.inputs)) paths.add(p);

  const nodeModules = new Map<string, string>();
  for (const filePath of paths) {
    if (!filePath.includes('node_modules')) continue;

    const absolutePath = path.isAbsolute(filePath) ? filePath : path.resolve(rootDir, filePath);
    let dir = path.dirname(absolutePath);
    let pkgJsonPath;

    while (dir.startsWith(rootDir) && dir !== rootDir) {
      const candidate = path.join(dir, 'package.json');
      if (fs.existsSync(candidate)) {
        pkgJsonPath = candidate;
        break;
      }
      dir = path.dirname(dir);
    }

    if (pkgJsonPath && pkgJsonPath.includes('node_modules')) {
      const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
      if (pkg.name && pkg.name !== 'modern-web-guidance-src') nodeModules.set(pkg.name, path.dirname(pkgJsonPath));
    }
  }

  const divider = '\n\n-------------------- DEPENDENCY DIVIDER --------------------\n\n';

  const stringifiedDependencies = Array.from(nodeModules.keys()).sort().map(name => {
    const nodeModulePath = nodeModules.get(name)!;
    const dependency = JSON.parse(fs.readFileSync(path.join(nodeModulePath, 'package.json'), 'utf-8'));

    const licenseFilePaths = ['LICENSE', 'LICENSE.txt', 'LICENSE.md', 'LICENSE.MIT', 'LICENSE.APACHE'].map(f => path.join(nodeModulePath, f));
    const licenseFile = licenseFilePaths.find(f => fs.existsSync(f));
    if (licenseFile) dependency.licenseText = fs.readFileSync(licenseFile, 'utf-8');

    const license = dependency.license ?? 'N/A';
    if (!allowedLicenses.includes(license)) throw new Error(`Unapproved license for dependency ${name}: ${license}`);

    let url = dependency.homepage ?? dependency.repository;
    if (url && typeof url === 'object') url = url.url;

    return [
      `Name: ${dependency.name ?? 'N/A'}`,
      `URL: ${url ?? 'N/A'}`,
      `Version: ${dependency.version ?? 'N/A'}`,
      `License: ${license}`,
      ...(dependency.licenseText ? ['', dependency.licenseText.replaceAll('\r', '')] : [])
    ].join('\n');
  }).join(divider);

  fs.writeFileSync(outputFilePath, stringifiedDependencies);
}

export function getLatestVersion() {
  const output = gitExec(['tag', '-l', 'v*.*.*', '--merged', 'HEAD', '--sort=-v:refname'], {
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  const [tag = ''] = output.trim().split('\n');
  return tag.startsWith('v') ? tag.slice(1) : tag;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let version;
  try {
    version = getLatestVersion();
  } catch (err) {
    console.error(err);
  }

  (async () => {
    try {
      await main({ publishRoot: path.join(ROOT_DIST_DIR, "skills-cli"), version });
    } catch (err) {
      console.error(err);
      process.exit(1);
    }
  })();
}

/**
 * Strips unused 2.37 MB TypeScript .d.ts standard library strings (lib.dom.d.ts,
 * lib.webworker.d.ts, etc.) inlined in @ts-morph/common for in-memory type checking,
 * which legacy-scan rules never invoke.
 *
 * Fails fast if the file is never matched or if the replacement fails.
 */
export function createStripTsMorphLibFilesPlugin(): esbuild.Plugin {
  return {
    name: 'strip-ts-morph-lib-files',
    setup(build) {
      let didStrip = false;

      build.onLoad({ filter: /ts-morph-common\.js$/ }, async (args) => {
        const source = await fs.promises.readFile(args.path, 'utf8');
        const transformed = source.replace(
          /const libFiles = \[[\s\S]*?\];\s*(function getLibFiles\(\))/m,
          'const libFiles = [];\n$1'
        );
        if (transformed.length === source.length) {
          throw new Error('strip-ts-morph-lib-files: failed to match and strip inlined libFiles array');
        }
        didStrip = true;
        return {
          contents: transformed,
          loader: 'js',
        };
      });

      build.onEnd((result) => {
        if (result.errors.length === 0 && !didStrip) {
          throw new Error('strip-ts-morph-lib-files: filter /ts-morph-common\\.js$/ did not match any file during bundle');
        }
      });
    },
  };
}

export { main as buildDist };
