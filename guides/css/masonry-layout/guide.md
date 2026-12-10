---
name: masonry-layout
description: Pack items of varying heights into tightly stacked columns so shorter items rise to fill the vertical gaps left by taller neighbors, avoiding the ragged bottom edge of a standard grid.
web-feature-ids:
  - grid-lanes
---

# Masonry Layout

Use `display: grid-lanes` to build masonry (Pinterest-style) layouts. Items keep their intrinsic height and each one is placed into the lane (column) with the most room, so there are no row-aligned gaps under shorter items like in a standard grid. Don't measure heights or place items with JavaScript.

## 1 Create the lanes

Define the lanes on the grid axis exactly like a grid. The browser stacks items along the other axis.

```css
.gallery {
  display: grid-lanes;
  /* Lane count adapts to the width; 220px is an example minimum. */
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: 1rem; /* One gap value spaces both axes; don't add item margins. */

  /* Items can span lanes on the grid axis and the rest pack around them. */
  & .featured {
    grid-column: span 2;
  }
}
```

- Do not set row heights (`grid-auto-rows`, `grid-row: span N`) on items. Let content or media (`aspect-ratio`) determine the block size, otherwise nothing is left to pack.
- For horizontal lanes, use `grid-template-rows` instead of `grid-template-columns`; items then size along the inline axis.
- Items are placed in DOM order into the shortest lane, so tab order and reading order follow DOM order across lanes (left to right), not down each column.

## 2 Fallback strategies

{{ BASELINE_STATUS("grid-lanes") }}

If your Baseline target does not support `display: grid-lanes`, keep the `display: grid-lanes` styles as the default and wrap only the fallback inside `@supports not (display: grid-lanes)` — no reset rules needed. Pick the fallback by how the items behave, not by what they contain. Use whatever items the user supplies, or plain `<div>` placeholders if there are none. In both cases the fallback is faithful to the use case (tightly packed, no ragged row gaps), but its ordering differs from native lanes.

### Any items (default choice)

Use multi-column layout for images, cards, articles, and any other items. Items flow top to bottom per column, so DOM order and tab order match reading order within each column.

Inside `@supports not (display: grid-lanes)`, set `columns` with `column-gap` on the container, `break-inside: avoid` on items so they never split across columns, and `margin-block-end` for vertical spacing (multi-column has no row gap).

### Non-interactive tiles with known spans (only when items have fixed spans)

Use a grid with `grid-auto-flow: dense`. Dense packing moves later items into earlier holes, so visual order diverges from DOM order. DO NOT use it when items are links, buttons, or otherwise focusable, or when order carries meaning: tab order and screen reader order would no longer match what sighted users see.

Inside `@supports not (display: grid-lanes)`, switch the container to `display: grid` with `grid-auto-rows` and `grid-auto-flow: dense`, and add `grid-row: span` on taller tiles.

> [!WARNING]
> The earlier experimental syntax `grid-template-rows: masonry` is obsolete. Don't use it; use `display: grid-lanes` and scope fallbacks inside `@supports not (display: grid-lanes)`.
