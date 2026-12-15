---
name: responsive-disclosure
description: Create UIs that adapt between different progressive disclosure patterns (dropdown menus, drawers, dialogs, details elements, etc) or static content and progressive disclosure, based on available space, modality, or other factors.
web-feature-ids:
  - popover
  - dialog
  - details
  - details-content
  - container-queries
  - move-before
guides:
  - move-dom-element-without-losing-state
---

# Responsive Disclosure

Adapt a single DOM subtree between presentation patterns based on the available inline space. The patterns can be static content and a disclosure, or two different disclosure patterns. The same considerations apply to built-in elements and custom components.

> [!IMPORTANT]
> **MANDATORY: Do not duplicate markup:** DO NOT render separate copies of the same content intended to be shown under different conditions. Duplicated controls lose state (input values, focus, etc), require managing duplicate event listeners, resolving id collisions, and don't play well with libraries and frameworks. Instead, use **one** semantic DOM subtree and use the techniques below to adapt its presentation as needed.

MANDATORY: Use a CSS conditional — `@container` for component-level adaptation or `@media` for page-wide layouts — to switch between presentations based on available space. Keep the threshold in CSS rather than repeating it in JavaScript.

## Choose how to switch the wrapper

Inspect the wrapper's accessibility semantics and whether its internals can be restyled:

- **Switch with CSS** when the wrapper carries no accessibility semantics, or its semantics are appropriate in both patterns, and the required presentation can be styled. Static content is one possible presentation.
- **Move the shared content** between appropriate wrappers when the original wrapper's semantics do not fit the other pattern, or a component's internals cannot be restyled. For example, a closed `<dialog>` still exposes dialog semantics (even with `display: contents`), which are not appropriate when displaying its contents inline in the page.

Evaluate each switch separately. For example, when switching between three patterns, it might make sense to move the content for 1 ↔ 2, and use CSS for 2 ↔ 3.

## Switch presentation with CSS

Use the CSS conditional to change the presentation and show only the controls appropriate to the active pattern. Hide inactive controls and content, for example with `display: none`, so they are not exposed to assistive technology or keyboard navigation. If a switch hides a focused control, move focus to an appropriate visible element. To show content hidden by `content-visibility`, override it on the relevant descendant or exposed part. Use `display: contents` on a semantically neutral wrapper when it does not need its own layout box.

For example, to switch `<details>` to static content, hide `<summary>` with `display: none` and set `content-visibility: visible` on `details::details-content` in the wide container query. This shows the content without changing `open`, so the narrow open or closed state survives resizing. If the summary content is needed in both presentations, either duplicate it and hide the non-relevant copy (if short, static content) or move it using the approach in the next section.

## Move content between wrappers

Use `destination.moveBefore(content, null)` to move the connected subtree between wrappers in the same document without resetting its state. Move only the shared content, such as the form fields or body text. Leave each wrapper's own chrome where it is: the dialog's close button and title stay in the `<dialog>`, and the open button stays in the inline layout. Moving them would show the wrong controls in the other pattern. See {{ GUIDE_REF("move-dom-element-without-losing-state") }} for more on moving stateful content.

## Coordinate overlay state and focus

When the presentation switch needs JavaScript (closing an overlay, moving content, restoring focus), let CSS stay the single source of truth for the threshold and have JavaScript read the active mode from it. Expose the mode as a custom property on each disclosure's element (its mode indicator), and always set a default on every indicator so a nested disclosure never inherits its ancestor's mode:

```css
.disclosure {
  --mode: narrow;
  @container (inline-size >= 500px) { /* Example threshold */
    --mode: wide;
  }
}
```

```js
const readMode = () => getComputedStyle(disclosure).getPropertyValue('--mode').trim();
let mode;

// Observe the query container; for a viewport `@media` query, listen for window `resize` instead
new ResizeObserver(() => {
  const next = readMode();
  if (next === mode) return;
  mode = next;
  // Close open overlays, move shared content, and update focus for mode
}).observe(container);
```

`ResizeObserver` runs once when it starts observing, so the callback covers the initial mode; for a viewport `@media` query, also read the mode on load. Run this switch logic only when the mode changes. Scope each conditional's selector to its own indicator so it does not override nested indicators.

Close an open overlay before switching using `hidePopover()` or `.close()`; leave a popover closed when switching from static content.

To switch a `[popover]` to static content, scope any narrow `display` override to `:popover-open` so the closed popover stays hidden. In the wide container query, hide the disclosure controls, undo the UA `[popover]` chrome, and set the wide layout `display`. Ensure it overrides conflicting author styles, including polyfill rules if used:

```css
@container (inline-size >= 500px) { /* Example threshold */
  .panel[popover] {
    position: static;
    display: flex; /* Or your wide layout display */
    inset: auto;
    margin: 0;
    border: 0;
    background: transparent;
    box-shadow: none;
  }
}
```

If using transitions, disable them for responsive switches, including the backdrop. Disable them in wide CSS; in narrow CSS, enable popover transitions only for `:popover-open` or a flag set on user-initiated close. Clear the flag when the exit finishes or is canceled. This prevents a CSS-triggered transition before the resize callback. Gate overlay entry/exit transitions inside `@media (prefers-reduced-motion: no-preference)`.

When switching modes in JavaScript, set an attribute applying `transition: none` to the overlay and `::backdrop` before closing or opening it. Remove it after rendering, for example after two `requestAnimationFrame()` callbacks; cancel any pending removal on another switch.

Capture focus before moving or hiding content. CSS can hide a focused element before the resize callback runs, so track focus with focus events and distinguish focus lost to the switch from focus moved by the user. Preserve focus on a descendant that remains visible, including after a move. If the switch hides a focused trigger, close button, summary, or content descendant, move focus to an appropriate visible element in the active pattern; for example, focus the trigger when a closed popover hides its previously inline content.

For example, when switching between static content and a modal `<dialog>`, keep the closed dialog hidden when the content is inline. When widening, close an open dialog and move the content to the inline container. When narrowing, move the content into the dialog; if a descendant had focus, open the dialog with `showModal()` and restore that focus. Otherwise leave the dialog closed until the user opens it.

## Fallback strategies

{{ FEATURE_FALLBACKS("popover") }}

{{ BASELINE_STATUS("move-before") }}

If your Baseline target does not support `moveBefore()`, detect it with `'moveBefore' in destination` and use `destination.append(content)` when resetting embedded state is acceptable. Restore focus after the move. The fallback can reload iframes or restart media and animations; if those resets are unacceptable, keep the trigger visible and retain the dialog at all widths instead of moving the content.

{{ BASELINE_STATUS("details-content") }}

If your Baseline target does not support `::details-content`, apply the wide static presentation with JavaScript instead of keeping the disclosure at every width. Set `open` on the `<details>` and hide the `<summary>` in wide mode, remembering each `open` state so narrow mode can restore it. Alternatively, move the shared content out of the `<details>` into a static wrapper, which preserves the narrow state without storing it. Use `@supports selector(details::details-content)` to keep the CSS-only path for browsers that support it.


