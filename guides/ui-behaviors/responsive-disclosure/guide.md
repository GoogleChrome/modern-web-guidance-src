---
name: responsive-disclosure
description: Adapt content between static and progressive disclosure patterns, or between disclosure patterns, based on available space.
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

Adapt a single DOM subtree between presentation patterns based on the container's available inline space. The patterns can be static content and a disclosure, or two different disclosure patterns. The same considerations apply to built-in elements and custom components.

## Anti-pattern: Do not duplicate markup

DO NOT render separate narrow-viewport and wide-viewport copies of the same content and toggle them with CSS. Duplicated controls lose input values, checked state, and focus when the layout crosses a breakpoint, and double the effort required to maintain event listeners and IDs. Choose the pattern from the available space (container or viewport width), never from the assumed device or input type (touch vs. mouse).

Instead, keep **one** semantic DOM subtree and adapt its presentation with container queries.

## Set up the container query and single DOM

MANDATORY: Define `container-type: inline-size` on the host wrapper so the presentation adapts to its own container width rather than the viewport. Default to the narrow presentation, then use an `@container (inline-size >= …)` rule to switch to the wide presentation.

Choose the threshold based on when the wide presentation fits comfortably without wrapping or clipping. Keep the threshold in CSS rather than repeating it in JavaScript.

For JavaScript handoffs, set a custom property on a descendant of the query container to identify the narrow mode, and change it in the wide `@container` rule. Attach a `ResizeObserver` to the container and read that descendant's computed custom property on initialization and when the container resizes. Run the handoff only when the mode changes. The query styles a descendant, not the query container itself.

## Choose how to switch the wrapper

Inspect the wrapper's accessibility semantics and whether its internals can be restyled:

- **Switch with CSS** when the wrapper carries no accessibility semantics, or its semantics are appropriate in both patterns, and the required presentation can be styled. Static content is one possible presentation.
- **Move the shared content** between appropriate wrappers when the original wrapper's semantics do not fit the other pattern, or a component's internals cannot be restyled. For example, a closed `<dialog>` displayed inline still exposes dialog semantics, so move the content out rather than displaying the dialog inline.

These approaches can be combined: move the content for one switch and use CSS for another. Keep any shared labels in a single place too; if a label must appear in different wrappers, move it instead of duplicating it.

## Switch presentation with CSS

Use the container query to change the presentation and show only the controls appropriate to the active pattern. Ensure the inactive controls and content are not exposed to assistive technology or keyboard navigation. Preserve the disclosure's state when switching presentations where it remains applicable.

For example, to switch `<details>` to static content, hide `<summary>` with `display: none` and set `content-visibility: visible` on `details::details-content` in the wide container query. This shows the content without changing `open`, so the narrow open or closed state survives resizing. If the summary content is needed in both presentations, move the shared content between suitable wrappers instead of duplicating it.

To switch a `[popover]` to static content, scope any narrow `display` override to `:popover-open` so the closed popover stays hidden. In the wide container query, hide the disclosure controls, undo the UA `[popover]` chrome, and set the wide layout `display` using at least `(0, 2, 0)` specificity (such as `.panel[popover]`) so it overrides the UA `[popover]:not(:popover-open)` `display: none` rule. Use `display: contents` if the panel does not need its own layout box:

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

For example, when switching between static content and a modal `<dialog>`, keep the closed dialog hidden when the content is inline. When widening, close an open dialog and move the content to the inline container. When narrowing, move the content into the dialog; if a descendant had focus, open the dialog with `showModal()` and restore that focus. Otherwise leave the dialog closed until the user opens it.

## Coordinate overlay state and focus

When switching away from an open top-layer presentation, close it before the handoff; for example, use `hidePopover()` for a popover or `.close()` for a modal dialog. Do not run entry or exit transitions for a responsive mode switch, including the overlay's backdrop and any dialog opened to preserve focus.

Prevent transitions caused directly by the container query as well as by the JavaScript handoff: the browser can apply the query before the `ResizeObserver` callback runs. For example, enable a popover's exit transitions only while it is open or closing from a user action, rather than on every closed narrow popover. Suppress transitions before closing or opening an overlay during the handoff, and restore them after the new state has been rendered. Keep ordinary user-initiated transitions working. When switching from static content to a popover, leave the popover closed.

Capture focus before moving or hiding content. Preserve focus on a descendant that remains visible, including after a move. If the switch hides a focused trigger, close button, summary, or content descendant, move focus to an appropriate visible element in the active pattern; for example, focus the trigger when a closed popover hides its previously inline content.

## Accessibility and motion

- **Focus visibility and preservation:** Style keyboard focus with `:focus-visible` outlines, and never let a breakpoint transition hide a focused control (`display: none`) before preserving or restoring focus.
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

For older environments without container queries, keep the collapsed disclosure layout as the safe default and layer `@supports (container-type: inline-size)` around the `@container` rules (optionally pairing with a `@media` query for viewport-level adaptation).


