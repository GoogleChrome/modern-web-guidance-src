# :has() selector

## Performance tips { #performance }

Using the `:has()` selector has the risk of causing performance issues by triggering exessive layout recalculations. Browsers have optimized many common paths, but check if `:has()` is causing measurable performance issues in your context.

Always scope the `:has()` selector to the smallest subtree or specific container (like `.theme-card`) that contains both the element being checked in the condition and the elements being styled. Avoid using it on very high-level elements like `body:has(...)` if the styling changes are localized, as broad `:has()` queries require more elements to be checked.

For small DOM trees that may be sufficient. A `label:has(:checked)` rule is performant if the `label` element only contains a single checkbox. For larger DOM trees, follow these guidelines:

1. **In the `:has()` condition, avoid selectors used for other purposes within the subtree.** Changes to the DOM that don't involve any of the selectors used in the `:has()` condition can quickly be rejected as not invalidating the rule with a bloom filter. For example, with `.anchor:has(li.active)`, the browser can quickly determine a new `highlight` class won't change the styles, but will take longer if a `button` element is assigned the `active` class. Pseudo-classes like `:checked` can't be made unique, so avoid multiple items within the anchor container that can partially match the selector.
2. **In the `:has()` condition, select as directly as possible.** Use child and sibling combinators to limit the potential traversal cost, and limit the number of elements being checked by the condition.
3. **Style descendants of the anchor element with custom properties.** A [Chromium bug](https://crbug.com/595477646) invalidates styles if DOM changes are not rejected by the bloom filter, even if the result of `:has()` does not change. If you are observing this impacting performance, rather than selecting with `.anchor:has(inner) li`, set a custom property on `.anchor`, and read it in the `li` children.
