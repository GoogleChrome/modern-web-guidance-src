import fs from 'node:fs';
import path from 'node:path';
import matter from '@11ty/gray-matter';
import { marked } from 'marked';

import { validateMacros, stripComments, maskComments } from './macros.ts';
import { validateFeature, resolveFeatureId, getBaselineTargetsForGrader, type BaselineTarget } from './baseline.ts';
import { isKnownCategory, CATEGORIES } from './categories.ts';
import { buildHeadingMap } from './headings.ts';
import { features } from 'web-features';
import { stripTmpPrefix } from './feature-parser.ts';
import { rootDir, guidesDir, e2eTasksDir } from './paths.ts';
import { config } from './skills-config.ts';
import { Agents } from '../harness/config.ts';
import {
  getOriginTrialsRegistry,
  getGuideOriginTrials,
  getGuideVolatileFeatures,
  type OriginTrialEntry,
  type OriginTrialMetadata,
  type VolatileFeatureMetadata,
} from './feature-gates.ts';

const REPO_ROOT = rootDir;

export const ProjectStatus = {
  NeedsGuidance: 'Needs guidance',
  NeedsEvals: 'Needs evals',
  NeedsUseCases: 'Needs use cases',
} as const;

export type ProjectStatus = typeof ProjectStatus[keyof typeof ProjectStatus];

/**
 * Orientation guides that provide high-level, cross-cutting guidance
 * across a discipline rather than a single task-based use case.
 */
export const DISCIPLINE_GUIDES = new Set([
  // Category root guides
  'accessibility',
  'css',
  'forms',
  'html',
  'js',
  'performance',
  'privacy',
  'security',
  'webmcp',

  // Named orientation guides
  'browser-ui-theming',
  'color',
  'content-first-noise-reduction',
  'cpp-on-the-web',
  'css-conditionals',
  'css-layout',
  'form-factor-adaptation',
  'guided-navigation',
  'motion',
  'natural-interactions',
  'passkeys',
  'preference-aware-ui',
  'responsive-design',
  'typography',
  'visual-effects',
  'web-components',
]);

/**
 * Returns true if a guide is a discipline-level orientation guide.
 */
export function isDisciplineGuide(name: string, category?: string): boolean {
  return (category !== undefined && name === category) || DISCIPLINE_GUIDES.has(name);
}

export interface PreparedGuide {
  name: string;
  description: string;
  featureIds: string[];
  relativeSubdir: string;
  statusName: ProjectStatus | null;
  originTrials?: OriginTrialMetadata[];
  volatileFeatures?: VolatileFeatureMetadata[];
}

export interface GraduatedOriginTrial {
  featureId: string;
  supportedBrowsers: string[];
}

export function checkOriginTrialGraduations(
  registry: Record<string, OriginTrialEntry> = getOriginTrialsRegistry(),
): GraduatedOriginTrial[] {
  const graduated: GraduatedOriginTrial[] = [];
  for (const featureId of Object.keys(registry)) {
    const resolvedIds = resolveFeatureId(featureId);
    const supportedBrowsers: string[] = [];
    for (const id of resolvedIds) {
      const f = (features as Record<string, any>)[id];
      if (f?.status?.support) {
        for (const [browser, version] of Object.entries(f.status.support)) {
          if (version && version !== '-') {
            supportedBrowsers.push(`${browser} ${version}`);
          }
        }
      }
    }
    if (supportedBrowsers.length > 0) {
      graduated.push({
        featureId,
        supportedBrowsers,
      });
    }
  }
  return graduated;
}

export {
  FEATURE_GATES,
  getOriginTrialsRegistry,
  getVolatileFeaturesRegistry,
  getOriginTrialMetadata,
  getGuideOriginTrials,
  getGuideVolatileFeatures,
  isVolatileActive,
  type FeatureGateSpec,
  type OriginTrialEntry,
  type VolatileFeatureEntry,
  type OriginTrialMetadata,
  type VolatileFeatureMetadata,
} from './feature-gates.ts';


export interface GuideInventoryResult {
  errors: string[];
  hasError: boolean;
  featuresWithActiveUseCases: Set<string>;
  featuresWithAnyUseCases: Set<string>;
  preparedGuides: PreparedGuide[];
  incompleteSubdirs: string[];
}

interface GuideData {
  name?: string;
  description?: string;
  'web-feature-ids'?: string[];
  /** Omit to publish. See DraftState. */
  draft?: unknown;
  'draft-reason'?: string;
  [key: string]: any;
}

/** Why a guide is withheld from distribution. `blocked` requires a `draft-reason`. */
export type DraftState = 'stub' | 'wip' | 'blocked';
const DRAFT_STATES: readonly DraftState[] = ['stub', 'wip', 'blocked'];

/** Parses `draft` / `draft-reason`, throwing on anything else so a bad value can't publish a guide. */
export function parseDraft(data: GuideData, where: string, allowLegacy = false): { draft?: DraftState; draftReason?: string } {
  let { draft } = data;
  const { 'draft-reason': draftReason } = data;
  
  if (draft === undefined) return {};
  if (allowLegacy) {
    if (draft === true) draft = 'wip';
    if (draft === false) return {};
  }
  
  const state = DRAFT_STATES.find(s => s === draft);
  if (!state) {
    if (allowLegacy) return {};
    throw new Error(`${where}: draft must be one of ${DRAFT_STATES.join(', ')} (got ${JSON.stringify(draft)}). Omit it to publish.`);
  }
  
  if (state === 'blocked' && !draftReason?.trim()) {
    if (allowLegacy) return { draft: state, draftReason: 'legacy missing reason' };
    throw new Error(`${where}: draft: blocked needs a draft-reason.`);
  }
  return { draft: state, draftReason };
}

export function isDraftStub(draft: unknown): boolean {
  return draft === 'stub';
}

interface ValidationResult {
  errors: string[];
  data: GuideData;
  body: string;
  filePath: string;
}

/**
 * Evaluates a guide's project status from raw `guide.md` content and the set of relative
 * file paths present in the guide directory (e.g. from a git tree).
 */
export interface GuideMetadata {
  hasGuide: boolean;
  isStub: boolean;
  draft?: DraftState;
  draftReason?: string;
  featureIds: string[];
  title?: string;
}

export function parseGuideMetadata(
  guideContent: string | null | undefined,
  filePath: string = GUIDE_FILE,
  allowLegacyDraft = false
): GuideMetadata {
  const { data = {}, content = '' } = guideContent ? matter(guideContent) : {};
  const hasFrontmatter = Object.keys(data).length > 0 || (guideContent || '').startsWith('---');
  const hasContent = stripAllComments(content).trim().length > 0;
  
  const { draft, draftReason } = parseDraft(data as GuideData, filePath, allowLegacyDraft);
  
  const isStub = hasFrontmatter && (!hasContent || isDraftStub(draft));
  const hasGuide = hasContent && !isDraftStub(draft);
  const featureIds = Array.isArray(data['web-feature-ids']) ? data['web-feature-ids'] : [];

  const title = (typeof data.title === 'string' && data.title.trim()) || extractH1Heading(content);

  return { hasGuide, isStub, draft, draftReason, featureIds, title };
}

export function detectEvals(filePaths: Iterable<string>): { hasGrader: boolean; hasTask: boolean } {
  const relativeFiles = new Set(filePaths);
  const supportedApps = new Set<string>(SUPPORTED_BASE_APPS);
  const targetApps = new Set<string>();
  let hasTasksDir = false;
  for (const file of relativeFiles) {
    if (file.startsWith('tasks/')) hasTasksDir = true;
    const app = /^targets\/([^/]+)\//.exec(file)?.[1];
    if (app && supportedApps.has(app)) targetApps.add(app);
  }
  if (targetApps.size > 0 && !hasTasksDir) {
    const apps = Array.from(targetApps);
    return {
      hasGrader: apps.every(app => relativeFiles.has(`${TARGETS_DIR}/${app}/${GRADER_FILE}`)),
      hasTask: apps.every(app => relativeFiles.has(`${TARGETS_DIR}/${app}/${TASK_FILE}`)),
    };
  }
  return {
    hasGrader: relativeFiles.has(GRADER_FILE),
    hasTask: relativeFiles.has(`tasks/${TASK_FILE}`),
  };
}

export function isEvalFile(relPath: string): boolean {
  return relPath === GRADER_FILE || relPath.startsWith('tasks/') || relPath.startsWith(`${TARGETS_DIR}/`);
}

/**
 * Evaluates whether a pending change to a guide supplies work for its current pipeline stage
 * (`Needs guidance` or `Needs evals`), comparing the guide's inventory on `main` against its
 * state after the pending change.
 */
export function getPendingGuideStage(
  inv: GuideInventory | undefined,
  touchedRelFiles: readonly string[],
  guideMetaAfter?: Pick<GuideMetadata, 'hasGuide' | 'draft'>
): ProjectStatus | null {
  const status = inv ? classifyGuide(inv) : 'stub';
  if (status === 'complete') return null;

  if (status === 'needs-calibration' || status === 'needs-test') {
    return touchedRelFiles.some(isEvalFile) ? ProjectStatus.NeedsEvals : null;
  }

  const hasGuideBefore = inv?.hasGuide ?? false;
  const draftBefore = inv?.draft;
  const hasExpectationsBefore = Boolean(inv?.hasExpectations && !inv?.expectationsEmpty);

  let hasGuideAfter = hasGuideBefore;
  let draftAfter = draftBefore;
  if (guideMetaAfter) {
    hasGuideAfter = guideMetaAfter.hasGuide;
    draftAfter = guideMetaAfter.draft;
  } else if (touchedRelFiles.includes(GUIDE_FILE)) {
    hasGuideAfter = true;
    if (draftBefore === 'wip') draftAfter = undefined;
  }
  const hasExpectationsAfter = hasExpectationsBefore || touchedRelFiles.includes(EXPECTATIONS_FILE);

  const writesGuide = !hasGuideBefore && hasGuideAfter;
  const unblocksGuide = draftBefore === 'blocked' && draftAfter !== 'blocked';
  const advancesWipGuide = draftBefore === 'wip' && touchedRelFiles.includes(GUIDE_FILE) && hasGuideAfter;
  const addsMissingExpectations = !hasExpectationsBefore && hasExpectationsAfter && hasGuideAfter;

  return writesGuide || unblocksGuide || advancesWipGuide || addsMissingExpectations
    ? ProjectStatus.NeedsGuidance
    : null;
}

/**
 * Validate a guide file's frontmatter and content.
 */
export function validateGuide(filePath: string): ValidationResult {
  const errors: string[] = [];
  const relativePath = path.relative(REPO_ROOT, filePath);

  let content: string;
  try {
    content = fs.readFileSync(filePath, 'utf8');
  } catch (e) {
    return {
      errors: [`Could not read file: ${e}`],
      data: {},
      body: '',
      filePath
    };
  }

  const { data: rawData, content: body } = matter(content);
  const data = rawData as GuideData;

  if (!data.name) {
    errors.push(`Missing "name" in frontmatter for ${relativePath}.`);
  } else {
    const dirName = path.basename(path.dirname(filePath));
    if (data.name !== dirName) {
      errors.push(`Guide name "${data.name}" in frontmatter does not match directory name "${dirName}" (${relativePath}).`);
    }
  }

  if (!data.description) {
    errors.push(`Missing "description" in frontmatter for ${relativePath}.`);
  }

  const featureIds = data['web-feature-ids'];
  if (featureIds === undefined) {
    errors.push(
      `Missing "web-feature-ids" in frontmatter for ${relativePath}.`,
    );
  } else if (!Array.isArray(featureIds)) {
    errors.push(`"web-feature-ids" must be an array in ${relativePath}.`);
  } else {
    for (const id of featureIds) {
      const result = validateFeature(id);
      if (!result.isValid) {
        errors.push(`${result.errorMessage} (${relativePath}).`);
      }
    }
  }

  const maskedBody = maskComments(body);
  const isPublished = isGuidePublished(stripAllComments(body).trim().length > 0, data.draft);
  errors.push(...validateCategory(filePath, relativePath));
  errors.push(...validateMacros(maskedBody, relativePath, {
    target: isPublished ? 'devsite' : undefined,
    // Discipline guides may omit web-feature-ids, but features their macros reference must still be listed
    webFeatureIds: Array.isArray(featureIds) ? featureIds : [],
  }));
  errors.push(...validateHtmlTags(maskedBody, relativePath));
  errors.push(...validateHeadingHtmlTags(maskedBody, relativePath));
  errors.push(...validateSecureSrc(maskedBody, relativePath));
  errors.push(...validateCodeFences(body, relativePath));
  errors.push(...validateCallouts(maskedBody, relativePath));
  errors.push(...validateAnchorLinks(maskedBody, relativePath));
  errors.push(...validatePendingGuideRefs(body, relativePath));
  errors.push(...validateGuideTitle(maskedBody, relativePath, data, { requireTitle: true }));
  errors.push(...validateBaselineClaims(maskedBody, relativePath, data));

  return { errors, data, body, filePath };
}

/**
 * Parses expectations.md content into structured sections.
 * Supports both the legacy flat bullet format (all items treated as mustPass)
 * and the new structured format with ## Must pass / ## Must fail / ## App-agnostic rules sections.
 */
export function parseExpectations(content: string): {
  mustPass: string[];
  mustFail: string[];
  appAgnostic: string[];
} {
  const hasStructuredHeadings = /^##\s+(Must pass|Must fail|App-agnostic rules)/im.test(content);

  if (!hasStructuredHeadings) {
    // Legacy format: treat all bullet items as mustPass
    const bullets = content
      .split('\n')
      .map(l => l.trim())
      .filter(l => l.startsWith('- '))
      .map(l => l.slice(2).trim());
    return { mustPass: bullets, mustFail: [], appAgnostic: [] };
  }

  const extract = (heading: string): string[] => {
    const pattern = new RegExp(`^##\\s+${heading}\\s*$`, 'im');
    const match = pattern.exec(content);
    if (!match) return [];
    const start = match.index + match[0].length;
    const rest = content.slice(start);
    const nextHeading = /^##\s/m.exec(rest);
    const section = nextHeading ? rest.slice(0, nextHeading.index) : rest;
    return section
      .split('\n')
      .map(l => l.trim())
      .filter(l => l.startsWith('- '))
      .map(l => l.slice(2).trim());
  };

  return {
    mustPass: extract('Must pass'),
    mustFail: extract('Must fail'),
    appAgnostic: extract('App-agnostic rules'),
  };
}

/**
 * Processes guide inventory entries: validates frontmatter, checks for missing
 * paired files, and collects feature ID sets. Returns structured data for the
 * GitHub sync step without making any API calls.
 */
export function processGuideInventory(guides: GuideInventory[]): GuideInventoryResult {
  const errors: string[] = [];
  let hasError = false;
  const featuresWithActiveUseCases = new Set<string>();
  const featuresWithAnyUseCases = new Set<string>();
  const preparedGuides: PreparedGuide[] = [];
  const incompleteSubdirs: string[] = [];

  for (const inv of guides) {
    const subdir = inv.dir;
    const { hasGuide, hasGrader, hasTask, isDisciplineGuide } = inv;
    const relativeSubdir = path.relative(REPO_ROOT, subdir);

    if (hasGrader !== hasTask) {
      const missingFile = hasGrader ? TASK_FILE : GRADER_FILE;
      const guideHasContent = fs.existsSync(path.join(subdir, GUIDE_FILE)) &&
        matter(fs.readFileSync(path.join(subdir, GUIDE_FILE), 'utf8')).content.trim().length > 0;
      if (guideHasContent) {
        const msg = `❌ Error in ${relativeSubdir}: Missing ${missingFile}. Must have BOTH ${GRADER_FILE} and ${TASK_FILE}.`;
        console.error(msg);
        errors.push(msg);
        hasError = true;
      }
    }

    let guideErrors: string[] = [];
    let guideData: GuideData = {};
    let guideBody = '';

    if (hasGuide || inv.isStub) {
      const validation = validateGuide(getGuideMarkdownPath(inv));
      guideErrors = validation.errors;
      guideData = validation.data;
      guideBody = validation.body;

      if (isDisciplineGuide || inv.isStub) {
        // Discipline guides and stubs don't require the same frontmatter as use cases
        guideErrors = guideErrors.filter(e => !e.includes('Missing "web-feature-ids"') && !e.includes('Missing "description"'));
      }

      if (guideErrors.length > 0) {
        for (const error of guideErrors) {
          const msg = `❌ Error: ${error}`;
          console.error(msg);
          errors.push(msg);
        }
        hasError = true;
      }
    }

    const isIncomplete = !hasGuide && !inv.isStub;
    const featureIds = isIncomplete ? inv.featureIds : (guideData['web-feature-ids'] || []) as string[];
    const status = classifyGuide({ ...inv, hasGuide: guideBody.trim().length > 0 && !isDraftStub(inv.draft) });
    const statusName =
      !isIncomplete &&
      guideErrors.length === 0 &&
      (status === 'stub' || status === 'incomplete' || status === 'needs-expectations')
        ? ProjectStatus.NeedsGuidance
        : null;
    const isActive = isIncomplete || guideErrors.length > 0 || statusName !== null;

    for (const id of featureIds) {
      const normalizedId = stripTmpPrefix(id);
      featuresWithAnyUseCases.add(normalizedId);
      if (isActive) featuresWithActiveUseCases.add(normalizedId);
    }

    if (isIncomplete) {
      incompleteSubdirs.push(relativeSubdir);
      continue;
    }

    if (guideErrors.length > 0) continue;

    preparedGuides.push({
      name: guideData.name!,
      description: guideData.description || '',
      featureIds,
      relativeSubdir,
      statusName,
      originTrials: getGuideOriginTrials(featureIds),
      volatileFeatures: getGuideVolatileFeatures(featureIds),
    });
  }

  return { errors, hasError, featuresWithActiveUseCases, featuresWithAnyUseCases, preparedGuides, incompleteSubdirs };
}

function readFileSafe(filePath: string): string {
  if (fs.existsSync(filePath)) return fs.readFileSync(filePath, 'utf-8');
  return '';
}

export const GUIDE_FILE = 'guide.md';
export const SKILL_FILE = 'SKILL.md';
export const DEMO_FILE = 'demo.html';
export const EXPECTATIONS_FILE = 'expectations.md';
export const NEGATIVE_DEMO_FILE = 'negative-demo.html';
export const GRADER_FILE = 'grader.ts';
export const TASK_FILE = 'task.md';
export const REPORT_FILE = 'report.md';

export const SUPPORTED_BASE_APPS = ['daily-grind', 'devtools-times'] as const;
export type SupportedBaseApp = (typeof SUPPORTED_BASE_APPS)[number];

export function getSupportedBaseApps(): string[] {
  return Array.from(SUPPORTED_BASE_APPS);
}

export const TARGETS_DIR = 'targets';
export const PATCHES_DIR = 'patches';

export type SolutionAgent =
  | typeof Agents.ANTIGRAVITY_CLI
  | typeof Agents.JETSKI_CLI
  | typeof Agents.CLAUDE_CODE
  | typeof Agents.CODEX_CLI;

export function getDefaultSolutionAgent(): typeof Agents.ANTIGRAVITY_CLI | typeof Agents.JETSKI_CLI {
  return process.env.GD_DEV_USE_JETSKI === '1' ? Agents.JETSKI_CLI : Agents.ANTIGRAVITY_CLI;
}

/** Returns the primary solution agent whose patch already exists in targetDir, preferring the default agent. */
function findExistingPrimarySolutionAgent(targetDir?: string): SolutionAgent | undefined {
  if (!targetDir) return undefined;
  const defaultAgent = getDefaultSolutionAgent();
  const fallbackAgent = defaultAgent === Agents.ANTIGRAVITY_CLI ? Agents.JETSKI_CLI : Agents.ANTIGRAVITY_CLI;
  return [defaultAgent, fallbackAgent].find(agent => fs.existsSync(path.join(targetDir, SOLUTION_PATCH_FILES[agent])));
}

export function getActiveSolutionAgents(targetDir?: string): SolutionAgent[] {
  const primary: SolutionAgent = findExistingPrimarySolutionAgent(targetDir) ?? getDefaultSolutionAgent();
  return [primary, Agents.CLAUDE_CODE, Agents.CODEX_CLI];
}

export const SOLUTION_PATCH_FILES: Record<SolutionAgent, string> = {
  [Agents.ANTIGRAVITY_CLI]: path.join(PATCHES_DIR, 'antigravity-solution.patch'),
  [Agents.JETSKI_CLI]: path.join(PATCHES_DIR, 'jetski-solution.patch'),
  [Agents.CLAUDE_CODE]: path.join(PATCHES_DIR, 'claude-solution.patch'),
  [Agents.CODEX_CLI]: path.join(PATCHES_DIR, 'codex-solution.patch'),
};
export const ZERO_PASSRATE_PATCH_FILE = path.join(PATCHES_DIR, 'zero-passrate.patch');

export interface TargetInventory {
  name: string;
  dir: string;
  hasSolution: boolean;
  hasZeroPassrate: boolean;
  hasGrader: boolean;
  hasTask: boolean;
}

export interface GuideInventory {
  dir: string;
  name: string;
  title?: string;
  category: string;
  hasGuide: boolean;
  isStub: boolean;
  hasDemo: boolean;
  hasExpectations: boolean;
  expectationsEmpty: boolean;
  hasNegativeDemo: boolean;
  hasGrader: boolean;
  hasTask: boolean;
  featureIds: string[];
  isDisciplineGuide: boolean;
  draft?: DraftState;
  draftReason?: string;
  /** Whether the guide belongs in dist: has content and no `draft`. */
  isPublished: boolean;
  targets?: TargetInventory[];
}

/**
 * Returns the path to the main markdown file for a guide.
 */
export function getGuideMarkdownPath(inv: GuideInventory): string {
  return path.join(inv.dir, GUIDE_FILE);
}

export interface TaskInfo {
  baseApp: string;
  prompt: string;
  guideDir: string;
  baselineTarget?: BaselineTarget;
  expectedGuides?: string[];
  shouldActivate?: boolean;
  origin?: string;
}

export function resolveTaskGraderPath(taskInfo: Pick<TaskInfo, 'guideDir' | 'baseApp'>, taskName: string): string {
  const targetGraderPath = path.join(taskInfo.guideDir, TARGETS_DIR, taskName, GRADER_FILE);
  if (fs.existsSync(targetGraderPath)) return targetGraderPath;
  const baseAppGraderPath = path.join(taskInfo.guideDir, TARGETS_DIR, taskInfo.baseApp, GRADER_FILE);
  if (fs.existsSync(baseAppGraderPath)) return baseAppGraderPath;
  return path.join(taskInfo.guideDir, GRADER_FILE);
}

/**
 * Builds a map of guide names to task information.
 * Scans all guide directories for `task.md`.
 */
export function getTaskMap(): Map<string, TaskInfo> {
  const taskMap = new Map<string, TaskInfo>();
  if (!fs.existsSync(guidesDir)) return taskMap;

  function processTasks(guideName: string, tasksDir: string, guideDir: string) {
    for (const taskEntry of fs.readdirSync(tasksDir, { withFileTypes: true })) {
      if (taskEntry.isDirectory() || !taskEntry.name.endsWith('.md')) continue;
      const taskFileName = taskEntry.name;
      const taskName = path.basename(taskFileName, '.md');
      const taskPath = path.join(tasksDir, taskFileName);

      const rawContent = readFileSafe(taskPath);
      if (!rawContent) continue;

      const { data, content } = matter(rawContent);

      const firstLine = content.split('\n').find((l: string) => l.trim().startsWith('- '));
      const prompt = firstLine ? firstLine.replace(/^-\s*/, '').trim() : content.trim();

      const info: TaskInfo = {
        baseApp: data?.base_app || 'daily-grind',
        prompt: prompt,
        guideDir: guideDir,
        baselineTarget: 'widely',
      };

      taskMap.set(`${guideName}/${taskName}`, info);
    }
  }

  function processBaseAppTasks(guideName: string, targetsDir: string, guideDir: string) {
    const supportedBaseApps = getSupportedBaseApps();

    for (const entry of fs.readdirSync(targetsDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith('.') || !supportedBaseApps.includes(entry.name)) continue;
      const baseAppName = entry.name;
      const taskPath = path.join(targetsDir, baseAppName, TASK_FILE);

      const rawContent = readFileSafe(taskPath);
      if (!rawContent) continue;

      const { content } = matter(rawContent);
      const firstLine = content.split('\n').find((l: string) => l.trim().startsWith('- '));
      const prompt = firstLine ? firstLine.replace(/^-\s*/, '').trim() : content.trim();

      const info: TaskInfo = {
        baseApp: baseAppName,
        prompt: prompt,
        guideDir: guideDir,
        baselineTarget: 'widely',
      };

      taskMap.set(`${guideName}/${baseAppName}`, info);

      const graderPath = path.join(targetsDir, baseAppName, GRADER_FILE);
      for (const target of getBaselineTargetsForGrader(graderPath)) {
        taskMap.set(`${guideName}/${baseAppName}-${target}`, {
          baseApp: baseAppName,
          prompt: prompt,
          guideDir: guideDir,
          baselineTarget: target,
        });
      }
    }
  }

  const disciplines = fs.readdirSync(guidesDir, { withFileTypes: true })
    .filter(d => d.isDirectory() && !d.name.startsWith('.') && d.name !== 'node_modules')
    .map(d => d.name);

  for (const discipline of disciplines) {
    const disciplineDir = path.join(guidesDir, discipline);
    if (!fs.existsSync(disciplineDir)) continue;

    // Check subdirectories (guides)
    for (const entry of fs.readdirSync(disciplineDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const guideName = entry.name;
      const targetsDir = path.join(disciplineDir, guideName, TARGETS_DIR);
      const tasksDir = path.join(disciplineDir, guideName, 'tasks');
      if (fs.existsSync(targetsDir)) {
        processBaseAppTasks(guideName, targetsDir, path.join(disciplineDir, guideName));
      }
      if (fs.existsSync(tasksDir)) {
        processTasks(guideName, tasksDir, path.join(disciplineDir, guideName));
      }
    }
  }
  return taskMap;
}

const VALID_BASELINE_TARGETS = new Set<BaselineTarget>(['widely', 'newly', 'limited']);

/**
 * Builds a map of multi-guide E2E tasks discovered under `e2e-tasks/<task-id>/task.md`.
 * Keys follow `${taskId}/${baseApp}` so they reuse the existing suite directory layout
 * (`<runNumber>/<taskId>/<baseApp>/<guided|unguided>`) and `resolveTaskGraderPath`.
 */
export function getE2ETaskMap(dir: string = e2eTasksDir): Map<string, TaskInfo> {
  const taskMap = new Map<string, TaskInfo>();
  if (!fs.existsSync(dir)) return taskMap;

  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    const taskDir = path.join(dir, entry.name);
    const taskPath = path.join(taskDir, TASK_FILE);
    const rawContent = readFileSafe(taskPath);
    if (!rawContent) continue;

    const { data, content } = matter(rawContent);
    const taskId = typeof data?.id === 'string' && data.id.trim() ? data.id.trim() : entry.name;
    const baseApp = typeof data?.base_app === 'string' && data.base_app.trim() ? data.base_app.trim() : '';
    if (!baseApp) {
      throw new Error(`E2E task ${taskPath} is missing required frontmatter field "base_app".`);
    }

    const prompt = content.trim();
    if (!prompt) {
      throw new Error(`E2E task ${taskPath} has an empty prompt body.`);
    }

    const expectedGuides = Array.isArray(data?.expected_guides)
      ? data.expected_guides.filter((g: unknown): g is string => typeof g === 'string' && g.trim().length > 0).map((g: string) => g.trim())
      : [];
    const shouldActivate = typeof data?.should_activate === 'boolean' ? data.should_activate : true;
    const rawTarget = typeof data?.baseline_target === 'string' ? data.baseline_target.trim() : 'widely';
    if (!VALID_BASELINE_TARGETS.has(rawTarget as BaselineTarget)) {
      throw new Error(`E2E task ${taskPath} has invalid baseline_target "${rawTarget}".`);
    }

    const info: TaskInfo = {
      baseApp,
      prompt,
      guideDir: taskDir,
      baselineTarget: rawTarget as BaselineTarget,
      expectedGuides,
      shouldActivate,
      ...(typeof data?.origin === 'string' && data.origin.trim() ? { origin: data.origin.trim() } : {}),
    };

    taskMap.set(`${taskId}/${baseApp}`, info);
  }

  return taskMap;
}

/**
 * Returns a combined task map covering both per-guide tasks (`guides/`) and E2E tasks (`e2e-tasks/`).
 */
export function getAllTaskMap(): Map<string, TaskInfo> {
  const combined = getTaskMap();
  for (const [key, info] of getE2ETaskMap()) {
    combined.set(key, info);
  }
  return combined;
}

/**
 * Strips both {# ... #} macro comments and <!-- ... --> HTML comments.
 */
export function stripAllComments(content: string): string {
  return stripComments(content).replace(/<!--[\s\S]*?-->/g, '');
}

export function isGuidePublished(hasContent: boolean, draft: unknown): boolean {
  return Boolean(hasContent && !isDraftStub(draft) && !draft);
}

export function stripLeadingH1(markdown: string): string {
  return markdown.trim().replace(/^#\s+[^\n]*\n?/, "").trim();
}

export function inventoryGuide(dir: string, options?: { useTargetEvals?: boolean }): GuideInventory {
  const name = path.basename(dir);
  const category = path.basename(path.dirname(dir));

  const expectationsContent = readFileSafe(path.join(dir, EXPECTATIONS_FILE));
  const hasExpectations = fs.existsSync(path.join(dir, EXPECTATIONS_FILE));

  const guideFilePath = path.join(dir, GUIDE_FILE);
  const guideContent = readFileSafe(guideFilePath);
  const meta = parseGuideMetadata(guideContent, guideFilePath);
  const isStub = meta.isStub;
  const hasGuide = meta.hasGuide;
  const isPublished = hasGuide && !meta.draft;
  const draft = meta.draft;
  const draftReason = meta.draftReason;
  const featureIds = meta.featureIds;

  const targetsDir = path.join(dir, TARGETS_DIR);
  const hasTargets = fs.existsSync(targetsDir) && fs.statSync(targetsDir).isDirectory();
  const tasksDir = path.join(dir, 'tasks');
  const hasTasksDir = fs.existsSync(tasksDir) && fs.statSync(tasksDir).isDirectory();
  const useTargets = !!(options?.useTargetEvals || (hasTargets && !hasTasksDir));
  const targets: TargetInventory[] = [];

  const hasDemo = readFileSafe(path.join(dir, DEMO_FILE)).length > 0;
  let hasNegativeDemo = false;
  let hasGrader = false;
  let hasTask = false;

  if (useTargets) {
    const supportedBaseApps = getSupportedBaseApps();
    const appsToInventory = options?.useTargetEvals
      ? supportedBaseApps
      : (fs.existsSync(targetsDir)
          ? fs.readdirSync(targetsDir, { withFileTypes: true })
              .filter(e => e.isDirectory() && !e.name.startsWith('.') && supportedBaseApps.includes(e.name))
              .map(e => e.name)
          : []);

    for (const baseApp of appsToInventory) {
      const targetDir = path.join(targetsDir, baseApp);
      const exists = fs.existsSync(targetDir) && fs.statSync(targetDir).isDirectory();
      const hasPrimarySolution = findExistingPrimarySolutionAgent(targetDir) !== undefined;
      const appInv: TargetInventory = {
        name: baseApp,
        dir: targetDir,
        hasSolution: exists &&
          hasPrimarySolution &&
          fs.existsSync(path.join(targetDir, SOLUTION_PATCH_FILES[Agents.CLAUDE_CODE])) &&
          fs.existsSync(path.join(targetDir, SOLUTION_PATCH_FILES[Agents.CODEX_CLI])),
        hasZeroPassrate: exists && fs.existsSync(path.join(targetDir, ZERO_PASSRATE_PATCH_FILE)),
        hasGrader: exists && fs.existsSync(path.join(targetDir, GRADER_FILE)),
        hasTask: exists && fs.existsSync(path.join(targetDir, TASK_FILE)),
      };
      targets.push(appInv);
    }

    if (targets.length > 0) {
      hasGrader = targets.every((a) => a.hasGrader);
      hasTask = targets.every((a) => a.hasTask);
    }
  } else {
    hasNegativeDemo = fs.existsSync(path.join(dir, NEGATIVE_DEMO_FILE));
    hasGrader = fs.existsSync(path.join(dir, GRADER_FILE));
    hasTask = fs.existsSync(path.join(dir, 'tasks', TASK_FILE));
  }

  return {
    dir,
    name,
    title: meta.title,
    category,
    hasGuide,
    isStub,
    hasDemo,
    hasExpectations,
    expectationsEmpty: hasExpectations && expectationsContent.trim().length === 0,
    hasNegativeDemo,
    hasGrader,
    hasTask,
    isDisciplineGuide: isDisciplineGuide(name, category),
    featureIds,
    draft,
    draftReason,
    isPublished,
    targets: useTargets ? targets : undefined,
  };
}

export type GuideStatus = 'complete' | 'needs-test' | 'needs-calibration' | 'needs-expectations' | 'stub' | 'incomplete';

export function classifyGuide(
  inv: Pick<GuideInventory, 'hasGuide'> & Partial<Omit<GuideInventory, 'hasGuide'>>
): GuideStatus {
  if (inv.isStub) return 'stub';
  if (!inv.hasGuide || inv.draft) return 'incomplete';
  if (!inv.hasExpectations || inv.expectationsEmpty) return 'needs-expectations';

  // Gen 2 guides store per-app eval artifacts under targets/<base_app>/; require all targets to be complete.
  if (inv.targets && inv.targets.length > 0) {
    if (!inv.targets.every(t => t.hasSolution && t.hasZeroPassrate && t.hasGrader)) return 'needs-calibration';
    if (!inv.targets.every(t => t.hasTask)) return 'needs-test';
    return 'complete';
  }

  // Gen 1 guides store root grader.ts and tasks/task.md (or pre-aggregated booleans from detectEvals).
  if (!inv.hasGrader) return 'needs-calibration';
  if (!inv.hasTask) return 'needs-test';
  return 'complete';
}

export function isBundledGuide(inv: Pick<GuideInventory, 'category' | 'name' | 'isPublished'>): boolean {
  const excluded = config.monoskill.excludeFromBundling || [];
  return inv.isPublished && !excluded.includes(inv.category) && !excluded.includes(inv.name);
}

export function scanAllGuides(scanDir = guidesDir): GuideInventory[] {
  const guides: GuideInventory[] = [];

  if (!fs.existsSync(scanDir)) return guides;

  const categories = fs.readdirSync(scanDir, { withFileTypes: true })
     .filter(d => d.isDirectory() && !d.name.startsWith('.') && d.name !== 'node_modules')
     .map(d => d.name);

  for (const category of categories) {
    const categoryDir = path.join(scanDir, category);
    if (!fs.existsSync(categoryDir)) continue;

    // Scan subdirectories
    for (const entry of fs.readdirSync(categoryDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      guides.push(inventoryGuide(path.join(categoryDir, entry.name)));
    }
  }
  return guides;
}

let cachedGuidesMap: Map<string, GuideInventory> | null = null;

export function getGuidesMap(): Map<string, GuideInventory> {
  if (!cachedGuidesMap) {
    const allItems = scanAllGuides();
    cachedGuidesMap = new Map(allItems.map(g => [g.name, g]));
  }
  return cachedGuidesMap;
}

export function resetGuidesMap() {
  cachedGuidesMap = null;
}

// Safe typographic inline tags that don't represent interactive elements or cause layout breakage.
const ALLOWED_HTML_TAGS = new Set(['kbd', 'br', 'wbr']);

interface HtmlValidationState {
  offset: number;
}

export function validateHtmlTags(body: string, relativePath: string): string[] {
  const errors: string[] = [];

  try {
    const tokens = marked.lexer(body);
    const state: HtmlValidationState = { offset: 0 };
    findInvalidHtmlTokens(tokens, errors, relativePath, body, state);
  } catch (e) {
    errors.push(`Failed to parse markdown with marked lexer for HTML validation in ${relativePath}: ${e}`);
  }

  return errors;
}

function findInvalidHtmlTokens(
  tokens: any[],
  errors: string[],
  relativePath: string,
  content: string,
  state: HtmlValidationState = { offset: 0 },
) {
  for (const token of tokens) {
    if (token.type === 'html') {
      const raw = token.raw.trim();

      // Allow HTML comments
      if (raw.startsWith('<!--') && raw.endsWith('-->')) {
        continue;
      }

      // Parse tag name
      const match = raw.match(/^<\/?([a-zA-Z0-9:-]+)(?:\s+[^>]*)?\/?>$/);
      if (match) {
        const tagName = match[1].toLowerCase();
        if (!ALLOWED_HTML_TAGS.has(tagName)) {
          // Find line number in content using running offset
          let offset = content.indexOf(token.raw, state.offset);
          if (offset === -1) {
            offset = content.indexOf(token.raw);
          }
          if (offset !== -1) {
            state.offset = offset + token.raw.length;
          }
          const line = offset !== -1 ? content.slice(0, offset).split('\n').length : -1;
          const lineSuffix = line !== -1 ? ` on line ${line}` : '';
          errors.push(`Unescaped HTML tag <${tagName}> found${lineSuffix} in ${relativePath}. Use backticks or escape angle brackets if it is a tag name reference.`);
        }
      } else {
        // If it does not match a standard tag, but is still parsed as HTML token, warn/fail
        let offset = content.indexOf(token.raw, state.offset);
        if (offset === -1) {
          offset = content.indexOf(token.raw);
        }
        if (offset !== -1) {
          state.offset = offset + token.raw.length;
        }
        const line = offset !== -1 ? content.slice(0, offset).split('\n').length : -1;
        const lineSuffix = line !== -1 ? ` on line ${line}` : '';
        errors.push(`Potentially invalid or unescaped HTML block/tag "${raw}" found${lineSuffix} in ${relativePath}.`);
      }
    }

    if (token.tokens) {
      findInvalidHtmlTokens(token.tokens, errors, relativePath, content, state);
    }
    if (token.items) {
      for (const item of token.items) {
        if (item.tokens) {
          findInvalidHtmlTokens(item.tokens, errors, relativePath, content, state);
        }
      }
    }
  }
}

/**
 * Extracts all top-level H1 heading texts from markdown content using AST parsing.
 * Headings inside code blocks are ignored.
 */
export function extractAllH1Headings(markdown: string): string[] {
  if (!markdown || !markdown.trim()) {
    return [];
  }
  try {
    const tokens = marked.lexer(markdown);
    const headings: string[] = [];
    for (const token of tokens) {
      if (token.type === 'heading' && token.depth === 1) {
        const text = token.text.trim();
        if (text.length > 0) {
          headings.push(text);
        }
      }
    }
    return headings;
  } catch {
    return [];
  }
}

/**
 * Extracts the first top-level H1 heading text from markdown content using AST parsing.
 * Headings inside code blocks are ignored.
 * Returns undefined if no top-level H1 heading is found.
 */
export function extractH1Heading(markdown: string): string | undefined {
  const headings = extractAllH1Headings(markdown);
  return headings.length > 0 ? headings[0] : undefined;
}

export const VAGUE_H1_TITLES = new Set(['overview', 'introduction', 'guide', 'title']);

export const REDUNDANT_GUIDE_SUFFIX_PATTERN = /\bguide\s*$/i;

/**
 * Validates headings in a guide body, flagging vague top-level H1 headings and redundant trailing "Guide".
 */
export function validateHeadings(body: string, relativePath: string, data?: GuideData): string[] {
  const errors: string[] = [];

  if (data?.title) {
    const titleStr = String(data.title).trim();
    if (VAGUE_H1_TITLES.has(titleStr.toLowerCase())) {
      errors.push(`Vague title "${data.title}" in frontmatter for ${relativePath}. Use a descriptive title instead.`);
    } else if (REDUNDANT_GUIDE_SUFFIX_PATTERN.test(titleStr)) {
      errors.push(`Redundant trailing "Guide" in frontmatter title "${data.title}" for ${relativePath}. Strip the trailing "Guide".`);
    }
  }

  const headings = extractAllH1Headings(body);
  for (const title of headings) {
    if (VAGUE_H1_TITLES.has(title.toLowerCase())) {
      errors.push(`Vague H1 heading "# ${title}" in ${relativePath}. Use a descriptive title instead.`);
    } else if (REDUNDANT_GUIDE_SUFFIX_PATTERN.test(title)) {
      errors.push(`Redundant trailing "Guide" in H1 heading "# ${title}" for ${relativePath}. Strip the trailing "Guide".`);
    }
  }

  return errors;
}

const PENDING_GUIDE_REF_PATTERN = /\{#\s*PENDING_GUIDE_REF:([\s\S]*?)#\}/g;
const GUIDE_REF_SLUG_PATTERN = /GUIDE_REF\(\s*["']([^"']+)["']\s*\)/g;

/**
 * A `{# PENDING_GUIDE_REF: … {{ GUIDE_REF("slug") }} … #}` comment parks a link to a guide
 * that isn't published yet. Once the target is published, the wrapper must be removed so
 * the link goes live; a typo'd or missing slug is also an error.
 */
export function validatePendingGuideRefs(body: string, relativePath: string): string[] {
  const errors: string[] = [];
  const guides = getGuidesMap();
  for (const [, inner] of body.matchAll(PENDING_GUIDE_REF_PATTERN)) {
    const slugs = [...inner.matchAll(GUIDE_REF_SLUG_PATTERN)].map(m => m[1]);
    if (slugs.length === 0) {
      errors.push(`PENDING_GUIDE_REF comment in ${relativePath} contains no {{ GUIDE_REF("…") }}.`);
    }
    for (const slug of slugs) {
      const target = guides.get(slug);
      if (!target) {
        errors.push(`PENDING_GUIDE_REF in ${relativePath} references unknown guide "${slug}".`);
      } else if (target.isPublished) {
        errors.push(`"${slug}" is now published. In ${relativePath}, remove the {# PENDING_GUIDE_REF: … #} wrapper to restore the link.`);
      }
    }
  }
  return errors;
}

export const GITHUB_ALERT_TYPES = ['NOTE', 'TIP', 'IMPORTANT', 'WARNING', 'CAUTION'] as const;
export type GithubAlertType = typeof GITHUB_ALERT_TYPES[number];

export function isGithubAlertType(type: string): type is GithubAlertType {
  return (GITHUB_ALERT_TYPES as readonly string[]).includes(type);
}

export const ALERT_MARKER_PATTERN = /^> ?\[!(\w+)\]/;
export const BOLD_CALLOUT_PATTERN = new RegExp(`^> ?\\*\\*(${GITHUB_ALERT_TYPES.join('|')})(?::\\*\\*|\\*\\*:)`, 'i');

/**
 * Callouts must use GitHub alert syntax (`> [!NOTE]`) with a known type, so the
 * static-site build can map them to DevSite notices.
 */
export function validateCallouts(body: string, relativePath: string): string[] {
  const errors: string[] = [];
  marked.walkTokens(marked.lexer(body), token => {
    if (token.type !== 'blockquote') return;
    const alertType = token.raw.match(ALERT_MARKER_PATTERN)?.[1];
    if (alertType && !isGithubAlertType(alertType.toUpperCase())) {
      errors.push(`Unsupported alert type "[!${alertType}]" in ${relativePath}. Use one of: ${GITHUB_ALERT_TYPES.join(', ')}.`);
    }
    const boldLabel = token.raw.match(BOLD_CALLOUT_PATTERN)?.[1];
    if (boldLabel) {
      errors.push(`Bold callout "> **${boldLabel}:**" in ${relativePath}. Use GitHub alert syntax instead: "> [!${boldLabel.toUpperCase()}]".`);
    }
  });
  return errors;
}

/**
 * Validates that a non-stub guide has either a frontmatter title or an explicit H1 heading,
 * and that any H1 heading is not vague.
 */
export function validateGuideTitle(body: string, relativePath: string, data?: GuideData, options?: { requireTitle?: boolean }): string[] {
  const errors = validateHeadings(body, relativePath, data);
  const isStub = stripAllComments(body).trim().length === 0 || isDraftStub(data?.draft);

  if (options?.requireTitle && !isStub) {
    const hasH1 = Boolean(extractH1Heading(body));
    const hasTitle = Boolean(data?.title?.toString().trim());
    if (!hasTitle && !hasH1) {
      errors.push(`Missing H1 heading or frontmatter "title" in non-stub guide ${relativePath}.`);
    }
  }

  return errors;
}

// Patterns that indicate hardcoded Baseline availability claims
export const HARDCODED_BASELINE_PATTERNS = [
  /\bBaseline\s+(?:widely|newly|limited)\s+available\b/i,
  /\bBaseline\s+limited\s+availability\b/i,
  /\bBaseline\s+\d{4}\b/i,
  /\bBaseline\s+since\s+(?:[A-Z][a-z]+\s+\d{4}|\d{4}-\d{2}-\d{2}|\d{4})\b/i,
  /\b(?:is|are|was|were)\s+(?:all\s+)?Baseline\s+(?:widely|newly|limited)\b/i,
  /\b(?:is|are|was|were)\s+(?:all\s+)?Baseline\b/i,
  /\bnot\s+(?:yet\s+)?Baseline\s+(?:widely|newly|limited)?\b/i,
  /\bwidely\s+supported\s*\(\s*Baseline\b/i,
];

// Patterns that are legitimate non-status uses to ignore even if they match partially
export const LEGITIMATE_BASELINE_EXCLUSIONS = [
  /\bbaseline\s+targets?\b/i,
  /\bbaseline\s+styles?\b/i,
  /\bbaseline\s+styling\b/i,
  /\bbaseline\s+performance\b/i,
  /\bbaseline\s+hygiene\b/i,
  /\bbaseline\s+metrics?\b/i,
  /\bbaseline\s+profile\b/i,
  /\bbaseline\s+support\b/i,
  /\bbaseline\s+requirement\b/i,
  /\bbaseline\s+best\s+practices?\b/i,
  /\balphabetic\s+baseline\b/i,
  /\btext\s+baseline\b/i,
  /\bfont\s+baseline\b/i,
  /\bvertical-align:\s*baseline\b/i,
  /\balignment-baseline\b/i,
  /\bdominant-baseline\b/i,
  /\breset\s+.*\bto\s+(?:its\s+)?baseline\b/i,
  /\bclone\s+the\s+baseline\b/i,
  /\bestablish\s+(?:a\s+)?baseline\b/i,
  /\bmeasure\s+(?:a\s+)?baseline\b/i,
];

/**
 * Validates that guide markdown does not contain hardcoded Baseline availability claims,
 * ensuring authors use {{ BASELINE_STATUS("feature-id") }} macros instead.
 */
export function validateBaselineClaims(body: string, relativePath: string, data?: GuideData): string[] {
  const isStub = stripAllComments(body).trim().length === 0 || isDraftStub(data?.draft);
  if (isStub) {
    return [];
  }

  const errors: string[] = [];
  const lines = body.split('\n');
  let inCodeBlock = false;

  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (trimmed.startsWith('```') || trimmed.startsWith('~~~')) {
      inCodeBlock = !inCodeBlock;
      return;
    }
    if (inCodeBlock) return;

    // Ignore macro lines
    if (line.includes('{{ BASELINE_STATUS') || line.includes('{{ FEATURE')) return;

    // Check for hardcoded baseline claim
    for (const pattern of HARDCODED_BASELINE_PATTERNS) {
      if (pattern.test(line)) {
        const isExcluded = LEGITIMATE_BASELINE_EXCLUSIONS.some(ex => ex.test(line));
        if (!isExcluded) {
          errors.push(
            `Hardcoded Baseline availability claim found on line ${idx + 1} in ${relativePath}: "${trimmed}". Use {{ BASELINE_STATUS("feature-id") }} macro instead.`
          );
          break;
        }
      }
    }
  });

  return errors;
}

/**
 * Validates that a guide located inside guides/ resides in a recognized category directory.
 */
export function validateCategory(filePath: string, relativePath: string): string[] {
  const errors: string[] = [];
  const relToGuides = path.relative(guidesDir, filePath);
  if (!relToGuides.startsWith('..') && !path.isAbsolute(relToGuides)) {
    const parts = relToGuides.split(path.sep);
    if (parts.length >= 2) {
      const category = parts[0];
      if (!isKnownCategory(category)) {
        errors.push(`Unknown category "${category}" for guide ${relativePath}. Registered categories: ${CATEGORIES.map(c => c.slug).join(', ')}.`);
      }
    }
  }
  return errors;
}

/**
 * Validates that headings do not contain unescaped HTML tags (e.g. `## Using <dialog>`).
 * Tags must be wrapped in backticks to prevent DevSite TOC / HTML rendering corruption.
 */
export function validateHeadingHtmlTags(body: string, relativePath: string): string[] {
  const errors: string[] = [];
  const tokens = marked.lexer(body);
  marked.walkTokens(tokens, token => {
    if (token.type === 'heading') {
      const textWithoutCode = token.raw.replace(/`[^`]*`/g, '');
      const match = textWithoutCode.match(/<([a-zA-Z0-9:-]+)(?:\s+[^>]*)?\/?>/);
      if (match) {
        errors.push(`Unescaped HTML tag <${match[1]}> in heading "${token.text}" in ${relativePath}. Wrap tag names in backticks.`);
      }
    }
  });
  return errors;
}

/**
 * Validates that `src="..."` attributes do not use insecure HTTP URLs outside of code blocks.
 */
export function validateSecureSrc(body: string, relativePath: string): string[] {
  const errors: string[] = [];
  const textWithoutCode = body
    .replace(/```[\s\S]*?```/g, '')
    .replace(/~~~[\s\S]*?~~~/g, '')
    .replace(/`[^`]*`/g, '');
  const httpMatches = textWithoutCode.match(/src=["']http:\/\/[^"']+/g);
  if (httpMatches) {
    for (const m of httpMatches) {
      errors.push(`Insecure HTTP url in ${m} in ${relativePath}. Use HTTPS instead.`);
    }
  }
  return errors;
}

/**
 * Validates code fence indentation and ensures all code fences are properly closed.
 */
export function validateCodeFences(body: string, relativePath: string): string[] {
  const errors: string[] = [];
  const lines = body.split('\n');
  let openFence: { indent: string; char: string; length: number; line: number } | null = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const match = line.match(/^([ \t]*)(`{3,}|~{3,})/);
    if (!openFence) {
      if (match) {
        openFence = { indent: match[1], char: match[2][0], length: match[2].length, line: i + 1 };
      }
    } else {
      const closeMatch = line.match(/^([ \t]*)(`{3,}|~{3,})[ \t]*$/);
      if (closeMatch && closeMatch[2][0] === openFence.char && closeMatch[2].length >= openFence.length) {
        if (closeMatch[1] !== openFence.indent) {
          errors.push(`Closing code fence indentation (${closeMatch[1].length} spaces on line ${i + 1}) does not match opening fence (${openFence.indent.length} spaces on line ${openFence.line}) in ${relativePath}.`);
        }
        openFence = null;
      }
    }
  }
  if (openFence) {
    errors.push(`Unclosed code fence opened on line ${openFence.line} in ${relativePath}.`);
  }
  return errors;
}

/**
 * Validates that all internal page `#anchor` links resolve to headings present on the page.
 */
export function validateAnchorLinks(body: string, relativePath: string): string[] {
  const errors: string[] = [];
  const { headingMap } = buildHeadingMap(body);
  const anchorMatches = body.matchAll(/\[([^\]]+)\]\(#([^)]+)\)/g);
  for (const match of anchorMatches) {
    const fragment = match[2];
    const resolved = headingMap.get(fragment) ?? headingMap.get(fragment.replace(/-/g, '_'));
    if (!resolved) {
      errors.push(`Unresolved anchor "#${fragment}" in ${relativePath}. No matching heading found on this page.`);
    }
  }
  return errors;
}


