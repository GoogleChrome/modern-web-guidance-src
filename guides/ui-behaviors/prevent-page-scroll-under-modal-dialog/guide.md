---
name: prevent-page-scroll-under-modal-dialog
description: Prevent the underlying page from scrolling while a modal dialog is open.
web-feature-ids:
  - overscroll-behavior
  - dialog
  - backdrop
  - modal
---

# Prevent the Page Underneath a Modal Dialog from Scrolling

When a `<dialog>` element is opened as a modal using `showModal()`, the browser promotes it to the top layer and marks the rest of the document inert. While that blocks pointer clicks and keyboard focus on the underlying page, it does not prevent scrolling:

1. Scrolling while the pointer or touch gesture is over the `::backdrop` scrolls the page underneath.
2. Scrolling inside the `<dialog>` chains to the underlying page once the dialog reaches its scroll boundary—or immediately if the dialog's content does not overflow.

Per the CSS Overscroll Behavior specification, `overscroll-behavior` applies to **all scroll container elements**, including non-scrollable scroll containers (elements with `overflow: hidden`, or `overflow: auto` whose content does not currently overflow). By combining `overscroll-behavior: contain` on the `<dialog>` with `overflow: hidden` and `overscroll-behavior: contain` on `dialog::backdrop`, you can prevent the underlying page from scrolling using pure CSS.

Enforcing `overscroll-behavior` on **non-scrollable** scroll containers is a progressive enhancement (see **Fallback Strategies**): in browsers that only enforce `overscroll-behavior` when content overflows, scrolling over `::backdrop` or inside a short, non-overflowing dialog will still scroll the underlying page.

## Implementation

### 1. Contain scroll chaining on the `<dialog>`

The user-agent stylesheet sets `overflow: auto` on `<dialog>`, making it a scroll container by default. Apply `overscroll-behavior: contain` (or `none`) to `dialog:modal` (or `dialog`).

### 2. Turn `::backdrop` into a scroll container and contain its scroll

By default, `dialog::backdrop` has `overflow: visible`, which means it is **not** a scroll container and ignores `overscroll-behavior`. You must set `overflow: hidden` on `dialog::backdrop` to make it a non-scrollable scroll container, and pair it with `overscroll-behavior: contain` so scroll gestures performed over the backdrop are trapped and do not reach the document underneath.

## Example Code

```css
dialog:modal {
  /* MANDATORY: Prevent scroll gestures inside the modal (even when its content
     does not overflow) from chaining to the underlying page. */
  overscroll-behavior: contain;
}

dialog::backdrop {
  /* MANDATORY: ::backdrop defaults to overflow: visible (not a scroll container).
     Set overflow: hidden so it becomes a non-scrollable scroll container that
     honors overscroll-behavior. */
  overflow: hidden;
  overscroll-behavior: contain;
}
```

## Best Practices & Constraints

- **MANDATORY**: Set `overscroll-behavior: contain` on the `<dialog>` element itself (using the `dialog:modal` selector) and the `dialog::backdrop`. Without this declaration, scroll gestures over the backdrop or inside the dialog will still chain to the page.
- **MANDATORY**: Set `overflow: hidden` (or `overflow: auto`) on `dialog::backdrop` so that it becomes a scroll container. Without this declaration `::backdrop` defaults to `overflow: visible` and `overscroll-behavior` will have no effect.
- **DO NOT** use `overflow: clip` or `overflow: visible` on `dialog::backdrop` or `dialog`. Neither value establishes a scroll container, so `overscroll-behavior` will not apply.
- **DO NOT** apply `overflow: hidden` or `position: fixed` to `<html>` or `<body>` to lock background scrolling when a dialog opens. Mutating root overflow removes the page scrollbar (causing horizontal layout shift), can reset or jump the page scroll position, and can break `position: sticky` elements on the underlying page.

## Fallback Strategies

### Support for `overscroll-behavior` on non-scrollable scroll containers

The `overscroll-behavior` property works on scrollable (overflowing) containers across modern browsers. The browser support status below reflects enforcing `overscroll-behavior` on **non-scrollable** scroll containers (such as `dialog::backdrop` with `overflow: hidden`, or a short `<dialog>` whose content does not overflow):

{{ BASELINE_STATUS("overscroll-behavior") }}

Because all modern browsers parse `overscroll-behavior: contain` and enforce it on scrollable containers, non-scrollable container support **cannot be feature-detected**.

**DO NOT** attempt to feature-detect non-scrollable container support with `@supports (overscroll-behavior: contain)` or `CSS.supports('overscroll-behavior', 'contain')`. Both return `true` even in browsers that only enforce `overscroll-behavior` when content overflows.

Treat preventing background scroll over `::backdrop` and inside non-overflowing dialogs as a **progressive enhancement**:

- In browsers that support `overscroll-behavior` on non-scrollable scroll containers, background page scrolling is completely prevented both over `dialog::backdrop` and inside the `<dialog>` (whether or not its content overflows).
- In browsers with no support for `overscroll-behavior` on non-scrollable scroll containers, `overscroll-behavior: contain` on `<dialog>` still prevents scroll chaining whenever the dialog's own content overflows and is scrollable, and `showModal()` still traps keyboard focus and marks the background document `inert`. However, scrolling over `::backdrop` or inside a short, non-overflowing dialog will still scroll the underlying page.
- Relying on progressive enhancement is recommended over legacy workarounds that apply `overflow: hidden` or `position: fixed` to `<html>` or `<body>`, because it does not remove the root scrollbar, cause horizontal layout shifts, jump the page scroll position, or break `position: sticky` elements on the underlying page.