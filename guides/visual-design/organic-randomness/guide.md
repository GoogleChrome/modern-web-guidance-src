---
name: organic-randomness
description: Make repeated elements or patterns look natural by introducing organic randomness to certain style properties (e.g. rotation, size, shape, color) without visible repetition.
draft: stub
web-feature-ids:
  - random-function
  - registered-custom-properties
  - nth-child
  - sibling-count
  - round-mod-rem
  - abs-sign
  - trig-functions
---

# Organic randomness

Repeated elements with identical styles look mechanical. Small, unpredictable differences between them (a slightly different tilt, size, shape, or tint) can make a design feel more natural and give an organic, handmade feel.

For regular progressions across siblings (color spectrums, fans, staggered delays), see {{ GUIDE_REF("dynamic-sibling-styling") }} instead.

## What to vary, and how much

- Vary properties that do not affect layout (`rotate`, `scale`, `translate`, `border-radius`, colors, `animation-delay`, `animation-duration`), so that the variation cannot cause wrapping, overflow or misalignment.
- Keep ranges small and centered on the designed value (e.g. a few degrees, a few percent). The variation should read as texture; no single element should stand out.
- Varying two or three independent properties slightly instead of one property a lot can produce better results.
- For anything that carries meaning or affects legibility (e.g. status colors, text contrast, reading order), ensure that the entire range remains within acceptable limits.

## Implementation

Use `random()` for numeric values and anything that can be reduced to them (e.g. color hues, background sizes/positions, etc).
For picking values from a fixed set, use `:nth-child()` cycles with prime periods to avoid visible repetition (Cicada principle).
Similarly, for background patterns, use prime tile sizes to avoid visible repetition seams.

## Numeric values: `random()`

Each element gets its own value, and so does each `random()` function:

```css
/* Example ranges */
scale: random(0.9, 1.1);
rotate: random(0turn, 0.75turn, 0.25turn); /* with step */
```

DO NOT use `random()` for anything that needs to be the same across loads. Values are regenerated on every page load and there is no way to provide a seed.

### Using the same random value more than once

By default, every `random()` function produces its own value, even when it comes from the same custom property: storing `random()` in a custom property does NOT store its result, and every `var()` reference produces a different value.

To use one random value in several places, or to derive related values from it, give the function a name and scope it to the element. All `random()` functions with the same name then produce the same value on that element:

```css
.sticker {
	/* The name can be any dashed ident; element-scoped makes the value differ per element */
	--tilt: random(--tilt element-scoped, -4deg, 4deg);
	rotate: var(--tilt);
	/* The shadow shifts in the opposite direction, so it appears to stay put */
	box-shadow: calc(var(--tilt) / 1deg * -1px) 4px 8px rgb(0 0 0 / 0.2);
}
```

DO NOT omit `element-scoped`: a name on its own is shared by the whole page, so every element would get the same value.

Alternatively, register the custom property (`@property` with a specific `syntax` such as `"<angle>"`). `random()` is then resolved once, where the property is declared, so no name is needed. Prefer registration when:

- Descendants also need the element's value: the resolved result is what inherits.
- The design needs a static value when `random()` is not supported: the `initial-value` is used automatically.

DO NOT use `random()` in the `initial-value` of a registered property: it is invalid there (not computationally independent).

### Example: organic blobs

A blob is an element whose corner radii are irregular, but still add up to `100%` along each side so that the curves meet without straight segments.
That requires each random value to be used twice (once as is, once subtracted from `100%`).

We register the custom properties since each value needs to be used twice across two properties.
We can also use an element-scoped key, but registration also gives us a fallback value for free.

```css
/* Same for --blob-right, --blob-bottom, --blob-left */
@property --blob-top {
	syntax: "<percentage>";
	inherits: false;
	initial-value: 30%; /* Use a different initial value for each property, e.g. 35%, 40%, 45% */
}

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

## Values from a fixed set: `:nth-child()` cycles with prime periods

To pick each element's value from a list (e.g. brand colors), write one rule per value, each matching every Nth element, where every N is a different prime number.
The cycles drift in and out of phase with each other, so the combined sequence only repeats after the product of the periods (2 × 3 × 5 × 7 = 210 elements below):

```css
.tile {
	background: var(--color-1);
}

.tile:nth-child(2n) {
	background: var(--color-2);
}

.tile:nth-child(3n + 1) {
	background: var(--color-3);
}

.tile:nth-child(5n + 2) {
	background: var(--color-4);
}

.tile:nth-child(7n + 4) {
	background: var(--color-5);
}
```

- Order the rules from the shortest period to the longest. Later rules win where cycles overlap, so the rarest values are never hidden by more frequent ones.
- Use a different offset (the `+ b` part) in each rule, so that the cycles do not all start on the same element.
- For more variety, let different cycles set different properties (e.g. one set of cycles for the color, another for the rotation). Their combinations multiply.
- If other elements are mixed in among the siblings, count only the relevant ones: `:nth-child(3n + 1 of .tile)`.

Unlike `random()`, the result is the same on every page load.

## Non-repeating background patterns

The same idea makes a tiled background look non-repeating: stack several semi-transparent layers whose tile sizes are different prime numbers. The combined pattern only repeats after the product of the sizes (29 × 37 × 53 = 56,869px below), even though each image is tiny:

```css
.surface {
	/* Example stripes; any small semi-transparent tiles work */
	background:
		linear-gradient(90deg, rgb(255 255 255 / 0.1) 50%, transparent 0) 0 0 / 29px,
		linear-gradient(90deg, rgb(255 255 255 / 0.15) 50%, transparent 0) 0 0 / 37px,
		linear-gradient(90deg, rgb(0 0 0 / 0.1) 50%, transparent 0) 0 0 / 53px,
		var(--surface-color);
}
```

## Fallbacks

Variation is usually an enhancement: without it, elements just look regular. Only add a fallback if the design depends on the irregularity.

### `random()`

{{ BASELINE_STATUS("random-function") }}

If your Baseline target does not support `random()` and uniform elements are acceptable, no fallback is needed:

- A declaration that uses `random()` directly is ignored, so declare the regular value first (or rely on the default).
- A registered custom property set to `random()` falls back to its `initial-value` (e.g. a static blob).
- An unregistered custom property set to `random()` does NOT fall back to an earlier declaration of the same property. Declarations that reference it become invalid and revert to their initial or inherited value (e.g. no rotation). If that is not acceptable, register the property, or declare a static value first and move the `random()` version inside `@supports (rotate: random(0deg, 1deg))`.

If the variation is essential, derive a pseudo-random value from the element's position among its siblings instead, and use `random()` only where it is supported:

```css
.sticker {
	/* Pseudo-random number between 0 and 1 that differs for each sibling */
	--unit: mod(sin(sibling-index() * 12.9898) * 43758.5453, 1);
	rotate: calc(-4deg + var(--unit) * 8deg); /* -4deg to 4deg */

	@supports (rotate: random(0deg, 1deg)) {
		--unit: random(--unit element-scoped, 0, 1);
	}
}
```

For several independent values on the same element, use a different multiplier inside `sin()` for each one (e.g. `78.233`, `39.346`).

If you want control over which elements differ, and by how much, combine on/off switches with prime periods instead. `1 - sign(mod(sibling-index(), N))` is `1` on every Nth sibling and `0` on the rest, like `:nth-child(Nn)` as a number:

```css
.sticker {
	--every-2nd: calc(1 - sign(mod(sibling-index(), 2)));
	--every-3rd: calc(1 - sign(mod(sibling-index(), 3)));
	--every-5th: calc(1 - sign(mod(sibling-index(), 5)));

	/* Example weights: each switch nudges the angle by a different amount */
	rotate: calc(-2deg + var(--every-2nd) * 3deg + var(--every-3rd) * 2deg - var(--every-5th) * 4deg);
}
```

This produces a handful of distinct values in an irregular order. The `sin()` version produces a different value for nearly every element.

### `sibling-index()`

{{ BASELINE_STATUS("sibling-count") }}

If your Baseline target does not support `sibling-index()` either, set the numeric value with `:nth-child()` cycles with prime periods, as described above for values from a fixed set:

```css
.sticker {
	--tilt: -2deg;
	rotate: var(--tilt);
}

.sticker:nth-child(2n) {
	--tilt: 3deg;
}

.sticker:nth-child(3n + 1) {
	--tilt: -4deg;
}

.sticker:nth-child(5n + 2) {
	--tilt: 1deg;
}
```

### `mod()` and `sign()`

{{ BASELINE_STATUS("round-mod-rem") }}

{{ BASELINE_STATUS("abs-sign") }}

Both are only used by the `sibling-index()` fallbacks. If your Baseline target does not support them, use the `:nth-child()` cycles above.

### Registered custom properties

{{ BASELINE_STATUS("registered-custom-properties") }}

If your Baseline target does not support registered custom properties, it does not support `random()` either. The custom properties are then invalid wherever they are used, so declare static values first and move the `random()` versions inside `@supports (rotate: random(0deg, 1deg))`.
