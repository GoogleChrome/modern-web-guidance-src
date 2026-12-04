---
name: responsive-disclosure
description: Adapt content between static and progressive disclosure patterns, or between disclosure patterns, based on available space.
web-feature-ids:
  - popover
  - dialog
  - details
  - details-content
  - container-queries
  - registered-custom-properties
  - move-before
guides:
  - move-dom-element-without-losing-state
---

# Responsive Disclosure

Adapt a single DOM subtree between presentation patterns based on the available inline space. The patterns can be static content and a disclosure, or two different disclosure patterns. The same considerations apply to built-in elements and custom components.

> [!IMPORTANT]
> **Do not duplicate markup:** MANDATORY: DO NOT render separate narrow-viewport and wide-viewport copies of the same content. Duplicated controls lose state (input values, focus, etc), require managing duplicate event listeners, resolving id collisions, and don't play well with libraries and frameworks.
>
> Instead, keep **one** semantic DOM subtree and adapt its presentation with a CSS conditional.

## Set up the CSS conditional

MANDATORY: Use a CSS conditional — `@container` for component-level adaptation or `@media` for page-wide layouts — to switch between presentations based on available space. Keep the threshold in CSS rather than repeating it in JavaScript.

For JavaScript handoffs, set a custom property on each disclosure's mode indicator and update it inside the CSS conditional to identify the active mode. Register the property with `@property` and `inherits: false` to prevent nested disclosures from inheriting an ancestor's mode. Scope the conditional's selector to the intended indicator so it does not override nested indicators. For a container query, attach a `ResizeObserver` to the query container and read the indicator's computed custom property on initialization and resize. For a viewport-size media query, read it on initialization and window resize. Run the handoff only when the mode changes.

## Choose how to switch the wrapper

Inspect the wrapper's accessibility semantics and whether its internals can be restyled:

- **Switch with CSS** when the wrapper carries no accessibility semantics, or its semantics are appropriate in both patterns, and the required presentation can be styled. Static content is one possible presentation.
- **Move the shared content** between appropriate wrappers when the original wrapper's semantics do not fit the other pattern, or a component's internals cannot be restyled. For example, a closed `<dialog>` displayed inline still exposes dialog semantics, so move the content out rather than displaying the dialog inline.

These approaches can be combined: move the content for one switch and use CSS for another. Keep any shared labels in a single place too; if a label must appear in different wrappers, move it instead of duplicating it.

## Switch presentation with CSS

Use the CSS conditional to change the presentation and show only the controls appropriate to the active pattern. Ensure the inactive controls and content are not exposed to assistive technology or keyboard navigation. Preserve the disclosure's state when switching presentations where it remains applicable.

For example, to switch `<details>` to static content, hide `<summary>` with `display: none` and set `content-visibility: visible` on `details::details-content` in the wide container query. This shows the content without changing `open`, so the narrow open or closed state survives resizing. If the summary content is needed in both presentations, move the shared content between suitable wrappers instead of duplicating it.

To switch a `[popover]` to static content, scope any narrow `display` override to `:popover-open` so the closed popover stays hidden. In the wide container query, hide the disclosure controls, undo the UA `[popover]` chrome, and set the wide layout `display`. Ensure it overrides conflicting author styles, including polyfill rules if used. Use `display: contents` if the panel does not need its own layout box:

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

## Move content between wrappers

Use `destination.moveBefore(content, null)` to move the connected subtree between wrappers in the same document without resetting its state. Keep controls and labels specific to a wrapper inside that wrapper rather than moving them with the shared content. See {{ GUIDE_REF("move-dom-element-without-losing-state") }} for more on moving stateful content.

## Coordinate overlay state and focus

Close an open top-layer presentation before the handoff using `hidePopover()` or `.close()`. When switching from static content to a popover, leave it closed. Do not animate responsive switches; optional animations for user-initiated opening and closing within a mode can remain.

To prevent the CSS conditional from starting a transition before the resize callback runs, disable transitions on the overlay and its backdrop in the wide presentation. In the narrow presentation, enable popover transitions only for `:popover-open` or a flag set on user-initiated close; clear the flag when the exit finishes or is canceled.

For the JavaScript handoff, set a temporary attribute that applies `transition: none` to the overlay and its `::backdrop` before closing or opening it. Remove the attribute after rendering, for example after two `requestAnimationFrame()` callbacks; cancel any pending removal when another switch occurs.

Capture focus before moving or hiding content. Preserve focus on a descendant that remains visible, including after a move. If the switch hides a focused trigger, close button, summary, or content descendant, move focus to an appropriate visible element in the active pattern; for example, focus the trigger when a closed popover hides its previously inline content.

For example, when switching between static content and a modal `<dialog>`, keep the closed dialog hidden when the content is inline. When widening, close an open dialog and move the content to the inline container. When narrowing, move the content into the dialog; if a descendant had focus, open the dialog with `showModal()` and restore that focus. Otherwise leave the dialog closed until the user opens it.

## Accessibility and motion

- **Focus visibility and preservation:** Style keyboard focus with `:focus-visible` outlines, and preserve or restore focus when a breakpoint transition hides a focused control (`display: none`).
- **Reduced motion:** Gate overlay entry/exit transitions inside `@media (prefers-reduced-motion: no-preference)`.
- **Forced colors:** Provide explicit `border` rules inside `@media (forced-colors: active)` wherever `box-shadow` defines the boundary of a popover or drawer.

## Fallback strategies

{{ FEATURE_FALLBACKS("popover") }}

{{ BASELINE_STATUS("dialog") }}

{{ BASELINE_STATUS("move-before") }}

If your Baseline target does not support `moveBefore()`, detect it with `'moveBefore' in destination` and use `destination.insertBefore(content, null)` when resetting embedded state is acceptable. Restore focus after the move. The fallback can reload iframes or restart media and animations; if those resets are unacceptable, keep the trigger visible and retain the dialog at all widths instead of moving the content.

{{ BASELINE_STATUS("details") }}

{{ BASELINE_STATUS("details-content") }}

If your Baseline target does not support `::details-content`, keep the summary visible and retain the disclosure at all container widths. Use `@supports selector(details::details-content)` to apply the wide static presentation only when the pseudo-element is supported.

{{ BASELINE_STATUS("container-queries") }}

If your Baseline target does not support container queries, keep the collapsed disclosure layout as the safe default and layer `@supports (container-type: inline-size)` around the `@container` rules (optionally pairing with a `@media` query for viewport-level adaptation).

{{ BASELINE_STATUS("registered-custom-properties") }}

If your Baseline target does not support `@property`, set the default mode explicitly on each disclosure's indicator and scope the conditional's selector to that indicator, so nested disclosures still use their own mode.


