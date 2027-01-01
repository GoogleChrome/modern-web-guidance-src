// @ts-check
/**
 * @fileoverview Client controller for the Legacy Code Scan (`legacy-scan/`) dashboard page.
 * Loads either the allowlisted public JSON (`./data.json`) or, when signed in as a Googler in
 * `'remote'` mode, upgrades to the full 177-rule dataset (`legacy-scan/signed-in.json`) from the
 * private `guidance-evals` bucket via `ApiClient`.
 */
import { ApiClient, isAuthRejection } from '../api.js';
import { reloadAsRemote, resolveDataSource } from '../data-source.js';
import { initGoogleAuth, isSignInEnabled } from '../utils.js';
import {
  buildUrlSearchString,
  createExplorerModel,
  findNode,
  GUIDE_STAGE,
  HIDDEN_WHEN_EMPTY,
  isGuideStage,
  isRuleStage,
  layoutMap,
  leavesOf,
  MAP_HEIGHT,
  MAP_WIDTH,
  parseUrlFilterState,
  pct,
  pctShort,
  plural,
  pp,
  QUEUE_ORDER,
  RULE_STAGE,
  THIN_MARGIN,
  TREES,
  ZOOM_FLOOR,
} from './explorer-model.js';
import { html, raw, setHtml } from './html.js';

/** @typedef {import('./explorer-model.js').LegacyScanData} LegacyScanData */
/** @typedef {import('./explorer-model.js').LegacyScanRule} LegacyScanRule */
/** @typedef {import('./explorer-model.js').JudgedSample} JudgedSample */
/** @typedef {import('./explorer-model.js').StageMeta} StageMeta */
/** @typedef {import('./explorer-model.js').Tone} Tone */
/** @typedef {import('./explorer-model.js').RuleStage} RuleStage */
/** @typedef {import('./explorer-model.js').TreeNode} TreeNode */
/** @typedef {import('./explorer-model.js').ExplorerModel} ExplorerModel */
/** @typedef {import('./explorer-model.js').MapDot} MapDot */

const GITHUB_REPO_URL = 'https://github.com/GoogleChrome/modern-web-guidance-src';

/** @param {string} id */
function byId(id) {
  const el = document.getElementById(id);
  if (!el) throw new Error(`LegacyScan: missing #${id}`);
  return el;
}
/** @param {string} id */
function inputById(id) {
  const el = byId(id);
  if (!(el instanceof HTMLInputElement)) throw new Error(`LegacyScan: #${id} is not an <input>`);
  return el;
}
/** @param {string} id */
function selectById(id) {
  const el = byId(id);
  if (!(el instanceof HTMLSelectElement)) throw new Error(`LegacyScan: #${id} is not a <select>`);
  return el;
}
/** @param {string} id */
function dialogById(id) {
  const el = byId(id);
  if (!(el instanceof HTMLDialogElement)) throw new Error(`LegacyScan: #${id} is not a <dialog>`);
  return el;
}

/** @type {Readonly<Record<Tone, string>>} */
const TONE = {
  ok: 'var(--ok)',
  bad: 'var(--bad)',
  warn: 'var(--warn)',
  human: 'var(--human)',
  dim: 'var(--dim)',
  acc: 'var(--acc)',
};

/** @param {StageMeta} meta */
const badge = (meta) => html`<span class="stage-badge" style="--c:${raw(TONE[meta.tone])}">${meta.label}</span>`;

/** @param {LegacyScanRule} r */
const suffixOf = (r) => (r.id === r.guideId ? '' : r.id.startsWith(`${r.guideId}/`) ? r.id.slice(r.guideId.length) : ` (${r.id})`);

/**
 * Resolves a rule/guide link to `../guide.html?guide=<id>` without ever doubling `../`.
 * @param {string | undefined} guideLink
 * @param {string} guideId
 */
function resolveGuideHref(guideLink, guideId) {
  if (guideLink && /^https?:\/\//.test(guideLink)) return guideLink;
  if (guideLink) {
    const stripped = guideLink.replace(/^(?:\.\.\/|\/)+/, '');
    if (stripped.startsWith('guide.html')) return `../${stripped}`;
  }
  return `../guide.html?guide=${encodeURIComponent(guideId)}`;
}

/**
 * Surfaces a visible, actionable error banner when data loading fails for a non-auth reason.
 * @param {unknown} err
 * @param {string} source
 */
function renderLoadError(err, source) {
  const message = err instanceof Error ? err.message : String(err);
  const mainEl = document.getElementById('main-content');
  if (!mainEl) return;
  let banner = document.getElementById('xp-load-error');
  if (!banner) {
    banner = document.createElement('div');
    banner.id = 'xp-load-error';
    banner.className = 'load-error-banner';
    banner.setAttribute('role', 'alert');
    mainEl.prepend(banner);
  }
  const publicHint = source === 'remote'
    ? html` <a href="?source=public" class="load-error-link">Switch to public rules</a>`
    : html``;
  setHtml(
    banner,
    html`<strong>Could not load legacy-scan data (${source} mode):</strong> ${message}.${publicHint}`,
  );
  const explorerEl = document.getElementById('explorer');
  if (explorerEl) explorerEl.hidden = true;
}

/**
 * Bootstraps the page with loaded data.
 * @param {LegacyScanData} data
 */
function initExplorer(data) {
  const m = createExplorerModel(data);
  const { bar } = m;
  const initialUrl = parseUrlFilterState(window.location.search);
  const initialLensId = initialUrl.lens && m.lenses.some((l) => l.id === initialUrl.lens) ? initialUrl.lens : 'all';
  const initialLens = m.lenses.find((l) => l.id === initialLensId) ?? m.lenses[0];

  /**
   * @typedef {'rules' | 'guides'} Unit
   * @type {{
   *   unit: Unit,
   *   rulesFilter: readonly string[],
   *   node: string | null,
   *   lens: string | null,
   *   guide: string | null,
   *   q: string,
   *   sort: string,
   *   zoom: boolean,
   *   selectedDetailHidden: boolean
   * }}
   */
  const state = {
    unit: 'rules',
    rulesFilter: initialUrl.rules,
    node: null,
    lens: initialLensId,
    guide: initialUrl.guide,
    q: initialUrl.q,
    sort: m.isSignedIn
      ? 'queue'
      : initialLens && Object.hasOwn(m.ruleSorts, initialLens.sort)
        ? initialLens.sort
        : (Object.keys(m.ruleSorts)[0] ?? 'name'),
    zoom: initialUrl.zoom,
    selectedDetailHidden: false,
  };

  inputById('xp-q').value = state.q;
  inputById('xp-zoom').checked = state.zoom;

  /** @param {string | undefined} id */
  function ruleFromId(id) {
    const rule = id === undefined ? undefined : m.ruleById.get(id);
    if (!rule) throw new Error(`LegacyScan: unknown rule ${String(id)}`);
    return rule;
  }

  function syncUrlState() {
    const nextSearch = buildUrlSearchString(window.location.search, {
      rules: state.rulesFilter,
      guide: state.guide,
      lens: state.lens,
      q: state.q,
      zoom: state.zoom,
    });
    const nextUrl = `${window.location.pathname}${nextSearch}${window.location.hash}`;
    window.history.replaceState(null, '', nextUrl);
  }

  // ---- Populate Headline & Method Summaries ----
  function renderHeadlineAndMethod() {
    const h = data.headline;
    const c = data.corpusSummary;
    const shippingClearingBar =
      h.shippingClearingBarRules ??
      data.rules.filter((r) => r.isShippingOnMain && m.clearsBar(r)).length;
    const shippingBelowBar =
      h.shippingBelowBarRules ??
      data.rules.filter((r) => r.isShippingOnMain && !m.clearsBar(r)).length;

    byId('stat-qualified').textContent = `${shippingClearingBar} clear the bar · ${h.shippingRules} ship by default`;
    byId('stat-qualified-sub').textContent = h.candidateRules > 0
      ? `Out of ${h.totalActiveRules} authored rules (${plural(shippingBelowBar, 'shipping rule')} below the bar · ${plural(h.candidateRules, 'candidate')})`
      : `Out of ${h.totalActiveRules} authored rules · ${plural(shippingBelowBar, 'shipping rule')} below the bar`;

    const totalFeatureGuides = h.publishedFeatureGuides ?? 199;
    const coveragePct = totalFeatureGuides > 0
      ? Math.round((h.shippingGuides / totalFeatureGuides) * 100)
      : 19;
    byId('stat-guides').textContent = `${h.shippingGuides} of ${totalFeatureGuides} feature guides`;
    byId('stat-guides-sub').textContent = `~${coveragePct}% ship a default static rule (${plural(h.qualifiedGuides, 'guide')} clear the bar)`;

    const shippingYieldSum = data.rules
      .filter((r) => r.isShippingOnMain)
      .reduce((acc, r) => acc + r.heldOutYield, 0);
    const clearingShippingYieldSum = data.rules
      .filter((r) => r.isShippingOnMain && m.clearsBar(r))
      .reduce((acc, r) => acc + r.heldOutYield, 0);

    byId('stat-corpus').textContent = `${c.heldOutFiles.toLocaleString()} files · ${c.heldOutRepos.toLocaleString()} repos`;
    byId('stat-corpus-sub').textContent = m.isSignedIn
      ? `~1.4 GB held-out split (${c.heldOutFindings.toLocaleString()} findings across all ${h.totalActiveRules} rules · ${shippingYieldSum.toLocaleString()} across ${h.shippingRules} shipping)`
      : `~1.4 GB held-out split (${shippingYieldSum.toLocaleString()} findings across ${h.shippingRules} shipping rules · ${clearingShippingYieldSum.toLocaleString()} across ${shippingClearingBar} clearing bar)`;

    byId('method-ho-files').textContent = c.heldOutFiles.toLocaleString();
    byId('method-ho-repos').textContent = c.heldOutRepos.toLocaleString();
    byId('method-qualified-summary').textContent = `${h.qualifiedRules} of ${h.totalActiveRules} authored rules`;
    byId('method-qualified-guides').textContent = `${plural(h.qualifiedGuides, 'guide')}`;
    byId('method-shipping-summary').textContent = h.candidateRules > 0
      ? `${h.shippingRules} rules across ${h.shippingGuides} guides ship by default on main (${shippingBelowBar} below the bar on re-measurement), plus ${plural(h.candidateRules, 'promotion candidate')}`
      : `${h.shippingRules} rules across ${h.shippingGuides} guides ship by default on main (including ${shippingBelowBar} below the bar on re-measurement)`;
    byId('method-coverage-pct').textContent = `~${coveragePct}%`;
    byId('method-total-guides').textContent = String(totalFeatureGuides);

    const tierBadge = byId('tier-badge');
    const tierNote = byId('tier-note');
    if (m.isSignedIn) {
      tierBadge.textContent = 'Signed-in view';
      setHtml(
        tierNote,
        html`Showing all <strong>${h.totalActiveRules}</strong> active rules (<strong>${h.shippingRules}</strong> shipping on <code>main</code>: ${shippingClearingBar} clear the bar, ${shippingBelowBar} below the bar; plus ${h.experimentalRules} experimental), funnel stages, triage notes, and GitHub finding permalinks. <a href="pipeline-overview.html">See how the two-stage pipeline works →</a>`,
      );
    } else {
      tierBadge.textContent = 'Public rules';
      setHtml(
        tierNote,
        h.candidateRules > 0
          ? html`Showing all <strong>${data.rules.length}</strong> public rules: <strong>${h.shippingRules}</strong> shipping on <code>main</code> (${shippingClearingBar} clear the bar, ${shippingBelowBar} below the bar) and <strong>${h.candidateRules}</strong> promotion candidates. <a href="pipeline-overview.html">See how the two-stage pipeline works →</a>`
          : html`Showing all <strong>${h.shippingRules}</strong> default-shipping rules on <code>main</code>: <strong>${shippingClearingBar}</strong> clear the precision bar and <strong>${shippingBelowBar}</strong> fall below the bar on re-measurement. <a href="pipeline-overview.html">See how the two-stage pipeline works →</a>`,
      );
    }

    byId('xp-units').hidden = !m.isSignedIn;
    byId('xp-tree-section').hidden = !m.isSignedIn;

    const existingFreshness = document.getElementById('local-freshness-banner');
    if (existingFreshness) existingFreshness.remove();
    const lf = data.localFreshness;
    if (lf) {
      const masthead = document.querySelector('.masthead');
      if (masthead) {
        const strip = document.createElement('div');
        strip.id = 'local-freshness-banner';
        strip.className = 'local-freshness-strip';
        const warnings = [];
        if (lf.headMoved) {
          const movedRepos = [
            ...(lf.guidanceHeadMoved ? ['guidance'] : []),
            ...(lf.internalHeadMoved ? ['internal'] : []),
          ].join(' + ');
          warnings.push(html`<span class="chip warn">HEAD moved (${movedRepos || 'repo'}) since snapshot</span>`);
        }
        if (lf.staleRubricCount > 0) {
          warnings.push(html`<span class="chip warn">${plural(lf.staleRubricCount, 'stale rubric')}</span>`);
        }
        if (lf.unacknowledgedRegressions > 0) {
          warnings.push(html`<span class="chip bad">${plural(lf.unacknowledgedRegressions, 'unacknowledged regression')}</span>`);
        }
        setHtml(
          strip,
          html`
            <span class="chip ${warnings.length === 0 ? 'ok' : 'warn'}">${warnings.length === 0 ? 'Local live snapshot · fresh' : `Local live snapshot · ${plural(warnings.length, 'warning')}`}</span>
            ${warnings}
            <span class="small muted">Snapshot ${data.generatedAt.slice(0, 10)} · guidance <code>${lf.snapshotCommits.guidance.slice(0, 8)}</code> · internal <code>${lf.snapshotCommits.internal.slice(0, 8)}</code></span>
          `,
        );
        masthead.appendChild(strip);
      }
    }
  }

  // ---- Populate Guide Select ----
  function renderGuideSelect() {
    const select = selectById('xp-guide-select');
    const options = [
      html`<option value="">All guides (${m.guidesWithRules.length})</option>`,
      ...m.guidesWithRules.map((g) => {
        const count = m.ruleCount(g);
        return html`<option value="${g}">${g} (${count})</option>`;
      }),
    ];
    setHtml(select, html`${options}`);
    select.value = state.guide ?? '';
  }

  // ---- Provenance & Small-Sample Chips ----
  /** @param {LegacyScanRule} r */
  function provenanceChip(r) {
    const p = r.provenance;
    if (p.matchesMainOrPr && p.changedSinceMeasuredNote) {
      const title = `Measured at ${p.commit.slice(0, 10)} (${p.date}). ${p.changedSinceMeasuredNote}`;
      return html`<span class="chip ok" title="${title}">✓ Code changed, findings identical</span>`;
    }
    if (p.matchesMainOrPr) {
      const title = `Rule code and held-out findings match measured commit ${p.commit.slice(0, 10)} (${p.date})`;
      return html`<span class="chip ok" title="${title}">✓ Matches main</span>`;
    }
    const title = p.changedSinceMeasuredNote ?? `Held-out findings changed since measured commit ${p.commit.slice(0, 10)}`;
    return html`<span class="chip warn" title="${title}">⚠ Findings changed since measured</span>`;
  }

  /** @param {LegacyScanRule} r */
  function belowBarChip(r) {
    if (m.clearsBar(r) || (!r.isShippingOnMain && !r.isCandidate && m.isSignedIn)) return html``;
    const reason = m.belowBarReason(r);
    const title = reason
      ? `Latest held-out measurement falls below the qualification bar (${reason}); rule continues to ship by default on main.`
      : 'Latest held-out measurement falls below the qualification bar.';
    return html`<span class="chip bad chip-below-bar" title="${title}">Below the bar</span>`;
  }

  /** @param {LegacyScanRule} r */
  function smallSampleChip(r) {
    if (!r.smallSample) return html``;
    const n = r.judged?.n ?? 0;
    return html`<span class="chip warn" title="Small sample (n = ${n} judged findings). Qualified under the rare-pattern bar (static ≥ ${pctShort(bar.rarePattern.staticMatcherPrecision)}, post-verifier ≥ ${pctShort(bar.postVerifierPrecision)}).">small sample (n=${n})</span>`;
  }

  // ---- Table Cells ----
  /** @param {LegacyScanRule} r @param {boolean} showStage */
  function nameCell(r, showStage) {
    const suffix = suffixOf(r);
    const extras = [];
    if (showStage || !m.isSignedIn) {
      extras.push(badge(m.statusBadgeMeta(r)));
    }
    if (!m.clearsBar(r) && (r.isShippingOnMain || r.isCandidate || !m.isSignedIn)) {
      extras.push(belowBarChip(r));
    }
    if (r.smallSample) {
      extras.push(smallSampleChip(r));
    }
    if (!r.provenance.matchesMainOrPr || r.provenance.changedSinceMeasuredNote) {
      extras.push(provenanceChip(r));
    }
    if (m.contradictions.has(r.id)) {
      extras.push(html`<span class="chip bad" title="This rule's guide is triaged as having no legacy pattern">no-legacy guide</span>`);
    }
    const cal = r.humanCalibration;
    if (cal) {
      const sampleMatches = cal.waveMatchesCurrentMeasurement && cal.ruleHashMatchesCurrentMeasurement;
      const label = cal.overturnedPanel && sampleMatches
        ? `Calibrated ${cal.humanRightCount}/${cal.totalGradedDrops} right · static ${cal.gradedWaveWithHumanStaticLegit}/${cal.gradedWaveTotalN} (${pctShort(cal.gradedWaveWithHumanStaticPrecision)})`
        : `Calibrated ${cal.humanRightCount}/${cal.totalGradedDrops} right`;
      extras.push(html`<span class="chip human" title="Graded ${cal.humanRightCount}/${cal.totalGradedDrops} right on Wave ${cal.gradedWave} drops (${cal.deckId}, ${cal.checkedDate})">${label}</span>`);
    }
    return html`<button type="button" class="rule-link" interestfor="rule-card" data-id="${r.id}" title="${r.id}">
        <span class="rule-guide">${r.guideId}</span>${suffix ? html`<span class="rule-suffix mono">${suffix}</span>` : ''}
      </button>
      ${r.summary ? html`<div class="rule-summary-line" title="${r.summary}">${r.summary}</div>` : ''}
      ${extras.length ? html`<div class="rule-extras">${extras}</div>` : ''}`;
  }

  /** @param {LegacyScanRule} r */
  function yieldCell(r) {
    const width = r.heldOutYield > 0 ? Math.max(3, (Math.log10(r.heldOutYield + 1) / Math.log10(m.maxHeldOutYield + 1)) * 70) : 0;
    let note = '';
    if (m.isSignedIn) {
      if (r.ruleWritingYield === 0 && r.heldOutYield > 0) note = 'never fired on rule-writing';
      else if (r.yieldFlag === 'common-rw-rare-ho') note = `rarer on held-out (rw ${r.ruleWritingYield ?? 0})`;
    }
    const title = m.isSignedIn
      ? `held-out yield ${r.heldOutYield} · rule-writing yield ${r.ruleWritingYield ?? 0}`
      : `held-out yield ${r.heldOutYield} findings across the 30,041-file evaluation split`;
    return html`<div class="yield" title="${title}">
        <span class="yield-bar" style="width:${width.toFixed(0)}px"></span><span class="small">${r.heldOutYield.toLocaleString()}</span>
      </div>${note ? html`<div class="small warn-text">${note}</div>` : ''}`;
  }

  /** Small-n samples (< 5) show each judged finding as a square: filled = legit. @param {JudgedSample} j */
  function squares(j) {
    const cells = [];
    for (let i = 0; i < j.n; i++) {
      const legit = i < j.legit;
      cells.push(`<rect x="${i * 13 + 1}" y="1" width="10" height="10" rx="2" fill="${legit ? 'var(--ok)' : 'transparent'}" stroke="${legit ? 'var(--ok)' : 'var(--bad)'}" stroke-width="1.5"/>`);
    }
    const svg = `<svg width="${j.n * 13 + 2}" height="12" aria-hidden="true">${cells.join('')}</svg>`;
    return html`<div class="squares" title="${j.legit} of ${j.n} judged findings legit (filled = legit)">${raw(svg)}<span class="small">${j.legit}/${j.n} legit</span></div>`;
  }

  const GLYPH_WIDTH = 170;
  /**
   * Two tracks (static, post-verifier) on a 40–100% axis: the shaded zone passes, the notch is the
   * applicable bar, the faint line is the 95% CI, and a filled dot means the value passes.
   * @param {JudgedSample} j
   */
  function glyph(j) {
    const W = GLYPH_WIDTH;
    /** @param {number} v */
    const X = (v) => ((Math.max(ZOOM_FLOOR, Math.min(1, v)) - ZOOM_FLOOR) / (1 - ZOOM_FLOOR)) * W;
    const staticBar = m.staticBarFor(j.n);
    const keptNone = j.kept === 0;
    /** @param {number} y @param {number} v @param {number} lo @param {number} hi @param {number} threshold @param {boolean} undefinedValue */
    const track = (y, v, lo, hi, threshold, undefinedValue) => {
      const pass = !undefinedValue && v >= threshold;
      const color = undefinedValue ? TONE.dim : pass ? TONE.ok : TONE.bad;
      const marker = undefinedValue || v < ZOOM_FLOOR
        ? `<path d="M8 ${y - 4} L3 ${y} L8 ${y + 4}" fill="none" stroke="${color}" stroke-width="2"/>`
        : `<circle cx="${X(v).toFixed(1)}" cy="${y}" r="4" fill="${pass ? color : 'var(--surface)'}" stroke="${color}" stroke-width="2"/>`;
      const interval = undefinedValue
        ? ''
        : `<line x1="${X(lo).toFixed(1)}" x2="${X(hi).toFixed(1)}" y1="${y}" y2="${y}" stroke="${color}" stroke-width="3" stroke-linecap="round" opacity="0.4"/>`;
      return `<rect class="zone" x="${X(threshold).toFixed(1)}" y="${y - 5}" width="${(W - X(threshold)).toFixed(1)}" height="10" rx="2"/>`
        + `<line class="trk" x1="0" x2="${W}" y1="${y}" y2="${y}"/>`
        + interval
        + `<line class="notch" x1="${X(threshold).toFixed(1)}" x2="${X(threshold).toFixed(1)}" y1="${y - 7}" y2="${y + 7}"/>`
        + marker;
    };
    const postText = keptNone
      ? 'post-verifier undefined (the verifier kept none)'
      : `post-verifier ${pct(j.postVerifier.value)} (95% CI ${pct(j.postVerifier.lower)}–${pct(j.postVerifier.upper)}, kept ${j.kept})`;
    const label = `Static ${pct(j.staticMatcher.value)} (95% CI ${pct(j.staticMatcher.lower)}–${pct(j.staticMatcher.upper)}, n ${j.n}, bar ${pctShort(staticBar)}); ${postText}, bar ${pctShort(bar.postVerifierPrecision)}. Axis 40–100%.`;
    const svg = `<svg width="${W + 4}" height="34" viewBox="-2 0 ${W + 4} 34" aria-hidden="true">`
      + track(10, j.staticMatcher.value, j.staticMatcher.lower, j.staticMatcher.upper, staticBar, false)
      + track(25, j.postVerifier.value, j.postVerifier.lower, j.postVerifier.upper, bar.postVerifierPrecision, keptNone)
      + '</svg>';
    const delta = Math.round((j.postVerifier.value - j.staticMatcher.value) * 100);
    const rareBar = staticBar === bar.standard.staticMatcherPrecision ? '' : ` · bar ${pctShort(staticBar)}`;
    return html`<div class="glyph" role="img" aria-label="${label}" title="${label}">${raw(svg)}<div class="glyph-text">
        <div>S ${pct(j.staticMatcher.value)} <span class="muted">(${j.legit}/${j.n}${rareBar})</span></div>
        <div>${keptNone ? html`P n/a <span class="muted">verifier kept none</span>` : html`P ${pct(j.postVerifier.value)} <span class="muted">(${j.keptLegit}/${j.kept})</span>${Math.abs(delta) >= 1 ? html` <span class="muted">${delta > 0 ? '+' : ''}${delta} pp</span>` : ''}`}</div>
      </div></div>`;
  }

  /** @param {LegacyScanRule} r */
  function precisionCell(r) {
    if (r.measurementStatus === 'zero') return html`<span class="small muted">no held-out findings</span>`;
    if (r.measurementStatus === 'too few to measure') return html`<span class="small muted">not judged · held-out yield ${r.heldOutYield}</span>`;
    if (r.judged === null) return html`<span class="small muted">not judged yet · held-out yield ${r.heldOutYield}</span>`;
    if (r.judged.n < bar.rarePattern.minN) return squares(r.judged);
    return glyph(r.judged);
  }

  /**
   * Fourth column: in public mode shows Verifier drops & Provenance; in signed-in mode shows Next step & Verifier drops.
   * @param {LegacyScanRule} r
   */
  function fourthCell(r) {
    const j = r.judged;
    const dropSummary = j
      ? html`<div class="small muted">Drops: ${j.legitDropped} legit · ${j.nonLegitDropped} non-legit</div>`
      : html``;

    if (!m.isSignedIn) {
      return html`
        ${dropSummary}
        <div class="small" style="margin-top:3px;">
          ${provenanceChip(r)}
          <span class="mono muted">${r.provenance.commit.slice(0, 8)}</span>
        </div>`;
    }

    const st = m.ruleStage(r);
    if (st === 'disagreement') {
      return html`<span class="chip bad">status disagreement</span><div class="small">${r.disagreement ?? 'The healthcheck flags this rule.'}</div>${dropSummary}`;
    }
    if (st === 'scopeHold') {
      return html`<span class="chip human">scope hold</span><div class="small muted clamp-2" title="${r.ledgerNote ?? ''}">${r.ledgerNote ?? 'no reason recorded'}</div>${dropSummary}`;
    }
    if (j !== null && st === 'qualified') {
      const mText = m.margin(j) < THIN_MARGIN
        ? html`<span class="chip warn">thin margin</span><div class="small">${m.marginText(j)}</div>`
        : html`<span class="small muted">Margin +${pp(m.margin(j))} over the bar</span>`;
      return html`${mText}${dropSummary}`;
    }
    if (j !== null && (st === 'unlikely' || (st === 'tooFewToQualify' && m.isUnlikely(r)))) {
      const detail = st === 'unlikely'
        ? `static at most ${pctShort(j.staticMatcher.upper)} even optimistically`
        : `${j.legit}/${j.n} legit so far`;
      return html`<span class="chip bad">unlikely to qualify</span><div class="small">${detail}</div>${dropSummary}`;
    }
    if (j !== null && st === 'withinReach') {
      const ps = m.paths(j);
      const best = ps.reduce((a, b) => (m.gapOf(a) <= m.gapOf(b) ? a : b));
      const chips = [];
      if (best.staticGap > 0) chips.push(html`<span class="chip">tune matcher</span>`);
      if (best.postGap > 0) chips.push(html`<span class="chip">tune rubric</span>`);
      if (best.needN > 0) chips.push(html`<span class="chip">more data</span>`);
      const lines = ps.length === 1
        ? html`<div class="small">Needs ${m.describePath(ps[0])}</div>`
        : ps.map((p) => html`<div class="small"><span class="muted">${m.pathLabel(p)}</span> ${m.describePath(p)}</div>`);
      return html`<div>${chips}</div>${lines}${dropSummary}`;
    }
    return html`<span class="small muted">${m.nextText(r)}</span>${dropSummary}`;
  }

  /** @param {LegacyScanRule} r @param {boolean} showStage */
  const ruleRow = (r, showStage) => html`<tr data-id="${r.id}">
      <td class="rule-cell">${nameCell(r, showStage)}</td>
      <td>${yieldCell(r)}</td>
      <td>${precisionCell(r)}</td>
      <td>${fourthCell(r)}</td>
    </tr>`;

  /** @param {RuleStage} st @param {number} count */
  function groupRow(st, count) {
    const meta = RULE_STAGE[st];
    return html`<tr class="grp"><td colspan="4">${badge(meta)} <span class="fw-600">${count}</span> <span class="muted">· ${meta.desc}</span></td></tr>`;
  }

  /** @param {string} g */
  function guideRow(g) {
    const rs = m.rulesByGuide.get(g) ?? [];
    const dots = rs.map((r) => {
      const meta = RULE_STAGE[m.ruleStage(r)];
      return html`<span class="rule-dot" style="background:${raw(TONE[meta.tone])}" title="${r.id}: ${meta.label}"></span>`;
    });
    const flagged = m.guideStage(g) === 'noLegacyPattern' && rs.length > 0;
    return html`<tr data-guide="${g}">
      <td><button type="button" class="guide-link" data-guide="${g}" title="${g}">${g}</button></td>
      <td>${badge(GUIDE_STAGE[m.guideStage(g)])}</td>
      <td class="nowrap">${rs.length ? html`${dots}<span class="small muted rule-count">${rs.length}</span>` : html`<span class="small muted">0</span>`}</td>
      <td class="small">${m.guidesObj.detection[g] ?? (m.guideStage(g) === 'stub' ? 'stub' : 'none')}</td>
      <td class="small">${flagged ? html`<span class="chip bad">contradiction</span>` : ''}${m.guideNote(g)}</td>
    </tr>`;
  }

  // ---- Left Rail ----
  /** @param {Unit} unit */
  const treeOf = (unit) => (unit === 'rules' ? TREES.rules : TREES.guides);

  function renderTree() {
    if (!m.isSignedIn) return;
    /** @type {Map<string, number>} */
    const counts = new Map();
    const items = state.unit === 'rules' ? m.rules.map(m.ruleStage) : m.allGuides.map(m.guideStage);
    for (const stage of items) counts.set(stage, (counts.get(stage) ?? 0) + 1);
    const total = items.length;
    /** @param {TreeNode} node */
    const countOf = (node) => leavesOf(node).reduce((n, id) => n + (counts.get(id) ?? 0), 0);
    /** @param {string} id @returns {StageMeta | undefined} */
    const metaOf = (id) => {
      if (state.unit === 'rules') return isRuleStage(id) ? RULE_STAGE[id] : undefined;
      return isGuideStage(id) ? GUIDE_STAGE[id] : undefined;
    };
    /** @type {import('./html.js').SafeHtml[]} */
    const rows = [];
    /** @param {TreeNode} node @param {number} depth */
    const walk = (node, depth) => {
      const c = countOf(node);
      if (HIDDEN_WHEN_EMPTY.has(node.id) && c === 0) return;
      const meta = metaOf(node.id);
      const label = node.label ?? meta?.label ?? node.id;
      const tone = meta ? TONE[meta.tone] : TONE.acc;
      const pressed = state.node === node.id || (state.node === null && depth === 0 && (state.unit === 'guides' || state.lens === 'all'));
      const width = c === 0 ? 0 : Math.max(2, (100 * c) / total);
      rows.push(html`<button type="button" class="node" style="padding-left:${8 + depth * 14}px; --c:${raw(tone)}" data-node="${node.id}" aria-pressed="${String(pressed)}">
          <span class="${node.children ? 'node-label fw-600' : 'node-label'}">${label}</span><span class="small muted">${c}</span>
          <span class="bar"><span style="width:${width.toFixed(1)}%"></span></span>
        </button>`);
      for (const child of node.children ?? []) walk(child, depth + 1);
    };
    walk(treeOf(state.unit), 0);
    setHtml(byId('xp-tree'), html`${rows}`);
    const unaccounted = counts.get('unaccounted') ?? 0;
    const noun = state.unit === 'rules' ? 'rule' : 'guide';
    setHtml(
      byId('xp-reconcile'),
      unaccounted === 0
        ? html`<span class="ok-text">✓</span> Every ${noun} sits in exactly one stage (${total} of ${total}).`
        : html`<span class="bad-text">⚠ ${plural(unaccounted, noun)} unaccounted</span> (${total - unaccounted} of ${total} placed).`,
    );
  }

  function renderLenses() {
    byId('xp-lenses').hidden = state.unit !== 'rules';
    setHtml(
      byId('xp-lens-buttons'),
      html`${m.lenses.map(
        (l) =>
          html`<button type="button" class="lens" data-lens="${l.id}" aria-pressed="${String(state.node === null && state.lens === l.id)}">${l.label} <span class="muted">${m.rules.filter(l.filter).length}</span></button>`,
      )}`,
    );
  }

  function renderSortOptions() {
    const sorts = state.unit === 'rules' ? m.ruleSorts : m.guideSorts;
    const select = selectById('xp-sort');
    setHtml(select, html`${Object.entries(sorts).map(([id, s]) => html`<option value="${id}">Sort: ${s.label}</option>`)}`);
    if (!Object.hasOwn(sorts, state.sort)) {
      state.sort = Object.keys(sorts)[0] ?? 'name';
    }
    select.value = state.sort;
  }

  // ---- Map Legend & Caveat ----
  function renderMapLegendAndCaveat() {
    const legendEl = byId('xp-map-legend');
    if (m.isSignedIn) {
      setHtml(
        legendEl,
        html`
          <span><svg width="10" height="10" aria-hidden="true"><circle cx="5" cy="5" r="4" style="fill: var(--ok)"/></svg>Shipping · clears bar</span>
          <span><svg width="14" height="14" aria-hidden="true"><circle cx="7" cy="7" r="6" style="fill: none; stroke: var(--bad); stroke-width: 1.25; stroke-opacity: 0.65"/><circle cx="7" cy="7" r="3.5" style="fill: color-mix(in srgb, var(--bad) 28%, var(--surface)); stroke: var(--bad); stroke-width: 1.75"/></svg>Shipping · below the bar</span>
          ${data.headline.candidateRules > 0 ? html`<span><svg width="10" height="10" aria-hidden="true"><circle cx="5" cy="5" r="4" style="fill: var(--acc)"/></svg>Candidate</span>` : ''}
          <span><svg width="10" height="10" aria-hidden="true"><circle cx="5" cy="5" r="4" style="fill: var(--human)"/></svg>Scope hold</span>
          <span><svg width="10" height="10" aria-hidden="true"><circle cx="5" cy="5" r="4" style="fill: var(--bad)"/></svg>Experimental below bar</span>
          <span><svg width="10" height="10" aria-hidden="true"><circle cx="5" cy="5" r="3.5" style="fill: none; stroke: var(--dim); stroke-width: 1.5"/></svg>Declined</span>
          <span><svg width="12" height="12" aria-hidden="true"><circle cx="6" cy="6" r="4.5" style="fill: none; stroke: var(--text); stroke-width: 1.5; stroke-dasharray: 2 1.5"/></svg>Small sample (n = 5–9)</span>
        `,
      );
    } else {
      setHtml(
        legendEl,
        html`
          <span><svg width="10" height="10" aria-hidden="true"><circle cx="5" cy="5" r="4" style="fill: var(--ok)"/></svg>Shipping · clears bar</span>
          <span><svg width="14" height="14" aria-hidden="true"><circle cx="7" cy="7" r="6" style="fill: none; stroke: var(--bad); stroke-width: 1.25; stroke-opacity: 0.65"/><circle cx="7" cy="7" r="3.5" style="fill: color-mix(in srgb, var(--bad) 28%, var(--surface)); stroke: var(--bad); stroke-width: 1.75"/></svg>Below the bar</span>
          ${data.headline.candidateRules > 0 ? html`<span><svg width="10" height="10" aria-hidden="true"><circle cx="5" cy="5" r="4" style="fill: var(--acc)"/></svg>Candidate</span>` : ''}
          <span><svg width="12" height="12" aria-hidden="true"><circle cx="6" cy="6" r="4.5" style="fill: none; stroke: var(--text); stroke-width: 1.5; stroke-dasharray: 2 1.5"/></svg>Small sample (n = 5–9)</span>
          <span>· fainter dots = fewer findings · hover for numbers, click for detail</span>
        `,
      );
    }

    const caveatSlot = byId('xp-map-caveat-slot');
    const c = data.panelCalibrationCaveat;
    if (m.isSignedIn && c && c.panelLean !== 'balanced') {
      const notLegit = c.qualifiedJudgeNotLegitDrop;
      const legit = c.qualifiedJudgeLegitDrop;
      const detail = `Graded ${c.lastCheckedDate} (${c.deckId}). Rejections overturned: ${pct(notLegit.humanRightRate)}. Passes overturned: ${pct(legit.humanNonTargetRate)}.`;
      setHtml(
        caveatSlot,
        html`<div class="xp-map-caveat" title="${detail}">
          <span class="chip human">Panel leans ${c.panelLean}</span>
          <span>Spot-check of verifier drops overturned ${notLegit.humanRightCount}/${notLegit.totalCards} rejections and ${legit.humanNonTargetCount}/${legit.totalCards} passes (${c.lastCheckedDate}). Kept findings have not yet been human-graded.</span>
        </div>`,
      );
    } else {
      setHtml(caveatSlot, raw(''));
    }
  }

  // ---- Filtered Lists ----
  function filteredRules() {
    return m.filterRules({
      rulesFilter: state.rulesFilter,
      guide: state.guide,
      node: state.node,
      lens: state.lens,
      q: state.q,
    });
  }

  function filteredGuides() {
    let list = m.allGuides;
    if (state.node) {
      const node = findNode(treeOf('guides'), state.node);
      const leaves = new Set(node ? leavesOf(node) : []);
      list = list.filter((g) => leaves.has(m.guideStage(g)));
    }
    if (state.q) {
      const q = state.q.toLowerCase();
      list = list.filter((g) => g.toLowerCase().includes(q));
    }
    const sort = Object.entries(m.guideSorts).find(([id]) => id === state.sort)?.[1] ?? m.guideSorts.stage;
    return [...list].sort(sort.cmp);
  }

  // ---- Precision Map ----
  /** @type {Map<string, MapDot>} */
  let mapDotsById = new Map();

  /** @param {readonly LegacyScanRule[]} list */
  function renderMap(list) {
    const mapCard = byId('xp-map-card');
    const plottable = list.filter((r) => r.judged !== null && r.judged.n >= bar.rarePattern.minN);
    mapCard.hidden = state.unit !== 'rules' || plottable.length === 0;
    if (mapCard.hidden) return;

    const svg = byId('xp-map');
    const L = layoutMap(plottable, state.zoom);
    const { margins: mg, gutter: gut, x0, x1, y0, y1, fx, fy } = L;
    const H = MAP_HEIGHT;
    const out = [];
    if (gut) {
      out.push(`<rect class="gutter" x="${mg.left}" y="${y0}" width="${gut - 4}" height="${H - mg.bottom - y0}"/>`);
      out.push(`<rect class="gutter" x="${mg.left}" y="${y1 + 4}" width="${x1 + 8 - mg.left}" height="${gut - 4}"/>`);
      out.push(`<text class="axis" x="${L.gutterCenterX}" y="${H - mg.bottom + 30}" text-anchor="middle">&lt;${pctShort(ZOOM_FLOOR)}</text>`);
      out.push(`<text class="axis" x="${mg.left - 6}" y="${L.gutterCenterY + 4}" text-anchor="end">&lt;${pctShort(ZOOM_FLOOR)}</text>`);
    }
    for (let i = 0; i <= Math.round((1 - L.floor) * 10); i++) {
      const t = Math.round((L.floor + i / 10) * 100) / 100;
      const p = Math.round(t * 100);
      out.push(`<line class="grid" x1="${fx(t)}" x2="${fx(t)}" y1="${y0}" y2="${y1}"/>`);
      out.push(`<line class="grid" x1="${x0}" x2="${x1}" y1="${fy(t)}" y2="${fy(t)}"/>`);
      out.push(`<text class="axis" x="${fx(t)}" y="${H - mg.bottom + 16}" text-anchor="middle">${p}%</text>`);
      out.push(`<text class="axis" x="${mg.left - 6}" y="${fy(t) + 4}" text-anchor="end">${p}%</text>`);
    }
    const std = bar.standard;
    const rare = bar.rarePattern;
    out.push(`<text class="axis" x="${(x0 + x1) / 2}" y="${H - 8}" text-anchor="middle">Static matcher precision →</text>`);
    out.push(`<text class="axis" transform="translate(14 ${(y0 + y1) / 2}) rotate(-90)" text-anchor="middle">Post-verifier precision →</text>`);
    out.push(`<line class="thr" x1="${fx(std.staticMatcherPrecision)}" x2="${fx(std.staticMatcherPrecision)}" y1="${y0 - 6}" y2="${y1}"/>`);
    out.push(`<line class="thr2" x1="${fx(rare.staticMatcherPrecision)}" x2="${fx(rare.staticMatcherPrecision)}" y1="${y0 - 6}" y2="${y1}"/>`);
    out.push(`<line class="thr" x1="${x0}" x2="${x1 + 10}" y1="${fy(bar.postVerifierPrecision)}" y2="${fy(bar.postVerifierPrecision)}"/>`);
    out.push(`<text class="axis" x="${fx(std.staticMatcherPrecision) - 4}" y="${y0 - 18}" text-anchor="end">static bar ${pctShort(std.staticMatcherPrecision)} (n ≥ ${std.minN})</text>`);
    out.push(`<text class="axis" x="${fx(rare.staticMatcherPrecision) + 4}" y="${y0 - 18}" text-anchor="start">${pctShort(rare.staticMatcherPrecision)} (n ${rare.minN}–${std.minN - 1})</text>`);
    out.push(`<text class="axis" x="${x1 + 16}" y="${fy(bar.postVerifierPrecision) - 2}">post-verifier</text>`);
    out.push(`<text class="axis" x="${x1 + 16}" y="${fy(bar.postVerifierPrecision) + 13}">bar ${pctShort(bar.postVerifierPrecision)}</text>`);

    out.push(`<defs>
      <marker id="trail-arrow" viewBox="0 0 8 8" refX="6" refY="4" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M 1 1 L 6 4 L 1 7" fill="none" stroke="var(--dim)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
      </marker>
    </defs>`);
    out.push('<g id="xp-trail-layer"></g>');

    if (L.corner.length) {
      const title = `${plural(L.corner.length, 'rule')} below ${pctShort(ZOOM_FLOOR)} on both axes: ${L.corner.map((r) => r.id).join(', ')}`;
      out.push(html`<g class="corner-group"><title>${title}</title><circle cx="${L.gutterCenterX}" cy="${L.gutterCenterY}" r="11" class="corner"/><text x="${L.gutterCenterX}" y="${L.gutterCenterY + 4}" text-anchor="middle" class="corner-count">${L.corner.length}</text></g>`.value);
    }

    for (const dot of L.dots) {
      const st = m.ruleStage(dot.rule);
      const shippingBelowBar = (dot.rule.isShippingOnMain || !m.isSignedIn) && !m.clearsBar(dot.rule);
      const badgeTone = shippingBelowBar
        ? 'bad'
        : dot.rule.isCandidate && st === 'qualified'
          ? 'acc'
          : RULE_STAGE[st].tone;
      const color = TONE[badgeTone];
      const hollow = st === 'declined';
      const opacity = Math.min(0.9, 0.38 + dot.judged.n / 40).toFixed(2);
      const smallSampleAttr = dot.rule.smallSample ? ' small-sample' : '';
      const belowBarAttr = shippingBelowBar ? ' below-bar' : '';
      const label = `${dot.rule.id}: static ${pct(dot.judged.staticMatcher.value)}, post-verifier ${pct(dot.judged.postVerifier.value)}, n ${dot.judged.n}${shippingBelowBar ? ' (below the bar)' : ''}${dot.rule.smallSample ? ' (small sample)' : ''}`;
      if (shippingBelowBar) {
        out.push(
          html`<circle class="dot-halo" cx="${dot.x.toFixed(1)}" cy="${dot.y.toFixed(1)}" r="${(dot.radius + 3.2).toFixed(1)}"/>`.value,
        );
      }
      const fillVal = hollow
        ? 'transparent'
        : shippingBelowBar
          ? 'color-mix(in srgb, var(--bad) 28%, var(--surface))'
          : raw(color);
      out.push(
        html`<circle class="dot${raw(smallSampleAttr)}${raw(belowBarAttr)}" data-id="${dot.rule.id}" cx="${dot.x.toFixed(1)}" cy="${dot.y.toFixed(1)}" r="${dot.radius.toFixed(1)}" fill="${fillVal}" fill-opacity="${shippingBelowBar ? '1' : opacity}" stroke="${raw(color)}" stroke-width="${shippingBelowBar ? '2.25' : '1.5'}" tabindex="0" role="button" aria-label="${label}"/>`.value,
      );
    }

    svg.setAttribute('viewBox', `0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`);
    setHtml(svg, raw(out.join('')));
    mapDotsById = new Map(L.dots.map((d) => [d.rule.id, d]));
  }

  // ---- Rule Detail HTML (shared by inline card, hover popover, and modal dialog) ----
  /** @param {LegacyScanRule} r */
  function humanCalibrationHtml(r) {
    const cal = r.humanCalibration;
    if (!cal) return html``;
    const sampleMatches = cal.waveMatchesCurrentMeasurement && cal.ruleHashMatchesCurrentMeasurement;
    const gradesList = [
      `${cal.humanRightCount}/${cal.totalGradedDrops} right`,
      ...(cal.humanNonTargetCount > 0 ? [`${cal.humanNonTargetCount}/${cal.totalGradedDrops} not-old-pattern`] : []),
    ].join(', ');
    const bothStatic = cal.overturnedPanel && sampleMatches
      ? html`<div class="small">Overturned panel on Wave ${cal.gradedWave} drops: static is <strong>${cal.gradedWavePanelStaticLegit}/${cal.gradedWaveTotalN} (${pct(cal.gradedWavePanelStaticPrecision)})</strong> by the panel and <strong>${cal.gradedWaveWithHumanStaticLegit}/${cal.gradedWaveTotalN} (${pct(cal.gradedWaveWithHumanStaticPrecision)})</strong> with calibration grades (95% CI ${pct(cal.gradedWaveWithHumanStaticWilson95.lower)}–${pct(cal.gradedWaveWithHumanStaticWilson95.upper)}).</div>`
      : '';
    const waveMismatch = !sampleMatches
      ? html`<div class="small warn-text">Scoped to Wave ${cal.gradedWave} verifier drops; current rule metrics above are from Wave ${cal.currentWave ?? 'latest'} (not mixed).</div>`
      : '';
    return html`
      <dt>Human spot-check</dt>
      <dd>
        <div><strong>${gradesList}</strong> on Wave ${cal.gradedWave} verifier drops (<code>${cal.deckId}</code>, ${cal.checkedDate})</div>
        ${bothStatic}
        ${waveMismatch}
      </dd>`;
  }

  /** @param {LegacyScanRule} r */
  function rubricHtml(r) {
    const rub = r.verifierRubric;
    if (!rub || (rub.keepWhen.length === 0 && rub.dropWhen.length === 0)) {
      return html`<dt>Verifier rubric</dt><dd class="muted">No verifier checklist defined for this rule.</dd>`;
    }
    return html`
      ${rub.keepWhen.length > 0
        ? html`<dt>Keep when</dt><dd><ul class="plain">${rub.keepWhen.map((item) => html`<li>${item}</li>`)}</ul></dd>`
        : ''}
      ${rub.dropWhen.length > 0
        ? html`<dt>Drop when</dt><dd><ul class="plain">${rub.dropWhen.map((item) => html`<li>${item}</li>`)}</ul></dd>`
        : ''}
    `;
  }

  /** @param {LegacyScanRule} r */
  function provenanceDetailHtml(r) {
    const p = r.provenance;
    const commitUrl = `${GITHUB_REPO_URL}/commit/${p.commit}`;
    return html`
      <dt>Provenance</dt>
      <dd>
        <div>
          ${provenanceChip(r)}
          Measured commit <a href="${commitUrl}" target="_blank" rel="noopener"><code class="mono">${p.commit.slice(0, 10)}</code></a>
          · ${p.date}
          · rubric hash <code class="mono">${p.ruleHash}</code>
        </div>
        ${p.changedSinceMeasuredNote ? html`<div class="small ${p.matchesMainOrPr ? 'muted' : 'warn-text'}" style="margin-top:2px;">${p.changedSinceMeasuredNote}</div>` : ''}
      </dd>
    `;
  }

  /** @param {LegacyScanRule} r */
  function ruleDetailHtml(r) {
    const j = r.judged;
    const trail = r.trail ?? [];
    const historyRow = m.isSignedIn && trail.length > 0
      ? html`<dt>History</dt><dd class="history-list">${[
          ...trail.map((pt) => {
            const label = pt.wave ? `Wave ${pt.wave}` : pt.date;
            return html`<div>${label}: static ${pct(pt.staticPrecision)}, post ${pct(pt.postVerifierPrecision)} (n ${pt.n})</div>`;
          }),
          j ? html`<div><strong>${r.wave ? `Wave ${r.wave} (current)` : 'Current'}: static ${pct(j.staticMatcher.value)}, post ${pct(j.postVerifier.value)} (n ${j.n})</strong></div>` : '',
        ]}</dd>`
      : '';

    const guideHref = resolveGuideHref(r.guideLink, r.guideId);
    const barGapReason = !m.clearsBar(r) ? m.belowBarReason(r) : null;
    return html`
      <div class="detail-badges">
        ${badge(m.statusBadgeMeta(r))}
        ${belowBarChip(r)}
        ${smallSampleChip(r)}
        ${provenanceChip(r)}
        ${m.contradictions.has(r.id) ? html`<span class="chip bad">guide triaged as no legacy pattern</span>` : ''}
      </div>
      ${j ? html`<div class="detail-precision">${precisionCell(r)}</div>` : ''}
      <dl class="kv">
        <dt>What it detects</dt><dd>${r.summary || 'Legacy pattern flagged for modernization.'}</dd>
        <dt>Replacement guide</dt><dd><a href="${guideHref}">View guide: <code>${r.guideId}</code> →</a></dd>
        <dt>Held-out yield</dt><dd>${r.heldOutYield.toLocaleString()} findings${m.isSignedIn ? ` · rule-writing ${(r.ruleWritingYield ?? 0).toLocaleString()}${r.yieldFlag && r.yieldFlag !== 'ok' ? ` · flag: ${r.yieldFlag}` : ''}` : ''}</dd>
        ${j ? html`
          <dt>Static precision</dt><dd><strong>${pct(j.staticMatcher.value)}</strong> (${j.legit}/${j.n} judged legit) · 95% CI ${pct(j.staticMatcher.lower)}–${pct(j.staticMatcher.upper)}</dd>
          <dt>Post-verifier precision</dt><dd>${j.kept === 0 ? 'undefined: the verifier kept none of the judged findings' : html`<strong>${pct(j.postVerifier.value)}</strong> (${j.keptLegit}/${j.kept} kept by the verifier) · 95% CI ${pct(j.postVerifier.lower)}–${pct(j.postVerifier.upper)}`}</dd>
          <dt>Verifier drops</dt><dd>${plural(j.legitDropped, 'legit finding')} dropped · ${plural(j.nonLegitDropped, 'non-legit finding')} dropped</dd>
          ${m.isSignedIn && j.judgeDisagreements !== undefined ? html`<dt>Judge disagreements</dt><dd>${j.judgeDisagreements} of ${j.n} findings</dd>` : ''}
        ` : ''}
        <dt>Applicable bar</dt><dd>${m.applicableBar(r)}${barGapReason ? html`<div class="small bad-text" style="margin-top:2px;">Below the bar on latest measurement: ${barGapReason}</div>` : ''}</dd>
        ${rubricHtml(r)}
        ${provenanceDetailHtml(r)}
        ${historyRow}
        ${m.isSignedIn ? humanCalibrationHtml(r) : ''}
        ${m.isSignedIn ? html`<dt>Next step</dt><dd>${m.nextText(r)}</dd>` : ''}
      </dl>`;
  }

  /** @param {LegacyScanRule} r */
  function signedInEvidenceHtml(r) {
    if (!m.isSignedIn) return html``;
    const timelineItems = r.timeline ?? [];
    const timeline = timelineItems.length
      ? html`<ol class="evidence-timeline">${timelineItems.map((t) => {
          const sha = t.publicCommitSha ?? t.commitSha;
          const shaHtml = t.publicCommitSha
            ? html` · <a href="${GITHUB_REPO_URL}/commit/${t.publicCommitSha}" target="_blank" rel="noopener"><code>${t.publicCommitSha.slice(0, 9)}</code></a>`
            : sha
              ? html` · <code>${sha.slice(0, 9)}</code>`
              : html``;
          return html`<li>
            <div class="small muted">${t.date} · ${t.type === 'ledger' ? 'ledger' : 'matcher commit'}${shaHtml}</div>
            <div class="fw-600">${t.title}</div>
            ${t.description ? html`<div class="small">${t.description}</div>` : ''}
            ${t.citation ? html`<div class="small muted">Citation: <code>${t.citation}</code></div>` : ''}
          </li>`;
        })}</ol>`
      : html`<p class="small muted">No ledger rows or matcher commits for this rule.</p>`;

    const tr = r.triage;
    /** @param {string} label @param {readonly string[]} items */
    const list = (label, items) => (items.length ? html`<dt>${label}</dt><dd><ul class="plain">${items.map((x) => html`<li>${x}</li>`)}</ul></dd>` : '');
    const triage = tr
      ? html`<dl class="kv">
          <dt>Detection</dt><dd><code>${tr.detection}</code></dd>
          ${tr.modernFeature ? html`<dt>Modern feature</dt><dd>${tr.modernFeature}</dd>` : ''}
          ${tr.targetSubPattern ? html`<dt>Target sub-pattern</dt><dd>${tr.targetSubPattern}</dd>` : ''}
          ${list('Replaces', tr.replaces)}
          ${list('Doesn’t replace', tr.doesNotReplace)}
          ${list('False-positive traps', tr.falsePositiveTraps)}
        </dl>`
      : html`<p class="small muted">No triage entry for this guide.</p>`;

    const pointers = data.findingsByRule?.[r.id] ?? [];
    const pointersHtml = pointers.length
      ? html`<ul class="finding-pointers-list">${pointers.map((f) => {
          const decisionUpper = f.verifierDecision ? String(f.verifierDecision).toUpperCase() : '';
          const verifierKept = decisionUpper === 'KEEP';
          return html`<li>
            <span class="chip ${f.isLegitConsensus ? 'ok' : 'bad'}">${f.isLegitConsensus ? 'legit' : f.consensusVerdict}</span>
            ${decisionUpper ? html`<span class="chip ${verifierKept ? 'ok' : ''}">${verifierKept ? 'verifier kept' : 'verifier dropped'}</span>` : ''}
            ${f.disagreed ? html`<span class="chip warn">judges disagreed</span>` : ''}
            ${f.humanVerdict ? html`<span class="chip human">human check: ${f.humanVerdict}</span>` : ''}
            <a href="${f.githubUrl}" target="_blank" rel="noopener" class="mono">${f.repo}@${f.commit.slice(0, 8)}:${f.file}#L${f.line}</a>
          </li>`;
        })}</ul>`
      : html`<p class="small muted">No evaluated finding pointers recorded for this rule.</p>`;

    return html`
      <h3 class="detail-h">Evaluated finding locations (${pointers.length})</h3>
      ${pointersHtml}
      <h3 class="detail-h">Guide triage</h3>
      ${triage}
      <h3 class="detail-h">Timeline</h3>
      ${timeline}
    `;
  }

  // ---- URL Banner & Inline Selected Rule Detail ----
  function renderUrlBannerAndSelectedDetail() {
    const banner = byId('xp-url-banner');
    const bannerText = byId('xp-url-banner-text');
    const selectedPanel = byId('xp-selected-detail');
    const selectedCards = byId('xp-selected-cards');
    const selectedHeading = byId('xp-selected-heading');

    const hasRulesFilter = state.rulesFilter.length > 0;
    const hasGuideFilter = state.guide !== null;

    if (!hasRulesFilter && !hasGuideFilter) {
      banner.hidden = true;
      selectedPanel.hidden = true;
      return;
    }

    banner.hidden = false;
    if (hasRulesFilter) {
      setHtml(
        bannerText,
        html`<strong>Filtered to ${plural(state.rulesFilter.length, 'rule')}:</strong> ${state.rulesFilter.map((id) => html`<code class="mono">${id}</code> `)}`,
      );
    } else if (hasGuideFilter) {
      setHtml(bannerText, html`<strong>Filtered to guide:</strong> <code class="mono">${state.guide}</code>`);
    }

    const matched = filteredRules();
    if (state.selectedDetailHidden || matched.length === 0 || matched.length > 12) {
      selectedPanel.hidden = true;
      return;
    }

    selectedPanel.hidden = false;
    selectedHeading.textContent = matched.length === 1
      ? `Rule detail: ${matched[0].id}`
      : `Selected rules (${matched.length})`;
    setHtml(
      selectedCards,
      html`${matched.map(
        (r) => html`<article class="selected-rule-card" data-selected-rule="${r.id}">
          <div class="detail-head">
            <div>
              <h3 class="detail-title">${r.guideId}<span class="mono fw-400 small muted">${suffixOf(r)}</span></h3>
              <p class="mono small muted">${r.id}</p>
            </div>
          </div>
          ${ruleDetailHtml(r)}
        </article>`,
      )}`,
    );
  }

  // ---- Render List & Main View ----
  function renderList() {
    const thead = byId('xp-thead');
    const tbody = byId('xp-tbody');
    const cols = byId('xp-cols');
    const title = byId('xp-list-title');
    const sub = byId('xp-list-sub');

    if (state.unit === 'rules') {
      const list = filteredRules();
      renderMap(list);
      setHtml(cols, html`<col style="width:30%"><col style="width:13%"><col style="width:31%"><col style="width:26%">`);
      const fourthHeader = m.isSignedIn ? 'Next step & drops' : 'Verifier drops & provenance';
      setHtml(
        thead,
        html`<tr><th>Rule</th><th>Held-out yield</th><th>Precision <span class="fw-400">(S static · P post-verifier · shaded = passes)</span></th><th>${fourthHeader}</th></tr>`,
      );

      let rows;
      if (m.isSignedIn && state.sort === 'queue') {
        rows = QUEUE_ORDER.flatMap((st) => {
          const items = list.filter((r) => m.ruleStage(r) === st).sort(m.within[st]);
          return items.length ? [groupRow(st, items.length), ...items.map((r) => ruleRow(r, false))] : [];
        });
      } else {
        const sort = Object.entries(m.ruleSorts).find(([id]) => id === state.sort)?.[1] ?? m.ruleSorts.name;
        rows = [...list].sort(sort.cmp ?? undefined).map((r) => ruleRow(r, true));
      }

      setHtml(tbody, rows.length ? html`${rows}` : html`<tr><td colspan="4" class="empty">No rules match the current filter.</td></tr>`);
      const count = plural(list.length, 'rule');
      if (state.rulesFilter.length > 0) {
        title.textContent = `Filtered rules · ${count}`;
        setHtml(sub, html`Showing rules from URL query. <button type="button" class="text-button" data-clear-url>Show all rules</button>`);
      } else if (state.guide) {
        title.textContent = `Rules for ${state.guide} · ${count}`;
        setHtml(sub, html`Filtered by guide. <button type="button" class="text-button" data-clear-guide>Show all rules</button>`);
      } else if (state.node && m.isSignedIn) {
        const node = findNode(treeOf('rules'), state.node);
        const label = node?.label ?? (node && isRuleStage(node.id) ? RULE_STAGE[node.id].label : 'Stage');
        title.textContent = `${label} · ${count}`;
        sub.textContent = 'Funnel stage';
      } else {
        const lens = m.lenses.find((x) => x.id === state.lens) ?? m.lenses[0];
        title.textContent = `${lens.label} · ${count}`;
        sub.textContent = lens.sub;
      }
    } else {
      const list = filteredGuides();
      renderMap([]);
      setHtml(cols, html`<col style="width:30%"><col style="width:18%"><col style="width:16%"><col style="width:12%"><col style="width:24%">`);
      setHtml(thead, html`<tr><th>Guide</th><th>Stage</th><th>Rules</th><th>Detection</th><th>Note</th></tr>`);
      setHtml(tbody, list.length ? html`${list.map(guideRow)}` : html`<tr><td colspan="5" class="empty">No guides in this view.</td></tr>`);
      const node = state.node ? findNode(treeOf('guides'), state.node) : null;
      const label = node?.label ?? (node && isGuideStage(node.id) ? GUIDE_STAGE[node.id].label : TREES.guides.label);
      title.textContent = `${label} · ${plural(list.length, 'guide')}`;
      sub.textContent = 'Click a guide with rules to see them in the rules view.';
    }
  }

  function render() {
    for (const b of document.querySelectorAll('[data-unit]')) {
      b.setAttribute('aria-pressed', String(b instanceof HTMLElement && b.dataset.unit === state.unit));
    }
    byId('xp-guide-filter').hidden = state.unit !== 'rules';
    selectById('xp-guide-select').value = state.guide ?? '';
    renderLenses();
    renderTree();
    renderSortOptions();
    renderUrlBannerAndSelectedDetail();
    renderList();
  }

  // ---- Map Tooltip & Movement Trail ----
  const tip = byId('xp-tip');

  /** @param {LegacyScanRule} r */
  function showTrail(r) {
    const layer = document.getElementById('xp-trail-layer');
    if (!layer) return;
    const dot = mapDotsById.get(r.id);
    if (!dot || !dot.trail || dot.trail.length === 0) {
      setHtml(layer, raw(''));
      return;
    }
    const pts = dot.trail;
    const elements = [];
    const allCoords = [...pts.map((p) => ({ x: p.x, y: p.y })), { x: dot.x, y: dot.y }];
    for (let i = 0; i < allCoords.length - 1; i++) {
      const from = allCoords[i];
      const to = allCoords[i + 1];
      const isLastSegment = i === allCoords.length - 2;
      let toX = to.x;
      let toY = to.y;
      if (isLastSegment) {
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        const dist = Math.hypot(dx, dy);
        if (dist > dot.radius + 4) {
          const offset = dot.radius + 2;
          toX = to.x - (dx / dist) * offset;
          toY = to.y - (dy / dist) * offset;
        }
      }
      elements.push(
        html`<line class="trail-line" x1="${from.x.toFixed(1)}" y1="${from.y.toFixed(1)}" x2="${toX.toFixed(1)}" y2="${toY.toFixed(1)}" marker-end="url(#trail-arrow)" />`,
      );
    }
    for (const pt of pts) {
      const label = `${pt.wave ? `Wave ${pt.wave}` : pt.date}: static ${pct(pt.staticPrecision)}, post ${pct(pt.postVerifierPrecision)}, n ${pt.n}`;
      elements.push(
        html`<circle class="trail-ring" cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="${pt.radius.toFixed(1)}"><title>${label}</title></circle>`,
      );
    }
    setHtml(layer, html`${elements}`);
  }

  function hideTrail() {
    const layer = document.getElementById('xp-trail-layer');
    if (layer) setHtml(layer, raw(''));
  }

  /** @param {Element} el @param {LegacyScanRule} r */
  function showTip(el, r) {
    const j = r.judged;
    if (!j) return;
    const barText = j.n >= bar.standard.minN
      ? `bar: static ≥ ${pctShort(bar.standard.staticMatcherPrecision)}, post-verifier ≥ ${pctShort(bar.postVerifierPrecision)}`
      : `small sample (n=${j.n}) bar: static ≥ ${pctShort(bar.rarePattern.staticMatcherPrecision)}, post-verifier ≥ ${pctShort(bar.postVerifierPrecision)}`;
    const trailLines = (r.trail ?? []).map((pt) => {
      const label = pt.wave ? `Wave ${pt.wave}` : pt.date;
      return html`<div class="small muted">${label}: static ${pct(pt.staticPrecision)}, post ${pct(pt.postVerifierPrecision)} (n ${pt.n})</div>`;
    });
    const nextLine = m.isSignedIn
      ? html`<div class="small">${m.nextText(r)}</div>`
      : !m.clearsBar(r)
        ? html`<div class="small bad-text">Below the bar: ${m.belowBarReason(r) ?? 'below qualification bar'}</div>`
        : html``;
    setHtml(
      tip,
      html`<div class="fw-600 small">${r.guideId}<span class="mono fw-400 muted">${suffixOf(r)}</span></div>
        <div class="small">Static ${pct(j.staticMatcher.value)} (${j.legit}/${j.n}) · post-verifier ${j.kept === 0 ? 'undefined (kept 0)' : `${pct(j.postVerifier.value)} (${j.keptLegit}/${j.kept} kept)`}</div>
        ${trailLines}
        <div class="small muted">${barText} · verifier dropped ${j.legitDropped} legit and ${j.nonLegitDropped} non-legit findings</div>
        ${nextLine}`,
    );
    if (!tip.matches(':popover-open')) tip.showPopover();
    const b = el.getBoundingClientRect();
    const t = tip.getBoundingClientRect();
    let top = b.top - t.height - 8;
    if (top < 4) top = b.bottom + 8;
    const left = Math.max(4, Math.min(b.left + b.width / 2 - t.width / 2, innerWidth - t.width - 4));
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
  }

  function hideTip() {
    if (tip.matches(':popover-open')) tip.hidePopover();
  }

  /** @param {string | null} id */
  function highlight(id) {
    for (const el of document.querySelectorAll('#explorer .hl')) el.classList.remove('hl');
    if (!id) return;
    const sel = CSS.escape(id);
    document.querySelector(`#xp-map circle.dot[data-id="${sel}"]`)?.classList.add('hl');
    document.querySelector(`#xp-tbody tr[data-id="${sel}"]`)?.classList.add('hl');
  }

  // ---- Hover Card on Rule Names ----
  const card = byId('rule-card');
  /** @param {LegacyScanRule} r */
  function fillCard(r) {
    setHtml(
      card,
      html`<div class="card-title">${r.guideId}<span class="mono fw-400 small muted">${suffixOf(r)}</span></div>
        <div class="small muted card-sub">${r.id} · click row for full dialog</div>
        ${ruleDetailHtml(r)}`,
    );
  }
  /** @type {(() => void) | null} */
  let cancelFallbackCardTimers = null;
  function hideCard() {
    cancelFallbackCardTimers?.();
    if (card.matches(':popover-open')) card.hidePopover();
  }

  const SHOW_DELAY_MS = 300;
  const FOCUS_DELAY_MS = 150;
  const HIDE_GRACE_MS = 150;
  if (Object.hasOwn(HTMLButtonElement.prototype, 'interestForElement')) {
    card.addEventListener('interest', (e) => {
      const source = 'source' in e ? e.source : null;
      if (!(source instanceof HTMLElement)) return;
      const r = ruleFromId(source.dataset.id);
      fillCard(r);
      highlight(r.id);
      showTrail(r);
    });
    card.addEventListener('loseinterest', () => {
      highlight(null);
      hideTrail();
    });
  } else {
    /** @type {string | null} */
    let cardFor = null;
    let showTimer = 0;
    let hideTimer = 0;
    cancelFallbackCardTimers = () => {
      window.clearTimeout(showTimer);
      window.clearTimeout(hideTimer);
      cardFor = null;
    };
    /** @param {HTMLElement} trigger */
    const showFallbackCard = (trigger) => {
      window.clearTimeout(hideTimer);
      const r = ruleFromId(trigger.dataset.id);
      fillCard(r);
      highlight(r.id);
      showTrail(r);
      if (!card.matches(':popover-open')) card.showPopover();
      cardFor = r.id;
      const b = trigger.getBoundingClientRect();
      const c = card.getBoundingClientRect();
      let left = b.right + 8;
      let top = b.top - 4;
      if (left + c.width > innerWidth - 8) {
        left = Math.max(8, b.left);
        top = b.bottom + 6;
      }
      top = Math.max(8, Math.min(top, innerHeight - c.height - 8));
      card.style.left = `${left}px`;
      card.style.top = `${top}px`;
    };
    const hideFallbackCard = () => {
      hideCard();
      highlight(null);
      hideTrail();
    };
    /** @param {EventTarget | null} target */
    const triggerOf = (target) => {
      const el = target instanceof Element ? target.closest('.rule-link') : null;
      return el instanceof HTMLElement ? el : null;
    };
    const tbody = byId('xp-tbody');
    tbody.addEventListener('pointerover', (e) => {
      const trigger = triggerOf(e.target);
      if (!trigger) return;
      window.clearTimeout(hideTimer);
      if (cardFor === trigger.dataset.id) return;
      window.clearTimeout(showTimer);
      showTimer = window.setTimeout(() => showFallbackCard(trigger), card.matches(':popover-open') ? 0 : SHOW_DELAY_MS);
    });
    tbody.addEventListener('pointerout', (e) => {
      const trigger = triggerOf(e.target);
      if (!trigger) return;
      const to = e.relatedTarget;
      if (to instanceof Node && (trigger.contains(to) || card.contains(to))) return;
      window.clearTimeout(showTimer);
      hideTimer = window.setTimeout(hideFallbackCard, HIDE_GRACE_MS);
    });
    card.addEventListener('pointerenter', () => window.clearTimeout(hideTimer));
    card.addEventListener('pointerleave', () => {
      hideTimer = window.setTimeout(hideFallbackCard, HIDE_GRACE_MS);
    });
    tbody.addEventListener('focusin', (e) => {
      const trigger = triggerOf(e.target);
      if (!trigger) return;
      window.clearTimeout(showTimer);
      showTimer = window.setTimeout(() => showFallbackCard(trigger), FOCUS_DELAY_MS);
    });
    tbody.addEventListener('focusout', (e) => {
      if (!(e.relatedTarget instanceof Node && card.contains(e.relatedTarget))) hideFallbackCard();
    });
    addEventListener('scroll', hideFallbackCard, { passive: true });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') hideFallbackCard();
    });
  }

  // ---- Detail Modal Dialog ----
  const dialog = dialogById('rule-detail');
  const evidence = byId('rule-detail-evidence');

  // Fallback for browsers without <dialog closedby="any"> support (per light-dismiss-a-dialog guide)
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    dialog.addEventListener('click', (event) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const isDialogContent =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (isDialogContent) return;
      dialog.close();
    });
  }

  /** @param {LegacyScanRule} r */
  function openRule(r) {
    hideTip();
    hideCard();
    byId('rule-detail-title').textContent = r.guideId;
    byId('rule-detail-sub').textContent = `${r.id}${r.wave ? ` · measured in wave ${r.wave}` : ''}`;
    setHtml(byId('rule-detail-body'), ruleDetailHtml(r));
    if (m.isSignedIn) {
      evidence.hidden = false;
      setHtml(evidence, signedInEvidenceHtml(r));
    } else {
      evidence.hidden = true;
      setHtml(evidence, raw(''));
    }
    if (!dialog.open) dialog.showModal();
  }

  /** @param {string} g */
  function openGuide(g) {
    hideTip();
    hideCard();
    const st = m.guideStage(g);
    const detection = m.guidesObj.detection[g] ?? (st === 'stub' ? 'stub (not triaged)' : 'none');
    const note = m.guideNote(g) || 'none';
    const guideHref = resolveGuideHref(undefined, g);
    byId('rule-detail-title').textContent = g;
    byId('rule-detail-sub').textContent = 'guide';
    setHtml(
      byId('rule-detail-body'),
      html`
        <div class="detail-badges">${badge(GUIDE_STAGE[st])}</div>
        <dl class="kv">
          <dt>Guide page</dt><dd><a href="${guideHref}">View guide: <code>${g}</code> →</a></dd>
          <dt>Detection</dt><dd>${detection}</dd>
          <dt>Note</dt><dd>${note}</dd>
          <dt>Rules</dt><dd>none</dd>
        </dl>`,
    );
    evidence.hidden = true;
    setHtml(evidence, raw(''));
    if (!dialog.open) dialog.showModal();
  }

  /** @param {string} g */
  function drillGuide(g) {
    if (m.ruleCount(g) === 0) {
      openGuide(g);
      return;
    }
    Object.assign(state, {
      unit: 'rules',
      guide: g,
      rulesFilter: [],
      node: null,
      lens: 'all',
      selectedDetailHidden: false,
    });
    syncUrlState();
    render();
    byId('explorer').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // ---- Events ----
  byId('xp-clear-url-filter').addEventListener('click', () => {
    state.rulesFilter = [];
    state.guide = null;
    state.selectedDetailHidden = false;
    syncUrlState();
    render();
  });

  byId('xp-close-selected').addEventListener('click', () => {
    state.selectedDetailHidden = true;
    renderUrlBannerAndSelectedDetail();
  });

  selectById('xp-guide-select').addEventListener('change', (e) => {
    if (!(e.target instanceof HTMLSelectElement)) return;
    const val = e.target.value.trim();
    if (val.length > 0 && state.unit !== 'rules') {
      state.unit = 'rules';
      state.node = null;
      state.lens = 'all';
      state.sort = m.isSignedIn ? 'queue' : 'status';
    }
    state.guide = val.length > 0 ? val : null;
    state.rulesFilter = [];
    state.selectedDetailHidden = false;
    syncUrlState();
    render();
  });

  document.addEventListener('click', (e) => {
    const t = e.target;
    if (!(t instanceof Element)) return;
    if (t.closest('[data-clear-url]') || t.closest('[data-clear-guide]')) {
      state.rulesFilter = [];
      state.guide = null;
      state.selectedDetailHidden = false;
      syncUrlState();
      render();
      return;
    }
    if (!t.closest('#explorer')) return;
    const unitButton = t.closest('[data-unit]');
    if (unitButton instanceof HTMLElement) {
      const unit = unitButton.dataset.unit === 'guides' ? 'guides' : 'rules';
      Object.assign(state, {
        unit,
        node: null,
        guide: null,
        rulesFilter: [],
        lens: unit === 'rules' ? 'all' : null,
        sort: unit === 'rules' ? (m.isSignedIn ? 'queue' : 'status') : 'stage',
      });
      syncUrlState();
      render();
      return;
    }
    const lensButton = t.closest('[data-lens]');
    if (lensButton instanceof HTMLElement) {
      const lens = m.lenses.find((l) => l.id === lensButton.dataset.lens);
      if (!lens) throw new Error(`LegacyScan: unknown lens ${String(lensButton.dataset.lens)}`);
      Object.assign(state, { lens: lens.id, node: null, guide: null, rulesFilter: [], sort: lens.sort });
      syncUrlState();
      render();
      return;
    }
    const nodeButton = t.closest('[data-node]');
    if (nodeButton instanceof HTMLElement) {
      Object.assign(state, {
        node: nodeButton.dataset.node ?? null,
        lens: null,
        guide: null,
        rulesFilter: [],
        sort: state.unit === 'rules' ? 'queue' : 'stage',
      });
      syncUrlState();
      render();
      return;
    }
    const row = t.closest('tr[data-id]');
    if (row instanceof HTMLElement) {
      openRule(ruleFromId(row.dataset.id));
      return;
    }
    const guideRowEl = t.closest('tr[data-guide]');
    if (guideRowEl instanceof HTMLElement && guideRowEl.dataset.guide) {
      drillGuide(guideRowEl.dataset.guide);
      return;
    }
    const dot = t.closest('circle.dot');
    if (dot instanceof SVGElement) {
      openRule(ruleFromId(dot.dataset.id));
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      hideTip();
      hideTrail();
    }
    const t = e.target;
    if (!(t instanceof Element) || (e.key !== 'Enter' && e.key !== ' ')) return;
    const dot = t.closest('#xp-map circle.dot');
    if (dot instanceof SVGElement) {
      e.preventDefault();
      openRule(ruleFromId(dot.dataset.id));
    }
  });

  const map = byId('xp-map');
  /** @param {Event} e */
  const onDot = (e) => {
    const dot = e.target instanceof Element ? e.target.closest('circle.dot') : null;
    if (!(dot instanceof SVGElement)) return;
    const r = ruleFromId(dot.dataset.id);
    showTip(dot, r);
    highlight(r.id);
    showTrail(r);
  };
  /** @param {Event} e */
  const offDot = (e) => {
    if (e.target instanceof Element && e.target.closest('circle.dot')) {
      hideTip();
      highlight(null);
      hideTrail();
    }
  };
  map.addEventListener('pointerover', onDot);
  map.addEventListener('pointerout', offDot);
  map.addEventListener('focusin', onDot);
  map.addEventListener('focusout', offDot);
  addEventListener('scroll', () => {
    hideTip();
    hideTrail();
  }, { passive: true });

  const rowsBody = byId('xp-tbody');
  rowsBody.addEventListener('pointerover', (e) => {
    const row = e.target instanceof Element ? e.target.closest('tr[data-id]') : null;
    const id = row instanceof HTMLElement ? row.dataset.id ?? null : null;
    highlight(id);
    if (id) {
      const r = m.ruleById.get(id);
      if (r) showTrail(r);
    } else {
      hideTrail();
    }
  });
  rowsBody.addEventListener('pointerleave', () => {
    highlight(null);
    hideTrail();
  });

  inputById('xp-q').addEventListener('input', (e) => {
    state.q = e.target instanceof HTMLInputElement ? e.target.value : '';
    syncUrlState();
    renderList();
  });
  selectById('xp-sort').addEventListener('change', (e) => {
    if (e.target instanceof HTMLSelectElement) state.sort = e.target.value;
    renderList();
  });
  inputById('xp-zoom').addEventListener('change', (e) => {
    state.zoom = e.target instanceof HTMLInputElement && e.target.checked;
    syncUrlState();
    renderList();
  });

  renderHeadlineAndMethod();
  renderGuideSelect();
  renderMapLegendAndCaveat();
  render();
}

async function main() {
  const params = new URLSearchParams(window.location.search);
  const source = resolveDataSource(params);
  const showLogin = isSignInEnabled(params);
  const authBtn = byId('auth-btn');

  // Never load GIS or contact Google hosts in anonymous public/static mode unless ?show_login is enabled
  if (source === 'remote' || showLogin) {
    authBtn.style.display = 'block';
    if (!document.querySelector('script[src*="accounts.google.com/gsi/client"]')) {
      const gisScript = document.createElement('script');
      gisScript.src = 'https://accounts.google.com/gsi/client';
      gisScript.async = true;
      gisScript.defer = true;
      document.head.appendChild(gisScript);
    }
    initGoogleAuth(() => {
      if (source !== 'remote') {
        reloadAsRemote();
      }
    });
  } else {
    authBtn.style.display = 'none';
  }

  const client = new ApiClient(source);
  try {
    const data = await client.getLegacyScanData();
    initExplorer(data);
  } catch (err) {
    if (source === 'remote' && isAuthRejection(err)) {
      try {
        const fallbackRes = await fetch('./data.json');
        if (!fallbackRes.ok) {
          throw new Error(`LegacyScan public fallback failed (${fallbackRes.status})`);
        }
        /** @type {LegacyScanData} */
        const fallbackData = await fallbackRes.json();
        initExplorer(fallbackData);
      } catch (fallbackErr) {
        renderLoadError(fallbackErr, source);
      }
      return;
    }
    renderLoadError(err, source);
  }
}

main();
