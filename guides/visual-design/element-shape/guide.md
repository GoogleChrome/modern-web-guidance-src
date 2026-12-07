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


## Polygons, including triangles, diamonds, slanted rectangles

Use `corner-shape: bevel` when `border-radius` when the polygon can be oriented so that every vertex lies on its bounding box (`rotate` can then restore the intended orientation). This covers all triangles, all convex quadrilaterals, and some convex polygons with 5–8 sides.
Use longhands to make complex `border-radius` more readable, and use logical properties (e.g. `border-start-start-radius`) if the shape should mirror in RTL.

Use `border-shape: polygon()` otherwise, or together with `round` for rounded polygons (which `corner-shape: bevel` cannot do).
Round polygon vertices with `polygon(round <length>, ...)`. This only allows a single radius value for all vertices. For different radii on different vertices, you would still need a `shape()` with `arc` segments for each vertex.

### Triangles

For a triangle with the base at the bottom, set the element's width to the base length and its height to the triangle's height, then position the apex along the top edge:

```css
--apex-x: 30%; /* apex position from the left, as a percentage of the base (0%–100%) */
border-top-left-radius: var(--apex-x) 100%;
border-top-right-radius: calc(100% - var(--apex-x)) 100%;
corner-shape: bevel;
```

`50%` gives an isosceles triangle. `0%` and `100%` give right triangles with the right angle at the bottom left and bottom right respectively. The apex cannot overhang the base, so for an obtuse triangle use its longest side as the base.

The element's aspect ratio (base / height) and the apex position together determine the triangle's shape.
E.g. `aspect-ratio: 2 / sqrt(3)` with `--apex-x: 50%` creates an equilateral triangle.

### Diamonds

Set the element's width and height to the lengths of the diagonals, then:

```css
border-radius: 50%;
corner-shape: bevel;
```

`aspect-ratio: 1` creates a perfect diamond.

### Slanted rectangles (parallelograms)

If the slant is known as a horizontal offset (how far the top edge is shifted relative to the bottom edge), use it directly as the horizontal radius:

```css
--slant-offset-x: 20px;
border-top-left-radius: var(--slant-offset-x) 100%;
border-bottom-right-radius: var(--slant-offset-x) 100%;
corner-shape: bevel;
```

If it is known as an angle, the offset also depends on the element's proportions. One way to pin those down is the ratio of the horizontal side to the slanted side:

```css
--angle: 60deg; /* acute interior angle */
--side-ratio: 2; /* horizontal side / slanted side */
--offset: calc(100% * cos(var(--angle)) / (var(--side-ratio) + cos(var(--angle))));

aspect-ratio: calc((var(--side-ratio) + cos(var(--angle))) / sin(var(--angle)));
border-top-left-radius: var(--offset) 100%;
border-bottom-right-radius: var(--offset) 100%;
corner-shape: bevel;
```

## Tickets or coupons

For uniform scoop edges on all four corners: Use a fixed `border-radius` with `corner-shape: scoop`.
For scoop cutouts in the middle of the left and right side, use `border-shape` like so:

```css
--ticket-scoop-radius: 1em;
border-shape: shape(
	from 0 0, hline to 100%,
	vline to calc(50% - var(--ticket-scoop-radius)),
	arc to 100% calc(50% + var(--ticket-scoop-radius)) of var(--ticket-scoop-radius) ccw,
	vline to 100%, hline to 0,
	vline to calc(50% + var(--ticket-scoop-radius)),
	arc to 0 calc(50% - var(--ticket-scoop-radius)) of var(--ticket-scoop-radius) ccw,
	close
);
```

## Arrows, chevrons, pointers

For a rectangle with one pointed end (e.g. tags, "next" buttons) and no rounding, use `corner-shape`:

```css
--slant-offset-x: 1em;
corner-shape: bevel;
border-top-right-radius: var(--slant-offset-x) 50%;
border-bottom-right-radius: var(--slant-offset-x) 50%;
```

You can combine this with `notch` corners on the other side to create an arrow shaft as well:

```css
--head-length: 1em;
--shaft-thickness: 40%; /* relative to the element's height */
--shaft-inset: calc((100% - var(--shaft-thickness)) / 2);

corner-shape: notch bevel bevel notch; /* top-left, top-right, bottom-right, bottom-left */
border-top-left-radius: calc(100% - var(--head-length)) var(--shaft-inset);
border-bottom-left-radius: calc(100% - var(--head-length)) var(--shaft-inset);
border-top-right-radius: var(--head-length) 50%;
border-bottom-right-radius: var(--head-length) 50%;
```

If rounding is desired, and/or a notch at the back, use `border-shape` instead:

```css
--slant-offset-x: 1em;
--radius: 0.2em;
border-shape: polygon(
	round var(--radius),
	0 0,
	calc(100% - var(--slant-offset-x)) 0,
	100% 50%,
	calc(100% - var(--slant-offset-x)) 100%,
	0 100%,
	var(--slant-offset-x) 50% /* notch at the back; omit this vertex for a flat back */
);
```

Note that `round` will round every vertex, including the tip and the inside of the notch. If only some corners should be rounded, that does need `shape()` with `arc` commands for the rounding.

If the notch is vertical, a similar technique can produce a ribbon shape.

## Speech bubbles

Draw the bubble and its tail as a single path with `border-shape: shape()`: a rounded rectangle with the tail's three points spliced into one edge.
Do NOT draw the tail as a separate closed path. The border is drawn around each path separately, so the outlines would cross where the tail meets the body.

Express the tail relative to its own base, so that moving it along the edge does not change its shape:

```css
--radius: 1em;
--tail-width: 2em; /* width of the tail's base */
--tail-height: 1.5em; /* how far the tip protrudes */
--tail-position: 30%; /* center of the tail's base along the edge */
--tail-skew: -1em; /* offset of the tip from the center of the base; 0 for a symmetric tail */
--body-bottom: calc(100% - var(--tail-height));
/* Keeps the tail's base clear of the rounded corners */
--tail-x: clamp(var(--radius) + var(--tail-width) / 2, var(--tail-position), 100% - var(--radius) - var(--tail-width) / 2);

padding-block-end: calc(1em + var(--tail-height)); /* regular padding + room for the tail */
border-shape: shape(
	from var(--radius) 0,
	hline to calc(100% - var(--radius)),
	arc to 100% var(--radius) of var(--radius) cw,
	vline to calc(var(--body-bottom) - var(--radius)),
	arc to calc(100% - var(--radius)) var(--body-bottom) of var(--radius) cw,
	/* Tail */
	hline to calc(var(--tail-x) + var(--tail-width) / 2),
	line to calc(var(--tail-x) + var(--tail-skew)) 100%,
	line to calc(var(--tail-x) - var(--tail-width) / 2) var(--body-bottom),
	/* End tail */
	hline to var(--radius),
	arc to 0 calc(var(--body-bottom) - var(--radius)) of var(--radius) cw,
	vline to var(--radius),
	arc to var(--radius) 0 of var(--radius) cw,
	close
);
```

For a tail on a different side, splice the same three points into that edge instead, and move the extra padding to that side.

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
