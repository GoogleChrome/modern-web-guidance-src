import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { features } from 'web-features';
import type { OriginTrialEntry } from '../core/feature-gates.ts';
import { scanAllGuides, checkOriginTrialGraduations } from '../core/guide-validation.ts';
import { rootDir as defaultRootDir } from '../core/paths.ts';

interface PendingEntry {
  issue?: string;
  group?: string | string[];
  compat_features?: string | string[];
}

export interface ExpiredTempItem {
  tmpId: string;
  realId: string;
  matchedBcdKey?: string;
  kind: 'feature' | 'moved' | 'split';
  redirectTarget?: string;
  redirectTargets?: string[];
  hasSnippet: boolean;
  snippetFile: string;
  locations: string[];
}

export interface ChangedRegularFeature {
  fid: string;
  kind: 'moved' | 'split';
  target?: string;
  targets?: string[];
  locations: string[];
}

export interface GraduatedOriginTrialWithLocations {
  featureId: string;
  supportedBrowsers: string[];
  locations: string[];
}

export interface AutoGraduatedItem {
  tmpId: string;
  realId: string;
  matchedBcdKey?: string;
  updatedFiles: string[];
}

export interface ValidationReport {
  unregisteredSnippetFiles: string[];
  autoGraduated: AutoGraduatedItem[];
  expiredTemps: ExpiredTempItem[];
  changedRegularFeatures: ChangedRegularFeature[];
  graduatedOriginTrials: GraduatedOriginTrialWithLocations[];
  hasError: boolean;
  commentBody: string;
  prBodyNotes: string;
}

const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---(?=\r?\n|$)/;
const SKIP_UNLESS_RE = /(\bskipUnless\s*\(\s*\{\s*(?:unsupported|supported)\s*:\s*)(['"])([\s\S]*?)\2(\s*,?\s*\}\s*\))/g;
const REGISTRY_SPECS = [
  { relPath: '.github/atls.json', nestedKey: 'web_features' as const },
  { relPath: 'features/origin-trials.json', nestedKey: undefined },
  { relPath: 'features/volatile-features.json', nestedKey: undefined },
];

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function replaceInFrontmatter(frontmatter: string, oldId: string, newId: string): string {
  const newline = frontmatter.includes('\r\n') ? '\r\n' : '\n';
  const lines = frontmatter.split(/\r?\n/);
  const startIdx = lines.findIndex((l) => /^web-feature-ids:\s*(?:#.*)?$/.test(l));
  if (startIdx === -1) return frontmatter;

  let endIdx = startIdx + 1;
  while (endIdx < lines.length && (!lines[endIdx].trim() || /^\s*(?:#|-\s+)/.test(lines[endIdx]))) endIdx++;

  const itemRe = /^(\s*-\s*)(["']?)([^"'\s#]+)\2(\s*(?:#.*)?)$/;
  let hasNew = lines.slice(startIdx + 1, endIdx).some((l) => l.match(itemRe)?.[3] === newId);
  const replaced = lines.slice(startIdx + 1, endIdx).flatMap((line) => {
    const m = line.match(itemRe);
    if (!m || m[3] !== oldId) return [line];
    if (hasNew) return [];
    hasNew = true;
    return [`${m[1]}${m[2]}${newId}${m[2]}${m[4]}`];
  });

  return [...lines.slice(0, startIdx + 1), ...replaced, ...lines.slice(endIdx)].join(newline);
}

/**
 * Replaces `oldId` with `newId` in a guide.md's `web-feature-ids` frontmatter
 * (deduplicating if `newId` is already present) and in feature macro calls
 * (including commented-out `{# {{ BASELINE_STATUS("...") }} #}`).
 */
export function replaceFeatureIdInGuideMarkdown(content: string, oldId: string, newId: string): string {
  const fmMatch = content.match(FRONTMATTER_RE);
  const header = fmMatch ? fmMatch[0].replace(fmMatch[1], replaceInFrontmatter(fmMatch[1], oldId, newId)) : '';
  const body = fmMatch ? content.slice(fmMatch[0].length) : content;

  const macroRe = new RegExp(
    `({{\\s*(?:BASELINE_STATUS|FEATURE|FEATURE_FALLBACKS|FEATURE_ISSUES)\\(\\s*)(["']?)${escapeRegExp(oldId)}\\2(?=\\s*(?:,|\\)))`,
    'g',
  );
  return header + body.replace(macroRe, `$1$2${newId}$2`);
}

/**
 * Replaces `oldId` with `newId` in `skipUnless({ unsupported | supported: '...' })` calls inside `grader.ts`.
 */
export function replaceFeatureIdInGraderTs(content: string, oldId: string, newId: string): string {
  return content.replace(SKIP_UNLESS_RE, (fullMatch, prefix: string, quote: string, rawList: string, suffix: string) => {
    const tokens = rawList.split(',').map((t) => t.trim()).filter(Boolean);
    if (!tokens.includes(oldId)) return fullMatch;
    const deduped = [...new Set(tokens.map((t) => (t === oldId ? newId : t)))];
    return `${prefix}${quote}${deduped.join(', ')}${quote}${suffix}`;
  });
}

function readJsonIfExists<T>(filePath: string): T | undefined {
  return fs.existsSync(filePath) ? (JSON.parse(fs.readFileSync(filePath, 'utf8')) as T) : undefined;
}

function writeJsonFormatted(filePath: string, data: unknown): void {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n');
}

// Stages registry renames in memory; returns null without writing if any target key already exists.
function updateRegistries(rootDir: string, oldId: string, newId: string): string[] | null {
  const writes: Array<{ fullPath: string; relPath: string; data: unknown }> = [];
  for (const { relPath, nestedKey } of REGISTRY_SPECS) {
    const fullPath = path.join(rootDir, relPath);
    const json = readJsonIfExists<Record<string, any>>(fullPath);
    const target = nestedKey ? json?.[nestedKey] : json;
    if (!target || typeof target !== 'object' || !Object.hasOwn(target, oldId)) continue;
    if (Object.hasOwn(target, newId)) return null;
    const renamed = Object.fromEntries(Object.entries(target).map(([k, v]) => [k === oldId ? newId : k, v]));
    if (nestedKey) json![nestedKey] = renamed;
    writes.push({ fullPath, relPath, data: nestedKey ? json : renamed });
  }
  for (const w of writes) writeJsonFormatted(w.fullPath, w.data);
  return writes.map((w) => w.relPath);
}

function rewriteFiles(rootDir: string, paths: string[], transform: (src: string) => string): string[] {
  const updated: string[] = [];
  for (const filePath of paths) {
    const before = fs.readFileSync(filePath, 'utf8');
    const after = transform(before);
    if (after !== before) {
      fs.writeFileSync(filePath, after);
      updated.push(path.relative(rootDir, filePath));
    }
  }
  return updated;
}

function buildBcdToFeatureIdMap(featuresMap: Record<string, any>): Map<string, string> {
  const map = new Map<string, string>();
  for (const [fid, feat] of Object.entries(featuresMap)) {
    for (const key of feat?.compat_features ?? []) {
      if (!map.has(key)) map.set(key, fid);
    }
  }
  return map;
}

export interface ValidateOptions {
  rootDir?: string;
  featuresMap?: Record<string, any>;
  fix?: boolean;
}

export function validateAfterWebFeatureUpdate(options: ValidateOptions = {}): ValidationReport {
  const rootDir = options.rootDir ?? defaultRootDir;
  const featuresMap = options.featuresMap ?? (features as Record<string, any>);
  const fix = options.fix ?? false;

  const featuresDir = path.join(rootDir, 'features');
  const guidesDir = path.join(rootDir, 'guides');
  const pendingPath = path.join(featuresDir, 'pending-web-features.json');
  const pending = JSON.parse(fs.readFileSync(pendingPath, 'utf8')) as Record<string, PendingEntry>;
  let hasError = false;

  // 1. Check for unregistered features/tmp-*.md files
  const unregisteredSnippetFiles = (fs.existsSync(featuresDir) ? fs.readdirSync(featuresDir) : []).filter(
    (file) => file.startsWith('tmp-') && file.endsWith('.md') && !(file.slice(0, -3) in pending),
  );
  if (unregisteredSnippetFiles.length > 0) hasError = true;

  // 2. Scan feature references across guides, graders, and atls.json once
  const guides = fs.existsSync(guidesDir) ? scanAllGuides(guidesDir) : [];
  const guideMdPaths: string[] = [];
  const graderPaths: string[] = [];
  const featureToLocations = new Map<string, Set<string>>();
  const recordLocation = (fid: string, location: string) => {
    if (!featureToLocations.has(fid)) featureToLocations.set(fid, new Set());
    featureToLocations.get(fid)!.add(location);
  };

  for (const guide of guides) {
    const guideMd = path.join(guide.dir, 'guide.md');
    const relDir = path.relative(rootDir, guide.dir);
    const hasGuideMd = fs.existsSync(guideMd);
    if (hasGuideMd) guideMdPaths.push(guideMd);
    for (const fid of guide.featureIds) {
      recordLocation(fid, hasGuideMd ? path.join(relDir, 'guide.md') : relDir);
    }

    const rootGrader = path.join(guide.dir, 'grader.ts');
    if (fs.existsSync(rootGrader)) graderPaths.push(rootGrader);
    const targetsDir = path.join(guide.dir, 'targets');
    if (fs.existsSync(targetsDir)) {
      for (const entry of fs.readdirSync(targetsDir, { withFileTypes: true })) {
        const targetGrader = path.join(targetsDir, entry.name, 'grader.ts');
        if (entry.isDirectory() && fs.existsSync(targetGrader)) graderPaths.push(targetGrader);
      }
    }
  }

  const atlsConfig = readJsonIfExists<{ web_features?: Record<string, unknown> }>(path.join(rootDir, '.github', 'atls.json'));
  for (const fid of Object.keys(atlsConfig?.web_features ?? {})) recordLocation(fid, '.github/atls.json');

  // 3. Check expired / graduating tmp-* IDs and auto-apply clean 1-to-1 graduations if fix=true
  const bcdToFeatureId = buildBcdToFeatureIdMap(featuresMap);
  const autoGraduated: AutoGraduatedItem[] = [];
  const expiredTemps: ExpiredTempItem[] = [];

  for (const [id, rawEntry] of Object.entries(pending)) {
    if (!id.startsWith('tmp-')) continue;
    let realId = id.slice(4);
    let matchedBcdKey: string | undefined;
    let feat = featuresMap[realId];
    let partialOrSplitTargets: string[] | undefined;

    if (!feat) {
      const compatKeys = [rawEntry?.compat_features ?? []].flat().filter(Boolean);
      const matchedIds = new Set<string>();
      let unresolvedCount = 0;
      for (const key of compatKeys) {
        const viaBcd = bcdToFeatureId.get(key);
        if (viaBcd && featuresMap[viaBcd]) {
          matchedIds.add(viaBcd);
          matchedBcdKey ??= key;
        } else {
          unresolvedCount++;
        }
      }
      if (matchedIds.size === 1 && unresolvedCount === 0) {
        [realId] = matchedIds;
        feat = featuresMap[realId];
      } else if (matchedIds.size > 0) {
        partialOrSplitTargets = [...matchedIds];
        [realId] = partialOrSplitTargets;
        feat = { kind: 'split', redirect_targets: partialOrSplitTargets };
      }
    }
    if (!feat) continue;

    const snippetFile = `features/${id}.md`;
    const hasSnippet = fs.existsSync(path.join(rootDir, snippetFile));
    const kind: ExpiredTempItem['kind'] = feat.kind === 'moved' || feat.kind === 'split' ? feat.kind : 'feature';
    const item: ExpiredTempItem = {
      tmpId: id,
      realId,
      matchedBcdKey,
      kind,
      redirectTarget: kind === 'moved' ? feat.redirect_target : undefined,
      redirectTargets: kind === 'split' ? (partialOrSplitTargets ?? feat.redirect_targets ?? []) : undefined,
      hasSnippet,
      snippetFile,
      locations: Array.from(featureToLocations.get(id) || []),
    };

    const updatedRegistries = fix && kind === 'feature' && !hasSnippet ? updateRegistries(rootDir, id, realId) : null;
    if (updatedRegistries) {
      delete pending[id];
      const updatedFiles = [
        path.relative(rootDir, pendingPath),
        ...rewriteFiles(rootDir, guideMdPaths, (s) => replaceFeatureIdInGuideMarkdown(s, id, realId)),
        ...rewriteFiles(rootDir, graderPaths, (s) => replaceFeatureIdInGraderTs(s, id, realId)),
        ...updatedRegistries,
      ];
      const locs = featureToLocations.get(id);
      if (locs) {
        const targetLocs = featureToLocations.get(realId) ?? new Set<string>();
        for (const loc of locs) targetLocs.add(loc);
        featureToLocations.set(realId, targetLocs);
        featureToLocations.delete(id);
      }
      autoGraduated.push({ tmpId: id, realId, matchedBcdKey, updatedFiles });
    } else {
      expiredTemps.push(item);
      hasError = true;
    }
  }

  if (autoGraduated.length > 0) {
    writeJsonFormatted(pendingPath, pending);
  }

  // 4. Scan regular feature IDs for upstream moved/split status
  const changedRegularFeatures: ChangedRegularFeature[] = [];
  for (const [fid, locationsSet] of featureToLocations.entries()) {
    if (fid.startsWith('tmp-')) continue;
    const feat = featuresMap[fid];
    if (!feat || (feat.kind !== 'moved' && feat.kind !== 'split')) continue;
    changedRegularFeatures.push({
      fid,
      kind: feat.kind,
      target: feat.kind === 'moved' ? feat.redirect_target : undefined,
      targets: feat.kind === 'split' ? feat.redirect_targets || [] : undefined,
      locations: Array.from(locationsSet),
    });
    hasError = true;
  }

  // 5. Check for graduated Origin Trial features
  const originTrialsRegistry = readJsonIfExists<Record<string, OriginTrialEntry>>(path.join(featuresDir, 'origin-trials.json')) ?? {};
  const graduatedOriginTrials: GraduatedOriginTrialWithLocations[] = checkOriginTrialGraduations(originTrialsRegistry).map(
    (item) => ({ ...item, locations: Array.from(featureToLocations.get(item.featureId) || []) }),
  );
  if (graduatedOriginTrials.length > 0) hasError = true;

  // 6. Format PR comment for remaining manual items and PR body notes for auto-graduated items
  let commentBody = '';
  if (expiredTemps.length > 0 || changedRegularFeatures.length > 0 || graduatedOriginTrials.length > 0) {
    const sections: string[] = [
      '⚠️ **Action Required**: This automated `web-features` update introduced official feature IDs, platform record shifts (`moved` / `split`), or graduated Origin Trials affecting guidance in this repository.\n',
    ];
    const pushLocations = (locs: string[]) => {
      if (locs.length === 0) return;
      sections.push('  ↳ *Referenced in:*', ...locs.map((loc) => `    - \`${loc}\``));
    };

    if (expiredTemps.length > 0) {
      sections.push('### 1. Graduated Temporary Feature IDs (`tmp-*`)');
      for (const item of expiredTemps) {
        const bcdNote = item.matchedBcdKey ? ` via \`compat_features\` (\`${item.matchedBcdKey}\`)` : '';
        if (item.kind === 'split') {
          sections.push(`- **⚠️ \`${item.tmpId}\` was split upstream into:** \`${item.redirectTargets?.join('`, `')}\`${bcdNote} — inspect affected files to assign appropriate sub-feature ID(s)`);
        } else if (item.kind === 'moved') {
          sections.push(`- **\`${item.tmpId}\` was moved upstream to:** \`${item.redirectTarget}\`${bcdNote}`);
        } else {
          sections.push(`- **\`${item.tmpId}\` → \`${item.realId}\`** (Primary feature available upstream${bcdNote})`);
        }
        if (item.hasSnippet) sections.push(`  ↳ *Action:* Rename or delete \`${item.snippetFile}\``);
        pushLocations(item.locations);
      }
      sections.push('');
    }

    if (changedRegularFeatures.length > 0) {
      sections.push('### 2. Regular Feature Records Split or Moved Upstream');
      for (const item of changedRegularFeatures) {
        sections.push(
          item.kind === 'split'
            ? `- **⚡ \`${item.fid}\` was split upstream into:** \`${item.targets?.join('`, `')}\` — assign appropriate sub-feature ID(s).`
            : `- **\`${item.fid}\` was moved upstream to:** \`${item.target}\` — update reference to target ID.`,
        );
        pushLocations(item.locations);
      }
      sections.push('');
    }

    if (graduatedOriginTrials.length > 0) {
      sections.push('### 3. Graduated Origin Trial Features');
      for (const item of graduatedOriginTrials) {
        sections.push(`- **🎓 \`${item.featureId}\` has graduated** with browser support: ${item.supportedBrowsers.join(', ')}`);
        sections.push('  ↳ *Action:* Remove from `features/origin-trials.json`');
        pushLocations(item.locations);
      }
      sections.push('');
    }

    sections.push('Before merging this PR, please resolve the items flagged above and re-run guide validation checks.');
    commentBody = sections.join('\n');
  }

  const prBodyNotes = autoGraduated.length > 0
    ? [
        '',
        '### Auto-graduated Temporary Feature IDs',
        ...autoGraduated.map((item) => {
          const bcdNote = item.matchedBcdKey ? ` (matched via \`${item.matchedBcdKey}\`)` : '';
          return `- \`${item.tmpId}\` → \`${item.realId}\`${bcdNote}: updated ${item.updatedFiles.map((f) => `\`${f}\``).join(', ')}`;
        }),
      ].join('\n')
    : '';

  return {
    unregisteredSnippetFiles,
    autoGraduated,
    expiredTemps,
    changedRegularFeatures,
    graduatedOriginTrials,
    hasError,
    commentBody,
    prBodyNotes,
  };
}

function logReport(report: ValidationReport): void {
  if (report.unregisteredSnippetFiles.length > 0) {
    console.error('❌ Unregistered temporary feature snippet files found in features/:');
    for (const file of report.unregisteredSnippetFiles) {
      console.error(`  - ${file} (must be registered in features/pending-web-features.json)`);
    }
  }
  if (report.autoGraduated.length > 0) {
    console.log('🤖 Auto-graduated temporary feature IDs:');
    for (const item of report.autoGraduated) {
      console.log(`  - ${item.tmpId} → "${item.realId}" (${item.updatedFiles.join(', ')})`);
    }
  }
  if (report.commentBody) {
    console.log(report.commentBody);
  }
}

function writeGithubOutput(name: string, value: string): void {
  if (!process.env.GITHUB_OUTPUT || !value) return;
  const delimiter = `EOF_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  fs.appendFileSync(process.env.GITHUB_OUTPUT, `${name}<<${delimiter}\n${value}\n${delimiter}\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const fix = process.argv.includes('--fix');
  const report = validateAfterWebFeatureUpdate({ fix });
  logReport(report);
  writeGithubOutput('comment_body', report.commentBody);
  writeGithubOutput('pr_body_notes', report.prBodyNotes);

  if (fix && report.autoGraduated.length > 0) {
    execFileSync(process.execPath, [path.join(path.dirname(fileURLToPath(import.meta.url)), 'generate-feature-to-groups.ts')], {
      stdio: 'inherit',
    });
  }

  if (report.hasError) {
    process.exit(1);
  }
  console.log('✅ All temporary, origin trial, and regular feature IDs are valid and active upstream.');
}
