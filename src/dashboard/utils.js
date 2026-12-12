/// <reference path="./evals.d.ts" />
import { classifyCheck } from './a11y-classifier.js';
import {
    sanitizeReasoningEffort,
    normalizeReasoningEffort,
    getEffortLevel,
    isDefaultEffort,
    getEffortTooltip,
    compareEffortLevels,
    pickHigherPrecedenceEffort,
} from './agents.js';
export {
    AGENT_DISPLAY_NAMES,
    getAgentBadge,
    sanitizeReasoningEffort,
    normalizeReasoningEffort,
    getEffortLevel,
    isDefaultEffort,
    getEffortTooltip,
    compareEffortLevels,
    pickHigherPrecedenceEffort,
} from './agents.js';

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;
const ZONELESS_RE = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)?$/;
const TEST_ID_DATETIME_RE = /(\d{4}-\d{2}-\d{2})[_T](\d{2})-(\d{2})-(\d{2})/;
const TEST_ID_DATE_RE = /(\d{4}-\d{2}-\d{2})/;

/** @typedef {{ date: Date, dateOnly: boolean }} JobDateInfo */

/**
 * Job timestamps without an explicit offset (`YYYY-MM-DD`, `YYYY-MM-DDTHH:MM[:SS[.fff]]`)
 * are written by the harness in UTC. Distinguish bare calendar dates (`dateOnly: true`,
 * formatted in UTC so `"2026-10-09"` doesn't shift to `"Oct 8, 2026"` in US timezones)
 * from timestamps with a time-of-day (`dateOnly: false`).
 * @param {string | undefined | null} timestamp
 * @param {string} [testId='']
 * @returns {JobDateInfo | null}
 */
export function parseJobDateInfo(timestamp, testId = '') {
    const rawTs = typeof timestamp === 'string' ? timestamp.trim() : '';
    const isDateOnly = DATE_ONLY_RE.test(rawTs);
    const isMidnight = /T00:00:00(?:\.0+)?Z?$/i.test(rawTs);
    if ((!rawTs || isDateOnly || isMidnight) && testId) {
        const m = testId.match(TEST_ID_DATETIME_RE);
        if (m && (m[2] !== '00' || m[3] !== '00' || m[4] !== '00' || !rawTs || isDateOnly)) {
            const d = new Date(`${m[1]}T${m[2]}:${m[3]}:${m[4]}Z`);
            if (!Number.isNaN(d.getTime())) return { date: d, dateOnly: false };
        }
    }
    if (rawTs) {
        const iso = ZONELESS_RE.test(rawTs)
            ? `${rawTs.replace(' ', 'T')}${isDateOnly ? 'T00:00:00Z' : 'Z'}`
            : rawTs;
        const d = new Date(iso);
        if (!Number.isNaN(d.getTime())) return { date: d, dateOnly: isDateOnly };
    }
    if (testId) {
        const dt = testId.match(TEST_ID_DATETIME_RE);
        if (dt) {
            const d = new Date(`${dt[1]}T${dt[2]}:${dt[3]}:${dt[4]}Z`);
            if (!Number.isNaN(d.getTime())) return { date: d, dateOnly: false };
        }
        const dm = testId.match(TEST_ID_DATE_RE);
        if (dm) {
            const d = new Date(`${dm[1]}T00:00:00Z`);
            if (!Number.isNaN(d.getTime())) return { date: d, dateOnly: true };
        }
    }
    return null;
}

/** @param {string | undefined | null} timestamp
 * @param {string} [testId='']
 * @returns {Date | null} */
export function parseJobDate(timestamp, testId = '') {
    return parseJobDateInfo(timestamp, testId)?.date ?? null;
}

/** @param {JobDateInfo | Date | string | null | undefined} dateLike
 * @param {string} [testId='']
 * @returns {JobDateInfo | null} */
function resolveJobDateInfo(dateLike, testId = '') {
    if (dateLike instanceof Date) {
        return Number.isNaN(dateLike.getTime()) ? null : { date: dateLike, dateOnly: false };
    }
    if (typeof dateLike === 'object' && dateLike !== null && dateLike.date instanceof Date) {
        return Number.isNaN(dateLike.date.getTime()) ? null : dateLike;
    }
    return parseJobDateInfo(typeof dateLike === 'string' ? dateLike : null, testId);
}

const DEFAULT_JOB_DATE_OPTIONS = /** @type {Intl.DateTimeFormatOptions} */ ({ dateStyle: 'medium', timeStyle: 'short' });
/** @param {JobDateInfo | Date | string | null | undefined} dateLike
 * @param {string | Intl.DateTimeFormatOptions} [testIdOrOptions]
 * @param {string} [locale='en-US']
 * @returns {string} */
export function formatJobDate(dateLike, testIdOrOptions, locale = 'en-US') {
    const testId = typeof testIdOrOptions === 'string' ? testIdOrOptions : '';
    const options = typeof testIdOrOptions === 'object' && testIdOrOptions !== null ? testIdOrOptions : DEFAULT_JOB_DATE_OPTIONS;
    const info = resolveJobDateInfo(dateLike, testId);
    if (!info) return '-';
    if (info.dateOnly) {
        const { hour: _h, minute: _m, second: _s, hour12: _h12, timeStyle: _ts, ...dateOnly } = options;
        return new Intl.DateTimeFormat(locale, { ...dateOnly, timeZone: 'UTC' }).format(info.date);
    }
    return new Intl.DateTimeFormat(locale, options).format(info.date);
}
/** @param {JobDateInfo | Date | string | null | undefined} dateLike
 * @param {string} [testId=''] */
export function getJobDayKey(dateLike, testId = '') {
    const info = resolveJobDateInfo(dateLike, testId);
    if (!info) return '';
    const { date, dateOnly } = info;
    const y = dateOnly ? date.getUTCFullYear() : date.getFullYear();
    const m = (dateOnly ? date.getUTCMonth() : date.getMonth()) + 1;
    const d = dateOnly ? date.getUTCDate() : date.getDate();
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export const SUPPORTS_ANCHOR_POSITIONING = typeof CSS !== 'undefined' && CSS.supports('top', 'anchor(bottom)');

/**
 * Positions a fixed-positioned popover/tooltip next to an anchor element or rect when native
 * CSS Anchor Positioning is unavailable (or for SVG triggers not handled by the CSS polyfill).
 * @param {HTMLElement} popover
 * @param {Element | { left: number, top: number, right: number, bottom: number, width?: number, height?: number }} anchor
 * @param {{ align?: 'start' | 'center' | 'end', placement?: 'block' | 'inline', gap?: number, edge?: number, fallbackWidth?: number, fallbackHeight?: number }} [options]
 */
export function placePopoverFallback(popover, anchor, options = {}) {
    const {
        align = 'start',
        placement = 'block',
        gap = 6,
        edge = 8,
        fallbackWidth = 290,
        fallbackHeight = 140
    } = options;
    const raw = anchor instanceof Element ? anchor.getBoundingClientRect() : anchor;
    const width = raw.width ?? (raw.right - raw.left);
    const height = raw.height ?? (raw.bottom - raw.top);
    const w = popover.offsetWidth || fallbackWidth;
    const h = popover.offsetHeight || fallbackHeight;
    let left;
    let top;
    if (placement === 'inline') {
        left = raw.right + gap;
        top = raw.top + (height / 2) - (h / 2);
        if (left + w > window.innerWidth - edge) {
            left = raw.left - w - gap;
            if (left < edge) {
                left = raw.left + (width / 2) - (w / 2);
                top = raw.bottom + gap + h <= window.innerHeight - edge ? raw.bottom + gap : raw.top - h - gap;
            }
        }
    } else {
        left = align === 'center'
            ? raw.left + (width / 2) - (w / 2)
            : (align === 'end' ? raw.right - w : raw.left);
        if (align === 'start' && left + w > window.innerWidth - edge) {
            left = raw.right - w;
        }
        top = raw.bottom + gap;
        if (top + h > window.innerHeight - edge && raw.top - h - gap >= edge) {
            top = raw.top - h - gap;
        }
    }
    popover.style.inset = 'auto';
    popover.style.left = `${Math.max(edge, Math.min(left, window.innerWidth - w - edge))}px`;
    popover.style.top = `${Math.max(edge, Math.min(top, window.innerHeight - h - edge))}px`;
}
/** @param {HTMLElement} el */
export function isPopoverOpen(el) {
    try { return el.matches(':popover-open'); } catch { return el.classList.contains(':popover-open'); }
}
/** @param {HTMLElement} el
 * @param {boolean} open */
export function setPopoverOpen(el, open) { if (isPopoverOpen(el) === open || typeof el.showPopover !== 'function') return; if (open) el.showPopover(); else el.hidePopover(); }
/** @returns {ScrollBehavior} */
export function getScrollBehavior() {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) { return 'auto'; }
    return 'smooth';
}
/** @param {Element} el
 * @param {number} [tolerance] px of slack for subpixel layout */
export function isElementFullyVisible(el, tolerance = 1) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return false;
    let top = 0;
    let left = 0;
    let bottom = window.innerHeight;
    let right = window.innerWidth;
    for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
        const cs = getComputedStyle(p);
        if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
        const c = p.getBoundingClientRect();
        if (cs.overflowY !== 'visible') { top = Math.max(top, c.top + p.clientTop); bottom = Math.min(bottom, c.top + p.clientTop + p.clientHeight); }
        if (cs.overflowX !== 'visible') { left = Math.max(left, c.left + p.clientLeft); right = Math.min(right, c.left + p.clientLeft + p.clientWidth); }
    }
    const fits = (/** @type {number} */ a0, /** @type {number} */ a1, /** @type {number} */ b0, /** @type {number} */ b1) =>
        (a0 >= b0 - tolerance && a1 <= b1 + tolerance) || (a0 <= b0 + tolerance && a1 >= b1 - tolerance);
    return fits(r.top, r.bottom, top, bottom) && fits(r.left, r.right, left, right);
}
/** @param {Element} link the focusable SVG `<a>`
 * @param {Element} scrollTarget a shape inside it that Firefox will scroll to
 * @param {Element} [visibleTarget] the box that must end up visible (defaults to scrollTarget) */
export function scrollSvgLinkIntoViewOnFocus(link, scrollTarget, visibleTarget = scrollTarget) {
    link.addEventListener('focus', () => {
        window.requestAnimationFrame(() => {
            if (document.activeElement !== link || isElementFullyVisible(visibleTarget)) return;
            scrollTarget.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: getScrollBehavior() });
        });
    });
}
/** @param {Element} el
 * @param {() => void} callback
 * @param {() => boolean} isStillWanted
 * @param {number} [timeoutMs] */
export function whenElementSettlesInView(el, callback, isStillWanted, timeoutMs = 1500) {
    const start = performance.now();
    let last = '';
    let stableFrames = 0;
    const tick = () => {
        if (!el.isConnected || !isStillWanted() || performance.now() - start > timeoutMs) return;
        const r = el.getBoundingClientRect();
        const key = `${Math.round(r.top)},${Math.round(r.left)}`;
        stableFrames = key === last ? stableFrames + 1 : 0;
        last = key;
        if (stableFrames >= 2 && isElementFullyVisible(el)) { callback(); return; }
        window.requestAnimationFrame(tick);
    };
    window.requestAnimationFrame(tick);
}
/** @param {number[]} values */
export function median(values) {
    if (!values || values.length === 0) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
/** @param {number | undefined | null} ms */
export function formatDuration(ms) {
    if (!ms || ms <= 0) return '0s';
    const totalSec = Math.round(ms / 1000);
    if (totalSec < 60) return `${totalSec}s`;
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    if (mins < 60) return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
    const hrs = Math.floor(mins / 60);
    const remMins = mins % 60;
    return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
}
/** @param {{ total?: number, cached?: number } | undefined | null} tokenUsage */
export function getTokenBreakdown(tokenUsage) {
    const total = Math.max(0, tokenUsage?.total || 0);
    const cached = Math.max(0, Math.min(total, tokenUsage?.cached || 0));
    const uncached = Math.max(0, total - cached);
    const cachedPct = total > 0 ? Math.round((cached / total) * 100) : 0;
    return { total, cached, uncached, cachedPct };
}
/** Extracts agent-only task duration in milliseconds (excluding fixed grader overhead).
 * @param {(Partial<import('../harness/lib/metrics.ts').RunResult> & { runtimeMs?: number, runtime?: { agentRuntime?: number, graderRuntime?: number } | null }) | undefined | null} trial */
export function getAgentRuntimeMs(trial) {
    if (!trial) return 0;
    if (trial.runtime && typeof trial.runtime === 'object' && typeof trial.runtime.agentRuntime === 'number' && trial.runtime.agentRuntime > 0) { return trial.runtime.agentRuntime; }
    return (typeof trial.runtimeMs === 'number' && trial.runtimeMs > 0) ? trial.runtimeMs : 0;
}
/** @param {import('../harness/lib/metrics.ts').ScenarioCheck[] | undefined | null} checks */
export function isInfraErrorTrial(checks) {
    return !!(checks && checks.some(c => c.isEarlyFailure));
}

/**
 * @param {import('../harness/lib/metrics.ts').RunResult & { guideUsed?: { guidesUsed?: string[] } | null } | undefined | null} trial
 * @param {string} [fallbackGuide]
 */
export function isUnguidedLeakTrial(trial, fallbackGuide = '') {
    if (!trial) return false;
    const guides = trial.guidesUsed || (trial.guideUsed && trial.guideUsed.guidesUsed) || [];
    if (Array.isArray(trial.expectedGuides) && trial.expectedGuides.length > 0) {
        return trial.expectedGuides.some(g => guides.includes(g));
    }
    const expected = trial.guideName || fallbackGuide;
    return !!(expected && guides.includes(expected));
}

/**
 * Formats `count / total` as a percentage, preserving one decimal place for non-zero sub-1% rates.
 * @param {number} count
 * @param {number} total
 * @returns {number}
 */
export function formatRatePct(count, total) {
    const raw = total > 0 ? (count / total) * 100 : 0;
    return raw > 0 && raw < 1 ? Number(raw.toFixed(1)) : Math.round(raw);
}

/** @param {import('../harness/lib/metrics.ts').ScenarioCheck[] | undefined | null} checks */
export function getTrialStats(checks) {
    if (!checks || !checks.length || isInfraErrorTrial(checks)) return { rate: 0, passed: 0, total: 0 };
    const passed = checks.filter(c => c.passed).length;
    const total = checks.length;
    return { rate: Math.round((passed / total) * 100), passed, total };
}
/** @param {import('../harness/lib/metrics.ts').ScenarioCheck[] | undefined | null} checks
 * @param {string} guideName
 * @param {string} [discipline=''] */
export function getA11yTrialStats(checks, guideName, discipline = '') {
    if (!checks || !checks.length) return { rate: 0, passed: 0, total: 0, checks: [] };
    const classified = checks
        .map(c => ({ ...c, a11y: classifyCheck(c, guideName, discipline) }))
        .filter(c => c.a11y.isAccessibility);
    const passed = classified.filter(c => c.passed).length;
    const total = classified.length;
    return { rate: total > 0 ? Math.round((passed / total) * 100) : 0, passed, total, checks: classified };
}

/**
 * @param {number} percentage
 * @returns {string}
 */
export function getColor(percentage) {
    if (!Number.isFinite(percentage)) { return 'var(--color-on-surface-variant)'; }
    const p = Math.max(0, Math.min(100, percentage));
    const RED = 'light-dark(oklch(45% 0.18 26), oklch(75% 0.16 26))';
    const YELLOW = 'light-dark(oklch(45% 0.13 74), oklch(82% 0.14 82))';
    const GREEN = 'light-dark(oklch(44% 0.13 145), oklch(78% 0.15 145))';

    if (p <= 30) return RED;
    if (p >= 90) return GREEN;
    if (p < 60) {
        const mix = Math.round(((p - 30) / 30) * 100);
        return `color-mix(in oklch, ${RED}, ${YELLOW} ${mix}%)`;
    }
    const mix = Math.round(((p - 60) / 30) * 100);
    return `color-mix(in oklch, ${YELLOW}, ${GREEN} ${mix}%)`;
}

/**
 * @param {string | number | undefined | null} text
 * @returns {string}
 */
export function escapeHtml(text) {
    if (text === undefined || text === null) return '';
    return String(text)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

const EFFORT_ANCHOR = '--effort-anchor';
/** @type {WeakSet<HTMLElement>} */
const boundEffortTooltips = new WeakSet();

/**
 * Renders a compact reasoning-effort pill alongside a model label.
 *
 * - Default interactive mode emits a `<button>` wired to the shared `#effort-tooltip` hint popover
 *   (no idle inline `anchor-name`).
 * - Pass `{ interactive: false }` when nested inside another `<button>` or `<a>`, emitting a `<span>`.
 *
 * @param {unknown} raw
 * @param {{ interactive?: boolean, separator?: boolean }} [options={}]
 * @returns {string}
 */
export function renderEffortChip(raw, options = {}) {
    const norm = normalizeReasoningEffort(raw);
    const level = norm.level || 'default';
    const isDefault = isDefaultEffort(norm);
    const tooltip = getEffortTooltip(norm);
    const variantCls = isDefault ? 'effort-chip--default' : 'effort-chip--explicit';
    const safeLevel = escapeHtml(level);
    const safeSource = escapeHtml(norm.source);
    const safeTooltip = escapeHtml(tooltip);
    const sepHtml = options.separator === false ? '' : '<span class="effort-sep" aria-hidden="true">·</span>';

    if (options.interactive === false) {
        return `${sepHtml}<span class="effort-chip ${variantCls}" data-effort-level="${safeLevel}" data-effort-source="${safeSource}" data-effort-tooltip="${safeTooltip}">${safeLevel}</span>`;
    }

    return `${sepHtml}<button type="button" class="effort-chip ${variantCls}" data-effort-level="${safeLevel}" data-effort-source="${safeSource}" data-effort-tooltip="${safeTooltip}" interestfor="effort-tooltip" aria-label="${safeTooltip}">${safeLevel}</button>`;
}

/**
 * Wires a shared `<div id="effort-tooltip" class="hint-popover" popover="hint">` element
 * to all `[interestfor="effort-tooltip"][data-effort-tooltip]` chips on the page.
 * Lazily creates and appends the element to `document.body` if absent, and dynamically
 * sets `anchor-name: --effort-anchor` only while open.
 * @param {string} [tooltipId='effort-tooltip']
 */
export function setupEffortTooltip(tooltipId = 'effort-tooltip') {
    if (typeof document === 'undefined') return;
    let tooltip = document.getElementById(tooltipId);
    if (!(tooltip instanceof HTMLElement)) {
        tooltip = document.createElement('div');
        tooltip.id = tooltipId;
        tooltip.className = 'hint-popover';
        tooltip.setAttribute('popover', 'hint');
        tooltip.setAttribute('role', 'tooltip');
        document.body.appendChild(tooltip);
    }
    if (boundEffortTooltips.has(tooltip)) return;
    boundEffortTooltips.add(tooltip);

    /** @type {HTMLElement | null} */
    let activeAnchor = null;
    /** @type {HTMLElement | null} */
    let closingAnchor = null;
    let shownManually = false;

    /** @param {HTMLElement | null} next */
    const setAnchor = (next) => {
        if (activeAnchor && activeAnchor !== next) {
            activeAnchor.style.removeProperty('anchor-name');
            if (!activeAnchor.getAttribute('style')) activeAnchor.removeAttribute('style');
        }
        activeAnchor = next;
        if (next) next.style.setProperty('anchor-name', EFFORT_ANCHOR);
    };

    tooltip.addEventListener('interest', (e) => {
        const source = /** @type {Event & { source?: Element | null }} */ (e).source;
        if (!(source instanceof HTMLElement)) return;
        const text = source.dataset.effortTooltip || '';
        if (!text) return;
        tooltip.textContent = text;
        setAnchor(source);
        if (!SUPPORTS_ANCHOR_POSITIONING && isPopoverOpen(tooltip)) {
            placePopoverFallback(tooltip, source);
        }
        window.setTimeout(() => {
            if (activeAnchor === source && !isPopoverOpen(tooltip) && source.matches(':focus, :hover')) {
                shownManually = true;
                setPopoverOpen(tooltip, true);
                if (!SUPPORTS_ANCHOR_POSITIONING) placePopoverFallback(tooltip, source);
            }
        });
    });

    tooltip.addEventListener('loseinterest', (e) => {
        const source = /** @type {Event & { source?: Element | null }} */ (e).source;
        if (shownManually && (!source || source === activeAnchor)) {
            shownManually = false;
            setPopoverOpen(tooltip, false);
        }
    });

    tooltip.addEventListener('beforetoggle', (e) => {
        if (/** @type {ToggleEvent} */ (e).newState === 'closed') {
            closingAnchor = activeAnchor;
        }
    });

    tooltip.addEventListener('toggle', (e) => {
        if (/** @type {ToggleEvent} */ (e).newState === 'open') {
            if (!SUPPORTS_ANCHOR_POSITIONING && activeAnchor) {
                placePopoverFallback(tooltip, activeAnchor);
            }
        } else {
            shownManually = false;
            // The .hint-popover exit transition (opacity + display/overlay allow-discrete) keeps the
            // tooltip painted after it closes. Dropping the anchor now would snap it to the viewport's
            // top-left corner while it fades out, so wait for the transition to finish first.
            const anchorAtClose = closingAnchor;
            const release = () => {
                if (!isPopoverOpen(tooltip) && activeAnchor && activeAnchor === anchorAtClose) {
                    setAnchor(null);
                }
            };
            const running = typeof tooltip.getAnimations === 'function' ? tooltip.getAnimations() : [];
            if (running.length) {
                Promise.allSettled(running.map(a => a.finished)).then(release);
            } else {
                release();
            }
        }
    });

    if (!SUPPORTS_ANCHOR_POSITIONING) {
        document.addEventListener('scroll', () => {
            if (isPopoverOpen(tooltip)) setPopoverOpen(tooltip, false);
        }, { capture: true, passive: true });
    }
}

/**
 * @param {string} s
 * @returns {string}
 */
export function capitalize(s) {
    if (typeof s !== 'string' || s.length === 0) return s;
    return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * @param {number | undefined | null} tokens
 * @returns {string}
 */
export function formatTokens(tokens) {
    if (!tokens) return '0';
    // undefined so it uses the user's locale.
    return new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 })
        .format(tokens)
        .toLowerCase();
}

/**
 * @param {string | Date | number} date
 * @returns {string}
 */
export function timeAgo(date) {
    const diff = Math.floor((new Date().getTime() - new Date(date).getTime()) / 1000);
    const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
    const units = [
        { name: 'year', s: 31536000 }, { name: 'month', s: 2592000 },
        { name: 'day', s: 86400 }, { name: 'hour', s: 3600 },
        { name: 'minute', s: 60 }, { name: 'second', s: 1 }
    ];
    const u = units.find(u => Math.abs(diff) >= u.s) || units[units.length - 1];
    return rtf.format(-Math.floor(diff / u.s), /** @type {Intl.RelativeTimeFormatUnit} */ (u.name));
}

/**
 * @param {string} key
 * @returns {{ baseApp: string, guide: string, condition: string } | null}
 */
export function parseResultKey(key) {
    const parts = key.split(' - ');
    if (parts.length < 2 || parts.length > 3) return null;
    let [baseApp, guide, condition] = parts;

    const featuresMap = typeof window !== 'undefined' ? window.__featuresMapping : undefined;
    let isFlipped = false;

    if (featuresMap) {
        const isGuideValid = featuresMap[guide] !== undefined;
        const isBaseAppValidGuide = featuresMap[baseApp] !== undefined;
        if (isBaseAppValidGuide && !isGuideValid) {
            isFlipped = true;
        } else if (!isGuideValid && !isBaseAppValidGuide) {
            isFlipped = guide === 'task' || !!(guide && guide.endsWith('-task'));
        }
    } else {
        isFlipped = guide === 'task' || !!(guide && guide.endsWith('-task'));
    }

    if (isFlipped) {
        const temp = baseApp;
        baseApp = guide;
        guide = temp;
    }

    return { baseApp, guide, condition };
}

/**
 * Returns the set of `${baseApp} - ${guide}` task IDs that have valid trials.
 * When both `guided` and `unguided` keys exist for a task, both must have at least one valid trial.
 *
 * @param {Record<string, import('../harness/lib/metrics.ts').RunResult[]>} results
 * @returns {Set<string>}
 */
export function getEligibleTaskIds(results) {
    const eligible = new Set();
    for (const [key, trials] of Object.entries(results)) {
        const parsed = parseResultKey(key);
        if (!parsed || (parsed.condition !== 'guided' && parsed.condition !== 'unguided')) continue;
        const otherKey = key.endsWith(' - guided') ? key.replace(/ - guided$/, ' - unguided') : key.replace(/ - unguided$/, ' - guided');
        if (trials.some(t => getTrialStats(t.results).total > 0) &&
            (!results[otherKey] || results[otherKey].some(t => getTrialStats(t.results).total > 0))) {
            eligible.add(`${parsed.baseApp} - ${parsed.guide}`);
        }
    }
    return eligible;
}

/** @typedef {{ guided: number[], unguided: number[], guided_tokens: number[], unguided_tokens: number[], guided_uncached_tokens: number[], unguided_uncached_tokens: number[], guided_cached_pct: number[], unguided_cached_pct: number[], guided_runtime_ms: number[], unguided_runtime_ms: number[], guided_failed: boolean, unguided_failed: boolean, guided_err_rate: number, unguided_err_rate: number, a11y_total: number }} ChartTaskData */

/**
 * @param {Record<string, Array<import('../harness/lib/metrics.ts').RunResult & { discipline?: string }>>} results
 * @param {{ onlyA11y?: boolean, eligibleTasks?: Set<string> } | Set<string>} [optionsOrEligible={}]
 */
export function calculateChartData(results, optionsOrEligible = {}) {
    const isSet = optionsOrEligible instanceof Set;
    const onlyA11y = !isSet && Boolean(optionsOrEligible?.onlyA11y);
    const eligibleTasks = isSet
        ? optionsOrEligible
        : (optionsOrEligible?.eligibleTasks || getEligibleTaskIds(results));
    /** @type {Record<string, ChartTaskData>} */
    const tasks = {};
    /** @type {Record<string, string>} */
    const taskNames = {};
    
    Object.keys(results).forEach(key => {
        const parsedKey = parseResultKey(key);
        if (!parsedKey) return;
        const { baseApp, guide, condition: rawCondition } = parsedKey;

        if (rawCondition !== 'guided' && rawCondition !== 'unguided') return;
        if (!eligibleTasks.has(`${baseApp} - ${guide}`)) return;
        /** @type {'guided' | 'unguided'} */
        const condition = rawCondition;
        const failedKey = condition === 'guided' ? 'guided_failed' : 'unguided_failed';
        const errRateKey = condition === 'guided' ? 'guided_err_rate' : 'unguided_err_rate';
        const tokensKey = condition === 'guided' ? 'guided_tokens' : 'unguided_tokens';
        const uncachedKey = condition === 'guided' ? 'guided_uncached_tokens' : 'unguided_uncached_tokens';
        const cachedPctKey = condition === 'guided' ? 'guided_cached_pct' : 'unguided_cached_pct';
        const runtimeKey = condition === 'guided' ? 'guided_runtime_ms' : 'unguided_runtime_ms';

        const taskLabel = `${baseApp} (${guide})`;
        if (!tasks[taskLabel]) {
            tasks[taskLabel] = { 
                guided: [], 
                unguided: [], 
                guided_tokens: [], 
                unguided_tokens: [], 
                guided_uncached_tokens: [],
                unguided_uncached_tokens: [],
                guided_cached_pct: [],
                unguided_cached_pct: [],
                guided_runtime_ms: [],
                unguided_runtime_ms: [],
                guided_failed: false, 
                unguided_failed: false,
                guided_err_rate: 0,
                unguided_err_rate: 0,
                a11y_total: 0
            };
        }
        
        const trials = results[key];
        if (trials.length > 0 && trials[0].taskName) {
            taskNames[taskLabel] = trials[0].taskName;
        }
        
        let infraErrorCount = 0;
        let passed = 0;
        let total = 0;
        for (const t of trials) {
            if (isInfraErrorTrial(t.results)) {
                infraErrorCount++;
            } else if (onlyA11y) {
                const a11yStats = getA11yTrialStats(t.results, guide, t.discipline);
                passed += a11yStats.passed;
                total += a11yStats.total;
            } else {
                const s = getTrialStats(t.results);
                passed += s.passed;
                total += s.total;
            }
        }
        if (onlyA11y) {
            tasks[taskLabel].a11y_total += total;
        }

        if (infraErrorCount > 0) {
            tasks[taskLabel][failedKey] = true;
            tasks[taskLabel][errRateKey] = Math.round((infraErrorCount / trials.length) * 100);
        }
        if (!onlyA11y || total > 0) { tasks[taskLabel][condition].push(total > 0 ? (passed / total) * 100 : 0); }
        const validTrials = trials.filter(t => !isInfraErrorTrial(t.results));
        const totalTokens = validTrials.reduce((acc, t) => acc + getTokenBreakdown(t.tokenUsage).total, 0);
        const uncachedTokens = validTrials.reduce((acc, t) => acc + getTokenBreakdown(t.tokenUsage).uncached, 0);
        const cachedTokens = validTrials.reduce((acc, t) => acc + getTokenBreakdown(t.tokenUsage).cached, 0);
        const avgTokens = validTrials.length > 0 ? Math.round(totalTokens / validTrials.length) : 0;
        const avgUncached = validTrials.length > 0 ? Math.round(uncachedTokens / validTrials.length) : 0;
        const cachedPct = totalTokens > 0 ? Math.round((cachedTokens / totalTokens) * 100) : 0;
        const totalRuntime = validTrials.reduce((acc, t) => acc + getAgentRuntimeMs(t), 0);
        const avgRuntime = validTrials.length > 0 ? Math.round(totalRuntime / validTrials.length) : 0;
        if (validTrials.length > 0) {
            tasks[taskLabel][tokensKey].push(avgTokens);
            tasks[taskLabel][uncachedKey].push(avgUncached);
            tasks[taskLabel][cachedPctKey].push(cachedPct);
            tasks[taskLabel][runtimeKey].push(avgRuntime);
        }
    });
    
    const labels = Object.keys(tasks)
        .filter(taskLabel => !onlyA11y || tasks[taskLabel].a11y_total > 0)
        .sort((a, b) => { const taskA = taskNames[a] || a; const taskB = taskNames[b] || b; return taskA.localeCompare(taskB); });

    /**
     * @param {string} l
     * @param {'guided' | 'unguided' | 'guided_tokens' | 'unguided_tokens' | 'guided_uncached_tokens' | 'unguided_uncached_tokens' | 'guided_cached_pct' | 'unguided_cached_pct' | 'guided_runtime_ms' | 'unguided_runtime_ms'} key
     * @returns {number}
     */
    const getAvgField = (l, key) => {
        const s = tasks[l][key];
        return s && s.length > 0 ? Math.round(s.reduce((/** @type {number} */ acc, /** @type {number} */ b) => acc + b, 0) / s.length) : 0;
    };

    return { 
        labels, 
        guided: labels.map(l => getAvgField(l, 'guided')), 
        unguided: labels.map(l => getAvgField(l, 'unguided')),
        guided_tokens: labels.map(l => getAvgField(l, 'guided_tokens')),
        unguided_tokens: labels.map(l => getAvgField(l, 'unguided_tokens')),
        guided_uncached_tokens: labels.map(l => getAvgField(l, 'guided_uncached_tokens')),
        unguided_uncached_tokens: labels.map(l => getAvgField(l, 'unguided_uncached_tokens')),
        guided_cached_pct: labels.map(l => getAvgField(l, 'guided_cached_pct')),
        unguided_cached_pct: labels.map(l => getAvgField(l, 'unguided_cached_pct')),
        guided_runtime_ms: labels.map(l => getAvgField(l, 'guided_runtime_ms')),
        unguided_runtime_ms: labels.map(l => getAvgField(l, 'unguided_runtime_ms')),
        guided_failed: labels.map(l => tasks[l].guided_failed),
        unguided_failed: labels.map(l => tasks[l].unguided_failed),
        guided_err_rate: labels.map(l => tasks[l].guided_err_rate),
        unguided_err_rate: labels.map(l => tasks[l].unguided_err_rate)
    };
}

// Google Identity Services (OAuth) Integration
const GOOGLE_CLIENT_ID = '169412140096-fk4rtf6iqk982d43385s1ilucrda91g2.apps.googleusercontent.com';
/** The only place the access token is sent. */
const TOKEN_URL_PREFIX = 'https://storage.googleapis.com/';
/** @type {string | null} */
let accessToken = typeof localStorage !== 'undefined' && typeof localStorage.getItem === 'function' ? localStorage.getItem('gcs_access_token') : null;

/**
 * @returns {string | null}
 */
export function getAccessToken() {
    return accessToken;
}

/**
 * Whether `?show_login` is set in the URL (e.g. `?show_login=true`) to reveal the
 * "Sign in with Google" button. By default the sign-in button stays hidden on the
 * public dashboard so anonymous visitors are not prompted to sign in to a private bucket.
 *
 * @param {URLSearchParams} [params]
 * @returns {boolean}
 */
export function isSignInEnabled(params = new URLSearchParams(window.location.search)) {
    if (!params.has('show_login')) return false;
    const val = params.get('show_login');
    return val !== 'false' && val !== '0';
}

/**
 * @param {(() => void) | undefined} [onAuthSuccess]
 */
export function initGoogleAuth(onAuthSuccess) {
    const init = () => {
        if (!window.google || !window.google.accounts) {
            // Wait for script to load
            setTimeout(init, 50);
            return;
        }

        const authBtn = /** @type {HTMLButtonElement | null} */ (document.getElementById('auth-btn'));
        if (authBtn) {
            renderAuthButton(authBtn);
        }

        const tokenClient = window.google.accounts.oauth2.initTokenClient({
            client_id: GOOGLE_CLIENT_ID,
            scope: 'https://www.googleapis.com/auth/devstorage.read_only',
            callback: (/** @type {any} */ response) => {
                if (response.error !== undefined) {
                    console.error('OAuth Error:', response);
                    return;
                }
                accessToken = response.access_token;
                localStorage.setItem('gcs_access_token', accessToken || '');
                console.log('Successfully authenticated with Google.');
                if (authBtn) {
                    renderAuthButton(authBtn);
                }
                if (onAuthSuccess) onAuthSuccess();
            },
        });

        if (authBtn) {
            authBtn.addEventListener('click', () => {
                if (accessToken) {
                    signOut();
                } else {
                    tokenClient.requestAccessToken();
                }
            });
        }
    };
    init();
}

/**
 * Shows "Sign out" when there is a token, or "Sign in" when `?show_login` is set in the URL;
 * otherwise keeps the button hidden.
 * @param {HTMLButtonElement} authBtn
 */
function renderAuthButton(authBtn) {
    authBtn.style.display = (accessToken || isSignInEnabled()) ? 'block' : 'none';
    authBtn.innerHTML = accessToken ? 'Sign out' : 'Sign in<span class="auth-btn-long"> with Google</span>';
    authBtn.setAttribute('aria-label', accessToken ? 'Sign out' : 'Sign in with Google');
    authBtn.title = accessToken ? 'Forget the Google token and show the public view' : 'Sign in to read the private bucket';
}

/**
 * Drops the stored token and goes to the landing page as an unauthenticated visitor.
 * Navigating (rather than re-rendering) is deliberate: it clears any private data already on
 * the page, and the job or guide being viewed may not exist in the public copy at all.
 */
export function signOut() {
    accessToken = null;
    localStorage.removeItem('gcs_access_token');
    window.location.href = './';
}

/**
 * @param {string | URL} url
 * @param {RequestInit} [options={}]
 * @returns {Promise<Response>}
 */
export async function authenticatedFetch(url, options = {}) {
    if (!String(url).startsWith(TOKEN_URL_PREFIX)) throw new Error('authenticatedFetch only reads from storage.googleapis.com');
    if (accessToken) {
        /** @type {Record<string, string>} */
        const headers = /** @type {any} */ (options.headers || {});
        headers['Authorization'] = `Bearer ${accessToken}`;
        options.headers = headers;
    }
    const res = await fetch(url, options);
    // 401 means the token itself is dead, so forget it. A 403 (an account without access to
    // this bucket or object) leaves the token alone; callers decide what to do by status.
    if (res.status === 401) {
        console.warn('Google access token expired; clearing it.');
        localStorage.removeItem('gcs_access_token');
        accessToken = null;

        const authBtn = /** @type {HTMLButtonElement | null} */ (document.getElementById('auth-btn'));
        if (authBtn) {
            renderAuthButton(authBtn);
            authBtn.disabled = false;
            authBtn.style.backgroundColor = '';
            authBtn.style.color = '';
            authBtn.style.borderColor = '';
        }
    }
    return res;
}

/**
 * @template {string} T
 * @typedef {T extends keyof HTMLElementTagNameMap ? HTMLElementTagNameMap[T]
 *   : T extends `${infer TagName}#${string}` ? (TagName extends keyof HTMLElementTagNameMap ? HTMLElementTagNameMap[TagName] : HTMLElement)
 *   : T extends `${infer TagName}.${string}` ? (TagName extends keyof HTMLElementTagNameMap ? HTMLElementTagNameMap[TagName] : HTMLElement)
 *   : HTMLElement} ParseSelector
 */

/**
 * Guaranteed querySelector. Always returns an element or throws if nothing matches.
 * @template {string} [T=string]
 * @template {Element} [E=ParseSelector<T>]
 * @param {T} query
 * @param {ParentNode} [context]
 * @returns {E}
 */
export function $(query, context) {
  const result = (context || document).querySelector(query);
  if (result === null) {
    throw new Error(`querySelector('${query}') not found`);
  }
  return /** @type {E} */ (result);
}
