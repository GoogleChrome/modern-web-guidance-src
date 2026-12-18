---
name: overflow-safe-masking
description: Mask an element without hiding its focus ring or anything else it paints outside its border box (shadows, badges, ribbons etc).
web-feature-ids:
  - masks
  - mask-border
---

# Overflow-Safe Masking

## Overview

Use this whenever the masked element can receive focus (links, buttons, scroll containers, anything with `tabindex`), paints outside its border box (`outline`, `box-shadow`), or when its exact identity and styling is unknown (e.g. in a utility class that can be applied to a variety of elements).
A regular mask hides all of that, so keyboard users lose the focus ring.
The fix is in the mask itself: no wrapper elements and no replacement focus styles.

## Keeping the focus ring visible

A mask hides everything its layers do not cover, and each layer is clipped to the border box by default. The element's own focus outline is painted outside the border box, so a regular mask hides it.

- DO NOT work around this by removing the outline, moving it to a wrapper, or replacing it with an inset indicator. Write the mask so that it leaves the outline alone.
- DO NOT just add `no-clip` to a regular mask. Its layers are either transparent outside the border box, or repeat there and bring a faded edge around to the opposite side. Both hide parts of the outline.
- Make the first mask layer fully opaque, unclipped, and subtract the layers below from it: `linear-gradient(white, white) no-clip subtract`. Everything outside the border box then stays visible.
- The layers below it paint what to *hide*, not what to show: the more opaque a layer is, the more it hides. A fade is a gradient that is `white` at the faded edge and `transparent` where the content is fully visible.
- Give each of those layers `no-repeat`, a position, and a size, so it covers only the area it hides.

## Example

{# Maintainer note: This is separate so that the section above can be transcluded into other guides without random examples getting in the way #}

```css
mask:
  /* Opaque everywhere, including outside the border box, minus the layers below */
  linear-gradient(white, white) no-clip subtract,
  /* What to hide: fades out the bottom 4rem (example value) of the element */
  linear-gradient(to bottom, transparent, white) bottom / 100% 4rem no-repeat;
```

## Existing masks

To keep a mask that paints what to show (e.g. an image), put two layers above it instead of rewriting it. The second layer inverts the mask within the border box, and the first inverts it back while keeping everything outside the border box visible.

```css
mask:
  linear-gradient(white, white) no-clip subtract,
  /* Clipped to the border box (the default), so only the box is inverted */
  linear-gradient(white, white) subtract,
  /* The existing mask, unchanged */
  url("shape.svg") center / contain no-repeat;
```

The outline still follows the border box, not the shape of the mask.

## Fallback strategies

{{ BASELINE_STATUS("masks", "css.properties.mask-clip.no-clip") }}

{# https://webkit.org/b/302080: WebKit parses `no-clip` but still clips mask layers to the border box. It does paint `mask-border` outside the border box. #}

If your Baseline target does not support `no-clip`, the fallback is one extra declaration with the same visual result. Add a `mask-border` that keeps a band around the border box visible:

```css
/* After the mask declaration: keeps a 1rem (example value) band around the border box visible */
mask-border: linear-gradient(white, white) 1 / 1rem / 1rem;
```

- Declare it unconditionally. DO NOT wrap it in `@supports (mask-clip: no-clip)` or its negation: browsers that do not apply `no-clip` still parse it, so the query cannot tell them apart.
- Put it after `mask`, because the `mask` shorthand resets `mask-border`.
- Use the same length for the width and the outset (the two `1rem` values). It MUST be at least as far as the element paints outside its border box: outline width plus offset, shadow offset plus blur plus spread, how far a badge sticks out. Anything further out is hidden.
- DO NOT add `fill`. Without it, the area inside the border box is left to the layers of `mask`.
- DO NOT add `-webkit-mask-box-image`. It fills the middle by default, which removes the mask.
- DO NOT add `-webkit-mask` declarations: every browser that supports `subtract` in `mask` supports it unprefixed.

{{ BASELINE_STATUS("mask-border") }}

This status does not matter here: `mask-border` is only needed in browsers that do not support `no-clip`, and those support it. Other browsers ignore the declaration.
