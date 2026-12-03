---
name: responsive-disclosure
description: Create UIs that adapt between static content and progressive disclosure patterns (dropdown menus, drawers, dialogs, details elements, etc) based on available space.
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

Adapt a single DOM subtree between static inline content and progressive disclosure based on the container's available inline space.

## Choosing a disclosure primitive

Pick the primitive that matches the interaction model, regardless of domain (whether for filters, toolbars, navigation, settings, or secondary metadata):

| Content is... | Use |
|---|---|
| Secondary, inline, read-only | `<details>` |
| Short, transient, light-dismiss | `[popover]` |
| Large, task-focused, or needs modal isolation | `<dialog>` (modal drawer) |
| A set of sections where only one may be open | `<details>` with a shared `name` (use sparingly; see {{ GUIDE_REF("accordion") }} guide) |

## Anti-pattern: Do not duplicate markup

DO NOT render separate narrow-viewport and wide-viewport copies of the same content and toggle them with CSS. Duplicated controls lose input values, checked state, and focus when the layout crosses a breakpoint, and double the effort required to maintain event listeners and IDs. Choose the primitive from the available space (container or viewport width), never from the assumed device or input type (touch vs. mouse).

Instead, keep **one** semantic DOM subtree and adapt its presentation with container queries.

## Set up the container query and single DOM

MANDATORY: Define `container-type: inline-size` on the host wrapper so the disclosure adapts to its own container width rather than the viewport. Default to the narrow (disclosure) presentation, then use an `@container (inline-size >= …)` rule to hide the trigger and show the content inline.

Choose the threshold based on when the static content fits comfortably without wrapping or clipping. Where a JavaScript handoff is needed, use the same threshold.

For the popover and dialog JavaScript handoffs, attach a single `ResizeObserver` to the container wrapper and measure `entry.contentBoxSize[0].inlineSize` so threshold checks match `@container (inline-size)` pixel-for-pixel. Only run state transitions when crossing between narrow and wide.

## Static to `<details>`

Use `<details>` as the default for inline secondary content. Place `<summary>` first, and never put headings, links, or buttons inside `<summary>`. Avoid a shared `name` (exclusive accordion) by default: it blocks comparing items and can shift content out of view, which hurts screen-magnifier users. See the accordion guide before using it.

In the wide `@container` block, hide `<summary>` with `display: none` so it is not exposed as an expand/collapse control. Set `content-visibility: visible` on `details::details-content` to show the content without changing `open`. The narrow open or closed state therefore survives resizing without a JavaScript state handoff. If the summary text is needed in the static presentation, include a label inside the content.

If resizing can hide a focused summary or a focused descendant of closed content, move focus to an appropriate visible element.

## Static to `[popover]`

Use `popover="auto"` with a `popovertarget` trigger for short, transient, light-dismiss panels. Give the trigger `popovertarget`, `aria-controls`, and an initial `aria-expanded="false"`, keep the panel inside the container-query host, and add an internal close button (`popovertargetaction="hide"`) that is hidden when wide. Sync `aria-expanded` on the trigger from `event.newState === 'open'` in the panel's `toggle` event.

Scope any narrow `display` override on the `[popover]` element to `:popover-open` so closed popovers stay hidden. In the wide `@container` block, hide the trigger and internal close button with `display: none`, undo the UA `[popover]` chrome, and set the wide layout `display` using at least `(0, 2, 0)` specificity (such as `.panel[popover]`) so it overrides the UA `[popover]:not(:popover-open)` `display: none` rule. Use `display: contents` if the panel does not need its own layout box:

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

When widening, call `hidePopover()` if the popover is open so it exits the top layer and the closed panel displays inline. Do not run entry or exit transitions for a responsive mode switch; temporarily disable the panel's transitions while applying the handoff. Do not reopen the popover when narrowing: the closed popover becomes a disclosure again. If resizing would hide the focused trigger or close button, move focus to an appropriate visible element; if narrowing would hide a focused descendant of the closed panel, move focus to the trigger. Preserve focus on a descendant that remains visible when widening.

## Static to modal `<dialog>` drawer

Use `<dialog>` with `.showModal()` when the disclosed content is task-focused or needs modal isolation (focus trap, backdrop, and `Escape` dismissal). If modal isolation is not needed, a popover avoids moving the content. Dismiss the modal with a native `<form method="dialog">` button inside the dialog header and a backdrop click check (`event.target === dialog`). Where Invoker Commands are supported, `<button commandfor="dlg" command="close">` is an equivalent form-free alternative.

Author the `<dialog>` with `aria-labelledby` pointing at a heading in its header, plus the native close form, and a trigger with `aria-controls` and `aria-expanded="false"` outside the dialog. Set `aria-expanded="true"` when calling `dialog.showModal()` and sync it on the `close` event so `Escape`, form submission, backdrop clicks, and breakpoint `.close()` calls all stay in sync, even if the dialog has reopened:

```js
dialog.addEventListener('close', () => trigger.setAttribute('aria-expanded', String(dialog.open)));
```

Do not display a closed `<dialog>` inline with CSS: it still exposes dialog semantics. Keep one content subtree and move it between an inline container and the dialog. Hide the trigger in the wide layout; leave the closed dialog hidden.

In the `ResizeObserver` handoff, capture focus if it is inside the content. When widening, close an open dialog, move the content to the inline container, and restore focus to the captured descendant. If the trigger or dialog close button was focused and is now hidden, move focus to an appropriate element in the inline content. When narrowing, move the content into the dialog; if a descendant had focus, open the dialog with `showModal()` and restore that focus. Otherwise leave the dialog closed until the user opens it.

Use `destination.moveBefore(content, null)` to move the connected subtree without resetting its state. Keep the dialog's label and close control inside the dialog rather than moving them with the shared content. See {{ GUIDE_REF("move-dom-element-without-losing-state") }} for more on moving stateful content.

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


