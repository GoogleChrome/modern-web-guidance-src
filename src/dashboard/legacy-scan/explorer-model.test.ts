import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { dashboardDir } from '../../core/paths.ts';
import {
  buildUrlSearchString,
  createExplorerModel,
  layoutMap,
  parseUrlFilterState,
  type LegacyScanData,
} from './explorer-model.js';

const publicDataPath = path.join(dashboardDir, 'legacy-scan', 'fixtures', 'data.json');
const publicData: LegacyScanData = JSON.parse(fs.readFileSync(publicDataPath, 'utf8'));
const signedInFixturePath = path.join(dashboardDir, 'legacy-scan', 'fixtures', 'signed-in.json');
const signedInData: LegacyScanData = JSON.parse(fs.readFileSync(signedInFixturePath, 'utf8'));

describe('legacy-scan explorer-model', () => {
  test('parseUrlFilterState and buildUrlSearchString round-trip rules, guide, lens, q, and zoom', () => {
    const parsed = parseUrlFilterState(
      '?rules=example-toggle,example-scroll/js&guide=example-scroll&lens=shipping&q=scroll&zoom=0',
    );
    assert.deepEqual(parsed.rules, ['example-toggle', 'example-scroll/js']);
    assert.equal(parsed.guide, 'example-scroll');
    assert.equal(parsed.lens, 'shipping');
    assert.equal(parsed.q, 'scroll');
    assert.equal(parsed.zoom, false);

    const rebuilt = buildUrlSearchString('?source=public', {
      rules: parsed.rules,
      guide: null,
      lens: 'all',
      q: '',
      zoom: true,
    });
    assert.equal(rebuilt, '?source=public&rules=example-toggle%2Cexample-scroll%2Fjs');
  });

  test('createExplorerModel works on synthetic public fixture and partitions shipping, candidates, and smallSample rules', () => {
    const m = createExplorerModel(publicData);
    assert.equal(m.isSignedIn, false);
    assert.ok(m.rules.length > 0, 'public data has qualified rules');
    for (const r of m.rules) {
      assert.equal(r.publicStatus, 'qualified');
      assert.equal(m.ruleStage(r), 'qualified');
      assert.ok(r.judged !== null, `public rule ${r.id} has judged stats`);
      const isSmall = r.judged.n >= m.bar.rarePattern.minN && r.judged.n < m.bar.standard.minN;
      assert.equal(r.smallSample, isSmall, `smallSample matches n in 5..9 for ${r.id}`);
      assert.equal(r.barApplied, isSmall ? 'rare-pattern' : 'standard');
    }

    const shipping = m.filterRules({ lens: 'shipping' });
    const candidates = m.filterRules({ lens: 'candidates' });
    assert.equal(shipping.length + candidates.length, m.rules.length);

    const clearing = m.filterRules({ lens: 'clearsBar' });
    const belowBar = m.filterRules({ lens: 'belowBar' });
    assert.equal(clearing.length + belowBar.length, m.rules.length);
    assert.equal(belowBar.length, 2, 'synthetic public fixture includes 2 below-bar shipping rules');
    for (const r of belowBar) {
      assert.equal(m.clearsBar(r), false);
      assert.ok((m.belowBarReason(r) ?? '').length > 0);
    }
    for (const r of clearing) {
      assert.equal(m.clearsBar(r), true);
      assert.equal(m.belowBarReason(r), null);
    }

    const byRulesParam = m.filterRules({ rulesFilter: ['example-toggle', 'example-scroll/js'] });
    assert.deepEqual(
      byRulesParam.map((r) => r.id).sort(),
      ['example-scroll/js', 'example-toggle'],
    );

    const scrollRule = m.ruleById.get('example-scroll/js');
    assert.ok(scrollRule, 'example-scroll/js is present');
    assert.equal(scrollRule.isShippingOnMain, true);
    assert.equal(scrollRule.provenance.matchesMainOrPr, true);
    assert.equal(m.clearsBar(scrollRule), false);
    assert.ok(m.belowBarReason(scrollRule)?.includes('post-verifier'));

    const scrollbarRule = m.ruleById.get('example-scrollbar');
    assert.ok(scrollbarRule, 'example-scrollbar is present');
    assert.equal(scrollbarRule.isShippingOnMain, true);
    assert.equal(m.clearsBar(scrollbarRule), false);
    assert.ok(m.belowBarReason(scrollbarRule)?.includes('static'));

    if (publicData.headline.candidateRules === 0) {
      for (const s of Object.values(m.ruleSorts)) {
        assert.ok(
          !s.label.toLowerCase().includes('candidate'),
          `sort label "${s.label}" must not mention candidates when candidateRules === 0`,
        );
      }
    }

    const changedRules = m.filterRules({ lens: 'changed' });
    if (changedRules.length === 0) {
      assert.equal(
        m.lenses.some((l) => l.id === 'changed'),
        false,
        'changed lens should hide when zero rules have changed findings since measurement',
      );
    }

    const mapLayout = layoutMap(m.rules, true);
    assert.equal(mapLayout.dots.length, m.rules.length);
  });

  test('createExplorerModel supports synthetic signed-in fixture with experimental rules, funnel stages, and disagreement badge', () => {
    const m = createExplorerModel(signedInData);
    assert.equal(m.isSignedIn, true);
    assert.equal(signedInData.tier, 'signed-in');

    // Shipping rule with statusDisposition='disagrees' gets Status disagreement badge (not Shipping on main)
    const scrollRule = m.ruleById.get('example-scroll/js');
    assert.ok(scrollRule);
    assert.equal(scrollRule.isShippingOnMain, true);
    assert.equal(scrollRule.statusDisposition, 'disagrees');
    assert.equal(m.ruleStage(scrollRule), 'disagreement');
    assert.equal(m.statusBadgeMeta(scrollRule).label, 'Status disagreement');

    // Shipping rule that agrees gets Shipping on main badge
    const toggleRule = m.ruleById.get('example-toggle');
    assert.ok(toggleRule);
    assert.equal(m.ruleStage(toggleRule), 'qualified');
    assert.equal(m.statusBadgeMeta(toggleRule).label, 'Shipping on main');

    // Experimental rules map to real work-queue stages
    const zeroRule = m.ruleById.get('example-exp-zero');
    assert.ok(zeroRule);
    assert.equal(m.ruleStage(zeroRule), 'zero');

    const closeRule = m.ruleById.get('example-exp-close');
    assert.ok(closeRule);
    assert.equal(m.ruleStage(closeRule), 'withinReach');

    const lowRule = m.ruleById.get('example-exp-low');
    assert.ok(lowRule);
    assert.equal(m.ruleStage(lowRule), 'unlikely');

    // Zero-rule guides resolve to stub / backlog / retired
    assert.ok(m.guidesObj.stubs.length > 0);
    assert.equal(m.guideStage(m.guidesObj.stubs[0]), 'stub');
    assert.ok(m.guidesObj.backlog.length > 0);
    assert.equal(m.guideStage(m.guidesObj.backlog[0]), 'backlog');
    assert.ok(m.guidesObj.retired.length > 0);
    assert.equal(m.guideStage(m.guidesObj.retired[0].guideId), 'retired');
  });
});
