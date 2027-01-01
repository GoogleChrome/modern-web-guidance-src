---
name: state-aware-sticky-headers
description: Build sticky section headers or navbars that visually transform when they're actually "stuck" at the top, changing their color scheme or gaining a shadow.
web-feature-ids:
  - container-scroll-state-queries
sources:
  - https://webstatus.dev/features/container-scroll-state-queries
---

# State-Aware Sticky Headers

Sticky headers are a common UI pattern, but they often need to change their appearance when they become "stuck" to maintain readability or save space. Traditional solutions required JavaScript scroll listeners, which can cause performance issues. Modern CSS allows you to handle this natively using **Scroll State Queries**.

## Implementation Steps

### 1. Create the Sticky Container
You need a container that will act as the sticky element and the container for the scroll state query.

```html
<!-- Wrap in a section to define the containment area for the sticky element -->
<div class="section">
  <div class="sticky-container">
    <div class="sticky-header">
      Section Header
    </div>
  </div>
  <div class="content">
    <!-- Content goes here -->
  </div>
</div>
```

### 2. Apply CSS for Sticky Behavior and Container Type
Set `container-type: scroll-state` on the `position: sticky` element, not on its scrollable ancestor. Always specify a `container-name`, since these queries may be nested and unnamed containers will collide. You can also combine it with size queries, e.g., `container-type: scroll-state inline-size`.

```css
.sticky-container {
  position: sticky;
  top: 0;
  /* MANDATORY: Always specify a container name to avoid collisions if CQs are nested */
  container-type: scroll-state;
  container-name: section-header;
  z-index: 10;
}

.sticky-header {
  /* Base styles for the header */
  background: #f0f0f0;
  padding: 20px;
  transition: background-color 0.3s, box-shadow 0.3s;
}
```

**Important:** The scroll state is queried by **descendants** of the scroll-state container. The styles in the `@container` query will not apply to the `.sticky-container` itself, but to its children (like `.sticky-header`). You cannot style the container element itself with its own scroll-state query.

Add `scroll-padding-top` to the scrollport and set the value to be equal or greater than the sticky element's height. This approach should ensure that when controls receive focus, they'll be consistently visible below the sticky content, adhering to WCAG 2.4.11 Focus Not Obscured (Minimum), which requires that focused components are not fully obscured.

```css
html {
  /* Accounts for the height of the header */
  scroll-padding-top: var(--header-height); 
}
```


### 3. Target the Stuck State
Use the `@container scroll-state(...)` query to apply styles when the header is stuck.

```css
/* Apply styles when the named container is stuck at the top */
@container section-header scroll-state(stuck: top) {
  .sticky-header {
    background: #0056b3;
    color: white;
    box-shadow: 0 4px 6px rgb(0 0 0 / 0.15);
  }
}
```

**Tip:** You can also use logical properties like `stuck: block-start` or `stuck: inline-start` to better support internationalization (i18n) and right-to-left (RTL) layouts by querying flow-relative edges rather than physical ones.

### Notes on Dimension Changes

Without scroll anchoring disabled, changing layout-affecting properties (height, padding, font-size) when stuck can cause visual flickering. Scroll anchoring on the in-flow content below the sticky element adjusts the scroll offset to compensate for the layout change, which pushes the element back out of its stuck position and triggers an oscillation.

Disable scroll anchoring on the parent of the sticky element to avoid this:

```css
.section {
  overflow-anchor: none;
}
```

Apply `overflow-anchor: none` to the direct parent of the `position: sticky` element, not to `:root` or `body`, which would disable scroll anchoring for the entire page. With this in place, you can freely change any property in the stuck state, including box-model properties and transforms.

DO NOT: Rely on `overflow-anchor: none` for elements stuck to the **bottom**. Scroll anchoring only compensates for layout shifts above the current scroll position, so it has no effect on bottom-stuck elements. Avoid changing box-model properties in the stuck state for bottom-stuck headers.

### Fallback strategies
{{ BASELINE_STATUS("container-scroll-state-queries") }}

Scroll state queries are a progressive enhancement. In browsers that do not support `container-type: scroll-state`, the header will still stick to the top (due to `position: sticky`), but it will not visually transform. For most use cases, this is the recommended approach.

If stickiness is not essential, but `position: sticky` without different styling would be a worse experience than no stickiness at all, you can wrap the `position: sticky` and related declaration in an `@supports` query as well:

```css
.sticky-container {
  @supports (container-type: scroll-state) {
	  position: sticky;
	  top: 0;
	  container-type: scroll-state;
	  container-name: section-header;
	  z-index: 10;
	}
}
```
**Tip:** If your "stuck" styling requires a different background color for readability, consider setting your layout up so that the default styling works everywhere (Progressive Enhancement). If you must use a fallback, you can gate the `position: sticky` behaviour itself inside an `@supports (container-type: scroll-state)` query.

If the visual transformation is absolutely critical to the design (e.g., the stuck state introduces a background or compaction without which the content is unreadable), you can implement a JavaScript fallback using `IntersectionObserver`. Duplicate your stuck CSS styles under an `.is-stuck` class and gate the script behind `CSS.supports('container-type', 'scroll-state')` so it never runs in browsers with native support.

The fallback below inserts a zero-footprint non-sticky sentinel directly before each `.sticky-container` and observes the sentinel against the scroll container (defaulting to the viewport). Observing a non-sticky sentinel instead of `.sticky-container` itself ensures a `top: 0` header at `scrollY = 0` is not falsely marked `.is-stuck` on initial load, and checking `boundingClientRect.top < rootTop` prevents below-the-fold headers from being marked `.is-stuck`:

```javascript
// MANDATORY: Only run the fallback when scroll-state queries are unsupported
if (!CSS.supports('container-type', 'scroll-state')) {
  function getScrollParent(node) {
    if (node == null || node === document.body || node === document.documentElement) {
      return null; // default to viewport
    }
    const { overflowY } = getComputedStyle(node);
    if (overflowY !== 'visible' && overflowY !== 'clip') {
      return node;
    }
    return getScrollParent(node.parentElement);
  }

  document.querySelectorAll('.sticky-container').forEach((container) => {
    const root = getScrollParent(container.parentElement);
    const topOffset = parseFloat(getComputedStyle(container).top) || 0;

    // Insert a non-sticky sentinel directly before the sticky element so scrolling
    // from scrollTop = 0 moves it past the top edge even for a top: 0 header
    const sentinel = document.createElement('div');
    sentinel.setAttribute('aria-hidden', 'true');
    sentinel.style.cssText = 'height: 1px; margin-bottom: -1px; pointer-events: none; visibility: hidden;';
    container.before(sentinel);

    const observer = new IntersectionObserver(
      ([e]) => {
        const rootTop = e.rootBounds ? e.rootBounds.top : topOffset;
        // Only mark stuck when the sentinel crosses the top edge, not when below the fold
        const isStuck = e.intersectionRatio < 1 && e.boundingClientRect.top < rootTop;
        container.classList.toggle('is-stuck', isStuck);
      },
      {
        root,
        threshold: [1],
        rootMargin: `-${topOffset}px 0px 0px 0px`,
      }
    );

    observer.observe(sentinel);
  });
}
```

> [!NOTE]
> If `.sticky-container`'s parent is a flex or grid container with `gap`, an inserted sibling sentinel participates in `gap`; wrap the sticky section in a block container or account for the spacing in that case.

*Note: This generic IntersectionObserver pattern can also be used as a polyfill for the `scroll-state(scrollable)` query.*
