// @ts-check
/**
 * @fileoverview Pure, DOM-free model for the Legacy Code Scan (`legacy-scan/`) dashboard page.
 * Supports both the anonymous public tier (`tier: 'public'`, shipping + candidate rules) and the
 * signed-in Googler tier (`tier: 'signed-in'`, full 177-rule funnel, work-queue stages, and
 * per-finding GitHub pointers).
 */

/** @typedef {{ readonly value: number, readonly lower: number, readonly upper: number }} WilsonEstimate */

/**
 * @typedef {{
 *   readonly n: number,
 *   readonly legit: number,
 *   readonly staticMatcher: WilsonEstimate,
 *   readonly kept: number,
 *   readonly keptLegit: number,
 *   readonly postVerifier: WilsonEstimate,
 *   readonly legitDropped: number,
 *   readonly nonLegitDropped: number,
 *   readonly judgeDisagreements?: number
 * }} JudgedSample
 */

/**
 * @typedef {{
 *   readonly ruleHash: string,
 *   readonly commit: string,
 *   readonly date: string,
 *   readonly matchesMainOrPr: boolean,
 *   readonly changedSinceMeasuredNote: string | null
 * }} RuleProvenance
 */

/**
 * @typedef {{
 *   readonly keepWhen: readonly string[],
 *   readonly dropWhen: readonly string[]
 * }} VerifierRubricSummary
 */

/**
 * @typedef {{
 *   readonly staticPrecision: number,
 *   readonly postVerifierPrecision: number,
 *   readonly n: number,
 *   readonly wave: string | null,
 *   readonly date: string
 * }} TrailPoint
 */

/**
 * @typedef {{
 *   readonly ruleId?: string,
 *   readonly deckId: string,
 *   readonly checkedDate: string,
 *   readonly gradedWave: string,
 *   readonly currentWave: string | null,
 *   readonly waveMatchesCurrentMeasurement: boolean,
 *   readonly ruleHashMatchesCurrentMeasurement: boolean,
 *   readonly totalGradedDrops: number,
 *   readonly humanRightCount: number,
 *   readonly humanNonTargetCount: number,
 *   readonly overturnedPanel: boolean,
 *   readonly gradedWaveTotalN: number,
 *   readonly gradedWavePanelStaticLegit: number,
 *   readonly gradedWavePanelStaticPrecision: number,
 *   readonly gradedWavePanelStaticWilson95?: { readonly lower: number, readonly upper: number },
 *   readonly gradedWaveWithHumanStaticLegit: number,
 *   readonly gradedWaveWithHumanStaticPrecision: number,
 *   readonly gradedWaveWithHumanStaticWilson95: { readonly lower: number, readonly upper: number }
 * }} HumanRuleCalibration
 */

/**
 * @typedef {{
 *   readonly guideId?: string,
 *   readonly detection: string,
 *   readonly modernFeature: string | null,
 *   readonly targetSubPattern: string | null,
 *   readonly replaces: readonly string[],
 *   readonly doesNotReplace: readonly string[],
 *   readonly falsePositiveTraps: readonly string[]
 * }} GuideTriageDetail
 */

/**
 * @typedef {{
 *   readonly type: 'ledger' | 'matcher-commit',
 *   readonly date: string,
 *   readonly title: string,
 *   readonly description?: string,
 *   readonly citation?: string,
 *   readonly from?: string,
 *   readonly to?: string,
 *   readonly publicCommitSha?: string,
 *   readonly commitSha?: string
 * }} TimelineEntry
 */

/**
 * @typedef {{
 *   readonly cardId: string,
 *   readonly waveFile: string,
 *   readonly repo: string,
 *   readonly commit: string,
 *   readonly file: string,
 *   readonly line: number,
 *   readonly fileFindingsAtMeasurement: readonly number[],
 *   readonly githubUrl: string,
 *   readonly rawUrl: string,
 *   readonly consensusVerdict: string,
 *   readonly isLegitConsensus: boolean,
 *   readonly verifierDecision: 'KEEP' | 'DROP' | null,
 *   readonly disagreed: boolean,
 *   readonly humanVerdict: string | null
 * }} FindingPointer
 */

/**
 * @typedef {{
 *   readonly id: string,
 *   readonly guideId: string,
 *   readonly guideLink: string,
 *   readonly publicStatus: 'qualified' | 'experimental',
 *   readonly isShippingOnMain: boolean,
 *   readonly isCandidate: boolean,
 *   readonly candidatePr: number | null,
 *   readonly summary: string,
 *   readonly verifierRubric: VerifierRubricSummary | null,
 *   readonly barApplied: 'standard' | 'rare-pattern' | 'too-few' | 'not-judged' | 'insufficient-n' | 'unjudged',
 *   readonly smallSample: boolean,
 *   readonly clearsQualificationBar?: boolean,
 *   readonly barDisposition: 'clears' | 'clears-bar' | 'fails-bar' | 'too-few-findings' | 'not-judged',
 *   readonly heldOutYield: number,
 *   readonly provenance: RuleProvenance,
 *   readonly judged: JudgedSample | null,
 *   readonly measurementStatus?: 'judged' | 'has findings, not judged' | 'hasFindingsNotJudged' | 'too few to measure' | 'tooFewToMeasure' | 'zero',
 *   readonly statusDisposition?: 'agrees' | 'scope-hold' | 'owner-declined' | 'disagrees',
 *   readonly wave?: string | null,
 *   readonly ruleWritingYield?: number,
 *   readonly yieldFlag?: 'ok' | 'common-rw-rare-ho' | 'rare-on-both' | 'zero-both' | 'zero-rw' | 'zero-ho',
 *   readonly ledgerNote?: string | null,
 *   readonly disagreement?: string | null,
 *   readonly humanCalibration?: HumanRuleCalibration | null,
 *   readonly trail?: readonly TrailPoint[],
 *   readonly triage?: GuideTriageDetail | null,
 *   readonly timeline?: readonly TimelineEntry[]
 * }} LegacyScanRule
 */

/**
 * @typedef {{
 *   readonly stubs: readonly string[],
 *   readonly untriaged: readonly string[],
 *   readonly triaged: readonly string[],
 *   readonly detection: Readonly<Record<string, string>>,
 *   readonly backlog: readonly string[],
 *   readonly retired: readonly { readonly guideId: string, readonly reason: string }[]
 * }} ExplorerGuides
 */

/**
 * @typedef {{
 *   readonly postVerifierPrecision: number,
 *   readonly standard: { readonly minN: number, readonly staticMatcherPrecision: number },
 *   readonly rarePattern: { readonly minN: number, readonly staticMatcherPrecision: number }
 * }} BarThresholds
 */

/**
 * @typedef {{
 *   readonly qualifiedRules: number,
 *   readonly qualifiedGuides: number,
 *   readonly shippingRules: number,
 *   readonly shippingGuides: number,
 *   readonly shippingClearingBarRules?: number,
 *   readonly shippingBelowBarRules?: number,
 *   readonly candidateRules: number,
 *   readonly candidateGuides: number,
 *   readonly candidatePr: number | null,
 *   readonly experimentalRules: number,
 *   readonly totalActiveRules: number,
 *   readonly judgedRules: number,
 *   readonly clearingBarRules: number,
 *   readonly totalFeatureGuides?: number,
 *   readonly publishedFeatureGuides?: number
 * }} HeadlineCounts
 */

/**
 * @typedef {{
 *   readonly headMoved: boolean,
 *   readonly guidanceHeadMoved: boolean,
 *   readonly internalHeadMoved: boolean,
 *   readonly staleRubricCount: number,
 *   readonly staleRuleIds: readonly string[],
 *   readonly unacknowledgedRegressions: number,
 *   readonly snapshotCommits: { readonly guidance: string, readonly internal: string },
 *   readonly currentHeads: { readonly guidance: string, readonly internal: string }
 * }} LocalServerFreshness
 */

/**
 * @typedef {{
 *   readonly totalCards: number,
 *   readonly humanRightCount: number,
 *   readonly humanRightRate: number,
 *   readonly humanRightWilson95: { readonly lower: number, readonly upper: number },
 *   readonly humanNonTargetCount: number,
 *   readonly humanNonTargetRate: number,
 *   readonly humanNonTargetWilson95: { readonly lower: number, readonly upper: number }
 * }} CalibrationStratumRate
 */

/**
 * @typedef {{
 *   readonly guidanceCommit: string,
 *   readonly shortSha: string,
 *   readonly commitDate: string,
 *   readonly timestamp: string,
 *   readonly qualifiedRulesCount: number,
 *   readonly qualifiedGuidesCount: number
 * }} SparklinePoint
 */

/**
 * @typedef {{
 *   readonly schemaVersion: 1,
 *   readonly tier: 'public' | 'signed-in',
 *   readonly generatedAt: string,
 *   readonly guidanceCommit?: string,
 *   readonly internalCommit?: string,
 *   readonly bar: BarThresholds,
 *   readonly headline: HeadlineCounts,
 *   readonly corpusSummary: {
 *     readonly heldOutRepos: number,
 *     readonly heldOutFiles: number,
 *     readonly heldOutFindings: number,
 *     readonly ruleWritingRepos?: number,
 *     readonly ruleWritingFiles?: number,
 *     readonly ruleWritingFindings?: number
 *   },
 *   readonly guides: readonly string[] | ExplorerGuides,
 *   readonly contradictions?: readonly string[],
 *   readonly panelCalibrationCaveat?: {
 *     readonly deckId: string,
 *     readonly lastCheckedDate: string,
 *     readonly panelLean: 'strict' | 'lenient' | 'balanced',
 *     readonly qualifiedJudgeNotLegitDrop: CalibrationStratumRate,
 *     readonly qualifiedJudgeLegitDrop: CalibrationStratumRate
 *   } | null,
 *   readonly sparkline?: readonly SparklinePoint[],
 *   readonly localFreshness?: LocalServerFreshness,
 *   readonly rules: readonly LegacyScanRule[],
 *   readonly findingsByRule?: Readonly<Record<string, readonly FindingPointer[]>>
 * }} LegacyScanData
 */

/** A static matcher precision upper bound (95% Wilson) below this makes a rule unlikely to qualify. */
export const UNLIKELY_UPPER = 0.6;
/** Qualified rules this close to the bar get flagged as having a thin margin. */
export const THIN_MARGIN = 0.05;
/** Below-bar rules this close on their cheapest path count as near misses. */
export const NEAR_MISS = 0.15;
/** The precision map's zoomed axis starts here; lower values go in gutters. */
export const ZOOM_FLOOR = 0.4;

/** @param {number} x */
export const pct = (x) => `${(x * 100).toFixed(1)}%`;
/** @param {number} x */
export const pctShort = (x) => `${Math.round(x * 100)}%`;
/** @param {number} x */
export const pp = (x) => `${(x * 100).toFixed(1)} pp`;
/** @param {number} n @param {string} noun */
export const plural = (n, noun) => `${n} ${noun}${n === 1 ? '' : 's'}`;

/** @typedef {'ok' | 'bad' | 'warn' | 'human' | 'dim' | 'acc'} Tone */
/** @typedef {{ readonly label: string, readonly tone: Tone, readonly desc: string }} StageMeta */

/** @typedef {'disagreement' | 'scopeHold' | 'withinReach' | 'tooFewToQualify' | 'unlikely' | 'qualified' | 'declined' | 'notYetJudged' | 'notEnoughToJudge' | 'zero' | 'unaccounted'} RuleStage */
/** @typedef {'onByDefault' | 'experimentalOnly' | 'backlog' | 'retired' | 'noLegacyPattern' | 'untriaged' | 'stub' | 'unaccounted'} GuideStage */

/** @type {Readonly<Record<RuleStage, StageMeta>>} */
export const RULE_STAGE = {
  disagreement: { label: 'Status disagreement', tone: 'bad', desc: 'registry status and measured verdict disagree' },
  scopeHold: { label: 'Scope hold', tone: 'human', desc: 'clears the bar; held for review' },
  withinReach: { label: 'Within reach', tone: 'bad', desc: 'below the bar; closest first' },
  tooFewToQualify: { label: 'Too few to qualify', tone: 'warn', desc: 'judged on fewer than 5 findings' },
  unlikely: { label: 'Unlikely to qualify', tone: 'bad', desc: `static upper bound below ${pctShort(UNLIKELY_UPPER)}; biggest yield first` },
  qualified: { label: 'Qualified', tone: 'ok', desc: 'clears the qualification bar' },
  declined: { label: 'Declined promotion', tone: 'dim', desc: 'declined promotion' },
  notYetJudged: { label: 'Not yet judged', tone: 'warn', desc: 'has held-out findings not yet judged' },
  notEnoughToJudge: { label: 'Not enough findings to judge', tone: 'dim', desc: 'held-out yield 1–4; biggest first' },
  zero: { label: 'Zero held-out yield', tone: 'dim', desc: 'no held-out findings' },
  unaccounted: { label: 'Unaccounted', tone: 'bad', desc: 'no stage matches' },
};

/** @type {readonly RuleStage[]} */
export const QUEUE_ORDER = [
  'disagreement',
  'scopeHold',
  'withinReach',
  'tooFewToQualify',
  'unlikely',
  'qualified',
  'declined',
  'notYetJudged',
  'notEnoughToJudge',
  'zero',
  'unaccounted',
];

/** @type {Readonly<Record<GuideStage, StageMeta>>} */
export const GUIDE_STAGE = {
  onByDefault: { label: 'On by default', tone: 'ok', desc: 'at least one qualified rule' },
  experimentalOnly: { label: 'Experimental only', tone: 'warn', desc: 'rules, none qualified' },
  backlog: { label: 'Backlog · no rule yet', tone: 'acc', desc: 'detectable; no rule written' },
  retired: { label: 'Retired', tone: 'dim', desc: 'rule retired' },
  noLegacyPattern: { label: 'No legacy pattern', tone: 'dim', desc: 'triaged as having nothing to detect' },
  untriaged: { label: 'Not triaged yet', tone: 'warn', desc: 'no triage entry' },
  stub: { label: 'Stub', tone: 'dim', desc: 'guide has no body yet' },
  unaccounted: { label: 'Unaccounted', tone: 'bad', desc: 'no stage matches' },
};

/** @param {string} id @returns {id is RuleStage} */
export const isRuleStage = (id) => Object.hasOwn(RULE_STAGE, id);
/** @param {string} id @returns {id is GuideStage} */
export const isGuideStage = (id) => Object.hasOwn(GUIDE_STAGE, id);

/** @type {readonly GuideStage[]} */
const GUIDE_RANK = ['onByDefault', 'experimentalOnly', 'backlog', 'retired', 'noLegacyPattern', 'untriaged', 'stub', 'unaccounted'];

/**
 * @typedef {{ readonly id: string, readonly label?: string, readonly children?: readonly TreeNode[] }} TreeNode
 */

/** Funnel trees for the signed-in left rail. Leaves are stage ids; inner nodes group them. */
export const TREES = /** @type {const} */ ({
  rules: {
    id: 'rules-all',
    label: 'All rules',
    children: [
      { id: 'disagreement' },
      { id: 'zero' },
      { id: 'notEnoughToJudge' },
      { id: 'notYetJudged' },
      {
        id: 'judged',
        label: 'Judged',
        children: [
          { id: 'qualified' },
          { id: 'scopeHold' },
          { id: 'declined' },
          { id: 'tooFewToQualify' },
          { id: 'below', label: 'Below bar', children: [{ id: 'withinReach' }, { id: 'unlikely' }] },
        ],
      },
      { id: 'unaccounted' },
    ],
  },
  guides: {
    id: 'guides-all',
    label: 'Catalog guides',
    children: [
      { id: 'stub' },
      { id: 'untriaged' },
      {
        id: 'triaged',
        label: 'Triaged',
        children: [
          { id: 'noLegacyPattern' },
          {
            id: 'detectable',
            label: 'Detectable',
            children: [
              { id: 'withRules', label: 'With rules', children: [{ id: 'onByDefault' }, { id: 'experimentalOnly' }] },
              { id: 'backlog' },
              { id: 'retired' },
            ],
          },
        ],
      },
      { id: 'unaccounted' },
    ],
  },
});

/** Stages that only appear in the tree when something lands in them. */
export const HIDDEN_WHEN_EMPTY = new Set(['disagreement', 'notYetJudged', 'untriaged', 'unaccounted']);

/** @param {TreeNode} node @returns {string[]} */
export const leavesOf = (node) => (node.children ? node.children.flatMap(leavesOf) : [node.id]);

/**
 * @param {TreeNode} root
 * @param {string} id
 * @returns {TreeNode | null}
 */
export function findNode(root, id) {
  const stack = [root];
  while (stack.length) {
    const node = stack.pop();
    if (!node) break;
    if (node.id === id) return node;
    stack.push(...(node.children ?? []));
  }
  return null;
}

/** Cheap deterministic string hash (FNV-1a) for stable jitter. @param {string} s */
export function hash(s) {
  let h = 2166136261;
  for (const ch of s) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * @typedef {{
 *   readonly rules: readonly string[],
 *   readonly guide: string | null,
 *   readonly lens: string | null,
 *   readonly q: string,
 *   readonly zoom: boolean
 * }} UrlFilterState
 */

/**
 * Parses URL query parameters (`?rules=a,b,c`, `?guide=x`, `?lens=...`, `?q=...`, `?zoom=0|1`)
 * into a clean filter state object.
 * @param {string} search
 * @returns {UrlFilterState}
 */
export function parseUrlFilterState(search) {
  const params = new URLSearchParams(search);
  const rawRules = params.get('rules') ?? '';
  const rules = rawRules
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  const rawGuide = (params.get('guide') ?? '').trim();
  const guide = rawGuide.length > 0 ? rawGuide : null;
  const rawLens = (params.get('lens') ?? '').trim();
  const lens = rawLens.length > 0 ? rawLens : null;
  const q = (params.get('q') ?? '').trim();
  const rawZoom = params.get('zoom');
  const zoom = rawZoom === '0' || rawZoom === 'false' ? false : true;
  return { rules, guide, lens, q, zoom };
}

/**
 * Updates URL query parameters for shareable state while preserving unrelated dashboard params
 * (`source`, `show_login`, `theme`).
 * @param {string} currentSearch
 * @param {{ readonly rules?: readonly string[], readonly guide?: string | null, readonly lens?: string | null, readonly q?: string, readonly zoom?: boolean }} next
 * @returns {string}
 */
export function buildUrlSearchString(currentSearch, next) {
  const params = new URLSearchParams(currentSearch);
  if (next.rules && next.rules.length > 0) {
    params.set('rules', next.rules.join(','));
  } else {
    params.delete('rules');
  }
  if (next.guide) {
    params.set('guide', next.guide);
  } else {
    params.delete('guide');
  }
  if (next.lens && next.lens !== 'all') {
    params.set('lens', next.lens);
  } else {
    params.delete('lens');
  }
  if (next.q && next.q.trim().length > 0) {
    params.set('q', next.q.trim());
  } else {
    params.delete('q');
  }
  if (next.zoom === false) {
    params.set('zoom', '0');
  } else {
    params.delete('zoom');
  }
  const str = params.toString();
  return str ? `?${str}` : '';
}

/**
 * @param {readonly string[] | ExplorerGuides} guides
 * @returns {guides is ExplorerGuides}
 */
function isExplorerGuides(guides) {
  return !Array.isArray(guides) && typeof guides === 'object' && guides !== null && 'triaged' in guides;
}

/**
 * @typedef {{ readonly name: 'standard' | 'rarePattern', readonly minN: number, readonly needN: number, readonly staticGap: number, readonly postGap: number }} QualificationPathGap
 */

/**
 * Builds every derived view of the Legacy Scan data. Works identically on both the public allowlisted
 * export (`tier: 'public'`) and the signed-in export (`tier: 'signed-in'`).
 * @param {LegacyScanData} data
 */
export function createExplorerModel(data) {
  const isSignedIn = data.tier === 'signed-in';
  const { bar, rules } = data;
  const ruleById = new Map(rules.map((r) => [r.id, r]));
  const contradictions = new Set(data.contradictions ?? []);

  /** @type {Map<string, LegacyScanRule[]>} */
  const rulesByGuide = new Map();
  for (const r of rules) {
    const list = rulesByGuide.get(r.guideId);
    if (list) list.push(r);
    else rulesByGuide.set(r.guideId, [r]);
  }
  const maxHeldOutYield = Math.max(1, ...rules.map((r) => r.heldOutYield));

  /** @type {ExplorerGuides} */
  const guidesObj = isExplorerGuides(data.guides)
    ? data.guides
    : {
        stubs: [],
        untriaged: [],
        triaged: [...data.guides],
        detection: {},
        backlog: [],
        retired: [],
      };

  const stubs = new Set(guidesObj.stubs);
  const untriaged = new Set(guidesObj.untriaged);
  const backlog = new Set(guidesObj.backlog);
  const retired = new Map(guidesObj.retired.map((x) => [x.guideId, x.reason]));
  const allGuides = isExplorerGuides(data.guides)
    ? [...guidesObj.stubs, ...guidesObj.untriaged, ...guidesObj.triaged]
    : [...data.guides].sort((a, b) => a.localeCompare(b));
  const guidesWithRules = [...rulesByGuide.keys()].sort((a, b) => a.localeCompare(b));

  /** @param {number} n */
  const staticBarFor = (n) => (n >= bar.standard.minN ? bar.standard.staticMatcherPrecision : bar.rarePattern.staticMatcherPrecision);

  /**
   * True when the rule's latest judged measurement clears the qualification bar.
   * Uses `r.clearsQualificationBar` from the export when present, or derives it from `r.judged` and `bar`.
   * @param {LegacyScanRule} r
   * @returns {boolean}
   */
  function clearsBar(r) {
    if (typeof r.clearsQualificationBar === 'boolean') return r.clearsQualificationBar;
    const j = r.judged;
    if (!j || j.kept <= 0 || j.postVerifier.value < bar.postVerifierPrecision) return false;
    return (
      (j.n >= bar.standard.minN && j.staticMatcher.value >= bar.standard.staticMatcherPrecision) ||
      (j.n >= bar.rarePattern.minN && j.staticMatcher.value >= bar.rarePattern.staticMatcherPrecision)
    );
  }

  /**
   * Concise explanation when a judged rule falls below the applicable bar, or null when it clears.
   * @param {LegacyScanRule} r
   * @returns {string | null}
   */
  function belowBarReason(r) {
    if (clearsBar(r)) return null;
    const j = r.judged;
    if (!j) return 'not yet judged';
    if (j.n < bar.rarePattern.minN) return `n = ${j.n} < ${bar.rarePattern.minN} minimum`;
    if (j.kept <= 0) return 'verifier dropped all judged findings';
    const staticBar = staticBarFor(j.n);
    const reasons = [];
    if (j.staticMatcher.value < staticBar) {
      reasons.push(`static ${pct(j.staticMatcher.value)} < ${pctShort(staticBar)} bar`);
    }
    if (j.postVerifier.value < bar.postVerifierPrecision) {
      reasons.push(`post-verifier ${pct(j.postVerifier.value)} < ${pctShort(bar.postVerifierPrecision)} bar`);
    }
    return reasons.join(', ') || 'below qualification bar';
  }

  /** @param {LegacyScanRule} r */
  const isUnlikely = (r) => r.judged !== null && r.judged.staticMatcher.upper < UNLIKELY_UPPER;

  /** Distance above the applicable bar; negative means below. @param {JudgedSample} j */
  const margin = (j) => Math.min(j.staticMatcher.value - staticBarFor(j.n), j.postVerifier.value - bar.postVerifierPrecision);

  /** @param {JudgedSample} j @returns {QualificationPathGap[]} */
  function paths(j) {
    const postGap = Math.max(0, bar.postVerifierPrecision - j.postVerifier.value);
    /** @type {QualificationPathGap} */
    const standard = {
      name: 'standard',
      minN: bar.standard.minN,
      needN: Math.max(0, bar.standard.minN - j.n),
      staticGap: Math.max(0, bar.standard.staticMatcherPrecision - j.staticMatcher.value),
      postGap,
    };
    if (j.n >= bar.standard.minN) return [standard];
    return [
      standard,
      {
        name: 'rarePattern',
        minN: bar.rarePattern.minN,
        needN: Math.max(0, bar.rarePattern.minN - j.n),
        staticGap: Math.max(0, bar.rarePattern.staticMatcherPrecision - j.staticMatcher.value),
        postGap,
      },
    ];
  }
  /** @param {QualificationPathGap} p */
  const gapOf = (p) => Math.max(p.staticGap, p.postGap);
  /** @param {QualificationPathGap} p */
  function describePath(p) {
    const parts = [];
    if (p.needN > 0) parts.push(plural(p.needN, 'more finding'));
    if (p.staticGap > 0) parts.push(`static +${pp(p.staticGap)}`);
    if (p.postGap > 0) parts.push(`post-verifier +${pp(p.postGap)}`);
    return parts.join(', ');
  }
  /** @param {QualificationPathGap} p */
  const pathLabel = (p) => `n ≥ ${p.minN} bar:`;

  /** @param {LegacyScanRule} r @returns {RuleStage} */
  function ruleStage(r) {
    if (!isSignedIn) {
      return r.publicStatus === 'qualified' ? 'qualified' : 'unaccounted';
    }
    if (r.statusDisposition === 'disagrees') return 'disagreement';
    if (r.measurementStatus === 'zero') return 'zero';
    if (r.measurementStatus === 'too few to measure') return 'notEnoughToJudge';
    if (r.measurementStatus === 'has findings, not judged') return 'notYetJudged';
    if (r.judged === null) return 'unaccounted';
    if (r.publicStatus === 'qualified') return 'qualified';
    if (r.statusDisposition === 'scope-hold') return 'scopeHold';
    if (r.statusDisposition === 'owner-declined') return 'declined';
    if (r.barDisposition === 'too-few-findings') return 'tooFewToQualify';
    if (r.barDisposition === 'fails-bar') return isUnlikely(r) ? 'unlikely' : 'withinReach';
    return 'unaccounted';
  }

  /**
   * Public-facing status badge metadata: distinguishes shipping rules on `main` from candidate rules,
   * and falls back to the work-queue stage for signed-in experimental rules.
   * @param {LegacyScanRule} r
   * @returns {StageMeta}
   */
  function statusBadgeMeta(r) {
    if (isSignedIn && ruleStage(r) === 'disagreement') {
      return RULE_STAGE.disagreement;
    }
    if (r.isShippingOnMain) {
      return { label: 'Shipping on main', tone: 'ok', desc: 'enabled by default in legacy-scan on main' };
    }
    if (r.isCandidate) {
      const label = r.candidatePr ? `Candidate (PR #${r.candidatePr})` : 'Candidate';
      return { label, tone: 'acc', desc: 'clears the bar; candidate for promotion' };
    }
    return RULE_STAGE[ruleStage(r)];
  }

  /** Cheapest path's largest gap, for below-bar rules only. @param {LegacyScanRule} r */
  const closeness = (r) => (r.judged !== null && ruleStage(r) === 'withinReach' ? Math.min(...paths(r.judged).map(gapOf)) : null);

  /** @param {number | null} x */
  const inf = (x) => (x === null ? Infinity : x);
  /** @param {LegacyScanRule} a @param {LegacyScanRule} b */
  const byName = (a, b) => a.id.localeCompare(b.id);
  /** @param {LegacyScanRule} r */
  const nOf = (r) => r.judged?.n ?? 0;
  /** @param {LegacyScanRule} r */
  const legitOf = (r) => r.judged?.legit ?? 0;
  /** @param {LegacyScanRule} r */
  const marginOf = (r) => (r.judged === null ? Infinity : margin(r.judged));
  /** @param {LegacyScanRule} r */
  const postOf = (r) => (r.judged === null || r.judged.kept === 0 ? -1 : r.judged.postVerifier.value);
  /** @param {LegacyScanRule} r */
  const staticOf = (r) => (r.judged === null ? -1 : r.judged.staticMatcher.value);

  /** Order within each work-queue group. @type {Readonly<Record<RuleStage, (a: LegacyScanRule, b: LegacyScanRule) => number>>} */
  const within = {
    disagreement: byName,
    scopeHold: byName,
    withinReach: (a, b) => inf(closeness(a)) - inf(closeness(b)) || b.heldOutYield - a.heldOutYield,
    tooFewToQualify: (a, b) => nOf(b) - nOf(a) || legitOf(b) - legitOf(a) || byName(a, b),
    unlikely: (a, b) => b.heldOutYield - a.heldOutYield || byName(a, b),
    qualified: (a, b) => {
      if (a.isShippingOnMain !== b.isShippingOnMain) return a.isShippingOnMain ? -1 : 1;
      return marginOf(a) - marginOf(b) || byName(a, b);
    },
    declined: byName,
    notYetJudged: (a, b) => b.heldOutYield - a.heldOutYield || byName(a, b),
    notEnoughToJudge: (a, b) => b.heldOutYield - a.heldOutYield || byName(a, b),
    zero: (a, b) => (b.ruleWritingYield ?? 0) - (a.ruleWritingYield ?? 0) || byName(a, b),
    unaccounted: byName,
  };

  /** @param {string} g @returns {GuideStage} */
  function guideStage(g) {
    if (stubs.has(g)) return 'stub';
    if (untriaged.has(g)) return 'untriaged';
    if (guidesObj.detection[g] === 'no-legacy-pattern') return 'noLegacyPattern';
    const rs = rulesByGuide.get(g);
    if (rs?.length) return rs.some((r) => r.publicStatus === 'qualified') ? 'onByDefault' : 'experimentalOnly';
    if (backlog.has(g)) return 'backlog';
    if (retired.has(g)) return 'retired';
    return 'unaccounted';
  }
  /** @param {string} g */
  const ruleCount = (g) => rulesByGuide.get(g)?.length ?? 0;

  /**
   * @typedef {{ readonly id: string, readonly label: string, readonly filter: (r: LegacyScanRule) => boolean, readonly sort: string, readonly sub: string }} Lens
   */

  const hasCandidates = data.headline.candidateRules > 0;
  const hasChangedFindings = rules.some((r) => !r.provenance.matchesMainOrPr);

  const defaultPublicSort = hasCandidates ? 'status' : 'name';

  /** @type {readonly Lens[]} */
  const publicLenses = [
    {
      id: 'all',
      label: hasCandidates ? 'All public rules' : 'All shipping',
      filter: () => true,
      sort: defaultPublicSort,
      sub: hasCandidates
        ? 'All default-shipping rules on main plus promotion candidates.'
        : 'All rules enabled by default in `npx modern-web-guidance legacy-scan`.',
    },
    ...(hasCandidates
      ? [
          {
            id: 'shipping',
            label: 'Shipping on main',
            filter: /** @param {LegacyScanRule} r */ (r) => r.isShippingOnMain,
            sort: 'name',
            sub: 'Rules enabled by default in `npx modern-web-guidance legacy-scan`.',
          },
          {
            id: 'candidates',
            label: 'Candidates',
            filter: /** @param {LegacyScanRule} r */ (r) => r.isCandidate,
            sort: 'name',
            sub: 'Rules that clear the qualification bar and are queued for promotion.',
          },
        ]
      : []),
    {
      id: 'clearsBar',
      label: 'Clears the bar',
      filter: (r) => clearsBar(r),
      sort: defaultPublicSort,
      sub: 'Rules whose latest held-out measurement clears both static and post-verifier precision thresholds.',
    },
    {
      id: 'belowBar',
      label: 'Below the bar',
      filter: (r) => !clearsBar(r),
      sort: 'name',
      sub: 'Default-shipping rules whose latest held-out re-measurement fell below the qualification bar.',
    },
    {
      id: 'rarePattern',
      label: 'Small sample (n = 5–9)',
      filter: (r) => r.smallSample,
      sort: 'name',
      sub: `Qualified via the rare-pattern bar (n = ${bar.rarePattern.minN}–${bar.standard.minN - 1}, static ≥ ${pctShort(bar.rarePattern.staticMatcherPrecision)}, post-verifier ≥ ${pctShort(bar.postVerifierPrecision)}).`,
    },
    ...(hasChangedFindings
      ? [
          {
            id: 'changed',
            label: 'Findings changed since measured',
            filter: /** @param {LegacyScanRule} r */ (r) => !r.provenance.matchesMainOrPr,
            sort: 'name',
            sub: 'Rules whose held-out findings on main differ from the measured finding set.',
          },
        ]
      : []),
  ];

  /** @type {readonly Lens[]} */
  const signedInLenses = [
    {
      id: 'all',
      label: 'All rules',
      filter: () => true,
      sort: 'queue',
      sub: 'Every active rule (shipping + experimental), grouped as a work queue.',
    },
    {
      id: 'shipping',
      label: 'Shipping on main',
      filter: (r) => r.isShippingOnMain,
      sort: 'name',
      sub: 'Rules enabled by default in `npx modern-web-guidance legacy-scan`.',
    },
    ...(hasCandidates
      ? [
          {
            id: 'candidates',
            label: 'Candidates',
            filter: /** @param {LegacyScanRule} r */ (r) => r.isCandidate,
            sort: 'name',
            sub: 'Rules that clear the qualification bar and are queued for promotion.',
          },
        ]
      : []),
    {
      id: 'clearsBar',
      label: 'Clears the bar',
      filter: (r) => clearsBar(r),
      sort: 'status',
      sub: 'All active rules whose latest held-out measurement clears the qualification bar.',
    },
    {
      id: 'belowBar',
      label: 'Shipping · below the bar',
      filter: (r) => r.isShippingOnMain && !clearsBar(r),
      sort: 'name',
      sub: 'Default-shipping rules on main whose latest held-out re-measurement fell below the qualification bar.',
    },
    {
      id: 'rarePattern',
      label: 'Small sample (n = 5–9)',
      filter: (r) => r.smallSample,
      sort: 'name',
      sub: `Rare-pattern sample size (n = ${bar.rarePattern.minN}–${bar.standard.minN - 1}).`,
    },
    ...(hasChangedFindings
      ? [
          {
            id: 'changed',
            label: 'Findings changed since measured',
            filter: /** @param {LegacyScanRule} r */ (r) => !r.provenance.matchesMainOrPr,
            sort: 'name',
            sub: 'Rules whose held-out findings on main differ from the measured finding set.',
          },
        ]
      : []),
    {
      id: 'moved',
      label: 'Moved',
      filter: (r) => (r.trail?.length ?? 0) > 0,
      sort: 'queue',
      sub: 'Rules with earlier positions in committed snapshot history.',
    },
    {
      id: 'nearMiss',
      label: 'Near-miss',
      filter: (r) => {
        const c = closeness(r);
        return c !== null && c <= NEAR_MISS;
      },
      sort: 'closest',
      sub: `Below the bar, within ${pp(NEAR_MISS)} on the cheapest path. Rules unlikely to qualify are excluded.`,
    },
    {
      id: 'unlikely',
      label: 'Unlikely to qualify',
      filter: isUnlikely,
      sort: 'yield',
      sub: `Static upper bound below ${pctShort(UNLIKELY_UPPER)}, so tuning is unlikely to reach the bar.`,
    },
    {
      id: 'thin',
      label: 'Thin margin',
      filter: (r) => ruleStage(r) === 'qualified' && marginOf(r) < THIN_MARGIN,
      sort: 'queue',
      sub: `Qualified, but within ${pp(THIN_MARGIN)} of the bar; a re-measure could flip them.`,
    },
    {
      id: 'needsData',
      label: 'Needs more data',
      filter: (r) => {
        const st = ruleStage(r);
        return st === 'notEnoughToJudge' || st === 'tooFewToQualify' || (st === 'withinReach' && nOf(r) < bar.standard.minN);
      },
      sort: 'yield',
      sub: 'Fewer findings than the bar needs.',
    },
    {
      id: 'contradictions',
      label: 'Contradictions',
      filter: (r) => contradictions.has(r.id),
      sort: 'name',
      sub: 'Rules on guides triaged as having no legacy pattern.',
    },
  ];

  const lenses = isSignedIn ? signedInLenses : publicLenses;

  /** @type {Readonly<Record<string, { readonly label: string, readonly cmp: ((a: LegacyScanRule, b: LegacyScanRule) => number) | null }>>} */
  const ruleSorts = isSignedIn
    ? {
        queue: { label: 'Work queue (grouped)', cmp: null },
        status: {
          label: 'Shipping first',
          cmp: (a, b) => {
            if (a.isShippingOnMain !== b.isShippingOnMain) return a.isShippingOnMain ? -1 : 1;
            if (a.isCandidate !== b.isCandidate) return a.isCandidate ? -1 : 1;
            return byName(a, b);
          },
        },
        closest: { label: 'Closest to the bar', cmp: (a, b) => inf(closeness(a)) - inf(closeness(b)) || b.heldOutYield - a.heldOutYield },
        post: { label: 'Post-verifier precision', cmp: (a, b) => postOf(b) - postOf(a) || staticOf(b) - staticOf(a) || byName(a, b) },
        static: { label: 'Static precision', cmp: (a, b) => staticOf(b) - staticOf(a) || postOf(b) - postOf(a) || byName(a, b) },
        yield: { label: 'Biggest held-out yield', cmp: (a, b) => b.heldOutYield - a.heldOutYield || byName(a, b) },
        name: { label: 'Name', cmp: byName },
      }
    : {
        ...(hasCandidates
          ? {
              status: {
                label: 'Shipping first, then candidates',
                cmp: /** @param {LegacyScanRule} a @param {LegacyScanRule} b */ (a, b) => {
                  if (a.isShippingOnMain !== b.isShippingOnMain) return a.isShippingOnMain ? -1 : 1;
                  if (a.isCandidate !== b.isCandidate) return a.isCandidate ? -1 : 1;
                  return byName(a, b);
                },
              },
            }
          : {}),
        name: { label: 'Name', cmp: byName },
        belowFirst: {
          label: 'Below the bar first',
          cmp: (a, b) => Number(clearsBar(a)) - Number(clearsBar(b)) || byName(a, b),
        },
        post: { label: 'Post-verifier precision', cmp: (a, b) => postOf(b) - postOf(a) || staticOf(b) - staticOf(a) || byName(a, b) },
        static: { label: 'Static precision', cmp: (a, b) => staticOf(b) - staticOf(a) || postOf(b) - postOf(a) || byName(a, b) },
        yield: { label: 'Biggest held-out yield', cmp: (a, b) => b.heldOutYield - a.heldOutYield || byName(a, b) },
      };

  /** @type {Readonly<Record<string, { readonly label: string, readonly cmp: (a: string, b: string) => number }>>} */
  const guideSorts = {
    stage: { label: 'Stage', cmp: (a, b) => GUIDE_RANK.indexOf(guideStage(a)) - GUIDE_RANK.indexOf(guideStage(b)) || a.localeCompare(b) },
    rules: { label: 'Rule count', cmp: (a, b) => ruleCount(b) - ruleCount(a) || a.localeCompare(b) },
    name: { label: 'Name', cmp: (a, b) => a.localeCompare(b) },
  };

  /** @param {JudgedSample} j */
  function marginText(j) {
    const staticMargin = j.staticMatcher.value - staticBarFor(j.n);
    const postMargin = j.postVerifier.value - bar.postVerifierPrecision;
    return staticMargin <= postMargin
      ? `static ${pct(j.staticMatcher.value)} is ${pp(staticMargin)} over its ${pctShort(staticBarFor(j.n))} bar`
      : `post-verifier ${pct(j.postVerifier.value)} is ${pp(postMargin)} over the ${pctShort(bar.postVerifierPrecision)} bar`;
  }

  /** One-line next step for any rule (signed-in column & tooltips). @param {LegacyScanRule} r */
  function nextText(r) {
    const st = ruleStage(r);
    const j = r.judged;
    if (st === 'disagreement') return `Status disagreement: ${r.disagreement ?? 'the healthcheck flags this rule'}`;
    if (st === 'zero') return (r.ruleWritingYield ?? 0) === 0 ? 'Never fired on either split' : `No held-out findings (rule-writing yield ${r.ruleWritingYield ?? 0})`;
    if (st === 'notEnoughToJudge') return `Held-out yield ${r.heldOutYield}; needs ≥ ${bar.rarePattern.minN} findings to judge`;
    if (st === 'notYetJudged') return `Held-out yield ${r.heldOutYield}; not judged yet`;
    if (st === 'scopeHold') return `Scope hold: ${r.ledgerNote ?? 'no reason recorded'}`;
    if (st === 'declined') return 'Declined promotion';
    if (j === null) return 'Unaccounted: no stage matches';
    if (st === 'qualified') return margin(j) < THIN_MARGIN ? `Thin margin: ${marginText(j)}` : `Margin +${pp(margin(j))} over the bar`;
    if (st === 'tooFewToQualify') return isUnlikely(r) ? `Unlikely to qualify: ${j.legit}/${j.n} legit so far` : `Needs ≥ ${bar.rarePattern.minN} findings (has ${j.n})`;
    if (st === 'unlikely') return `Unlikely to qualify: static is at most ${pctShort(j.staticMatcher.upper)} even optimistically`;
    if (st === 'withinReach') {
      const ps = paths(j);
      return ps.length === 1 ? `Needs ${describePath(ps[0])}` : ps.map((p) => `${pathLabel(p)} ${describePath(p)}`).join(' · ');
    }
    return 'Unaccounted: no stage matches';
  }

  /** @param {string} g */
  function guideNote(g) {
    const st = guideStage(g);
    const rs = rulesByGuide.get(g) ?? [];
    if (st === 'retired') return retired.get(g) ?? '';
    if (st === 'backlog') return `Detectable (${guidesObj.detection[g]}); no rule written yet`;
    if (st === 'noLegacyPattern' && rs.length) return `${plural(rs.length, 'rule')} despite no-legacy-pattern triage`;
    if (st === 'stub') return 'Guide is a stub';
    if (st === 'untriaged') return 'Not triaged yet';
    if (rs.length) return `${rs.filter((r) => ruleStage(r) === 'qualified').length} of ${plural(rs.length, 'rule')} qualified`;
    return '';
  }

  /** The bar sentence that applies to a rule's sample size. @param {LegacyScanRule} r */
  function applicableBar(r) {
    if (r.judged === null) return 'not judged';
    const post = pctShort(bar.postVerifierPrecision);
    if (r.judged.n >= bar.standard.minN) {
      return `Standard bar (n ≥ ${bar.standard.minN}): static ≥ ${pctShort(bar.standard.staticMatcherPrecision)} and post-verifier ≥ ${post}`;
    }
    if (r.judged.n >= bar.rarePattern.minN) {
      return `Rare-pattern bar (n = ${bar.rarePattern.minN}–${bar.standard.minN - 1} · small sample): static ≥ ${pctShort(bar.rarePattern.staticMatcherPrecision)} and post-verifier ≥ ${post}`;
    }
    return `Insufficient sample (n < ${bar.rarePattern.minN}): requires at least ${bar.rarePattern.minN} judged findings`;
  }

  /**
   * Filters rules according to active URL/UI filter state.
   * @param {{
   *   readonly rulesFilter?: readonly string[],
   *   readonly guide?: string | null,
   *   readonly node?: string | null,
   *   readonly lens?: string | null,
   *   readonly q?: string
   * }} f
   * @returns {LegacyScanRule[]}
   */
  function filterRules(f) {
    let list = [...rules];
    if (f.rulesFilter && f.rulesFilter.length > 0) {
      const wanted = new Set(f.rulesFilter);
      list = list.filter((r) => wanted.has(r.id));
    }
    if (f.guide) {
      const guide = f.guide;
      list = list.filter((r) => r.guideId === guide);
    }
    if (f.node && isSignedIn) {
      const node = findNode(TREES.rules, f.node);
      const leaves = new Set(node ? leavesOf(node) : []);
      list = list.filter((r) => leaves.has(ruleStage(r)));
    } else if (f.lens) {
      const lens = lenses.find((l) => l.id === f.lens);
      if (lens) {
        list = list.filter(lens.filter);
      } else if (f.lens === 'shipping') {
        list = list.filter((r) => r.isShippingOnMain);
      } else if (f.lens === 'candidates') {
        list = list.filter((r) => r.isCandidate);
      } else if (f.lens === 'changed') {
        list = list.filter((r) => !r.provenance.matchesMainOrPr);
      }
    }
    if (f.q) {
      const q = f.q.toLowerCase();
      list = list.filter(
        (r) =>
          r.id.toLowerCase().includes(q) ||
          r.guideId.toLowerCase().includes(q) ||
          r.summary.toLowerCase().includes(q),
      );
    }
    return list;
  }

  return {
    isSignedIn,
    bar,
    rules,
    guidesObj,
    allGuides,
    guidesWithRules,
    ruleById,
    rulesByGuide,
    contradictions,
    maxHeldOutYield,
    staticBarFor,
    clearsBar,
    belowBarReason,
    isUnlikely,
    margin,
    paths,
    gapOf,
    describePath,
    pathLabel,
    ruleStage,
    statusBadgeMeta,
    closeness,
    within,
    guideStage,
    ruleCount,
    lenses,
    ruleSorts,
    guideSorts,
    marginText,
    nextText,
    guideNote,
    applicableBar,
    filterRules,
  };
}

/** @typedef {ReturnType<typeof createExplorerModel>} ExplorerModel */

/**
 * @typedef {{ readonly left: number, readonly right: number, readonly top: number, readonly bottom: number }} Margins
 * @typedef {{ readonly staticPrecision: number, readonly postVerifierPrecision: number, readonly n: number, readonly wave: string | null, readonly date: string, readonly x: number, readonly y: number, readonly radius: number }} LayoutTrailPoint
 * @typedef {{ readonly rule: LegacyScanRule, readonly judged: JudgedSample, x: number, y: number, readonly radius: number, readonly xmin: number, readonly xmax: number, readonly ymin: number, readonly ymax: number, readonly trail: readonly LayoutTrailPoint[] }} MapDot
 */

export const MAP_WIDTH = 760;
export const MAP_HEIGHT = 390;
const MAP_MARGINS = /** @type {Margins} */ ({ left: 56, right: 104, top: 38, bottom: 56 });
const GUTTER = 26;
const RELAX_ITERATIONS = 120;

/**
 * Lays out precision-map dots: values below the zoom floor go in gutters, rules below it on both
 * axes collapse into one counted corner marker, and overlapping dots get nudged apart.
 * @param {readonly LegacyScanRule[]} rules judged rules with n at or above the rare-pattern minimum
 * @param {boolean} zoom
 */
export function layoutMap(rules, zoom) {
  const floor = zoom ? ZOOM_FLOOR : 0;
  const m = MAP_MARGINS;
  const gut = zoom ? GUTTER : 0;
  const x0 = m.left + gut;
  const x1 = MAP_WIDTH - m.right;
  const y0 = m.top;
  const y1 = MAP_HEIGHT - m.bottom - gut;
  /** @param {number} v */
  const fx = (v) => x0 + ((v - floor) / (1 - floor)) * (x1 - x0);
  /** @param {number} v */
  const fy = (v) => y1 - ((v - floor) / (1 - floor)) * (y1 - y0);
  const gutterCenterX = m.left + (gut - 4) / 2;
  const gutterCenterY = y1 + 4 + (gut - 4) / 2;

  /** @type {{ rule: LegacyScanRule, judged: JudgedSample }[]} */
  const points = [];
  for (const rule of rules) {
    if (rule.judged) points.push({ rule, judged: rule.judged });
  }

  const corner = gut
    ? points.filter((p) => p.judged.staticMatcher.value < floor && p.judged.postVerifier.value < floor).map((p) => p.rule)
    : [];
  const cornerIds = new Set(corner.map((r) => r.id));

  /** @type {MapDot[]} */
  const dots = points
    .filter((p) => !cornerIds.has(p.rule.id))
    .sort((a, b) => b.judged.n - a.judged.n)
    .map(({ rule, judged }) => {
      const radius = 3 + Math.sqrt(judged.n) * 0.8;
      const inGutterX = judged.staticMatcher.value < floor;
      const inGutterY = judged.postVerifier.value < floor;
      const jitterX = ((hash(`${rule.id}x`) % 1000) / 1000 - 0.5) * (gut - 10);
      const jitterY = ((hash(`${rule.id}y`) % 1000) / 1000 - 0.5) * (gut - 10);
      const trail = (rule.trail ?? []).map((pt, idx) => {
        const ptRadius = 3 + Math.sqrt(pt.n) * 0.8;
        const ptInGutterX = pt.staticPrecision < floor;
        const ptInGutterY = pt.postVerifierPrecision < floor;
        const ptJitterX = ((hash(`${rule.id}tx${idx}`) % 1000) / 1000 - 0.5) * (gut - 10);
        const ptJitterY = ((hash(`${rule.id}ty${idx}`) % 1000) / 1000 - 0.5) * (gut - 10);
        return {
          ...pt,
          radius: ptRadius,
          x: ptInGutterX ? gutterCenterX + (gut ? ptJitterX : 0) : fx(pt.staticPrecision),
          y: ptInGutterY ? gutterCenterY + (gut ? ptJitterY : 0) : fy(pt.postVerifierPrecision),
        };
      });
      return {
        rule,
        judged,
        radius,
        trail,
        x: inGutterX ? gutterCenterX + jitterX : fx(judged.staticMatcher.value),
        y: inGutterY ? gutterCenterY + jitterY : fy(judged.postVerifier.value),
        xmin: inGutterX ? m.left + radius : x0 + radius * 0.5,
        xmax: inGutterX ? m.left + gut - 4 - radius : x1 + 10 - radius,
        ymin: inGutterY ? y1 + 4 + radius : y0 - 6 + radius,
        ymax: inGutterY ? y1 + gut - radius : y1 - radius * 0.5,
      };
    });

  for (let it = 0; it < RELAX_ITERATIONS; it++) {
    let moved = false;
    for (let i = 0; i < dots.length; i++) {
      for (let k = i + 1; k < dots.length; k++) {
        const a = dots[i];
        const b = dots[k];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let d = Math.hypot(dx, dy);
        const min = a.radius + b.radius + 1;
        if (d >= min) continue;
        if (d < 0.01) {
          const angle = (hash(a.rule.id + b.rule.id) % 628) / 100;
          dx = Math.cos(angle);
          dy = Math.sin(angle);
          d = 1;
        }
        const push = (min - d) / 2;
        a.x -= (dx / d) * push;
        a.y -= (dy / d) * push;
        b.x += (dx / d) * push;
        b.y += (dy / d) * push;
        moved = true;
      }
    }
    for (const dot of dots) {
      dot.x = Math.min(dot.xmax, Math.max(dot.xmin, dot.x));
      dot.y = Math.min(dot.ymax, Math.max(dot.ymin, dot.y));
    }
    if (!moved) break;
  }

  return { floor, margins: m, gutter: gut, x0, x1, y0, y1, fx, fy, gutterCenterX, gutterCenterY, corner, dots };
}
