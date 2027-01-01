import fs from 'node:fs';
import path from 'node:path';
import { guidesDir } from '../core/paths.ts';
import {
  AWAITING_CLA_LABEL,
  INTAKE_CLA_MARKER,
  INTAKE_CLOSE_MARKER,
  evaluatePrIntake,
  extractIssueNumbers,
  formatAutoCloseComment,
  formatClaHoldComment,
  hasLabel,
  hasNoAtlTriageDirective,
  type PrIntakeDecision
} from './pr-intake.ts';
import {
  extractNoreplyLogin,
  loadAtlConfig,
  parsePrimaryBlameAuthor,
  planIssueTriage,
  planPrRouting,
  upsertDemoPreviewInBody,
  type AtlConfig,
  type IssueTriagePlan
} from './reviewer-routing.ts';
import { githubApi, isBotLogin, type IssueTimelineSummary } from './github-client.ts';
import {
  planLlmIssueTriage,
  requestIssueTriage,
  sanitizeForLog,
  type LlmIssueTriageFn,
  type LlmIssueTriagePlan
} from './llm-issue-triage.ts';

function isTruthyEnv(value: string | undefined): boolean {
  return value === 'true' || value === '1';
}

function isEnvDryRun(): boolean {
  return isTruthyEnv(process.env.DRY_RUN);
}

function isEnvLlmDryRun(): boolean {
  return isTruthyEnv(process.env.LLM_TRIAGE_DRY_RUN);
}

/** Labels that mark pipeline-managed issues, which keep the deterministic `needs-atl` flow. */
const LLM_SKIP_LABELS = ['new-feature', 'new-use-case'];

function runMutation(isDryRun: boolean, actionDesc: string, fn: () => void): void {
  if (isDryRun) {
    console.log(`[DRY RUN] Would ${actionDesc}`);
    return;
  }
  try {
    fn();
  } catch (err) {
    console.error(`Failed to ${actionDesc}:`, err);
  }
}

export interface HandleIssueOptions {
  dryRun?: boolean;
  guidesRootDir?: string;
  currentAssignees?: string[];
  /** Issue title, used only by the Gemini fallback. */
  title?: string;
  /** GitHub `issues` event action (`opened`, `labeled`, ...). The Gemini fallback only runs on `opened`. */
  eventAction?: string;
  authorIsBot?: boolean;
  /** Enables the Gemini fallback when the deterministic plan finds no ATL. */
  llm?: boolean;
  /** Logs Gemini decisions without applying them (shadow mode). Defaults to `LLM_TRIAGE_DRY_RUN`. */
  llmDryRun?: boolean;
  /** Test seam for the Gemini call. */
  llmTriage?: LlmIssueTriageFn;
}

export interface LlmFallbackEligibilityInput {
  eventAction?: string;
  authorIsBot?: boolean;
  currentAssignees: readonly string[];
  labels: readonly string[];
  plan: IssueTriagePlan;
  title: string;
  body: string;
}

export function shouldRunLlmFallback(input: LlmFallbackEligibilityInput): boolean {
  return (
    input.eventAction === 'opened' &&
    !input.authorIsBot &&
    input.currentAssignees.length === 0 &&
    input.plan.matchedAtls.length === 0 &&
    !LLM_SKIP_LABELS.some(l => hasLabel(input.labels, l)) &&
    input.title.trim().length > 0 &&
    input.body.trim().length > 0
  );
}

function computeEffectiveLabels(labels: readonly string[], plan: IssueTriagePlan): string[] {
  const removeLower = new Set(plan.labelsToRemove.map(l => l.toLowerCase()));
  return [...labels.filter(l => !removeLower.has(l.trim().toLowerCase())), ...plan.labelsToAdd];
}

export async function handleIssue(
  issueNumber: number,
  labels: string[],
  issueDescription: string,
  atlConfig: AtlConfig,
  options?: HandleIssueOptions
): Promise<string[]> {
  const isDryRun = options?.dryRun ?? isEnvDryRun();
  console.log(`Triaging issue #${issueNumber} with labels: ${labels.join(', ')}`);

  if (hasNoAtlTriageDirective(issueDescription)) {
    console.log(`Issue #${issueNumber} contains <!-- no-atl-triage --> directive. Skipping ATL triage.`);
    return [];
  }

  let currentAssignees = options?.currentAssignees;
  let assigneesUnknown = false;
  if (!currentAssignees) {
    try {
      currentAssignees = githubApi.getIssueSnapshot(issueNumber).assignees;
    } catch (err) {
      console.warn(`Failed to fetch current assignees for issue #${issueNumber}:`, err);
      currentAssignees = [];
      assigneesUnknown = true;
    }
  }

  let timeline: IssueTimelineSummary | undefined;
  try {
    timeline = githubApi.getIssueTimelineSummary(issueNumber);
  } catch (err) {
    console.warn(`Failed to fetch event history for issue #${issueNumber}:`, err);
  }

  const plan = planIssueTriage({
    labels,
    description: issueDescription,
    atlConfig,
    guidesRootDir: options?.guidesRootDir,
    currentAssignees,
    unassignedLoginsLower: timeline?.unassignedLower,
    unlabeledLower: timeline?.unlabeledLower
  });

  const labelsToAdd = [...plan.labelsToAdd];
  const labelsToRemove = [...plan.labelsToRemove];
  const assigneesToAdd = [...plan.assigneesToAdd];

  let llmError: unknown;
  const title = options?.title ?? '';
  if (
    options?.llm &&
    shouldRunLlmFallback({
      eventAction: options.eventAction,
      authorIsBot: options.authorIsBot,
      currentAssignees,
      labels,
      plan,
      title,
      body: issueDescription
    })
  ) {
    if (assigneesUnknown) {
      llmError = new Error('could not fetch current assignees, so the Gemini fallback was skipped');
    } else {
      try {
        const triage = options.llmTriage ?? requestIssueTriage;
        const decision = await triage({ title, body: issueDescription, atlConfig });
        const llmPlan = planLlmIssueTriage({
          decision,
          atlConfig,
          effectiveLabels: computeEffectiveLabels(labels, plan),
          currentAssignees,
          unassignedLoginsLower: timeline?.unassignedLower,
          unlabeledLower: timeline?.unlabeledLower
        });
        const llmDryRun = options.llmDryRun ?? isEnvLlmDryRun();
        logLlmDecision(issueNumber, decision.confidence, decision.reason, llmPlan, llmDryRun);
        if (llmPlan.apply && !llmDryRun) {
          assigneesToAdd.push(...llmPlan.assigneesToAdd);
          labelsToAdd.push(...llmPlan.labelsToAdd);
          if (llmPlan.assignsKnownAtl) {
            const idx = labelsToAdd.findIndex(l => l.toLowerCase() === 'needs-atl');
            if (idx !== -1) labelsToAdd.splice(idx, 1);
            if (hasLabel(labels, 'needs-atl') && !hasLabel(labelsToRemove, 'needs-atl')) {
              labelsToRemove.push('needs-atl');
            }
          }
        }
      } catch (err) {
        // Apply the deterministic plan first, then rethrow so the workflow run fails loudly.
        llmError = err;
      }
    }
  }

  if (labelsToAdd.length > 0 || labelsToRemove.length > 0 || assigneesToAdd.length > 0) {
    const parts: string[] = [];
    if (labelsToAdd.length > 0) parts.push(`add label(s) [${labelsToAdd.join(', ')}]`);
    if (labelsToRemove.length > 0) parts.push(`remove label(s) [${labelsToRemove.join(', ')}]`);
    if (assigneesToAdd.length > 0) parts.push(`assign [${assigneesToAdd.join(', ')}]`);
    runMutation(isDryRun, `update issue #${issueNumber}: ${parts.join('; ')}`, () =>
      githubApi.editItem('issue', issueNumber, {
        addLabels: labelsToAdd,
        removeLabels: labelsToRemove,
        addAssignees: assigneesToAdd
      })
    );
  }

  if (llmError !== undefined) {
    throw new Error(`Gemini issue triage failed for issue #${issueNumber}`, { cause: llmError });
  }
  return assigneesToAdd;
}

function logLlmDecision(
  issueNumber: number,
  confidence: string,
  reason: string,
  llmPlan: LlmIssueTriagePlan,
  llmDryRun: boolean
): void {
  console.log(
    `Gemini triage for issue #${issueNumber}: confidence=${confidence}; reason="${sanitizeForLog(reason)}"`
  );
  if (llmPlan.rejectedAssignees.length > 0 || llmPlan.rejectedLabels.length > 0) {
    const rejected = [...llmPlan.rejectedAssignees, ...llmPlan.rejectedLabels].map(v => sanitizeForLog(v, 60));
    console.warn(`Gemini triage proposed values outside the allowlists (dropped): [${rejected.join(', ')}]`);
  }
  if (!llmPlan.apply) {
    console.log('Gemini triage confidence is not high; no Gemini changes applied.');
    return;
  }
  const parts: string[] = [];
  if (llmPlan.labelsToAdd.length > 0) parts.push(`add label(s) [${llmPlan.labelsToAdd.join(', ')}]`);
  if (llmPlan.assigneesToAdd.length > 0) parts.push(`assign [${llmPlan.assigneesToAdd.join(', ')}]`);
  if (llmPlan.assignsKnownAtl) parts.push("clear 'needs-atl'");
  const summary = parts.length > 0 ? parts.join('; ') : 'no changes';
  console.log(llmDryRun ? `[LLM DRY RUN] Gemini would ${summary}` : `Gemini triage: ${summary}`);
}

export interface TriagePullRequestOptions {
  dryRun?: boolean;
  headRef?: string;
  guidesRootDir?: string;
  _recheckedCla?: boolean;
}

export interface TriagePullRequestResult {
  decision: PrIntakeDecision | null;
  reviewers: string[];
}

const FRONTMATTER_BLOCK_RE = /^---\r?\n[\s\S]*?\r?\n---/;

function hasFrontmatterEdit(prNumber: number, files: readonly string[], guidesRoot: string): boolean {
  if (files.length !== 1) return false;
  const rel = files[0].replace(/\\/g, '/').replace(/^\.\//, '');
  if (!/^guides\/[^/]+\/[^/]+\/guide\.md$/.test(rel)) return false;

  const prContent = githubApi.getPrFileContent(prNumber, rel);
  if (prContent === null) return false;

  const parts = rel.split('/');
  const localGuidePath = path.join(guidesRoot, parts[1], parts[2], 'guide.md');
  let localContent: string;
  try {
    localContent = fs.readFileSync(localGuidePath, 'utf8');
  } catch {
    // A brand-new guide.md that does not exist on main is never a prose typo fix.
    return true;
  }

  const prFm = prContent.match(FRONTMATTER_BLOCK_RE)?.[0] ?? '';
  const localFm = localContent.match(FRONTMATTER_BLOCK_RE)?.[0] ?? '';
  return prFm !== localFm;
}

export function triagePullRequest(
  prNumber: number,
  atlConfig: AtlConfig,
  options?: TriagePullRequestOptions
): TriagePullRequestResult {
  const isDryRun = options?.dryRun ?? isEnvDryRun();
  const guidesRoot = options?.guidesRootDir ?? guidesDir;
  const meta = githubApi.getPrIntakeMetadata(prNumber);

  if (meta.state.toUpperCase() !== 'OPEN') {
    console.log(`PR #${prNumber} is ${meta.state}. Skipping triage.`);
    return { decision: null, reviewers: [] };
  }
  if (meta.isDraft) {
    console.log(`PR #${prNumber} is in draft mode. Skipping triage until marked ready for review.`);
    return { decision: null, reviewers: [] };
  }

  const writeAccessCache = new Map<string, boolean>();
  const checkWriteAccess = (login: string): boolean => {
    const key = login.trim().toLowerCase();
    if (!key) return false;
    const cached = writeAccessCache.get(key);
    if (cached !== undefined) return cached;
    const allowed = githubApi.hasUserWriteAccess(login);
    writeAccessCache.set(key, allowed);
    return allowed;
  };

  const authorHasWriteAccess = meta.authorIsBot ? true : meta.isSameRepo || checkWriteAccess(meta.author);
  const authorIsOrgMember = !authorHasWriteAccess && githubApi.isOrgMember(meta.author);
  const hasMaintainerEngagement =
    !authorHasWriteAccess && !authorIsOrgMember && meta.participantLogins.some(checkWriteAccess);

  let decision = evaluatePrIntake({
    prAuthor: meta.author,
    authorIsBot: meta.authorIsBot,
    authorHasWriteAccess,
    authorIsOrgMember,
    hasMaintainerEngagement,
    prLabels: meta.labels,
    title: meta.title,
    body: meta.body,
    files: meta.files,
    additions: meta.additions,
    deletions: meta.deletions,
    claState: meta.claState,
    resolveIssue: githubApi.getLinkedIssueInfo
  });

  if (
    (decision.kind === 'allow' || decision.kind === 'hold-cla') &&
    decision.via === 'prose-typo-fix' &&
    hasFrontmatterEdit(prNumber, meta.files, guidesRoot)
  ) {
    decision = {
      kind: 'close',
      reason: 'no-approved-issue',
      referencedIssues: extractIssueNumbers(meta.title, meta.body)
    };
  }

  let cachedTimeline: IssueTimelineSummary | null | undefined;
  const getTimeline = (): IssueTimelineSummary | null => {
    if (cachedTimeline !== undefined) return cachedTimeline;
    try {
      cachedTimeline = githubApi.getIssueTimelineSummary(prNumber);
    } catch (err) {
      console.warn(`Failed to fetch timeline events for PR #${prNumber}:`, err);
      cachedTimeline = null;
    }
    return cachedTimeline;
  };

  const findStaleBotReviewers = (keepResolvedLower: ReadonlySet<string>): string[] => {
    const stale = meta.reviewRequests.filter(r => !keepResolvedLower.has(r.toLowerCase()));
    if (stale.length === 0) return [];
    const botRequested = getTimeline()?.botRequestedLower ?? new Set<string>();
    return stale.filter(c => botRequested.has(c.toLowerCase()));
  };

  switch (decision.kind) {
    case 'close': {
      const toRemove = findStaleBotReviewers(new Set());
      if (toRemove.length > 0) {
        runMutation(isDryRun, `remove premature bot reviewer(s) from PR #${prNumber}: ${toRemove.join(',')}`, () =>
          githubApi.editItem('pr', prNumber, { removeReviewers: toRemove })
        );
      }
      const alreadyCommented = meta.comments.some(c => c.body.includes(INTAKE_CLOSE_MARKER));
      const closeComment = formatAutoCloseComment(meta.author, decision.referencedIssues);
      if (isDryRun) {
        console.log(
          `[DRY RUN] Intake CLOSE (${decision.reason}, refs=${decision.referencedIssues.join(',') || 'none'}): would comment and close PR #${prNumber}.`
        );
      } else {
        if (!alreadyCommented) githubApi.addPrComment(prNumber, closeComment);
        githubApi.closePr(prNumber);
        console.log(`Closed unapproved external PR #${prNumber} (${decision.reason}).`);
      }
      return { decision, reviewers: [] };
    }

    case 'hold-cla': {
      const toRemove = findStaleBotReviewers(new Set());
      const needLabel = !hasLabel(meta.labels, AWAITING_CLA_LABEL);
      const alreadyCommented = meta.comments.some(c => c.body.includes(INTAKE_CLA_MARKER));
      if (isDryRun) {
        if (toRemove.length > 0) {
          console.log(`[DRY RUN] Would remove premature bot reviewer(s) from PR #${prNumber}: ${toRemove.join(',')}`);
        }
        console.log(
          `[DRY RUN] Intake HOLD-CLA (cla=${decision.claState}, via=${decision.via}): would ensure '${AWAITING_CLA_LABEL}' label and withhold reviewers on PR #${prNumber}.`
        );
      } else {
        if (needLabel || toRemove.length > 0) {
          githubApi.editItem('pr', prNumber, {
            addLabels: needLabel ? [AWAITING_CLA_LABEL] : undefined,
            removeReviewers: toRemove
          });
        }
        if (decision.claState === 'failure' && !alreadyCommented) {
          githubApi.addPrComment(prNumber, formatClaHoldComment(meta.author));
        }
        // Guard against cla/google completing while pull_request_target was applying awaiting-cla:
        if (needLabel && decision.claState !== 'failure' && !options?._recheckedCla) {
          if (githubApi.getPrIntakeMetadata(prNumber).claState === 'success') {
            return triagePullRequest(prNumber, atlConfig, { ...options, _recheckedCla: true });
          }
        }
      }
      return { decision, reviewers: [] };
    }

    case 'allow': {
      console.log(`Triaging PR #${prNumber} by author: @${meta.author} (${meta.files.length} file(s))`);

      if (hasNoAtlTriageDirective(meta.body)) {
        if (hasLabel(meta.labels, AWAITING_CLA_LABEL)) {
          runMutation(isDryRun, `remove '${AWAITING_CLA_LABEL}' from PR #${prNumber}`, () =>
            githubApi.editItem('pr', prNumber, { removeLabels: [AWAITING_CLA_LABEL] })
          );
        }
        console.log(`PR #${prNumber} contains <!-- no-atl-triage --> directive. Skipping ATL triage.`);
        return { decision, reviewers: [] };
      }

      const headRef =
        options?.headRef ?? ((meta.isSameRepo && meta.headRefName) || meta.headRefOid || 'main');
      const nextBody = upsertDemoPreviewInBody(headRef, meta.body, meta.files);
      if (nextBody !== meta.body) {
        runMutation(isDryRun, `update demo preview links in PR #${prNumber} description`, () =>
          githubApi.updatePrBody(prNumber, nextBody)
        );
      }

      const timeline = getTimeline();
      const emailLoginCache = new Map<string, string | null>();
      let cachedOpenCounts: ReadonlyMap<string, number> | undefined;

      const readGuidePrimaryAuthor = (guideAbsPath: string): string | null => {
        let guideMarkdown: string;
        try {
          guideMarkdown = fs.readFileSync(guideAbsPath, 'utf8');
        } catch {
          return null;
        }
        const porcelain = githubApi.getGuideBlamePorcelain(guideAbsPath);
        if (!porcelain) return null;
        const primary = parsePrimaryBlameAuthor(guideMarkdown, porcelain);
        if (!primary) return null;

        let login = emailLoginCache.get(primary.email);
        if (login === undefined) {
          login = githubApi.getCommitAuthorLogin(primary.sha) ?? extractNoreplyLogin(primary.email);
          emailLoginCache.set(primary.email, login);
        }
        if (!login || isBotLogin(login)) return null;
        return checkWriteAccess(login) ? login : null;
      };

      const plan = planPrRouting({
        prNumber,
        author: meta.author,
        labels: meta.labels,
        files: meta.files,
        atlConfig,
        guidesRootDir: options?.guidesRootDir,
        reviewRequests: meta.reviewRequests,
        reviews: meta.reviews,
        removedReviewers: timeline?.removedReviewersLower,
        unlabeledLabels: timeline?.unlabeledLower,
        openReviewCounts: () => (cachedOpenCounts ??= githubApi.getOpenPrReviewCounts()),
        readPrGuideContent: relPath => githubApi.getPrFileContent(prNumber, relPath),
        readGuidePrimaryAuthor
      });

      for (const choice of plan.leadChoices) {
        console.log(`${choice.target} -> Lead reviewer: @${choice.lead}`);
      }

      const resolvedLower = new Set(plan.allResolvedReviewers.map(r => r.toLowerCase()));
      const reviewersToRemove = findStaleBotReviewers(resolvedLower);

      const hasEdits =
        plan.labelsToAdd.length > 0 ||
        plan.labelsToRemove.length > 0 ||
        reviewersToRemove.length > 0 ||
        plan.reviewersToRequest.length > 0;

      if (hasEdits) {
        const summary: string[] = [];
        if (plan.labelsToAdd.length) summary.push(`+labels [${plan.labelsToAdd.join(', ')}]`);
        if (plan.labelsToRemove.length) summary.push(`-labels [${plan.labelsToRemove.join(', ')}]`);
        if (reviewersToRemove.length) summary.push(`-reviewers [${reviewersToRemove.join(', ')}]`);
        if (plan.reviewersToRequest.length) summary.push(`+reviewers [${plan.reviewersToRequest.join(', ')}]`);
        runMutation(isDryRun, `edit PR #${prNumber}: ${summary.join('; ')}`, () =>
          githubApi.editItem('pr', prNumber, {
            addLabels: plan.labelsToAdd,
            removeLabels: plan.labelsToRemove,
            removeReviewers: reviewersToRemove,
            addReviewers: plan.reviewersToRequest
          })
        );
      } else {
        console.log('No label or reviewer changes needed for this PR.');
      }

      return { decision, reviewers: plan.reviewersToRequest };
    }

    default: {
      const _exhaustive: never = decision;
      throw new Error(`Unhandled intake decision: ${JSON.stringify(_exhaustive)}`);
    }
  }
}

export async function main(): Promise<void> {
  const atlConfig = loadAtlConfig();
  const eventPath = process.env.GITHUB_EVENT_PATH;
  const isDryRun = process.argv.includes('--dry-run') || isEnvDryRun();

  if (eventPath && fs.existsSync(eventPath)) {
    console.log(`Processing GitHub Actions event from ${eventPath}`);
    const event = JSON.parse(fs.readFileSync(eventPath, 'utf8'));

    if (event.issue) {
      const labels = (event.issue.labels || []).map((l: { name: string }) => l.name);
      const eventAction = typeof event.action === 'string' ? event.action : undefined;
      await handleIssue(event.issue.number, labels, event.issue.body || '', atlConfig, {
        dryRun: isDryRun,
        title: event.issue.title || '',
        eventAction,
        authorIsBot: isBotLogin(event.issue.user?.login, event.issue.user?.type === 'Bot'),
        llm: eventAction === 'opened' && (event.issue.assignees?.length ?? 0) === 0
      });
    } else if (event.pull_request) {
      triagePullRequest(event.pull_request.number, atlConfig, { dryRun: isDryRun });
    } else if (
      process.env.GITHUB_EVENT_NAME === 'schedule' ||
      process.env.GITHUB_EVENT_NAME === 'workflow_dispatch'
    ) {
      const waitingPrs = githubApi.listOpenAwaitingClaPrs();
      console.log(`Scheduled CLA sweep: checking ${waitingPrs.length} awaiting-cla PR(s).`);
      for (const prNumber of waitingPrs) {
        try {
          triagePullRequest(prNumber, atlConfig, { dryRun: isDryRun });
        } catch (err) {
          console.error(`Failed to sweep awaiting-cla PR #${prNumber}:`, err);
          process.exitCode = 1;
        }
      }
    } else {
      console.log('Event is not a supported issue, pull_request, or scheduled sweep event. Skipping.');
    }
    return;
  }

  const useLlm = process.argv.includes('--llm');
  const args = process.argv.slice(2).filter(arg => arg !== '--dry-run' && arg !== '--llm');
  const type = args[0];
  const number = Number.parseInt(args[1] ?? '', 10);

  if (args.length < 2 || Number.isNaN(number) || (type !== 'issue' && type !== 'pr')) {
    console.log('Usage for manual testing:');
    console.log('  node src/ci/atl-triage.ts issue <number> [label1] [label2] ... [--dry-run] [--llm]');
    console.log('    --llm runs the Gemini fallback as if the issue was just opened (needs GEMINI_API_KEY).');
    console.log('  node src/ci/atl-triage.ts pr <number> [--dry-run]');
    process.exit(1);
  }

  if (type === 'issue') {
    const cliLabels = args.slice(2);
    const snap = githubApi.getIssueSnapshot(number);
    await handleIssue(number, cliLabels.length > 0 ? cliLabels : snap.labels, snap.body, atlConfig, {
      dryRun: isDryRun,
      currentAssignees: snap.assignees,
      title: snap.title ?? '',
      eventAction: useLlm ? 'opened' : undefined,
      authorIsBot: snap.authorIsBot ?? false,
      llm: useLlm,
      llmDryRun: isDryRun || isEnvLlmDryRun()
    });
  } else {
    triagePullRequest(number, atlConfig, { dryRun: isDryRun });
  }
}

if (process.argv[1] === import.meta.filename) {
  main().catch(err => {
    console.error(err);
    process.exitCode = 1;
  });
}
