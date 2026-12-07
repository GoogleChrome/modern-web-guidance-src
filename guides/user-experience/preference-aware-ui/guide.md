---
name: preference-aware-ui
description: Respect the user's color theme, reduced motion, text size, locale, and data-saving preferences.
web-feature-ids:
  - prefers-color-scheme
  - color-scheme
  - light-dark
  - prefers-reduced-motion
  - meta-text-scale
  - intl
  - network-information
  - savedata
---

# Respect user preferences

Users set their color scheme, motion, text size, language, and data-saving preferences once, in the OS or browser. Read these signals at runtime instead of shipping one fixed experience.

## Implementation

### Follow the system color scheme

Follow the user's system color scheme by default. Declare `<meta name="color-scheme" content="light dark">` in `<head>` so the browser themes the canvas, scrollbars, and form controls before your CSS loads, and set `color-scheme: light dark` on `:root`. Give every custom background, text, and border color a dark-mode value with `light-dark()` color tokens (colors only; see the caveats in the guides below).

- In both schemes, keep text at least 4.5:1 against its background (3:1 for large text) and keep dark-mode backgrounds dark enough that white text has more contrast than black text (WCAG 1.4.3).
- Most sites don't need a persistent theme toggle in the header or navigation; if users need an override, put it on a settings surface. An override must include a way back to following the system preference, and must restore a saved choice with a small classic inline `<script>` in `<head>` (not `defer` or `type="module"`) so it applies before `body` renders. For the data model, the CSS mapping, and persistence, see {{ GUIDE_REF("dark-mode-toggle") }}.
- For page-wide color tokens, dark-mode images, and customizing browser UI, see {{ GUIDE_REF("dark-mode") }}.
- For subtrees that need a fixed color scheme regardless of the page default (and how inherited color tokens resolve inside them), see {{ GUIDE_REF("component-specific-light-dark-theme") }}.
- For text and UI contrast requirements, Forced Colors Mode, and `prefers-contrast`, see {{ GUIDE_REF("color") }}.

### Reduce motion on request

Handle `prefers-reduced-motion` per component instead of with a global reset. CSS media queries update on their own; in JavaScript, also handle the `change` event of `matchMedia('(prefers-reduced-motion: reduce)')`.

- Start with static or gentle feedback (such as opacity fades) by default, and opt in to spatial motion (`transform`, `translate`, `scale`, `rotate`) only under `prefers-reduced-motion: no-preference` (WCAG 2.3.3).
- Remove decorative movement when `reduce` matches, but slow down indicators that must keep showing activity (such as spinners or indeterminate progress bars) instead of stopping them.
- Pause autoplaying `<video>` elements when `reduce` matches, and autoplay video only when it's `muted`. Whatever the motion preference, give media and animations that start automatically and last more than 5 seconds, such as autoplaying video or carousels, a visible, keyboard-operable pause control; the `controls` attribute is enough for `<video>` (WCAG 2.2.2).
- For choosing between `no-preference` and `reduce` queries per component, see {{ GUIDE_REF("motion") }}.
- For multi-page view transitions and gating them on motion preference, see {{ GUIDE_REF("cross-document-transitions") }}.
- For single-page view transitions and their reduced-motion and focus rules, see {{ GUIDE_REF("same-document-transitions") }}.
- For a script that pauses autoplaying video under reduced motion, and for deferring offscreen media, see {{ GUIDE_REF("lazy-load-video-and-audio") }}.

### Follow the OS text-size preference

Opt in with `<meta name="text-scale" content="scale">` in `<head>`, size text and text-coupled spacing in `rem` or `em`, let text containers grow, and don't set `font-size` on `:root` or `html`, so text follows the operating system's text-size setting (WCAG 1.4.4); see {{ GUIDE_REF("respect-os-text-scale") }}.

### Format for the user's locale

Format numbers, currencies, and dates with `Intl` using `navigator.languages`, the user's preferred languages in order. DO NOT hardcode a locale such as `'en-US'` or build date strings by hand, and take currency codes from your data rather than the user's locale:

```js
const price = new Intl.NumberFormat(navigator.languages, { style: 'currency', currency: 'EUR' }).format(1234.5);
const date = new Intl.DateTimeFormat(navigator.languages, { dateStyle: 'medium' }).format(new Date());
```

### Save data when asked

When data saving is requested, avoid loading heavy, optional media:

- On the server, when the request has `Save-Data: on`, omit autoplaying videos, high-resolution imagery, and third-party embeds. Send `Vary: Save-Data` on responses that change with the header so caches don't serve the lighter page to everyone.
- In the browser, do not insert optional media when `navigator.connection.saveData` is true; feature detection is covered in Fallback strategies below.
- Set `preload="none"` and omit `autoplay` on optional `<video>` elements.

## Fallback strategies

### Text scale

{{ BASELINE_STATUS("meta-text-scale") }}

Browsers without support ignore the opt-in and render at their default font size; users can still zoom the page.

### Save-Data

{{ BASELINE_STATUS("savedata") }}
{{ BASELINE_STATUS("network-information", "api.Navigator.connection") }}

Detect the property before reading it, and treat missing support as "data saving off":

```js
const saveData = Boolean(navigator.connection?.saveData);
```

Browsers without support send neither signal, so they get the full page. To let those users save data too, optionally offer an in-page "lite mode" setting.
