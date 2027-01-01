* The agent has created a scrollable element with `overflow: auto` or `overflow: scroll` or `overflow-y` set.
* The scrollable element has the modern `scrollbar-color` property applied directly to it.
* `scrollbar-width` is kept at `auto` (or omitted), unless `thin` or `none` is paired with another accessible mechanism to scroll the content.
* The agent has provided a fallback for older browsers using the legacy `::-webkit-scrollbar` pseudo-elements.
* The sizes and background colors in the fallback pseudo-elements match the intended standard properties.
* The fallback includes basic `::-webkit-scrollbar` dimensions (e.g., `width` or `height`) so the scrollbar renders its colors in webkit browsers.
* The fallback `::-webkit-scrollbar` styling is conditionally applied within an `@supports not (scrollbar-color: auto)` or equivalent feature query to prevent overriding modern properties.
* The thumb color of each `scrollbar-color` value has a contrast ratio of at least 3:1 against its track color.
