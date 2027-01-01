---
name: customize-scrollbar-color-and-thickness
description: Customize the color or thickness of a scrollbar
web-feature-ids:
  - scrollbar-color
  - scrollbar-width
---

# Customize the color or thickness of a scrollbar

You can customize the appearance of scrollbars using the standard CSS properties `scrollbar-color` and `scrollbar-width`.

*   **`scrollbar-color`**: Accepts two `<color>` values. The first applies to the thumb (the moving part), and the second to the track (the fixed background).
*   **`scrollbar-width`**: Accepts `auto` (default), `thin` (a thinner variant), or `none` (hides the scrollbar completely while maintaining scrollability).

## Apply `scrollbar-color` and `scrollbar-width`

MANDATORY: Use `scrollbar-color` on the scrollable container to customize scrollbar colors.

Keep `scrollbar-width` at its default (`auto`) unless thickness must change. **DO NOT** use `scrollbar-width: thin` or `scrollbar-width: none` unless another accessible option is provided to scroll the content (such as previous/next or scroll buttons). Although `scrollbar-width: thin` still renders a thumb, its target size can be too small for some users to operate, and `scrollbar-width: none` removes the scrollbar completely.

Choose a thumb color with a contrast ratio of at least 3:1 against the track color, and against the container's background where the track may be transparent, such as with macOS overlay scrollbars, so users can see the thumb and how far they've scrolled (WCAG 1.4.11 Non-text Contrast).

{{ FEATURE("scrollbar-color", "usage") }}

{{ FEATURE_ISSUES("scrollbar-color") }}

## Fallback strategies

{{ BASELINE_STATUS("scrollbar-width") }}

{{ FEATURE_FALLBACKS("scrollbar-color") }}

