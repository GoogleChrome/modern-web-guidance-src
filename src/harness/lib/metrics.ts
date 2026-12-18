import type { ReasoningEffort } from './reasoning-effort.ts';

export interface PageLoadResult {
  ok: boolean;
  errors: string[];
  buildWarning?: string;
  noPage?: boolean;
}

export interface ScenarioCheck {
  id?: string;
  testId?: string;
  passed: boolean;
  message: string;
  isEarlyFailure?: boolean;
  failureReason?: string;
  error?: string;
  errorLocation?: string;
  pageSnapshot?: string;
  browserErrors?: string;
}

export type CheckBucket = 'func' | 'mwg' | 'reg';
export const CHECK_BUCKETS: readonly CheckBucket[] = ['func', 'mwg', 'reg'];

export interface BucketStats {
  passed: number;
  total: number;
  rate: number;
}

export type BucketSummary = Partial<Record<CheckBucket, BucketStats>>;

export function classifyCheckBucket(message: string): CheckBucket | null {
  const trimmed = message.trim();
  if (/^\[func\]/i.test(trimmed)) return 'func';
  if (/^\[mwg(?::[^\]]+)?\]/i.test(trimmed)) return 'mwg';
  if (/^\[reg\]/i.test(trimmed)) return 'reg';
  return null;
}

export function getGuideRecall(run: Pick<RunResult, 'expectedGuides' | 'guidesUsed'>): {
  matched: string[];
  missed: string[];
  total: number;
  ratio: number;
  rate: number;
} | null {
  if (!run.expectedGuides || run.expectedGuides.length === 0) return null;
  const used = new Set(run.guidesUsed || []);
  const matched = run.expectedGuides.filter(g => used.has(g));
  const missed = run.expectedGuides.filter(g => !used.has(g));
  const total = run.expectedGuides.length;
  const ratio = matched.length / total;
  return { matched, missed, total, ratio, rate: Math.round(ratio * 100) };
}

function summarizeBuckets(counts: Record<CheckBucket, { passed: number; total: number }>): BucketSummary | undefined {
  const summary: BucketSummary = {};
  for (const key of CHECK_BUCKETS) {
    const { passed, total } = counts[key];
    if (total > 0) {
      summary[key] = { passed, total, rate: Math.round((passed / total) * 100) };
    }
  }
  return Object.keys(summary).length > 0 ? summary : undefined;
}

function createEmptyBucketCounts(): Record<CheckBucket, { passed: number; total: number }> {
  return {
    func: { passed: 0, total: 0 },
    mwg: { passed: 0, total: 0 },
    reg: { passed: 0, total: 0 },
  };
}

export interface RunResult {
  runNumber: number;
  results: ScenarioCheck[];
  guidesUsed?: string[];
  retrievedGuides?: string[];
  fileReadGuides?: string[];
  guidanceToolsUsed?: string[];
  expectedToolPrefixes?: string[];
  expectedGuides?: string[];
  guideName?: string;
  taskName?: string;
  /** Guide category (e.g. `security`); per-guide views group charts by it. */
  discipline?: string;
  baseApp?: string;
  prompt?: string;
  targetFile?: string;
  runtime?: { agentRuntime?: number; graderRuntime?: number } | null;
  tokenUsage?: { total: number; cached: number };
  pageLoad?: PageLoadResult;
}

export interface Metrics {
  summary: {
    unguidedMedian: number;
    guidedMedian: number;
    unguidedPassRate: number;
    guidedPassRate: number;
    unguidedPassed: number;
    unguidedTotal: number;
    guidedPassed: number;
    guidedTotal: number;
    runsPerTest: number;
    expectedTotalRuns?: number;
    taskCount?: number;
    runCountPerTask?: number;
    guideUsageRate?: number;
    guideUsageCount?: number;
    totalGuidedRuns?: number;
    toolActivationRate?: number;
    toolActivationCount?: number;
    multiGuideRecallRate?: number;
    unguidedBuckets?: BucketSummary;
    guidedBuckets?: BucketSummary;

    unguidedEarlyFailures?: number;
    unguidedEarlyFailureRate?: number;
    guidedEarlyFailures?: number;
    guidedEarlyFailureRate?: number;
    totalTokens?: { total: number; cached: number };
    unguidedTotalTokens?: { total: number; cached: number };
    guidedTotalTokens?: { total: number; cached: number };
  };
  testStats: Record<string, {
    medianPassRate: number;
    runPassRates: number[];
    runsUsingGuide?: number;
    runsWithToolActivation?: number;
    multiGuideRecallRate?: number;
    buckets?: BucketSummary;
    runCount?: number;
    passedChecks: number;
    totalChecks: number;

    earlyFailures?: number;
    avgTokens?: { total: number; cached: number };
  }>;
  sortedKeys: string[];
}

export interface EvalsReport {
  summary: Metrics['summary'];
  results: Record<string, RunResult[]>;
  stats: Metrics['testStats'];
  timestamp: string;
  runCount: number;
  agent: string;
  serving: string;
  model: string;
  reasoningEffort?: ReasoningEffort;
  totalRuntime?: number;
  skillVersion?: string;
  cliVersion?: string;
}

export function isEarlyFailureRun(checks?: ScenarioCheck[] | null): boolean {
  return !!(checks && checks.some(c => c.isEarlyFailure));
}

export function calculateMetrics(allResults: Record<string, RunResult[]>, runsPerTest: number): Metrics {
  const runTypeOrder: Record<string, number> = { 'unguided': 1, 'guided': 2 };

  const sortedKeys = Object.keys(allResults).sort((a, b) => {
    const [taskNameA, guideNameA, runTypeA] = a.split(' - ');
    const [taskNameB, guideNameB, runTypeB] = b.split(' - ');

    if (taskNameA !== taskNameB) {
      return taskNameA.localeCompare(taskNameB);
    }
    if (guideNameA !== guideNameB) {
      return guideNameA.localeCompare(guideNameB);
    }

    const orderA = runTypeOrder[runTypeA] || 99;
    const orderB = runTypeOrder[runTypeB] || 99;

    if (orderA !== orderB) {
      return orderA - orderB;
    }
    return runTypeA.localeCompare(runTypeB);
  });

  const testStats: Metrics['testStats'] = {};

  for (const name of sortedKeys) {
    const runs = allResults[name];
    let passedChecks = 0;
    let totalChecks = 0;

    let earlyFailures = 0;
    const passRates: number[] = [];
    const bucketCounts = createEmptyBucketCounts();
    for (const run of runs) {
      const checks = run.results;
      if (isEarlyFailureRun(checks)) {
        earlyFailures++;
        continue;
      }
      const passCount = checks.filter(c => c.passed).length;
      const totalCount = checks.length;
      passedChecks += passCount;
      totalChecks += totalCount;
      if (totalCount > 0) {
        passRates.push((passCount / totalCount) * 100);
      }
      for (const check of checks) {
        const bucket = classifyCheckBucket(check.message);
        if (bucket) {
          bucketCounts[bucket].total++;
          if (check.passed) bucketCounts[bucket].passed++;
        }
      }
    }
    passRates.sort((a, b) => a - b);

    const mid = Math.floor(passRates.length / 2);
    const median = passRates.length === 0 ? 0 : (
      passRates.length % 2 === 0
        ? (passRates[mid - 1] + passRates[mid]) / 2
        : passRates[mid]
    );

    const buckets = summarizeBuckets(bucketCounts);

    let guideUsageCount = 0;
    let toolActivationCount = 0;
    let recallSum = 0;
    let recallRunCount = 0;
    const [, , runType] = name.split(' - ');

    if (runType === 'guided') {
      runs.forEach(run => {
        if (isEarlyFailureRun(run.results)) {
          return;
        }
        const recall = getGuideRecall(run);
        if (recall) {
          if (recall.matched.length > 0) {
            guideUsageCount++;
          }
          recallSum += recall.ratio;
          recallRunCount++;
        } else {
          const guidesUsed = run.guidesUsed || [];
          const expectedGuide = run.guideName;
          if (expectedGuide && guidesUsed.includes(expectedGuide)) {
            guideUsageCount++;
          }
        }

        const toolsUsed = run.guidanceToolsUsed || [];
        const prefixes = run.expectedToolPrefixes || [];
        if (prefixes.length > 0 && toolsUsed.some(t => prefixes.some(p => t.startsWith(p)))) {
          toolActivationCount++;
        }
      });
    }

    let totalTokensForConfig = 0;
    let cachedTokensForConfig = 0;
    let runsWithTokenData = 0;

    runs.forEach(run => {
      if (run.tokenUsage) {
        totalTokensForConfig += run.tokenUsage.total || 0;
        cachedTokensForConfig += run.tokenUsage.cached || 0;
        runsWithTokenData++;
      }
    });
    testStats[name] = {
      medianPassRate: Math.round(median),
      runPassRates: passRates.map(r => Math.round(r)),
      runsUsingGuide: runType === 'guided' ? guideUsageCount : undefined,
      runsWithToolActivation: runType === 'guided' ? toolActivationCount : undefined,
      ...(runType === 'guided' && recallRunCount > 0 ? { multiGuideRecallRate: Math.round((recallSum / recallRunCount) * 100) } : {}),
      ...(buckets ? { buckets } : {}),
      runCount: runs.length,
      passedChecks,
      totalChecks,
      earlyFailures,
      avgTokens: runsWithTokenData > 0 ? {
        total: Math.round(totalTokensForConfig / runsWithTokenData),
        cached: Math.round(cachedTokensForConfig / runsWithTokenData)
      } : undefined
    };
  }

  const uniqueTasks = new Set<string>();
  for (const name of sortedKeys) {
    uniqueTasks.add(name.replace(/ - (guided|unguided)$/, ''));
  }

  const calcSummary = (runType: 'guided' | 'unguided') => {
    const medians: number[] = [];
    let passed = 0;
    let total = 0;
    let guideUsageCount = 0;
    let toolActivationCount = 0;
    let totalGuidedRuns = 0;
    let guidedEarlyFailures = 0;
    let earlyFailures = 0;
    let totalRuns = 0;
    let totalTokens = 0;
    let cachedTokens = 0;
    let configsWithTokenData = 0;
    let recallSum = 0;
    let recallCount = 0;
    const aggBuckets = createEmptyBucketCounts();

    for (const prefix of uniqueTasks) {
      const k = `${prefix} - ${runType}`;
      const otherKey = `${prefix} - ${runType === 'guided' ? 'unguided' : 'guided'}`;
      const stats = testStats[k];
      if (!stats) continue;

      const otherStats = testStats[otherKey];
      const validPair = stats.totalChecks > 0 && (!otherStats || otherStats.totalChecks > 0);

      if (validPair) {
        passed += stats.passedChecks;
        total += stats.totalChecks;
        medians.push(stats.medianPassRate);
        if (stats.buckets) {
          for (const b of CHECK_BUCKETS) {
            const bStats = stats.buckets[b];
            if (bStats) {
              aggBuckets[b].passed += bStats.passed;
              aggBuckets[b].total += bStats.total;
            }
          }
        }
      }
      earlyFailures += stats.earlyFailures || 0;
      totalRuns += stats.runCount || 0;

      if (stats.avgTokens) {
        totalTokens += stats.avgTokens.total * (stats.runCount || 1);
        cachedTokens += stats.avgTokens.cached * (stats.runCount || 1);
        configsWithTokenData++;
      }

      if (runType === 'guided') {
        guideUsageCount += stats.runsUsingGuide || 0;
        toolActivationCount += stats.runsWithToolActivation || 0;
        totalGuidedRuns += stats.runCount || 0;
        guidedEarlyFailures += stats.earlyFailures || 0;
        for (const run of allResults[k] || []) {
          if (isEarlyFailureRun(run.results)) continue;
          const recall = getGuideRecall(run);
          if (recall) {
            recallSum += recall.ratio;
            recallCount++;
          }
        }
      }
    }

    const sortedMedians = [...medians].sort((a, b) => a - b);
    const mid = Math.floor(sortedMedians.length / 2);
    const median = sortedMedians.length === 0 ? 0 :
      (sortedMedians.length % 2 === 0
        ? (sortedMedians[mid - 1] + sortedMedians[mid]) / 2
        : sortedMedians[mid]);

    const completedGuidedRuns = totalGuidedRuns - guidedEarlyFailures;
    const summaryBuckets = summarizeBuckets(aggBuckets);

    return {
      median: Math.round(median),
      passed,
      total,
      rate: total ? Math.round((passed / total) * 100) : 0,
      guideUsageCount,
      totalGuidedRuns,
      toolActivationCount,
      earlyFailures,
      totalRuns,
      earlyFailureRate: totalRuns ? Math.round((earlyFailures / totalRuns) * 100) : 0,
      toolActivationRate: completedGuidedRuns ? Math.round((toolActivationCount / completedGuidedRuns) * 100) : 0,
      guideUsageRate: completedGuidedRuns ? Math.round((guideUsageCount / completedGuidedRuns) * 100) : 0,
      multiGuideRecallRate: recallCount > 0 ? Math.round((recallSum / recallCount) * 100) : undefined,
      buckets: summaryBuckets,
      totalTokens: configsWithTokenData > 0 ? { total: totalTokens, cached: cachedTokens } : undefined
    };
  };

  const uStats = calcSummary('unguided');
  const gStats = calcSummary('guided');

  const numberOfTasks = uniqueTasks.size;
  const expectedTotalRuns = numberOfTasks * runsPerTest;

  const totalTokensSum = (uStats.totalTokens?.total || 0) + (gStats.totalTokens?.total || 0);
  const cachedTokensSum = (uStats.totalTokens?.cached || 0) + (gStats.totalTokens?.cached || 0);



  return {
    summary: {
      unguidedMedian: uStats.median,
      guidedMedian: gStats.median,
      unguidedPassRate: uStats.rate,
      guidedPassRate: gStats.rate,
      unguidedPassed: uStats.passed,
      unguidedTotal: uStats.total,
      guidedPassed: gStats.passed,
      guidedTotal: gStats.total,
      runsPerTest,
      expectedTotalRuns,
      taskCount: numberOfTasks,
      runCountPerTask: runsPerTest,
      guideUsageRate: gStats.guideUsageRate,
      guideUsageCount: gStats.guideUsageCount,
      totalGuidedRuns: gStats.totalGuidedRuns,
      toolActivationRate: gStats.toolActivationRate,
      toolActivationCount: gStats.toolActivationCount,
      ...(gStats.multiGuideRecallRate !== undefined ? { multiGuideRecallRate: gStats.multiGuideRecallRate } : {}),
      ...(uStats.buckets ? { unguidedBuckets: uStats.buckets } : {}),
      ...(gStats.buckets ? { guidedBuckets: gStats.buckets } : {}),

      unguidedEarlyFailures: uStats.earlyFailures,
      unguidedEarlyFailureRate: uStats.earlyFailureRate,
      guidedEarlyFailures: gStats.earlyFailures,
      guidedEarlyFailureRate: gStats.earlyFailureRate,
      totalTokens: totalTokensSum > 0 ? { total: totalTokensSum, cached: cachedTokensSum } : undefined,
      unguidedTotalTokens: uStats.totalTokens,
      guidedTotalTokens: gStats.totalTokens
    },
    testStats,
    sortedKeys
  };
}
