# :has() selector

## Performance tips { #performance }

Using the `:has()` selector has the risk of increasing performance issues by triggering exessive layout recalculations. Browsers have optimized many common paths, but check if `:has()` is causing measurable performance issues in your context.

Always scope the anchor selector as narrow as possible. When using `:has()`, scope the selector to the most specific container possible (like `.theme-card`). Avoid anchoring it to very high-level elements like `body:has(...)` if the styling changes are localized, as broad `:has()` queries can trigger more layout recalculations.

For small DOM trees that may be sufficient. A `label:has(:checked)` rule is performant if the `label` element only contains a single checkbox. For larger DOM trees, follow these guidelines:

1. **In the `:has()` condition, avoid selectors used for other purposes within the anchor.** Browsers use a bloom filter to quickly ignore unrelated DOM changes. With the `.anchor:has(li.active)` selector, the browser can quickly determine a new `highlight` class won't change the styles, but will take longer if a `button` element is assigned the `active` class. Pseudo-selectors like `:checked` can't be made unique, so avoid multiple items within the anchor container that can partially match the selector.
2. **In the `:has()` condition, select as directly as possible.** Use child and sibling combinators to limit the potential traversal cost, and limit the number of elements being checked by the condition.
3. **Style descendants of the anchor element with custom properties.** Rather than selecting with `.anchor:has(inner) li`, set a custom property on `.anchor`, and read it in the `li` children.
