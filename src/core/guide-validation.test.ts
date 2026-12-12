import { test, describe } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { parseExpectations, validateHtmlTags, validateHeadings, validateGuideTitle, validateBaselineClaims, validateGuide, inventoryGuide, classifyGuide, scanAllGuides, getSupportedBaseApps, getE2ETaskMap, resolveTaskGraderPath, extractH1Heading, extractAllH1Headings, stripAllComments, checkOriginTrialGraduations, detectEvals, parseGuideMetadata, getPendingGuideStage, ProjectStatus, type GuideInventory, validateCallouts, validatePendingGuideRefs, validateCategory, validateHeadingHtmlTags, validateSecureSrc, validateCodeFences, validateAnchorLinks } from './guide-validation.ts';
import { extractFeatureIds } from './feature-parser.ts';
import { maskComments, validateMacros } from './macros.ts';
import { guidesDir } from './paths.ts';

describe('extractH1Heading and extractAllH1Headings', () => {
  test('extracts standard ATX H1 heading', () => {
    const markdown = '# My Title\n\nSome introductory paragraph.';
    assert.strictEqual(extractH1Heading(markdown), 'My Title');
    assert.deepStrictEqual(extractAllH1Headings(markdown), ['My Title']);
  });

  test('extracts H1 heading after HTML comments or frontmatter', () => {
    const markdownWithComments = `<!-- Author: Someone -->\n<!-- Status: Draft -->\n\n# Document Title\n\nContent here.`;
    assert.strictEqual(extractH1Heading(markdownWithComments), 'Document Title');
    assert.deepStrictEqual(extractAllH1Headings(markdownWithComments), ['Document Title']);

    const markdownWithFrontmatter = `---\nname: test-guide\ndescription: A test guide\n---\n\n# Frontmatter Title\n\nBody content.`;
    assert.strictEqual(extractH1Heading(markdownWithFrontmatter), 'Frontmatter Title');
    assert.deepStrictEqual(extractAllH1Headings(markdownWithFrontmatter), ['Frontmatter Title']);
  });

  test('ignores H1 headings inside code blocks', () => {
    const markdown = `\`\`\`markdown\n# Inside Code Block\n# Another Inside Code Block\n\`\`\`\n\n\`\`\`js\n// # Not a heading\n\`\`\``;
    assert.strictEqual(extractH1Heading(markdown), undefined);
    assert.deepStrictEqual(extractAllH1Headings(markdown), []);

    const markdownWithRealH1AndCodeBlock = `\`\`\`markdown\n# Code Block Title\n\`\`\`\n\n# Real Heading\n\n\`\`\`\n# Another Fake Heading\n\`\`\``;
    assert.strictEqual(extractH1Heading(markdownWithRealH1AndCodeBlock), 'Real Heading');
    assert.deepStrictEqual(extractAllH1Headings(markdownWithRealH1AndCodeBlock), ['Real Heading']);
  });

  test('preserves inline backticks and formatting in title', () => {
    const markdown = '# Guide for `<dialog>` and `popover`\n\nContent.';
    assert.strictEqual(extractH1Heading(markdown), 'Guide for `<dialog>` and `popover`');
    assert.deepStrictEqual(extractAllH1Headings(markdown), ['Guide for `<dialog>` and `popover`']);
  });

  test('returns undefined / empty array when only lower level headings exist', () => {
    const markdown = `## Subhead\n\n### Sub Subhead\n\n#### Minor Heading`;
    assert.strictEqual(extractH1Heading(markdown), undefined);
    assert.deepStrictEqual(extractAllH1Headings(markdown), []);
  });

  test('handles multiple H1 headings across document', () => {
    const markdown = `# First Heading\n\nSome text.\n\n# Second Heading\n\nMore text.\n\n# Third Heading`;
    assert.strictEqual(extractH1Heading(markdown), 'First Heading');
    assert.deepStrictEqual(extractAllH1Headings(markdown), ['First Heading', 'Second Heading', 'Third Heading']);
  });

  test('returns undefined / empty array for empty or whitespace markdown', () => {
    assert.strictEqual(extractH1Heading(''), undefined);
    assert.deepStrictEqual(extractAllH1Headings(''), []);

    assert.strictEqual(extractH1Heading('   \n\n  \t  \n'), undefined);
    assert.deepStrictEqual(extractAllH1Headings('   \n\n  \t  \n'), []);
  });
});

describe('parseExpectations', () => {
  test('legacy flat format: all bullets treated as mustPass', () => {
    const content = `- The API is called correctly.
- Error handling is present.
- No deprecated APIs used.
`;
    const result = parseExpectations(content);
    assert.deepStrictEqual(result.mustPass, [
      'The API is called correctly.',
      'Error handling is present.',
      'No deprecated APIs used.',
    ]);
    assert.deepStrictEqual(result.mustFail, []);
    assert.deepStrictEqual(result.appAgnostic, []);
  });

  test('structured format: parses Must pass and Must fail sections', () => {
    const content = `## Must pass
- fetchLater() is called with a URL.
- activateAfter option is set.

## Must fail
- Uses sendBeacon() instead.
- Sends events without batching.
`;
    const result = parseExpectations(content);
    assert.deepStrictEqual(result.mustPass, [
      'fetchLater() is called with a URL.',
      'activateAfter option is set.',
    ]);
    assert.deepStrictEqual(result.mustFail, [
      'Uses sendBeacon() instead.',
      'Sends events without batching.',
    ]);
    assert.deepStrictEqual(result.appAgnostic, []);
  });

  test('structured format: parses all three sections', () => {
    const content = `## Must pass
- API is used.

## Must fail
- Legacy API used.

## App-agnostic rules
- Do not assert filenames.
`;
    const result = parseExpectations(content);
    assert.deepStrictEqual(result.mustPass, ['API is used.']);
    assert.deepStrictEqual(result.mustFail, ['Legacy API used.']);
    assert.deepStrictEqual(result.appAgnostic, ['Do not assert filenames.']);
  });

  test('empty content returns empty arrays', () => {
    const result = parseExpectations('');
    assert.deepStrictEqual(result.mustPass, []);
    assert.deepStrictEqual(result.mustFail, []);
    assert.deepStrictEqual(result.appAgnostic, []);
  });
});

describe('GUIDE_REF publication target validation', () => {
  test('allows references to published guides', () => {
    assert.deepStrictEqual(validateMacros('See {{ GUIDE_REF("forms") }}.', 'test.md', { target: 'devsite' }), []);
  });

  test('rejects references to unpublished guides', () => {
    const errors = validateMacros(`See {{ GUIDE_REF('slider-tooltip') }}.`, 'test.md', { target: 'devsite' });
    assert.strictEqual(errors.length, 1);
    assert.match(errors[0], /GUIDE_REF\("slider-tooltip"\).*unpublished/);
  });

  test('validateGuide only enforces it for published (non-draft) guides', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'guide-ref-'));
    const guidePath = path.join(dir, 'ref-test', 'guide.md');
    fs.mkdirSync(path.dirname(guidePath));
    const write = (draftLine: string) => fs.writeFileSync(guidePath, `---\nname: ref-test\ndescription: d\nweb-feature-ids: []\n${draftLine}---\n# Ref test\n\nSee {{ GUIDE_REF("slider-tooltip") }}.\n`);
    try {
      write('');
      assert.ok(validateGuide(guidePath).errors.some(e => e.includes('unpublished guide')));
      write('draft: wip\n');
      assert.ok(!validateGuide(guidePath).errors.some(e => e.includes('unpublished guide')));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('validateMacros web-feature-ids coverage', () => {
  const missing = (id: string, macro: string) =>
    `Feature "${id}" is missing from "web-feature-ids" in frontmatter (referenced in ${macro} macro in test.md).`;
  const validate = (body: string, webFeatureIds: string[]) => validateMacros(maskComments(body), 'test.md', { webFeatureIds });

  test('reports each referenced feature missing from web-feature-ids once, naming the first macro', () => {
    const body = [
      '{{ BASELINE_STATUS("light-dark") }}',
      '{{ BASELINE_STATUS("scrollbar-color", "css.properties.scrollbar-color") }}',
      '{{ FEATURE("customizable-select", "usage") }}',
      "{{FEATURE_FALLBACKS( 'popover' )}}",
      '{{ FEATURE_ISSUES("popover") }}',
      '{{ BASELINE_STATUS("popover") }}',
      '{{ INCLUDE("features/temporal.md") }}',
      '{{ INCLUDE("features/accent-color.md#fallbacks") }}',
      '{{ FEATURE("tmp-cross-origin-storage") }}',
    ].join('\n\n');
    assert.deepStrictEqual(validate(body, ['light-dark']), [
      missing('scrollbar-color', 'BASELINE_STATUS'),
      missing('customizable-select', 'FEATURE'),
      missing('popover', 'FEATURE_FALLBACKS'),
      missing('temporal', 'INCLUDE'),
      missing('accent-color', 'INCLUDE'),
      missing('tmp-cross-origin-storage', 'FEATURE'),
    ]);
    assert.deepStrictEqual(validate(body, ['light-dark', 'scrollbar-color', 'customizable-select', 'popover', 'temporal', 'accent-color', 'tmp-cross-origin-storage']), []);
  });

  test('ignores commented-out macros, non-feature macros, and macros that already fail validation', () => {
    const body = [
      '{# {{ BASELINE_STATUS("scrollbar-color") }} #}',
      'Inline {# {{ FEATURE("popover") }} #} note.',
      'See {{ GUIDE_REF("forms") }}.',
      '{{ INCLUDE("guides/visual-design/typography/guide.md#responsive-typography") }}',
      '{{ BASELINE_STATUS("not-a-real-feature-xyz") }}',
    ].join('\n\n');
    const errors = validate(body, []);
    assert.strictEqual(errors.length, 1);
    assert.match(errors[0], /not-a-real-feature-xyz/);
    assert.doesNotMatch(errors[0], /web-feature-ids/);
  });

  test('is skipped when no web-feature-ids are given', () => {
    assert.deepStrictEqual(validateMacros('{{ BASELINE_STATUS("popover") }}', 'test.md'), []);
  });

  test('validateGuide checks against the frontmatter, including guides without web-feature-ids', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'macro-ids-'));
    const guidePath = path.join(dir, 'macro-ids', 'guide.md');
    fs.mkdirSync(path.dirname(guidePath));
    const write = (idsLine: string) => fs.writeFileSync(guidePath, `---\nname: macro-ids\ndescription: d\n${idsLine}---\n# Macro ids\n\n{{ BASELINE_STATUS("popover") }}\n`);
    const unlisted = (errors: string[]) => errors.filter(e => e.includes('missing from "web-feature-ids"'));
    try {
      write('web-feature-ids: []\n');
      assert.strictEqual(unlisted(validateGuide(guidePath).errors).length, 1);
      write('');
      assert.strictEqual(unlisted(validateGuide(guidePath).errors).length, 1);
      write('web-feature-ids:\n  - popover\n');
      assert.deepStrictEqual(validateGuide(guidePath).errors, []);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('validatePendingGuideRefs', () => {
  const pending = (slug: string) => `Intro.\n\n{# PENDING_GUIDE_REF: For tooltips, see {{ GUIDE_REF("${slug}") }}. #}\n`;

  test('allows parking a link to an unpublished guide', () => {
    assert.deepStrictEqual(validatePendingGuideRefs(pending('slider-tooltip'), 'test.md'), []);
  });

  test('fails once the target guide is published', () => {
    const errors = validatePendingGuideRefs(pending('forms'), 'test.md');
    assert.strictEqual(errors.length, 1);
    assert.match(errors[0], /"forms" is now published.*remove the \{# PENDING_GUIDE_REF/);
  });

  test('fails on unknown slugs and on markers without a GUIDE_REF', () => {
    assert.match(validatePendingGuideRefs(pending('no-such-guide-xyz'), 'test.md')[0], /unknown guide "no-such-guide-xyz"/);
    assert.match(validatePendingGuideRefs('{# PENDING_GUIDE_REF: nothing here #}', 'test.md')[0], /contains no/);
  });

  test('ignores ordinary maintainer comments', () => {
    assert.deepStrictEqual(validatePendingGuideRefs('{# see {{ GUIDE_REF("forms") }} someday #}', 'test.md'), []);
  });
});

describe('validateCallouts', () => {
  test('allows known GitHub alert types and plain blockquotes', () => {
    const body = `> [!NOTE]\n> A note.\n\n> [!important]\n> Lowercase is fine.\n\n> Just a quote.\n\n> **Note on kid handling:** prose label, not a callout.\n`;
    assert.deepStrictEqual(validateCallouts(body, 'test.md'), []);
  });

  test('rejects unknown alert types', () => {
    const errors = validateCallouts(`> [!DANGER]\n> Boom.\n`, 'test.md');
    assert.strictEqual(errors.length, 1);
    assert.match(errors[0], /Unsupported alert type "\[!DANGER\]"/);
  });

  test('rejects bold-label callouts, including inside list items', () => {
    const body = `> **Important:** Top level.\n\n- item\n\n  > **Note**: Nested.\n`;
    const errors = validateCallouts(body, 'test.md');
    assert.strictEqual(errors.length, 2);
    assert.match(errors[0], /\[!IMPORTANT\]/);
    assert.match(errors[1], /\[!NOTE\]/);
  });

  test('ignores callout-like text inside code fences', () => {
    const body = '```md\n> **Note:** example\n> [!BOGUS]\n```\n';
    assert.deepStrictEqual(validateCallouts(body, 'test.md'), []);
  });
});

describe('validateHtmlTags', () => {
  // Tests that safe inline typographic elements are permitted
  test('allows comments, kbd, br, wbr tags', () => {
    const body = `This is a comment: <!-- comment -->
Some keyboard shortcut: <kbd>Ctrl</kbd> + <kbd>C</kbd>
Line break: <br> and <br />
Word break: <wbr>
`;
    const errors = validateHtmlTags(body, 'test.md');
    assert.deepStrictEqual(errors, []);
  });

  test('detects unescaped invalid tags', () => {
    const body = `Please use <select> or <button> here.
And an iframe: <iframe src="foo"></iframe>.
Also unescaped <label>.
`;
    const errors = validateHtmlTags(body, 'test.md');
    assert.strictEqual(errors.length, 5);
    assert.ok(errors[0].includes('Unescaped HTML tag <select> found on line 1'));
    assert.ok(errors[1].includes('Unescaped HTML tag <button> found on line 1'));
    assert.ok(errors[2].includes('Unescaped HTML tag <iframe> found on line 2'));
    assert.ok(errors[3].includes('Unescaped HTML tag <iframe> found on line 2'));
    assert.ok(errors[4].includes('Unescaped HTML tag <label> found on line 3'));
  });

  test('ignores code blocks', () => {
    const body = `\`\`\`html
<select>
  <option>foo</option>
</select>
\`\`\`
`;
    const errors = validateHtmlTags(body, 'test.md');
    assert.deepStrictEqual(errors, []);
  });

  test('ignores code spans', () => {
    const body = `Using \`<select>\` is recommended.
`;
    const errors = validateHtmlTags(body, 'test.md');
    assert.deepStrictEqual(errors, []);
  });

  test('reports true line numbers for duplicate unescaped tags across document', () => {
    const body = `Line 1: unescaped <dialog>.
Line 2: normal text.
Line 3: normal text.
Line 4: duplicate unescaped <dialog>.
`;
    const errors = validateHtmlTags(body, 'test.md');
    assert.strictEqual(errors.length, 2);
    assert.ok(errors[0].includes('Unescaped HTML tag <dialog> found on line 1'));
    assert.ok(errors[1].includes('Unescaped HTML tag <dialog> found on line 4'));
  });

  test('reports true line numbers when unescaped HTML tag is preceded by comment macros', () => {
    const body = `Line 1: normal text.

{#
Line 4: Multi-line comment
Line 5: still comment
#}

Line 8: unescaped <dialog>.
`;
    const errors = validateHtmlTags(maskComments(body), 'test.md');
    assert.strictEqual(errors.length, 1);
    assert.ok(errors[0].includes('Unescaped HTML tag <dialog> found on line 8'));
  });

  test('still flags an unescaped HTML tag that follows a comment on the same line', () => {
    const body = `Intro.

{# reviewer note #} <dialog> is here.

{# a
longer note #} <dialog> is here.
`;
    const errors = validateHtmlTags(maskComments(body), 'test.md');
    assert.strictEqual(errors.length, 2);
    assert.ok(errors[0].includes('<dialog> is here." found on line 3'));
    assert.ok(errors[1].includes('<dialog> is here." found on line 6'));
  });
});

describe('validateHeadings and validateGuideTitle', () => {
  test('disallows vague H1 headings like Overview, Introduction, Guide, Title', () => {
    const vagueHeadings = ['# Overview', '# Introduction', '# Guide', '# Title', '# overview', '# OVERVIEW', '#  Introduction '];
    for (const heading of vagueHeadings) {
      const body = `${heading}\n\nSome body text.`;
      const errors = validateHeadings(body, 'test.md');
      assert.strictEqual(errors.length, 1);
      assert.ok(errors[0].includes('Vague H1 heading'));
    }
  });

  test('allows depth > 1 headings like ## Overview or ### Introduction without errors', () => {
    const body = `# Valid Feature Heading

## Overview
Some overview content.

### Introduction
Some introduction details.

#### Guide
Some guide steps.
`;
    const errors = validateHeadings(body, 'test.md');
    assert.deepStrictEqual(errors, []);
  });

  test('disallows H1 headings ending with redundant "Guide"', () => {
    const guideHeadings = [
      '# Passkey Registration Guide',
      '# Web Components Orientation Guide',
      '# passkey guide',
      '# PASSKEY AUTHENTICATION GUIDE',
      '# Custom Elements Guide ',
      '# Passkey Reauthentication Guide  ',
    ];
    for (const heading of guideHeadings) {
      const body = `${heading}\n\nSome body text.`;
      const errors = validateHeadings(body, 'test.md');
      assert.strictEqual(errors.length, 1);
      assert.ok(errors[0].includes('Redundant trailing "Guide" in H1 heading'));
      assert.ok(errors[0].includes('Strip the trailing "Guide"'));
    }
  });

  test('disallows frontmatter titles ending with redundant "Guide"', () => {
    const guideTitles = [
      'Passkey Registration Guide',
      'Web Components Orientation Guide',
      'passkey guide',
      'PASSKEY AUTHENTICATION GUIDE',
      'Custom Elements Guide ',
      'Passkey Reauthentication Guide  ',
    ];
    for (const title of guideTitles) {
      const errors = validateHeadings('Some body text', 'test.md', { title });
      assert.strictEqual(errors.length, 1);
      assert.ok(errors[0].includes('Redundant trailing "Guide" in frontmatter title'));
      assert.ok(errors[0].includes('Strip the trailing "Guide"'));
    }
  });

  test('allows depth > 1 headings ending with "Guide" (e.g. ## Implementation Guide)', () => {
    const body = `# Passkey Authentication

## Implementation Guide
Some implementation steps.

### Migration Guide
Some migration details.

#### Setup Guide
Setup instructions.
`;
    const errors = validateHeadings(body, 'test.md');
    assert.deepStrictEqual(errors, []);
  });

  test('allows H1 headings containing "Guide" in non-suffix positions or words like Guidelines', () => {
    const validHeadings = [
      '# Guide for Dynamic Sibling Animations',
      '# Guidelines for Accessibility',
      '# Guide to Passkeys',
      '# Web Privacy Guidelines for Developers',
      '# Guidelines',
    ];
    for (const heading of validHeadings) {
      const body = `${heading}\n\nSome body text.`;
      const errors = validateHeadings(body, 'test.md');
      assert.deepStrictEqual(errors, []);
    }
  });

  test('allows frontmatter titles containing "Guide" in non-suffix positions or words like Guidelines', () => {
    const validTitles = [
      'Guide for Dynamic Sibling Animations',
      'Guidelines for Accessibility',
      'Guide to Passkeys',
      'Web Privacy Guidelines for Developers',
      'Guidelines',
    ];
    for (const title of validTitles) {
      const errors = validateHeadings('Some body text', 'test.md', { title });
      assert.deepStrictEqual(errors, []);
    }
  });

  test('allows descriptive H1 headings', () => {
    const validHeadings = [
      '# Declarative Dialog and Popover Control',
      '# HTML',
      '# Persistent Top Layer UI',
      '# Move DOM Element Without Losing State',
      '# Agentic JavaScript Tools',
      '# Overview of Invoker Commands',
      '# Introduction to WebMCP',
      '# Guide for Dynamic Sibling Animations',
    ];
    for (const heading of validHeadings) {
      const body = `${heading}\n\nSome body text.`;
      const errors = validateHeadings(body, 'test.md');
      assert.deepStrictEqual(errors, []);
    }
  });

  test('ignores vague headings inside code blocks', () => {
    const body = `\`\`\`markdown
# Overview
# Introduction
\`\`\`
`;
    const errors = validateHeadings(body, 'test.md');
    assert.deepStrictEqual(errors, []);
  });

  test('flags vague frontmatter title', () => {
    const errors = validateHeadings('Some body text', 'test.md', { title: 'Overview' });
    assert.strictEqual(errors.length, 1);
    assert.ok(errors[0].includes('Vague title "Overview" in frontmatter'));
  });

  test('validateGuideTitle flags missing title in non-stub guide when requireTitle is set', () => {
    const nonStubBody = `Some guide content without H1 heading.`;
    const errors = validateGuideTitle(nonStubBody, 'test.md', {}, { requireTitle: true });
    assert.strictEqual(errors.length, 1);
    assert.ok(errors[0].includes('Missing H1 heading or frontmatter "title" in non-stub guide'));
  });

  test('validateGuideTitle flags whitespace-only frontmatter title when requireTitle is set', () => {
    const nonStubBody = `Some guide content without H1 heading.`;
    const errors = validateGuideTitle(nonStubBody, 'test.md', { title: '   ' }, { requireTitle: true });
    assert.strictEqual(errors.length, 1);
    assert.ok(errors[0].includes('Missing H1 heading or frontmatter "title" in non-stub guide'));
  });

  test('validateGuideTitle succeeds with valid descriptive frontmatter title without an H1', () => {
    const nonStubBody = `Some guide content without H1 heading.`;
    const errors = validateGuideTitle(nonStubBody, 'test.md', { title: 'Descriptive Feature Title' }, { requireTitle: true });
    assert.deepStrictEqual(errors, []);
  });

  test('validateGuideTitle allows stub guide without title even when requireTitle is set', () => {
    const stubBody = `<!-- stub -->\n`;
    const errors = validateGuideTitle(stubBody, 'test.md', {}, { requireTitle: true });
    assert.deepStrictEqual(errors, []);
  });

  test('validateGuideTitle allows draft: stub guide with author notes in body and no H1 or title', () => {
    const notesBody = `## Notes for guide authors\n\n- Core guidance: use \`background-clip: border-area\`\n`;
    const errors = validateGuideTitle(notesBody, 'test.md', { draft: 'stub' }, { requireTitle: true });
    assert.deepStrictEqual(errors, []);
  });

  test('validateGuideTitle still validates H1 headings on draft: stub guides if present', () => {
    const vagueStubBody = `# Overview\n\n## Notes for guide authors\n`;
    const errors = validateGuideTitle(vagueStubBody, 'test.md', { draft: 'stub' }, { requireTitle: true });
    assert.strictEqual(errors.length, 1);
    assert.ok(errors[0].includes('Vague H1 heading "# Overview"'));
  });

  test('validateGuide integrates heading validation', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'guide-val-test-'));
    const guideDir = path.join(tmpDir, 'test-guide');
    fs.mkdirSync(guideDir, { recursive: true });
    const guideFile = path.join(guideDir, 'guide.md');

    fs.writeFileSync(guideFile, `---
name: test-guide
description: Test description
web-feature-ids: []
---

# Overview

Guide content.
`);

    try {
      const result = validateGuide(guideFile);
      assert.ok(result.errors.some(e => e.includes('Vague H1 heading "# Overview"')));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('validateGuide enforces title presence on non-stub guides', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'guide-val-title-'));
    const guideDir = path.join(tmpDir, 'test-guide');
    fs.mkdirSync(guideDir, { recursive: true });
    const guideFile = path.join(guideDir, 'guide.md');

    fs.writeFileSync(guideFile, `---
name: test-guide
description: Test description
web-feature-ids: []
---

## Section Title

Guide content without H1 heading or frontmatter title.
`);

    try {
      const result = validateGuide(guideFile);
      assert.ok(result.errors.some(e => e.includes('Missing H1 heading or frontmatter "title" in non-stub guide')));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('validateGuide allows stub guides without title or H1 heading', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'guide-val-stub-'));
    const guideDir = path.join(tmpDir, 'test-guide');
    fs.mkdirSync(guideDir, { recursive: true });
    const guideFile = path.join(guideDir, 'guide.md');

    fs.writeFileSync(guideFile, `---
name: test-guide
description: Test description
web-feature-ids: []
---

<!-- stub guide -->
`);

    try {
      const result = validateGuide(guideFile);
      assert.strictEqual(result.errors.length, 0);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('validateGuide allows draft: stub guides with author notes and no H1 heading', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'guide-val-draft-stub-'));
    const guideDir = path.join(tmpDir, 'test-guide');
    fs.mkdirSync(guideDir, { recursive: true });
    const guideFile = path.join(guideDir, 'guide.md');

    fs.writeFileSync(guideFile, `---
name: test-guide
description: Test description
draft: stub
web-feature-ids: []
---

## Implementation notes for guide authors

- Core guidance: \`background-clip: border-area\`
`);

    try {
      const result = validateGuide(guideFile);
      assert.strictEqual(result.errors.length, 0);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('inventoryGuide and classifyGuide target discovery', () => {
  test('correctly identifies target inventory and classifies target guide status', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'guide-test-'));
    const guideDir = path.join(tmpDir, 'test-guide');
    const targetsDir = path.join(guideDir, 'targets', 'daily-grind');
    const patchesDir = path.join(targetsDir, 'patches');
    fs.mkdirSync(patchesDir, { recursive: true });
    
    fs.writeFileSync(path.join(guideDir, 'guide.md'), '# Test Guide\nContent');
    fs.writeFileSync(path.join(guideDir, 'expectations.md'), '- rule');
    fs.writeFileSync(path.join(patchesDir, 'jetski-solution.patch'), '+++ b/src/app.ts\n+const x = 1;');
    fs.writeFileSync(path.join(patchesDir, 'claude-solution.patch'), '+++ b/src/app.ts\n+const x = 1;');
    fs.writeFileSync(path.join(patchesDir, 'codex-solution.patch'), '+++ b/src/app.ts\n+const x = 1;');
    fs.writeFileSync(path.join(patchesDir, 'zero-passrate.patch'), '+++ b/src/app.ts\n+const x = 2;');
    fs.writeFileSync(path.join(targetsDir, 'grader.ts'), 'console.log("test");');
    fs.writeFileSync(path.join(targetsDir, 'task.md'), '- Implement feature');

    try {
      const inv = inventoryGuide(guideDir);
      assert.strictEqual(inv.targets?.length, 1);
      assert.strictEqual(inv.targets?.[0].name, 'daily-grind');
      assert.strictEqual(inv.targets?.[0].hasSolution, true);
      assert.strictEqual(inv.targets?.[0].hasZeroPassrate, true);
      assert.strictEqual(inv.targets?.[0].hasGrader, true);
      assert.strictEqual(inv.targets?.[0].hasTask, true);
      
      const status = classifyGuide(inv);
      assert.strictEqual(status, 'complete');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('classifyGuide returns needs-calibration and needs-test for partial target capsules', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mwg-test-target-partial-'));
    const guideDir = path.join(tmpDir, 'guides', 'test-category', 'test-guide-partial');
    const targetsDir = path.join(guideDir, 'targets', 'daily-grind');
    const patchesDir = path.join(targetsDir, 'patches');
    fs.mkdirSync(patchesDir, { recursive: true });

    fs.writeFileSync(path.join(guideDir, 'guide.md'), '# Test Guide\nContent');
    fs.writeFileSync(path.join(guideDir, 'expectations.md'), '- rule');

    try {
      // Case 1: only partial solutions exist across targets -> hasSolution is false (still Stage 3 needs-calibration)
      fs.writeFileSync(path.join(patchesDir, 'jetski-solution.patch'), '+++ b/src/app.ts\n+const x = 1;');
      let inv = inventoryGuide(guideDir);
      assert.strictEqual(classifyGuide(inv), 'needs-calibration');

      // Case 2: all solution patches and zero-passrate exist, but missing grader
      fs.writeFileSync(path.join(patchesDir, 'claude-solution.patch'), '+++ b/src/app.ts\n+const x = 1;');
      fs.writeFileSync(path.join(patchesDir, 'codex-solution.patch'), '+++ b/src/app.ts\n+const x = 1;');
      fs.writeFileSync(path.join(patchesDir, 'zero-passrate.patch'), '+++ b/src/app.ts\n+const x = 2;');
      inv = inventoryGuide(guideDir);
      assert.strictEqual(classifyGuide(inv), 'needs-calibration');

      // Case 3: solutions, zero-passrate, and grader exist, but missing task
      fs.writeFileSync(path.join(targetsDir, 'grader.ts'), 'console.log("test");');
      inv = inventoryGuide(guideDir);
      assert.strictEqual(classifyGuide(inv), 'needs-test');

      // Case 4: all present -> complete
      fs.writeFileSync(path.join(targetsDir, 'task.md'), '- task');
      inv = inventoryGuide(guideDir);
      assert.strictEqual(classifyGuide(inv), 'complete');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('prioritizes single-page root files (Option A) over target tasks (Option B) if both are present', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'guide-both-test-'));
    const guideDir = path.join(tmpDir, 'test-guide');
    const targetsDir = path.join(guideDir, 'targets', 'daily-grind');
    const patchesDir = path.join(targetsDir, 'patches');
    const tasksDir = path.join(guideDir, 'tasks');
    fs.mkdirSync(patchesDir, { recursive: true });
    fs.mkdirSync(tasksDir, { recursive: true });
    
    fs.writeFileSync(path.join(guideDir, 'guide.md'), '# Test Guide\nContent');
    fs.writeFileSync(path.join(guideDir, 'expectations.md'), '- rule');
    
    // Write Option B files
    fs.writeFileSync(path.join(patchesDir, 'jetski-solution.patch'), 'patch');
    fs.writeFileSync(path.join(patchesDir, 'claude-solution.patch'), 'patch');
    fs.writeFileSync(path.join(patchesDir, 'codex-solution.patch'), 'patch');
    fs.writeFileSync(path.join(patchesDir, 'zero-passrate.patch'), 'patch');
    fs.writeFileSync(path.join(targetsDir, 'grader.ts'), 'grader');
    fs.writeFileSync(path.join(targetsDir, 'task.md'), '- task');
    
    // Write Option A files
    fs.writeFileSync(path.join(guideDir, 'demo.html'), '<html></html>');
    fs.writeFileSync(path.join(guideDir, 'negative-demo.html'), '<html></html>');
    fs.writeFileSync(path.join(guideDir, 'grader.ts'), 'grader');
    fs.writeFileSync(path.join(tasksDir, 'task.md'), '- root task');

    try {
      const inv = inventoryGuide(guideDir);
      // Since tasks/ exists, Option A is prioritized, meaning inv.targets should be undefined
      assert.strictEqual(inv.targets, undefined);
      assert.strictEqual(inv.hasDemo, true);
      assert.strictEqual(inv.hasNegativeDemo, true);
      assert.strictEqual(inv.hasGrader, true);
      assert.strictEqual(inv.hasTask, true);
      
      const status = classifyGuide(inv);
      assert.strictEqual(status, 'complete');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('scanAllGuides', () => {
  test('scans the provided directory instead of the default guides directory', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scan-all-guides-test-'));
    const guideDir = path.join(tmpDir, 'performance', 'my-guide');
    fs.mkdirSync(guideDir, { recursive: true });
    fs.writeFileSync(
      path.join(guideDir, 'guide.md'),
      `---\nname: my-guide\ndescription: A test guide\nweb-feature-ids: []\n---\n\n# My Guide\n`,
    );

    try {
      const guides = scanAllGuides(tmpDir);
      assert.strictEqual(guides.length, 1);
      assert.strictEqual(guides[0].dir, guideDir);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('returns an empty list when the provided directory does not exist', () => {
    const missingDir = path.join(os.tmpdir(), 'scan-all-guides-missing-' + Date.now());
    assert.deepStrictEqual(scanAllGuides(missingDir), []);
  });
});

describe('guide draft flag (publish control)', () => {
  // Inventory a guide.md with the given body in a throwaway dir.
  const inventory = (md: string) => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'guide-draft-'));
    const guideDir = path.join(tmpDir, 'g');
    fs.mkdirSync(guideDir, { recursive: true });
    fs.writeFileSync(path.join(guideDir, 'guide.md'), md);
    try {
      return inventoryGuide(guideDir);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  };

  test('published when it has content and no draft flag', () => {
    const inv = inventory('---\nname: g\n---\n# G\nBody');
    assert.strictEqual(inv.draft, undefined);
    assert.strictEqual(inv.isPublished, true);
    assert.strictEqual(inv.isStub, false); // has content -> not a stub
  });

  test('wip and blocked (with a reason) withhold it', () => {
    assert.strictEqual(inventory('---\ndraft: wip\n---\n# G\nBody').isPublished, false);
    const blocked = inventory('---\ndraft: blocked\ndraft-reason: waiting on spec (#1)\n---\n# G\nBody');
    assert.deepStrictEqual([blocked.draft, blocked.draftReason, blocked.isPublished], ['blocked', 'waiting on spec (#1)', false]);
  });

  test('anything outside the union fails instead of publishing', () => {
    for (const val of ['true', 'false', 'future', 'STUB', '"no"']) {
      assert.throws(() => inventory(`---\ndraft: ${val}\n---\n# G\nBody`), /draft must be one of/, `draft: ${val}`);
    }
    assert.throws(() => inventory('---\ndraft: blocked\n---\n# G\nBody'), /needs a draft-reason/);
  });

  test('a stub (frontmatter, no body) is never published', () => {
    const inv = inventory('---\nname: g\n---\n');
    assert.strictEqual(inv.isPublished, false);
    assert.strictEqual(inv.isStub, true);
    assert.strictEqual(classifyGuide(inv), 'stub');
  });

  test('a guide whose only body content is a comment is considered a stub and not published', () => {
    const invSingleLine = inventory('---\nname: g\n---\n{# TODO: write guidance #}\n');
    assert.strictEqual(invSingleLine.isPublished, false);
    assert.strictEqual(invSingleLine.isStub, true);
    assert.strictEqual(invSingleLine.hasGuide, false);
    assert.strictEqual(classifyGuide(invSingleLine), 'stub');

    const invMultiLine = inventory('---\nname: g\n---\n{#\nTODO: write guidance\nmore details\n#}\n');
    assert.strictEqual(invMultiLine.isPublished, false);
    assert.strictEqual(invMultiLine.isStub, true);
    assert.strictEqual(invMultiLine.hasGuide, false);
    assert.strictEqual(classifyGuide(invMultiLine), 'stub');
  });

  test('a guide with draft: stub is considered a stub even when its body contains author notes', () => {
    const inv = inventory('---\nname: g\ndraft: stub\n---\n# G\n\n## Notes for guide authors\n\n- Use modern CSS\n');
    assert.strictEqual(inv.draft, 'stub');
    assert.strictEqual(inv.isPublished, false);
    assert.strictEqual(inv.isStub, true);
    assert.strictEqual(inv.hasGuide, false);
    assert.strictEqual(classifyGuide(inv), 'stub');
  });
});

describe('stripAllComments', () => {
  test('strips HTML comments', () => {
    assert.strictEqual(stripAllComments('<!-- TODO: write this -->'), '');
    assert.strictEqual(stripAllComments('Before <!-- comment --> after'), 'Before  after');
  });

  test('strips {# ... #} macro comments', () => {
    assert.strictEqual(stripAllComments('{# TODO: write guidance #}'), '');
    assert.strictEqual(stripAllComments('Before {# comment #} after'), 'Before after');
  });

  test('strips a mix of HTML and macro comments', () => {
    assert.strictEqual(stripAllComments('<!-- HTML comment -->\n\n{# Macro comment #}').trim(), '');
  });

  test('preserves actual body content', () => {
    assert.strictEqual(stripAllComments('# Title\n\nActual guidance content'), '# Title\n\nActual guidance content');
    assert.strictEqual(stripAllComments('{# Comment #}\nActual content'), 'Actual content');
    assert.strictEqual(stripAllComments('<!-- Comment -->\nActual content'), '\nActual content');
  });
});




describe('getSupportedBaseApps', () => {
  test('returns the exact list of supported base applications', () => {
    const apps = getSupportedBaseApps();
    assert.deepStrictEqual(apps, ['daily-grind', 'devtools-times']);
  });
});

describe('extractFeatureIds', () => {
  test('extracts tmp- feature IDs while removing outer formatting', () => {
    const body = `
### web-feature-id

tmp-streaming-api

**Web Feature ID**: \`tmp-streaming-api\`
Feature ID: *tmp-fetch-body*
https://webstatus.dev/features/tmp-custom-feature
`;
    const fids = extractFeatureIds(body);
    assert.ok(fids.includes('tmp-streaming-api'));
    assert.ok(fids.includes('tmp-fetch-body'));
    assert.ok(fids.includes('tmp-custom-feature'));
  });
});

describe('validateBaselineClaims', () => {
  test('flags hardcoded baseline availability claims', () => {
    const cases = [
      'The `<details>` element is Baseline Widely available, so a fallback strategy is not required.',
      'The `hidden="until-found"` attribute is not yet Baseline Widely available, but it can be safely used.',
      'The `:user-invalid` pseudo-class is widely supported (Baseline 2023), but older browsers need a fallback.',
      'Speculative loading is a new feature (Baseline limited availability).',
      'The mechanics are all Baseline Widely Available, so the gesture works broadly.',
      'The features are Baseline newly available across modern browsers.',
      'The capabilities have been Baseline since April 2024.',
      'Most features used in this guide are Baseline Widely available.',
      'Feature overscroll-behavior was Baseline Widely Available but no longer is.',
    ];

    for (const text of cases) {
      const errors = validateBaselineClaims(text, 'guides/test/guide.md');
      assert.strictEqual(errors.length, 1, `Expected "${text}" to produce 1 error`);
      assert.ok(errors[0].includes('Hardcoded Baseline availability claim found'));
      assert.ok(errors[0].includes('Use {{ BASELINE_STATUS("feature-id") }} macro instead.'));
    }
  });

  test('allows macros without error', () => {
    const body = `
## Fallback strategies

{{ BASELINE_STATUS("speculation-rules") }}

{{ FEATURE_FALLBACKS("user-pseudos") }}

{{ BASELINE_STATUS("scroll-snap") }}
`;
    const errors = validateBaselineClaims(body, 'guides/test/guide.md');
    assert.deepStrictEqual(errors, []);
  });

  test('allows legitimate non-status baseline prose and CSS properties', () => {
    const validProse = [
      'A fallback strategy is required if `fetchLater()` does not meet your Baseline target.',
      'If your Baseline target does not include `scrollbar-width`, the row still scrolls.',
      'If a parallax fallback is required for older baseline targets, attach a `scroll` listener.',
      'Reach for native masonry only when it ships in your Baseline target.',
      'Use `@starting-style` to define the baseline styles the browser should compute.',
      'Phase 1 and 2 establish baseline hygiene and data gathering.',
      'Trim the text box to the cap-height and the alphabetic baseline.',
      'Reset a task to its baseline configuration.',
      'Clone the baseline session for new tasks.',
      'Until there is Baseline support for container style queries, use selectors.',
    ];

    for (const text of validProse) {
      const errors = validateBaselineClaims(text, 'guides/test/guide.md');
      assert.deepStrictEqual(errors, [], `Expected legitimate prose "${text}" to have no errors`);
    }
  });

  test('ignores code blocks with baseline mentions or CSS baseline properties', () => {
    const body = `
\`\`\`css
.item {
  vertical-align: baseline;
  alignment-baseline: baseline;
}
\`\`\`

\`\`\`markdown
The <details> element is Baseline Widely available.
\`\`\`
`;
    const errors = validateBaselineClaims(body, 'guides/test/guide.md');
    assert.deepStrictEqual(errors, []);
  });

  test('skips baseline claim validation for draft: stub guides', () => {
    const body = '## Notes for guide authors\n\n- Mention that `<details>` is Baseline Widely available.\n';
    const errors = validateBaselineClaims(body, 'guides/test/guide.md', { draft: 'stub' });
    assert.deepStrictEqual(errors, []);
  });

  test('validateGuide integrates baseline claims validation', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'guide-baseline-test-'));
    const guideDir = path.join(tmpDir, 'test-guide');
    fs.mkdirSync(guideDir, { recursive: true });
    const guideFile = path.join(guideDir, 'guide.md');

    fs.writeFileSync(guideFile, `---
name: test-guide
description: Test description
web-feature-ids: []
---

# Test Guide

The \`<details>\` element is Baseline Widely available.
`);

    try {
      const result = validateGuide(guideFile);
      assert.ok(result.errors.some(e => e.includes('Hardcoded Baseline availability claim found')));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('validateGuide ignores macros, baseline claims, and html tags inside {# ... #} comments', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'guide-comment-macro-test-'));
    const guideDir = path.join(tmpDir, 'test-guide');
    fs.mkdirSync(guideDir, { recursive: true });
    const guideFile = path.join(guideDir, 'guide.md');

    fs.writeFileSync(guideFile, `---
name: test-guide
description: Test description
web-feature-ids: []
---

# Test Overview

Valid guide content.

{# # Overview #}
{# {{ BASELINE_STATUS("non-existent-feature-xyz") }} #}
{# <dialog>invalid html</dialog> #}
{# The <details> element is Baseline Widely available. #}
`);

    try {
      const result = validateGuide(guideFile);
      assert.deepStrictEqual(result.errors, []);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('validateGuide reports accurate line numbers when errors are preceded by comments', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'guide-line-reporting-test-'));
    const guideDir = path.join(tmpDir, 'test-guide');
    fs.mkdirSync(guideDir, { recursive: true });
    const guideFile = path.join(guideDir, 'guide.md');

    // Body lines (after frontmatter):
    // 1: empty line
    // 2: # Test Details
    // 3: empty line
    // 4: {#
    // 5: Multi-line comment
    // 6: #}
    // 7: empty line
    // 8: Unescaped <dialog> on line 8 of body.
    // 9: empty line
    // 10: Baseline widely available on line 10 of body.
    fs.writeFileSync(guideFile, `---
name: test-guide
description: Test description
web-feature-ids: []
---

# Test Details

{#
Multi-line comment
#}

Unescaped <dialog> on line 8.

The feature is Baseline widely available on line 10.
`);

    try {
      const result = validateGuide(guideFile);
      const htmlError = result.errors.find(e => e.includes('Unescaped HTML tag <dialog>'));
      assert.ok(htmlError, 'Expected HTML error');
      assert.ok(
        htmlError.includes('on line 8'),
        `Expected error to be reported on line 8, but got: ${htmlError}`
      );

      const baselineError = result.errors.find(e => e.includes('Hardcoded Baseline availability claim'));
      assert.ok(baselineError, 'Expected baseline claim error');
      assert.ok(
        baselineError.includes('on line 10'),
        `Expected error to be reported on line 10, but got: ${baselineError}`
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('checkOriginTrialGraduations', () => {
  test('asserts no graduated features linger in features/origin-trials.json', () => {
    const graduated = checkOriginTrialGraduations();
    assert.deepStrictEqual(
      graduated,
      [],
      `Graduated Origin Trial features still registered in features/origin-trials.json: ${JSON.stringify(graduated)}`
    );
  });

  test('detects graduated feature when present in custom registry', () => {
    // "fetch-priority" is widely supported and has browser support in web-features
    const mockRegistry = {
      'fetch-priority': {
        name: 'Fetch Priority',
        chromestatus_url: 'https://chromestatus.com/feature/5273474901803008',
      },
    };
    const graduated = checkOriginTrialGraduations(mockRegistry);
    assert.strictEqual(graduated.length, 1);
    assert.strictEqual(graduated[0].featureId, 'fetch-priority');
    assert.ok(graduated[0].supportedBrowsers.length > 0);
  });
});

describe('classifyGuide lifecycle', () => {
  test('evaluates lifecycle status from guidance, expectations, and evals', () => {
    assert.strictEqual(classifyGuide({ hasGuide: false, hasGrader: true, hasTask: true, hasExpectations: true }), 'incomplete');
    assert.strictEqual(classifyGuide({ hasGuide: true, hasGrader: false, hasTask: false, draft: 'wip', hasExpectations: true }), 'incomplete');
    assert.strictEqual(classifyGuide({ hasGuide: true, hasGrader: true, hasTask: true, hasExpectations: false }), 'needs-expectations');
    assert.strictEqual(classifyGuide({ hasGuide: true, hasGrader: false, hasTask: true, hasExpectations: true }), 'needs-calibration');
    assert.strictEqual(classifyGuide({ hasGuide: true, hasGrader: true, hasTask: false, hasExpectations: true }), 'needs-test');
    assert.strictEqual(classifyGuide({ hasGuide: true, hasGrader: false, hasTask: false, hasExpectations: true }), 'needs-calibration');
    assert.strictEqual(classifyGuide({ hasGuide: true, hasGrader: true, hasTask: true, hasExpectations: true }), 'complete');
  });

  test('classifyGuide evaluates GuideInventory identically for standard and discipline guides', async t => {
    for (const isDisciplineGuide of [false, true]) {
      await t.test(`isDisciplineGuide=${isDisciplineGuide}`, () => {
        const baseInv: GuideInventory = {
          dir: '/tmp/guides/accessibility/accessibility',
          name: 'accessibility',
          category: 'accessibility',
          hasGuide: true,
          isStub: false,
          hasDemo: false,
          hasExpectations: true,
          expectationsEmpty: false,
          hasNegativeDemo: false,
          hasGrader: false,
          hasTask: false,
          featureIds: [],
          isDisciplineGuide,
          draft: undefined,
          isPublished: true,
        };

        assert.strictEqual(classifyGuide(baseInv), 'needs-calibration');
        assert.strictEqual(classifyGuide({ ...baseInv, hasGrader: true, hasTask: true }), 'complete');
        assert.strictEqual(classifyGuide({ ...baseInv, hasExpectations: false }), 'needs-expectations');
        assert.strictEqual(classifyGuide({ ...baseInv, draft: 'wip' }), 'incomplete');
      });
    }
  });

  test('classifyGuide evaluates in-memory snapshots consistently', () => {
    const meta1 = parseGuideMetadata(`---
name: old
draft: true
---
# Old
Body`, undefined, true);
    const evals1 = detectEvals(['guide.md', 'expectations.md', 'grader.ts', 'tasks/task.md']);
    assert.strictEqual(classifyGuide({ ...meta1, ...evals1, hasExpectations: true }), 'incomplete');

    const meta2 = parseGuideMetadata(`---
name: ready
---
# Ready
Body`, undefined, true);
    const evals2 = detectEvals(['guide.md', 'expectations.md']);
    assert.strictEqual(classifyGuide({ ...meta2, ...evals2, hasExpectations: true }), 'needs-calibration');

    const meta3 = parseGuideMetadata(`---
name: complete
---
# Complete
Body`, undefined, true);
    const evals3 = detectEvals(['guide.md', 'expectations.md', 'targets/daily-grind/grader.ts', 'targets/daily-grind/task.md']);
    assert.strictEqual(classifyGuide({ ...meta3, ...evals3, hasExpectations: true }), 'complete');
  });

  test('getPendingGuideStage compares before/after guide state across Stage 2 and Stage 3', () => {
    const baseInv: GuideInventory = {
      dir: '/tmp/guides/forms/slider',
      name: 'slider',
      category: 'forms',
      hasGuide: true,
      isStub: false,
      hasDemo: true,
      hasExpectations: true,
      expectationsEmpty: false,
      hasNegativeDemo: false,
      hasGrader: false,
      hasTask: false,
      featureIds: [],
      isDisciplineGuide: false,
      draft: undefined,
      isPublished: true,
    };

    // Eval changes on NeedsEvals guides count even when also touching guide.md
    assert.strictEqual(
      getPendingGuideStage(baseInv, ['guide.md', 'targets/daily-grind/grader.ts']),
      ProjectStatus.NeedsEvals
    );
    // Pure content change touching only guide.md on a NeedsEvals guide is not an eval change
    assert.strictEqual(
      getPendingGuideStage(baseInv, ['guide.md']),
      null
    );

    const stubInv: GuideInventory = {
      ...baseInv,
      hasGuide: false,
      isStub: true,
      hasDemo: false,
      hasExpectations: false,
    };
    // Frontmatter-only edit on a stub stays a stub (null)
    assert.strictEqual(
      getPendingGuideStage(stubInv, ['guide.md'], parseGuideMetadata('---\nname: slider\nweb-feature-ids:\n  - tmp-slider\n---\n', undefined, true)),
      null
    );
    // Writing guide.md body on a stub advances NeedsGuidance even before expectations.md is added
    assert.strictEqual(
      getPendingGuideStage(stubInv, ['guide.md'], parseGuideMetadata('---\nname: slider\n---\n# Slider\nProse here.', undefined, true)),
      ProjectStatus.NeedsGuidance
    );

    const blockedInv: GuideInventory = { ...baseInv, draft: 'blocked' };
    // Frontmatter retag on a blocked guide that keeps `draft: blocked` is ignored
    assert.strictEqual(
      getPendingGuideStage(blockedInv, ['guide.md'], parseGuideMetadata(`---\nname: slider\ndraft: blocked\ndraft-reason: still blocked\n---\n# Slider\nProse`, undefined, true)),
      null
    );
    // Removing `draft: blocked` in guide.md unblocks the guide and counts as NeedsGuidance
    assert.strictEqual(
      getPendingGuideStage(blockedInv, ['guide.md'], parseGuideMetadata(`---\nname: slider\n---\n# Slider\nProse`, undefined, true)),
      ProjectStatus.NeedsGuidance
    );

    const wipInv: GuideInventory = { ...baseInv, draft: 'wip' };
    assert.strictEqual(
      getPendingGuideStage(wipInv, ['guide.md']),
      ProjectStatus.NeedsGuidance
    );
  });
});

describe('validateCategory', () => {
  test('allows known category paths', () => {
    const cssGuide = path.join(guidesDir, 'css', 'sub', 'guide.md');
    assert.deepStrictEqual(validateCategory(cssGuide, 'guides/css/sub/guide.md'), []);
  });

  test('flags unknown category paths', () => {
    const unknownGuide = path.join(guidesDir, 'unknown-cat', 'sub', 'guide.md');
    const errors = validateCategory(unknownGuide, 'guides/unknown-cat/sub/guide.md');
    assert.strictEqual(errors.length, 1);
    assert.match(errors[0], /Unknown category "unknown-cat"/);
    assert.doesNotMatch(errors[0], /\[object Object\]/);
    assert.match(errors[0], /Registered categories: .*\bcss\b/);
  });
});

describe('validateHeadingHtmlTags', () => {
  test('allows headings with code spans and no unescaped html tags', () => {
    assert.deepStrictEqual(validateHeadingHtmlTags('## Using `<dialog>` element\n', 'guide.md'), []);
  });

  test('flags unescaped html tags in headings', () => {
    const errors = validateHeadingHtmlTags('## Using <dialog> element\n', 'guide.md');
    assert.strictEqual(errors.length, 1);
    assert.match(errors[0], /Unescaped HTML tag <dialog>/);
  });
});

describe('validateSecureSrc', () => {
  test('allows https URLs in src', () => {
    assert.deepStrictEqual(validateSecureSrc('<img src="https://example.com/pic.png">', 'guide.md'), []);
  });

  test('flags insecure http URLs in src', () => {
    const errors = validateSecureSrc('<img src="http://example.com/pic.png">', 'guide.md');
    assert.strictEqual(errors.length, 1);
    assert.match(errors[0], /Insecure HTTP url/);
  });
});

describe('validateCodeFences', () => {
  test('allows matching code fence indentation', () => {
    assert.deepStrictEqual(validateCodeFences('```js\nconst x = 1;\n```\n', 'guide.md'), []);
    assert.deepStrictEqual(validateCodeFences('    ```js\n    const x = 1;\n    ```\n', 'guide.md'), []);
  });

  test('flags mismatched closing code fence indentation', () => {
    const errors = validateCodeFences('```js\nconst x = 1;\n  ```\n', 'guide.md');
    assert.strictEqual(errors.length, 1);
    assert.match(errors[0], /Closing code fence indentation/);
  });

  test('flags unclosed code fences', () => {
    const errors = validateCodeFences('```js\nconst x = 1;\n', 'guide.md');
    assert.strictEqual(errors.length, 1);
    assert.match(errors[0], /Unclosed code fence/);
  });
});

describe('validateAnchorLinks', () => {
  test('allows valid anchor links to headings on the page', () => {
    const md = '## My Section\n\nSee [section](#my-section).\n';
    assert.deepStrictEqual(validateAnchorLinks(md, 'guide.md'), []);
  });

  test('allows anchor links matching explicit heading IDs', () => {
    const md = '## My Section {: #custom-id }\n\nSee [section](#custom-id).\n';
    assert.deepStrictEqual(validateAnchorLinks(md, 'guide.md'), []);
  });

  test('flags unresolvable anchor links', () => {
    const md = '## My Section\n\nSee [missing](#non-existent-section).\n';
    const errors = validateAnchorLinks(md, 'guide.md');
    assert.strictEqual(errors.length, 1);
    assert.match(errors[0], /Unresolved anchor "#non-existent-section"/);
  });
});

describe('getE2ETaskMap', () => {
  test('parses E2E task frontmatter and resolves task grader path', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mwg-e2e-tasks-'));
    try {
      const taskDir = path.join(tmpRoot, 'reading-list-modal-refactor');
      fs.mkdirSync(taskDir, { recursive: true });
      fs.writeFileSync(
        path.join(taskDir, 'task.md'),
        `---
id: reading-list-modal-refactor
base_app: devtools-times
expected_guides:
  - dialog
  - light-dismiss-a-dialog
baseline_target: widely
origin: "modal refactor"
---
Refactor the Reading List flyout into a proper modal dialog.
`,
      );
      fs.writeFileSync(path.join(taskDir, 'grader.ts'), '// grader');

      const map = getE2ETaskMap(tmpRoot);
      assert.strictEqual(map.size, 1);
      const info = map.get('reading-list-modal-refactor/devtools-times');
      assert.ok(info);
      assert.strictEqual(info.baseApp, 'devtools-times');
      assert.strictEqual(info.prompt, 'Refactor the Reading List flyout into a proper modal dialog.');
      assert.deepStrictEqual(info.expectedGuides, ['dialog', 'light-dismiss-a-dialog']);
      assert.strictEqual(info.baselineTarget, 'widely');
      assert.strictEqual(info.origin, 'modal refactor');
      assert.strictEqual(resolveTaskGraderPath(info, 'devtools-times'), path.join(taskDir, 'grader.ts'));
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  test('throws when base_app frontmatter field is missing', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mwg-e2e-invalid-'));
    try {
      const taskDir = path.join(tmpRoot, 'broken-task');
      fs.mkdirSync(taskDir, { recursive: true });
      fs.writeFileSync(path.join(taskDir, 'task.md'), '---\nid: broken-task\n---\nPrompt body\n');
      assert.throws(() => getE2ETaskMap(tmpRoot), /missing required frontmatter field "base_app"/);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  test('throws when frontmatter id does not match directory name', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mwg-e2e-mismatch-'));
    try {
      const taskDir = path.join(tmpRoot, 'dir-name');
      fs.mkdirSync(taskDir, { recursive: true });
      fs.writeFileSync(path.join(taskDir, 'task.md'), '---\nid: other-id\nbase_app: devtools-times\n---\nPrompt body\n');
      assert.throws(() => getE2ETaskMap(tmpRoot), /does not match directory/);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});



