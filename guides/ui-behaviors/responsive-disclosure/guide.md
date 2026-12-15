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

Adapt a single DOM subtree between presentation patterns based on available space, input modality, or other CSS-queryable conditions. The patterns can be static content and a disclosure, or two different disclosure patterns. The same considerations apply to built-in elements and custom components.

> [!IMPORTANT]
> **MANDATORY: Do not duplicate markup:** DO NOT render separate copies of the same content intended to be shown under different conditions. Duplicated controls lose state (input values, focus, etc), require managing duplicate event listeners, resolving id collisions, and don't play well with libraries and frameworks. Instead, use **one** semantic DOM subtree and use the techniques below to adapt its presentation as needed.

MANDATORY: Use a CSS conditional — `@container` or `@media` — to switch between presentations, and keep the condition in CSS rather than repeating it in JavaScript. Evaluate each switch separately: when switching between three patterns, it might make sense to move the content for 1 ↔ 2, and use CSS for 2 ↔ 3.

## Option 1: Switch presentation with CSS

Switch with CSS when the wrapper carries no accessibility semantics, or its semantics are appropriate in both patterns, and the required presentation can be produced with CSS.

Use the CSS conditional to change the presentation and show only the controls appropriate to the active pattern. Hide inactive controls and content, for example with `display: none`, so they are not exposed to assistive technology or keyboard navigation. If a CSS switch can hide a focused element (such as `<summary>` or a trigger), add JavaScript mode detection to move focus instead of deferring the switch with `:not(:focus-within)`. To show content hidden by `content-visibility`, override it on the relevant descendant or exposed part. Use `display: contents` on a semantically neutral wrapper when it does not need its own layout box.

For example, to switch `<details>` to static content, hide `<summary>` with `display: none` and set `content-visibility: visible` on `details::details-content` in the container query for the static mode. This shows the content without changing `open`, so the disclosure's open or closed state survives switching. If the summary content is needed in both presentations, either duplicate it and hide the non-relevant copy (if short, static content) or move it using the approach in the next section.

## Option 2: Move content between wrappers

Move the shared content between appropriate wrappers when the original wrapper's semantics do not fit the other pattern, or a component's internals cannot be restyled. For example, a closed `<dialog>` still exposes dialog semantics (even with `display: contents`), which are not appropriate when displaying its contents inline in the page.

Use `destination.moveBefore(content, null)` to move the connected subtree between wrappers in the same document without resetting its state. Move only the shared content, such as the form fields or body text. Leave each wrapper's own chrome where it is: the dialog's close button and title stay in the `<dialog>`, and the open button stays in the inline layout. Moving them would show the wrong controls in the other pattern. See {{ GUIDE_REF("move-dom-element-without-losing-state") }} for more on moving stateful content.

## Detect mode changes in JavaScript

When a switch needs JavaScript — to move content in Option 2, close an open overlay, or restore focus — keep CSS as the single source of truth for the condition and read the active mode from a custom property. Expose the mode on each disclosure's element (its mode indicator), and always set a default on every indicator so a nested disclosure never inherits its ancestor's mode. Name each mode after the presentation it selects (any number of modes works):

```css
/* The query container */
.disclosure-container {
  container-type: inline-size;
}

.disclosure {
  --mode: popover;
  @container (inline-size >= 500px) { /* Example threshold */
    --mode: static;
  }
}
```

```js
const container = document.querySelector('.disclosure-container');
const modeIndicator = container.querySelector('.disclosure');
const readMode = () => getComputedStyle(modeIndicator).getPropertyValue('--mode').trim();
let mode;

// Observe the query container; for `@media`, listen on window `resize` or `matchMedia()` `change`
new ResizeObserver(() => {
  const next = readMode();
  if (next === mode) return;
  mode = next;
  // Apply the new mode: close open overlays, call moveBefore() if moving wrappers, and update focus
}).observe(container);
```

`ResizeObserver` runs once when it starts observing, so the callback covers the initial mode; for a viewport-size `@media` query, listen for `window` `resize` and read once on load (or listen for `change` on `matchMedia()` for non-size queries such as modality). Run this switch logic only when the mode changes. Scope each conditional's selector to its own indicator so it does not override nested indicators.

## Manage overlay state

Close an open overlay before switching using `hidePopover()` or `.close()`; leave a popover closed when switching from static content.

If using transitions, disable them (including `::backdrop`) during mode switches and in modes that do not use the overlay. In modes that use it, enable entry/exit transitions only inside `@media (prefers-reduced-motion: no-preference)` and only while open (`:popover-open`, `[open]`, or custom open state) or flagged on user-initiated close (clearing the flag when the exit finishes or is canceled), preventing a CSS-triggered transition before the switch callback.

When switching modes in JavaScript, set an attribute applying `transition: none` to the overlay and `::backdrop` before closing or opening it. Remove it after rendering, for example after two `requestAnimationFrame()` callbacks; cancel any pending removal on another switch.

In modes where `[popover]` acts as an overlay, scope any `display` override to `:popover-open` so the closed popover stays hidden. In the static-content query, hide the disclosure controls, undo the UA `[popover]` chrome, and set the inline layout `display`. Ensure it overrides conflicting author styles, including polyfill rules if used:

```css
@container (inline-size >= 500px) { /* Example threshold */
  .popover-content[popover] {
    position: static;
    display: flex; /* Or your inline layout display */
    inset: auto;
    margin: 0;
    border: 0;
    background: transparent;
    box-shadow: none;
  }
}
```

## Preserve or restore focus

Even when CSS handles the visual switch, use JavaScript whenever a mode change can hide or move the focused element. Capture focus before moving or hiding content. CSS can hide a focused element before the resize callback runs, so track focus with focus events and distinguish focus lost to the switch from focus moved by the user. Preserve focus on a descendant that remains visible, including after a move. If the switch hides a focused trigger, close button, summary, or content descendant, move focus to an appropriate visible element in the active pattern; for example, focus the trigger when a closed popover hides its previously inline content.

For example, when switching between static content and a modal `<dialog>`, keep the closed dialog hidden when the content is inline. When switching to static content, close an open dialog and move the content to the inline container. When switching to the dialog, move the content into it; if a descendant had focus, open the dialog with `showModal()` and restore that focus. Otherwise leave the dialog closed until the user opens it.

## Fallback strategies

{{ FEATURE_FALLBACKS("popover") }}

{{ BASELINE_STATUS("move-before") }}

If your Baseline target does not support `moveBefore()`, detect it with `'moveBefore' in destination` and use `destination.append(content)` when resetting embedded state is acceptable. Restore focus after the move. The fallback can reload iframes or restart media and animations; if those resets are unacceptable, keep the trigger visible and retain the dialog in every mode instead of moving the content.

{{ BASELINE_STATUS("details-content") }}

If your Baseline target does not support `::details-content`, apply the static presentation with JavaScript instead of keeping the disclosure across all modes. In static mode, either set `open` on the `<details>` and hide the `<summary>` — saving the prior state in `dataset.open` so the disclosure mode can restore it — or move the shared content into a static wrapper and hide the `<details>`, preserving its `open` state without storing it. Gate the CSS path with `@supports selector(details::details-content)` and the JavaScript fallback with `!CSS.supports('selector(details::details-content)')` so supporting browsers do not also run the fallback or leave an empty `<details>` visible.


