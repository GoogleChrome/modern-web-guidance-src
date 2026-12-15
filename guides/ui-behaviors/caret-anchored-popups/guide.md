---
name: caret-anchored-popups
description: Position a popup, such as a suggestion list or formatting toolbar, at the text caret or selection inside an editable field so that it follows the text being edited.
draft: stub
web-feature-ids:
  - anchor-positioning
  - popover
  - opaquerange
guides:
  - viewport-aware-dropdowns
---

- Consumers: trigger-character autocomplete (@, #, /), selection toolbars, inline suggestion popups.
- Cover both contenteditable and textarea/input.
- Getting the caret/selection rectangle:
  - contenteditable: a regular `Range` already gives it. Gotcha: a collapsed range can return no rects at the start of a line.
  - textarea/input: OpaqueRange. Fallbacks, cheapest first, and how to pick:
    - Anchor to the field instead of the caret, when exact position is not essential (single-line inputs, phones)
    - `contenteditable="plaintext-only"` instead of a textarea, when losing native form participation, validation and `value` is acceptable
    - Mirror element: copy text and computed styles into a hidden element and measure a marker at the caret offset. Fragile: wrapping, scroll offset, scrollbar width and font loading all have to match.
- Whatever supplies the rectangle feeds one zero-size anchor element, so the popup positioning is shared across all paths.
- The fallbacks will be the largest part of the guide, but they still belong under Fallback strategies, not in the core guidance.
