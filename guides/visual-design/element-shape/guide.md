---
name: element-shape
description: Give elements non-rectangular shapes such as triangles, circles, ellipses, polygons, and more, in a way that follows borders, shadows, and hit-testing.
web-feature-ids:
  - border-shape
  - corner-shape
  - border-radius
  - shapes-polygon-round
  - shape-function
  - random-function
draft: blocked
draft-reason: "See https://github.com/GoogleChrome/modern-web-guidance-src/pull/3647#pullrequestreview-6200326405"
---

# Non-rectangular element shapes

Shape the element itself with CSS instead of nesting extra elements, using images, or drawing SVG backgrounds. Pick the simplest tool that produces the outline, because only some tools also reshape the border and shadow.

For clipping or masking content without shaping the element's outline, including animated reveals and soft or textured edges, see {{ GUIDE_REF("complex-shapes") }}. For masked notches or knockout cutouts, see {{ GUIDE_REF("shaped-cutouts") }}.

## Notes that apply across all shapes

There are three properties that let us shape elements in non-rectangular ways: `corner-shape`, `border-shape`, and `border-radius`.
`border-shape` takes an arbitrary `<shape>` value (e.g. `shape()` or `polygon()`) and can only be combined with uniform, single-width, single-color borders.
There is also a form that takes two `<shape>` values, one for the inner border edge and one for the outer border edge.

`corner-shape` works together with `border-radius`: `border-radius` defines the sizing, while `corner-shape` defines the shape of the corners (`round` being the default).
Note that `corner-shape` allows different shapes per corner.

Unlike older methods based on `clip-path`, all three affect hit-testing, shadows, borders, outlines, etc.
Note that content inside the element is still laid out in a rectangular box and does not automatically conform to the element's non-rectangular shape. Give the shape enough padding to prevent overflow.

If a shape can be produced with either `corner-shape` or `border-shape` prefer the former.
It supports variable border widths & colors, has slightly wider browser support, and often produces the same result with less code.

`border-shape` can produce all shapes that `corner-shape` can, and more complex ones too.

## Circles, ellipses and other curved shapes

- Circle: `border-radius: 50%` with `aspect-ratio: 1`, so the computed width equals the height.
- Pill: `border-radius: calc(infinity * 1px)`, never a large fixed pixel value.
- Ellipse: `border-radius: 50%`; on a non-square element, this makes an ellipse.
- Soft, iOS-style rounded corners: `corner-shape: squircle`.

### Irregular blobs

Use irregular horizontal and vertical corner radii, with different percentages across each corner. Set them with slash syntax (`horizontal radii / vertical radii`) or the `border-*-radius` longhands. Ensure the radii along each side add up to `100%` so the curves meet without straight segments.

#### Optional: Introducing randomness across multiple blobs

While using the same hardcoded percentages can create organic-looking shapes, they all look the same. You can use `random()` to generate them per element.

Important: To ensure we get a different random value for each side, and that opponent sides add up to 100%, we need to use registered custom properties so that `random()` is resolved at the custom property declaration, not the `border-radius` one(s).

```css
/* Same for --blob-right, --blob-bottom, --blob-left` */
@property --blob-top {
	syntax: "<percentage>";
	inherits: false;
	initial-value: 30%; /* Use different initial values for each property, e.g. 35%, 40%, 45% */
}
```

Do NOT use `random()` in `initial-value`; it is not computationally independent, and is thus invalid.
Instead, use it directly on the element:

```css
.blob {
	--blob-top: random(25%, 75%);
	--blob-right: random(25%, 75%);
	--blob-bottom: random(25%, 75%);
	--blob-left: random(25%, 75%);

	border-top-left-radius: var(--blob-top) var(--blob-left);
	border-top-right-radius: calc(100% - var(--blob-top)) var(--blob-right);
	border-bottom-right-radius: calc(100% - var(--blob-bottom)) calc(100% - var(--blob-right));
	border-bottom-left-radius: var(--blob-bottom) calc(100% - var(--blob-left));
}
```


## Triangles, diamonds, slanted rectangles, and polygons

Use `corner-shape` when its corner geometry matches the intended outline; use `border-shape` with `polygon()` when you need to place polygon vertices directly. Borders, shadows, and outlines follow `corner-shape`.

- Triangle: use `corner-shape: bevel` when its geometry fits, or define the three vertices with `border-shape: polygon(50% 0, 0 100%, 100% 100%)`.
- Slanted tag or slanted rectangle: asymmetric radii on opposite corners (via `border-radius` shorthand or corner properties such as `border-start-start-radius` and `border-end-end-radius`) with `corner-shape: bevel`.
- Diamond: `border-radius: 50%` with `corner-shape: bevel`.
- Parallelogram or arrow/chevron point: `corner-shape: bevel` with a horizontal radius of the slant or point and a vertical radius of `100%` (slant) or `50%` (arrow), using logical corner properties so RTL mirrors. This keeps per-side border widths, colors, and styles.
- Octagon or chamfered box: a fixed `border-radius` with `corner-shape: bevel`.
- Ticket or coupon edges: `corner-shape: scoop` or `notch` with a fixed `border-radius`.

## Speech bubbles and custom outlines

Use `border-shape` with `polygon()` or `shape()` for outlines `corner-shape` can't make, such as speech bubbles with tails and notched ribbons. It shapes the border and `box-shadow` (an outer shadow is cast from the outer path) and clips overflow content to the inner shape, so keep a visible `border` or `box-shadow` on the element rather than relying on `clip-path`.

- Straight edges only (notched ribbons): `polygon()`. Any curves (speech bubbles with rounded corners, waves): `shape()`.
- Use percentages for proportional geometry and fixed lengths (such as tail height or notch depth) for details that shouldn't scale with the element. Combine them with `calc()` when the geometry needs both, for example `calc(100% - var(--notch-depth))` to keep a notch depth fixed as the element resizes.
- Put a value in a custom property only when it is reused, tuned per instance (for example tail height, notch size, or wave depth), or animated (register animated values with `@property` so they interpolate).
- Reserve space for protruding parts (such as a tail) with padding so text doesn't collide with them.
- `clip-path` clips the focus outline and ignores pointer events outside the shape.
- Don't translate a shaped element on hover, because the moving hit area causes missed clicks.

## Rounded polygons

- Use `border-shape` when the element's outline, border, and shadow should follow the shape.
- Use `clip-path` when clipping content is the goal.
- An element clipped with `clip-path` must not carry its own `box-shadow` because the clip cuts it off; put `filter: drop-shadow()` on a wrapping ancestor instead (`border-shape` reshapes `box-shadow` directly, and `filter: drop-shadow()` works on it too).
- Round polygon vertices with `polygon(round <length>, ...)` in `clip-path`.
- For a responsive curved cutout, use `clip-path: shape()` with percentage coordinates and reset `border-radius: 0` alongside the `shape()` declaration so fallback rounded corners don't interfere with the cutout.

## Fallbacks

Store the full outline in one custom property (for example `--badge-shape: polygon(...)`) and reuse it in both `border-shape` and the `clip-path` fallback so the two can't drift apart.

{{ BASELINE_STATUS("corner-shape") }}

Declare `corner-shape` directly after `border-radius` without an `@supports` wrapper, and keep the `border-radius` meaningful on its own because it is the shape unsupported browsers render. For `squircle` and `superellipse()`, plain rounded corners are an acceptable graceful degradation. If they are not acceptable (for example a diamond that would render as a circle), gate the shape-specific `border-radius` inside `@supports (corner-shape: bevel)` so unsupported browsers keep a safe default.

{# Maintainer note: a speculative `corner` shorthand (combining `border-radius` and `corner-shape`) ships in Chrome 160. It is not documented or in the spec, so it is deliberately left out. Revisit once it is specced. #}

When a design depends on distinct non-rounded silhouettes (`bevel`, `notch`, or `scoop`), recreate them inside `@supports not (corner-shape: squircle)`: reset `border-radius: 0`, set `border-color: transparent`, and clear `box-shadow: none` so the cutout doesn't slice them off without adding extra wrapper elements (if a shadow is essential and the shape only styles a background, clip or mask a `::before` pseudo-element and apply `filter: drop-shadow()` on the element itself). Parameterize horizontal and vertical corner radii with custom properties clamped via `min(<radius>, 50%)` so the primary `border-radius` and fallback match:

- `bevel` and `notch`: clip angled or stepped corner cutouts with `clip-path: polygon(...)` (and add a `:dir(rtl)` override when replicating logical corner properties such as slanted tags).
- `scoop`: cut concave corners with four corner `radial-gradient(ellipse var(--corner-x) var(--corner-y) at ..., transparent calc(100% - 1px), black 100%)` layers combined via `mask-composite: intersect` (`-webkit-mask-composite: source-in`).

{{ BASELINE_STATUS("border-shape") }}

If your Baseline target does not support `border-shape`, declare the `border-shape` outline inside `@supports (border-shape: circle(50%))` and provide a `clip-path` with the same outline inside `@supports not (border-shape: circle(50%))`. In the fallback, make the border color transparent, reset `border-radius: 0`, and clear `box-shadow: none` without adding extra wrapper elements (if a shadow is essential and the shape only styles a background, clip a `::before` pseudo-element and apply `filter: drop-shadow()` on the element itself). The fallback outline matches, but `clip-path` also clips the focus outline and ignores pointer events outside the shape.

```css
.badge {
  /* Example outline; one variable keeps border-shape and the clip-path fallback identical */
  --badge-shape: polygon(0 0, 88% 0, 100% 50%, 88% 100%, 0 100%, 12% 50%);
  border: 2px solid currentColor;
  box-shadow: 0 10px 18px rgb(0 0 0 / 0.2); /* Example values */
}

@supports (border-shape: circle(50%)) {
  .badge { border-shape: var(--badge-shape); }
}

@supports not (border-shape: circle(50%)) {
  .badge {
    border-color: transparent;
    border-radius: 0;
    box-shadow: none;
    clip-path: var(--badge-shape);
  }
}
```

{{ BASELINE_STATUS("shape-function") }}

If your Baseline target does not support `shape()`, gate the `shape()` cutout with `@supports (clip-path: shape(from 0% 0%, line to 100% 100%))` and use a `polygon()` with the same overall outline (straight edges instead of curves) outside it.

{{ BASELINE_STATUS("shapes-polygon-round") }}

If your Baseline target does not support rounded polygons, declare the plain `polygon()` first and the `polygon(round <length>, ...)` version inside `@supports (clip-path: polygon(round 10px, 0 0, 100% 0, 50% 100%))`. Unsupported browsers render sharp vertices as graceful degradation; if rounded vertices are required, use `clip-path: shape()` as a higher-fidelity fallback where supported.

{{ BASELINE_STATUS("random-function") }}

If the `random()` function isn't supported, the declarations will be ignored and the initial values will take effect, so they also double as fallbacks.
If randomness is essential, use JS `Math.random()` to generate the `--blob-top` etc values and set them on the element.
