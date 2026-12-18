import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  AGENDA_LABEL,
  ISSUE_TRIAGE_MODEL,
  MAX_BODY_CHARS,
  PLUGIN_DISTRIBUTION_OWNERS,
  buildAssigneeAllowlist,
  buildContentAreaCriteria,
  buildDecisionInput,
  buildDecisionRequestBody,
  buildLabelAllowlist,
  buildNonContentOwnerCriteria,
  getNonContentOwners,
  interpretDecisionResponse,
  planLlmIssueTriage,
  requestIssueTriage,
  sanitizeForLog,
  truncateText,
  type DecisionApiResponse,
  type LlmTriageDecision
} from './llm-issue-triage.ts';
import {
  CONFIG_OWNERS,
  DEFAULT_INFRA_OWNERS,
  EVAL_OWNERS,
  PUBLIC_HARNESS_OWNERS,
  type AtlConfig
} from './reviewer-routing.ts';

const atlConfig: AtlConfig = {
  default: {
    css: 'LeaVerou',
    html: 'LeaVerou',
    'ui-components': 'LeaVerou',
    accessibility: ['LJWatson', 'jenjknoll'],
    'chrome-extensions': ['oliverdunk', 'patrickkettner'],
    wasm: 'sbc100'
  },
  web_features: { 'web-otp': 'agektmr' },
  web_features_groups: { scrolling: 'bramus', css: 'LeaVerou', webassembly: 'sbc100' }
};

function makeDecisionResponse(overrides: Partial<NonNullable<DecisionApiResponse['answers']>> = {}): DecisionApiResponse {
  return {
    answers: {
      is_unroutable: { type: 'noul', noul: 0.05, value: false, confidence: 0.95 },
      issue_kind: {
        type: 'choice',
        choice: 'content',
        confidence: 0.92,
        probabilities: { content: 0.92, non_content: 0.05, policy: 0.02, unclear: 0.01 }
      },
      content_area: { type: 'choice', choice: 'category:css', confidence: 0.88, probabilities: { 'category:css': 0.88 } },
      non_content_owner: { type: 'choice', choice: 'none', confidence: 0.95, probabilities: { none: 0.95 } },
      label_agenda: { type: 'noul', noul: 0.05, value: false },
      label_big_picture: { type: 'noul', noul: 0.05, value: false },
      label_cli: { type: 'noul', noul: 0.05, value: false },
      label_tooling: { type: 'noul', noul: 0.05, value: false },
      label_gd_dev_eval: { type: 'noul', noul: 0.05, value: false },
      label_gd_dev_content: { type: 'noul', noul: 0.05, value: false },
      ...overrides
    }
  };
}

describe('llm-issue-triage allowlists', () => {
  it('derives non-content owners from reviewer-routing plus plugin owners and allows only ATLs plus them', () => {
    const expectedNonContent = new Set(
      [
        ...DEFAULT_INFRA_OWNERS,
        ...CONFIG_OWNERS,
        ...PUBLIC_HARNESS_OWNERS,
        ...EVAL_OWNERS,
        ...PLUGIN_DISTRIBUTION_OWNERS
      ].map(o => o.toLowerCase())
    );
    assert.deepEqual(new Set(getNonContentOwners().map(o => o.toLowerCase())), expectedNonContent);

    const allow = buildAssigneeAllowlist(atlConfig);
    for (const login of [
      'LeaVerou',
      'LJWatson',
      'jenjknoll',
      'agektmr',
      'bramus',
      'paulirish',
      'lusayaa',
      'rviscomi',
      'gilbertococchi'
    ]) {
      assert.equal(allow.get(login.toLowerCase()), login);
    }
    assert.equal(allow.has('evil-user'), false);
  });

  it('never allowlists privileged labels and keeps Agenda+', () => {
    const labels = buildLabelAllowlist();
    assert.equal(labels.get('agenda+'), AGENDA_LABEL);
    assert.equal(labels.get('cli'), 'CLI');
    for (const forbidden of ['pr-welcome', 'rls-blocking', 'P0', 'P1', 'P2', 'awaiting-cla', 'needs-atl']) {
      assert.equal(labels.has(forbidden.toLowerCase()), false, forbidden);
    }
    const sneaky = buildLabelAllowlist(['css', 'PR-Welcome', 'needs-atl', 'p1']);
    assert.deepEqual(Array.from(sneaky.values()), ['css']);
  });
});

describe('llm-issue-triage Decision 2 request construction', () => {
  it('builds content_area criteria from live atls.json and deduplicates overlapping group/category keys', () => {
    const criteria = buildContentAreaCriteria(atlConfig);
    assert.ok('feature:web-otp' in criteria);
    assert.ok('group:scrolling' in criteria);
    assert.ok('category:css' in criteria);
    assert.ok('category:wasm' in criteria);
    assert.ok('unowned:js' in criteria);
    assert.ok('not_content' in criteria);
    assert.equal('group:css' in criteria, false);
    assert.equal('group:webassembly' in criteria, false);
  });

  it('builds non_content_owner criteria for all routed non-content owners plus none', () => {
    const criteria = buildNonContentOwnerCriteria();
    assert.deepEqual(
      Object.keys(criteria).sort(),
      ['TravenReese', 'gilbertococchi', 'lusayaa', 'none', 'paulirish', 'rviscomi']
    );
    assert.match(criteria.rviscomi, /CODEOWNERS/);
    assert.match(criteria.rviscomi, /FEATURE_FALLBACKS/);
    assert.match(criteria.rviscomi, /tmp-\*/);
    assert.doesNotMatch(criteria.none, /CODEOWNERS/);
    assert.match(criteria.none, /plugin directory/);
    assert.match(criteria.paulirish, /\.github\/workflows/);
  });

  it('steers ARIA semantics on form controls to accessibility rather than forms', () => {
    const criteria = buildContentAreaCriteria(atlConfig);
    assert.match(criteria['category:accessibility'], /aria-invalid/);
    assert.match(criteria['category:accessibility'], /form control/);
    assert.match(criteria['category:css'], /scroll-affordance/);
    assert.match(criteria['group:scrolling'], /scroll\(\)\/view\(\) timelines/);
  });

  it('truncates title and body and builds a valid Decisions API request body', () => {
    const longTitle = 'T'.repeat(400);
    const longBody = 'B'.repeat(MAX_BODY_CHARS + 50);
    const input = buildDecisionInput(longTitle, longBody);
    assert.ok(input.includes(`Title: ${'T'.repeat(300)}\n[truncated]`));
    assert.ok(!input.includes('T'.repeat(301)));
    assert.ok(!input.includes('B'.repeat(MAX_BODY_CHARS + 1)));
    assert.equal(truncateText('short', 10), 'short');

    const body = buildDecisionRequestBody({ title: 't', body: 'b', atlConfig });
    assert.equal(body.model, ISSUE_TRIAGE_MODEL);
    assert.equal(body.questions.is_unroutable.type, 'noul');
    assert.equal(body.questions.issue_kind.type, 'choice');
    assert.equal(body.questions.content_area.type, 'choice');
    assert.equal(body.questions.non_content_owner.type, 'choice');
  });
});

describe('interpretDecisionResponse', () => {
  it('routes content categories (including co-ATLs and chrome-extensions -> extensions label)', () => {
    const a11y = interpretDecisionResponse(
      makeDecisionResponse({
        content_area: { type: 'choice', choice: 'category:accessibility', confidence: 0.91 }
      }),
      atlConfig
    );
    assert.deepEqual(a11y.assignees, ['LJWatson', 'jenjknoll']);
    assert.deepEqual(a11y.labels, ['content', 'accessibility']);
    assert.equal(a11y.confidence, 'high');

    const ext = interpretDecisionResponse(
      makeDecisionResponse({
        content_area: { type: 'choice', choice: 'category:chrome-extensions', confidence: 0.85 }
      }),
      atlConfig
    );
    assert.deepEqual(ext.assignees, ['oliverdunk', 'patrickkettner']);
    assert.deepEqual(ext.labels, ['content', 'extensions']);
    assert.equal(ext.confidence, 'high');
  });

  it('aggregates probabilities across categories sharing the same ATL (e.g. LeaVerou)', () => {
    const splitLea = interpretDecisionResponse(
      makeDecisionResponse({
        content_area: {
          type: 'choice',
          choice: 'category:ui-components',
          confidence: 0.41,
          probabilities: {
            'category:ui-components': 0.41,
            'category:html': 0.34,
            'category:css': 0.18,
            not_content: 0.07
          }
        }
      }),
      atlConfig
    );
    assert.deepEqual(splitLea.assignees, ['LeaVerou']);
    assert.deepEqual(splitLea.labels, ['content']);
    assert.equal(splitLea.confidence, 'high');
  });

  it('routes specific features, feature groups, and unowned content (js) cleanly', () => {
    const feat = interpretDecisionResponse(
      makeDecisionResponse({
        content_area: { type: 'choice', choice: 'feature:web-otp', confidence: 0.82 }
      }),
      atlConfig
    );
    assert.deepEqual(feat.assignees, ['agektmr']);
    assert.deepEqual(feat.labels, ['content']);
    assert.equal(feat.confidence, 'high');

    const grp = interpretDecisionResponse(
      makeDecisionResponse({
        content_area: { type: 'choice', choice: 'group:scrolling', confidence: 0.79 }
      }),
      atlConfig
    );
    assert.deepEqual(grp.assignees, ['bramus']);
    assert.deepEqual(grp.labels, ['content']);
    assert.equal(grp.confidence, 'high');

    const js = interpretDecisionResponse(
      makeDecisionResponse({
        content_area: { type: 'choice', choice: 'unowned:js', confidence: 0.84 }
      }),
      atlConfig
    );
    assert.deepEqual(js.assignees, []);
    assert.deepEqual(js.labels, ['content', 'js']);
    assert.equal(js.confidence, 'high');
  });

  it('routes non-content issues to a single primary owner and abstains on 43/43 ties', () => {
    const cli = interpretDecisionResponse(
      makeDecisionResponse({
        issue_kind: { type: 'choice', choice: 'non_content', confidence: 0.94 },
        content_area: { type: 'choice', choice: 'not_content', confidence: 0.93 },
        non_content_owner: { type: 'choice', choice: 'lusayaa', confidence: 0.89, probabilities: { lusayaa: 0.89, none: 0.02 } },
        label_cli: { type: 'noul', noul: 0.91 }
      }),
      atlConfig
    );
    assert.deepEqual(cli.assignees, ['lusayaa']);
    assert.deepEqual(cli.labels, ['CLI']);
    assert.equal(cli.confidence, 'high');

    const tie = interpretDecisionResponse(
      makeDecisionResponse({
        issue_kind: { type: 'choice', choice: 'non_content', confidence: 0.96 },
        content_area: { type: 'choice', choice: 'not_content', confidence: 0.95 },
        non_content_owner: {
          type: 'choice',
          choice: 'paulirish',
          confidence: 0.43,
          probabilities: { paulirish: 0.43, lusayaa: 0.43, none: 0.03 }
        },
        label_tooling: { type: 'noul', noul: 0.72 }
      }),
      atlConfig
    );
    assert.deepEqual(tie.assignees, []);
    assert.deepEqual(tie.labels, ['Tooling']);
    assert.equal(tie.confidence, 'high');

    const borderlineRick = interpretDecisionResponse(
      makeDecisionResponse({
        issue_kind: { type: 'choice', choice: 'non_content', confidence: 0.92 },
        content_area: { type: 'choice', choice: 'not_content', confidence: 0.9 },
        non_content_owner: { type: 'choice', choice: 'rviscomi', confidence: 0.75 },
        label_tooling: { type: 'noul', noul: 0.88 }
      }),
      atlConfig
    );
    assert.deepEqual(borderlineRick.assignees, []);
    assert.deepEqual(borderlineRick.labels, ['Tooling']);

    const strictThresholdRick = interpretDecisionResponse(
      makeDecisionResponse({
        issue_kind: { type: 'choice', choice: 'non_content', confidence: 0.92 },
        content_area: { type: 'choice', choice: 'not_content', confidence: 0.9 },
        non_content_owner: { type: 'choice', choice: 'rviscomi', confidence: 0.8 },
        label_tooling: { type: 'noul', noul: 0.88 }
      }),
      atlConfig
    );
    assert.deepEqual(strictThresholdRick.assignees, ['rviscomi']);

    const strongGilberto = interpretDecisionResponse(
      makeDecisionResponse({
        issue_kind: { type: 'choice', choice: 'non_content', confidence: 0.96 },
        content_area: { type: 'choice', choice: 'not_content', confidence: 0.95 },
        non_content_owner: { type: 'choice', choice: 'gilbertococchi', confidence: 0.95 },
        label_tooling: { type: 'noul', noul: 0.88 }
      }),
      atlConfig
    );
    assert.deepEqual(strongGilberto.assignees, ['gilbertococchi']);
  });

  it('routes policy issues to Agenda+ without assignees and rejects unroutable/spam issues', () => {
    const policy = interpretDecisionResponse(
      makeDecisionResponse({
        issue_kind: { type: 'choice', choice: 'policy', confidence: 0.65 },
        label_agenda: { type: 'noul', noul: 0.78 },
        label_big_picture: { type: 'noul', noul: 0.72 }
      }),
      atlConfig
    );
    assert.deepEqual(policy.assignees, []);
    assert.deepEqual(policy.labels, ['Agenda+', 'Big picture']);
    assert.equal(policy.confidence, 'high');

    const policyNoAgenda = interpretDecisionResponse(
      makeDecisionResponse({
        issue_kind: { type: 'choice', choice: 'policy', confidence: 0.72 },
        label_agenda: { type: 'noul', noul: 0.1 },
        label_big_picture: { type: 'noul', noul: 0.8 }
      }),
      atlConfig
    );
    assert.deepEqual(policyNoAgenda.labels, ['Big picture']);

    const spam = interpretDecisionResponse(
      makeDecisionResponse({
        is_unroutable: { type: 'noul', noul: 0.78 }
      }),
      atlConfig
    );
    assert.deepEqual(spam.assignees, []);
    assert.deepEqual(spam.labels, []);
    assert.equal(spam.confidence, 'low');

    const unclear = interpretDecisionResponse(
      makeDecisionResponse({
        issue_kind: { type: 'choice', choice: 'unclear', confidence: 0.8 }
      }),
      atlConfig
    );
    assert.equal(unclear.confidence, 'low');

    const contentAbstain = interpretDecisionResponse(
      makeDecisionResponse({
        content_area: { type: 'choice', choice: 'not_content', confidence: 0.8 }
      }),
      atlConfig
    );
    assert.equal(contentAbstain.confidence, 'medium');
    assert.deepEqual(contentAbstain.assignees, []);

    const nonContentAbstain = interpretDecisionResponse(
      makeDecisionResponse({
        issue_kind: { type: 'choice', choice: 'non_content', confidence: 0.9 },
        non_content_owner: { type: 'choice', choice: 'none', confidence: 0.9 }
      }),
      atlConfig
    );
    assert.equal(nonContentAbstain.confidence, 'medium');
  });

  it('treats safety-blocked prompts as low-confidence, throws on malformed responses, and sanitizes logs', () => {
    const blocked = interpretDecisionResponse({ promptFeedback: { blockReason: 'SAFETY' } }, atlConfig);
    assert.deepEqual(blocked.assignees, []);
    assert.deepEqual(blocked.labels, []);
    assert.equal(blocked.confidence, 'low');
    assert.match(blocked.reason, /blocked=SAFETY/);

    assert.throws(() => interpretDecisionResponse({}, atlConfig), /no answers/);
    assert.throws(() => interpretDecisionResponse({ answers: {} }, atlConfig), /missing numeric noul/);
    assert.throws(
      () =>
        interpretDecisionResponse(
          makeDecisionResponse({ issue_kind: { type: 'choice' } }),
          atlConfig
        ),
      /missing choice\/confidence/
    );
    assert.equal(sanitizeForLog('ok\n::error::pwned\u202e\u0007done'), 'ok ::error::pwned done');
    assert.equal(sanitizeForLog('x'.repeat(600)).length, 501);
  });
});

describe('requestIssueTriage', () => {
  it('fails loudly without GEMINI_API_KEY and never calls fetch', async () => {
    let called = false;
    const fetchFn = (async () => {
      called = true;
      return new Response('{}');
    }) as typeof fetch;
    await assert.rejects(
      requestIssueTriage({ title: 't', body: 'b', atlConfig }, { apiKey: '', fetchFn }),
      /GEMINI_API_KEY is not set/
    );
    assert.equal(called, false);
  });

  it('posts to v1beta/decisions with x-goog-api-key header, retries transient errors, and interprets the result', async () => {
    const seen: Array<{ url: string; init: RequestInit }> = [];
    let attempt = 0;
    const fetchFn = (async (url: string | URL | Request, init?: RequestInit) => {
      seen.push({ url: String(url), init: init ?? {} });
      attempt++;
      if (attempt === 1) return new Response('busy', { status: 503 });
      return new Response(JSON.stringify(makeDecisionResponse()), { status: 200 });
    }) as typeof fetch;

    const decision = await requestIssueTriage(
      { title: 't', body: 'b', atlConfig },
      { apiKey: 'secret-key', fetchFn, sleep: async () => {} }
    );
    assert.equal(decision.confidence, 'high');
    assert.deepEqual(decision.assignees, ['LeaVerou']);
    assert.equal(seen.length, 2);
    assert.equal(seen[0].url, 'https://generativelanguage.googleapis.com/v1beta/decisions');
    assert.ok(!seen[0].url.includes('secret-key'));
    assert.equal((seen[0].init.headers as Record<string, string>)['x-goog-api-key'], 'secret-key');
    assert.ok(seen[0].init.signal instanceof AbortSignal);
  });

  it('throws on non-retryable HTTP errors and after exhausting retries', async () => {
    const badRequest = (async () => new Response('bad', { status: 400 })) as typeof fetch;
    await assert.rejects(
      requestIssueTriage({ title: 't', body: 'b', atlConfig }, { apiKey: 'k', fetchFn: badRequest, sleep: async () => {} }),
      /HTTP 400/
    );
    let calls = 0;
    const sleeps: number[] = [];
    const down = (async () => {
      calls++;
      throw new TypeError('fetch failed');
    }) as typeof fetch;
    await assert.rejects(
      requestIssueTriage(
        { title: 't', body: 'b', atlConfig },
        { apiKey: 'k', fetchFn: down, sleep: async ms => void sleeps.push(ms), maxRetries: 2 }
      ),
      /request failed/
    );
    assert.equal(calls, 3);
    assert.deepEqual(sleeps, [1000, 2000]);

    let statusCalls = 0;
    const alwaysBusy = (async () => {
      statusCalls++;
      return new Response('overloaded', { status: 503 });
    }) as typeof fetch;
    await assert.rejects(
      requestIssueTriage({ title: 't', body: 'b', atlConfig }, { apiKey: 'k', fetchFn: alwaysBusy, sleep: async () => {}, maxRetries: 2 }),
      /HTTP 503/
    );
    assert.equal(statusCalls, 3);
  });
});

describe('planLlmIssueTriage', () => {
  const decision = (over: Partial<LlmTriageDecision>): LlmTriageDecision => ({
    assignees: [],
    labels: [],
    confidence: 'high',
    reason: '',
    ...over
  });

  it('filters to allowlists, dedupes case-insensitively, caps counts, and flags known ATLs', () => {
    const plan = planLlmIssueTriage({
      decision: decision({
        assignees: ['@leaverou', 'LeaVerou', 'evil-user', 'LJWatson', 'jenjknoll'],
        labels: ['CSS', 'css', 'pr-welcome', 'Content', 'agenda+', 'accessibility', 'html']
      }),
      atlConfig,
      effectiveLabels: ['content']
    });
    assert.deepEqual(plan.assigneesToAdd, ['LeaVerou', 'LJWatson']);
    assert.deepEqual(plan.labelsToAdd, ['css', 'Agenda+', 'accessibility']);
    assert.deepEqual(plan.rejectedAssignees, ['evil-user']);
    assert.deepEqual(plan.rejectedLabels, ['pr-welcome']);
    assert.equal(plan.assignsKnownAtl, true);
  });

  it('applies nothing below high confidence and does not flag non-content assignment as an ATL', () => {
    const medium = planLlmIssueTriage({
      decision: decision({ assignees: ['LeaVerou'], labels: ['css'], confidence: 'medium' }),
      atlConfig,
      effectiveLabels: []
    });
    assert.equal(medium.apply, false);
    assert.deepEqual([medium.assigneesToAdd, medium.labelsToAdd, medium.assignsKnownAtl], [[], [], false]);

    const nonContent = planLlmIssueTriage({
      decision: decision({ assignees: ['paulirish'] }),
      atlConfig,
      effectiveLabels: []
    });
    assert.deepEqual(nonContent.assigneesToAdd, ['paulirish']);
    assert.equal(nonContent.assignsKnownAtl, false);
  });

  it('respects current assignees and human unassign/unlabel history', () => {
    const plan = planLlmIssueTriage({
      decision: decision({ assignees: ['LeaVerou', 'bramus'], labels: ['css', 'Big picture'] }),
      atlConfig,
      effectiveLabels: [],
      currentAssignees: ['BRAMUS'],
      unassignedLoginsLower: new Set(['leaverou']),
      unlabeledLower: new Set(['css'])
    });
    assert.deepEqual(plan.assigneesToAdd, []);
    assert.deepEqual(plan.labelsToAdd, ['Big picture']);
  });
});

describe('llm-issue-triage bare-Node dependency boundary', () => {
  it('only imports node: builtins and relative modules', () => {
    const src = fs.readFileSync(path.join(import.meta.dirname, 'llm-issue-triage.ts'), 'utf8');
    const specifiers = Array.from(src.matchAll(/^import[^'"]*['"]([^'"]+)['"]/gm), m => m[1]);
    assert.ok(specifiers.length > 0);
    for (const spec of specifiers) {
      assert.ok(spec.startsWith('node:') || spec.startsWith('./'), spec);
    }
  });
});
