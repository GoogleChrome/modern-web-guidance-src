---
name: slider
description: Style a native range slider with custom track, thumb, fill, and focus states, or configure tick marks, non-linear steps, and vertical orientation.
web-feature-ids:
  - accent-color
  - input-range
  - appearance
  - progress-function
  - attr
  - dir-pseudo
  - datalist
  - vertical-form-controls
# later: ::slider-thumb, ::slider-track, ::slider-fill
guides:
  - slider-tooltip
  - brand-consistent-forms
---

# Brand-Consistent Range Slider

## Use the native range input

Use a labeled `<input type="range">` rather than recreating a slider with `<div>` elements or custom pointer handlers. The native control preserves keyboard and pointer interaction, touch behavior, and accessibility support. Configure `min`, `max`, `step`, and `value` for the use case.

```html
<label for="range-slider">Volume</label>
<input type="range" id="range-slider" value="70"/>
```

If the value requires a formatted label or unit, expose it in ordinary DOM content and update `aria-valuetext` when changed. Do not use `::before` or `::after` on slider pseudo-elements, as generated content on form controls is not interoperable. If a tooltip that follows the thumb is required, anchor it to the thumb with CSS anchor positioning; see {{ GUIDE_REF("position-aware-tooltips") }} for tooltips that stay correctly oriented when they flip.

## Choose the styling approach

For simple color customization, use {{ GUIDE_REF("brand-consistent-forms") }} and retain the browser’s native rendering:

```css
input[type="range"] {
  accent-color: var(--brand-color);
}
```

`accent-color` is not a complete slider styling API. Its effect on the thumb, track, and fill is user-agent-dependent. Use the pseudo-elements below when the track, thumb, dimensions, shape, or fill must be controlled.

## Style the track and thumb

Reset default OS styling with `appearance: none`, `margin: 0`, and `border: 0`. To normalize cross-browser rendering, declare WebKit and Firefox pseudo-elements in separate rule blocks, and center the WebKit thumb using `margin-block: calc((var(--slider-track-size) - var(--slider-thumb-size)) / 2)` (Firefox centers the thumb automatically). Keep consumer-facing values as custom properties on the input so themes do not target pseudo-elements directly.

```css
input[type="range"] {
  --slider-track-size: 0.5rem;
  --slider-thumb-size: 1.25rem;
  --slider-track-radius: 999px;
  --slider-thumb-radius: 50%;
  --slider-track-color: #d9d9d9;
  --slider-fill-color: #06c;
  --slider-thumb-color: var(--slider-fill-color);
  --slider-direction: to right;

  /* reverse gradient direction for right-to-left layouts */
  &:dir(rtl) {
    --slider-direction: to left;
  }

  /* Read min and max from attributes; --control-value is synced by the script below. */
  --attr-min: attr(min type(<number>), 0);
  --attr-max: attr(max type(<number>), 100);
  --control-value: attr(value type(<number>), 50);
  --slider-progress: calc(
    progress(var(--control-value), var(--attr-min), var(--attr-max)) * 100%
  );

  appearance: none;
  display: flex;
  align-items: center;
  inline-size: 100%;
  block-size: 2.5rem; /* Preserve a generous interaction area. */
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  cursor: pointer;
}

/* WebKit/Blink. */
input[type="range"]::-webkit-slider-runnable-track {
  inline-size: 100%;
  block-size: var(--slider-track-size);
  border: 0;
  border-radius: var(--slider-track-radius);
  background: linear-gradient(
    var(--slider-direction),
    var(--slider-fill-color) var(--slider-progress),
    var(--slider-track-color) var(--slider-progress)
  );
}

input[type="range"]::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  inline-size: var(--slider-thumb-size);
  block-size: var(--slider-thumb-size);
  margin-block: calc(
    (var(--slider-track-size) - var(--slider-thumb-size)) / 2
  );
  border: 0;
  border-radius: var(--slider-thumb-radius);
  background: var(--slider-thumb-color);
}

/* Firefox. */
input[type="range"]::-moz-range-track {
  inline-size: 100%;
  block-size: var(--slider-track-size);
  border: 0;
  border-radius: var(--slider-track-radius);
  background: var(--slider-track-color);
}

input[type="range"]::-moz-range-progress {
  block-size: var(--slider-track-size);
  border-radius: var(--slider-track-radius);
  background: var(--slider-fill-color);
}

input[type="range"]::-moz-range-thumb {
  inline-size: var(--slider-thumb-size);
  block-size: var(--slider-thumb-size);
  border: 0;
  border-radius: var(--slider-thumb-radius);
  background: var(--slider-thumb-color);
}
```

Ensure the track color has a contrast of at least `3:1` with the background color.

Always provide a visible keyboard focus indicator after removing the native appearance. Ensure the focus indicator has a contrast of at least `3:1` with the background color or the adjacent track. Do not use color alone:

```css
input[type="range"]:focus-visible {
  outline: 2px solid var(--slider-fill-color);
  outline-offset: 4px;
}
```

## Style the active track

When the filled portion of the track is styled differently from the unfilled track, Firefox exposes it via `::-moz-range-progress`. WebKit/Blink do not provide an equivalent pseudo-element, so sync the live input value to `--control-value` on `input` events:

```js
const slider = document.querySelector('#range-slider');

function syncSliderValue() {
  slider.style.setProperty('--control-value', slider.value);
}

syncSliderValue();
slider.addEventListener('input', syncSliderValue);
```

## Add native tick marks

Link `<input type="range">` to a `<datalist>` with the `list` attribute when a slider needs tick marks or pointer snap stops at key values. Keep `min`, `max`, and `step` configured on the `<input>`, because `list` adds visual ticks and pointer attraction without restricting keyboard step increments.

```html
<label for="speed-slider">Playback speed</label>
<input
  type="range"
  id="speed-slider"
  min="0.5"
  max="2"
  step="0.25"
  value="1"
  list="speed-ticks"
/>
<datalist id="speed-ticks">
  <option value="0.5" label="0.5x"></option>
  <option value="1" label="1x"></option>
  <option value="1.5" label="1.5x"></option>
  <option value="2" label="2x"></option>
</datalist>
```

Setting `appearance: none` suppresses the browser's built-in tick marks, and browsers are not required to render `<option label>` text on range inputs. Retain native rendering (`accent-color` without `appearance: none`) if built-in tick marks are required, or render visible scale labels in ordinary HTML alongside the input (adding `aria-hidden="true"` to purely decorative tick marks).

## Map non-linear ranges

For logarithmic scales (such as audio frequency or zoom) or irregular custom stops, keep the `<input type="range">` linear over integer steps and map `slider.value` in JavaScript. Keeping the input linear preserves native keyboard stepping, pointer dragging, and proportional CSS `--slider-progress` fills without custom pointer handlers.

Update both a visible `<output>` (with `aria-live="off"` so its implicit live region does not double-announce updates while keeping the readout readable in browse mode) and `aria-valuetext` on load and on `input` so assistive technology announces the mapped value and unit rather than the raw index:

```html
<label for="freq-slider">Cutoff frequency</label>
<output id="freq-output" for="freq-slider" aria-live="off">632 Hz</output>
<input
  type="range"
  id="freq-slider"
  min="0"
  max="100"
  step="1"
  value="50"
  aria-valuetext="632 Hz"
/>
```

```js
const freqSlider = document.querySelector('#freq-slider');
const freqOutput = document.querySelector('#freq-output');
// Example frequency bounds; replace with your domain range or a discrete stops array.
const MIN_HZ = 20;
const MAX_HZ = 20000;

function syncFrequency() {
  const min = Number(freqSlider.min || 0);
  const max = Number(freqSlider.max || 100);
  const ratio = (Number(freqSlider.value) - min) / (max - min);
  const hz = Math.round(MIN_HZ * (MAX_HZ / MIN_HZ) ** ratio);
  const label = `${hz} Hz`;

  freqOutput.value = label;
  freqSlider.setAttribute('aria-valuetext', label);
  // Keep custom-track fill aligned with the linear thumb position.
  freqSlider.style.setProperty('--control-value', freqSlider.value);
}

syncFrequency();
freqSlider.addEventListener('input', syncFrequency);
```

For discrete custom steps (e.g., `[10, 50, 100, 500, 1000]`), set `min="0"`, `max` to `stops.length - 1`, and `step="1"`, then read `stops[Number(slider.value)]`. If submitted in a `<form>`, sync the mapped value to an `<input type="hidden" name="...">` on load and on `input`, and omit `name` from the linear range input.

## Orient a slider vertically

Apply CSS `writing-mode: vertical-lr` with `direction: rtl` so the slider runs bottom (`min`) to top (`max`); under `vertical-lr` with default `ltr` direction, `min` sits at the top. **Do not** use the removed non-standard `appearance: slider-vertical` (`-webkit-appearance: slider-vertical`) or the legacy `orient="vertical"` attribute.

```css
input[type="range"].vertical {
  writing-mode: vertical-lr;
  direction: rtl; /* Reverse flow so min sits at the bottom and max at the top. */
  inline-size: 12rem; /* Vertical length in vertical writing mode; example value. */
  block-size: 2.5rem; /* Horizontal touch-target width. */
  --slider-direction: to top; /* Point custom-track fill upward when appearance: none is used. */

  &:dir(rtl) {
    --slider-direction: to top;
  }
}
```

## Limitations

- Do not combine WebKit and Firefox pseudo-selectors into a single comma-separated list (e.g. `::-webkit-slider-thumb, ::-moz-range-thumb`); browsers drop the entire rule if an unrecognized vendor pseudo-element is encountered.

## Fallbacks

{{ FEATURE_FALLBACKS("accent-color") }}

### Fallbacks & browser support for `progress()` and `attr()`

{{ BASELINE_STATUS("progress-function") }}

When `progress()` is unsupported, compute `--slider-progress` with `calc()`:

```css
@supports not (opacity: progress(1, 0, 100)) {
  input[type="range"] {
    --slider-progress: calc(
      (var(--control-value) - var(--attr-min)) /
      (var(--attr-max) - var(--attr-min)) * 100%
    );
  }
}
```

{{ BASELINE_STATUS("attr") }}

When typed `attr()` is unsupported, sync `--attr-min` and `--attr-max` from the input's `min` and `max` attributes in JavaScript:

```js
function syncSliderValue() {
  slider.style.setProperty('--attr-min', slider.min || 0);
  slider.style.setProperty('--attr-max', slider.max || 100);
  slider.style.setProperty('--control-value', slider.value);
}
```

### Fallbacks & browser support for `<datalist>` tick marks

{{ BASELINE_STATUS("datalist") }}

`<datalist>` tick marks are progressive enhancement: browsers without support (and sliders using `appearance: none`) still render a functional, accessible `<input type="range">` without visual ticks. When visible scale markers or tick labels are required regardless of support or custom styling, render them in ordinary HTML beside the input.

### Fallbacks & browser support for vertical sliders

{{ BASELINE_STATUS("vertical-form-controls") }}

{# Note: BCD marks `css.properties.direction.vertical_slider_direction` as partial in Firefox (120+) and Safari (16.5+) because they only support `direction` on vertical range sliders, not `<meter>`/`<progress>`; for `<input type="range">` specifically, `writing-mode: vertical-lr; direction: rtl;` works across all four engines. #}

`@supports (writing-mode: vertical-lr)` cannot detect vertical slider support because `writing-mode` existed for text layout before form controls honored it. Browsers without vertical form control support gracefully degrade to a horizontal `<input type="range">`, so avoid layouts that break if the control stays horizontal, and do not fall back to removed `appearance: slider-vertical` or `orient="vertical"`.

{#
## Future standard pseudo-elements

CSS Forms Level 1 specifies standard `::slider-track`, `::slider-thumb`, and
`::slider-fill` pseudo-elements, alongside the `control-value()` function to
query live slider values directly in CSS without JavaScript syncing. When
browser support matures, prefer these native primitives over vendor
pseudo-elements and script-driven CSS custom properties.
#}
