---
name: preference-aware-ui
description: Respect the user's color scheme, reduced motion, text size, locale, and data-saving preferences.
web-feature-ids:
  - intl
  - network-information
  - savedata
---

# Respect user preferences

Users set their color scheme, motion, text size, language, and data-saving preferences once, in the OS or browser. Read these signals at runtime instead of shipping one fixed experience.

- For following the user's light or dark color-scheme preference, see {{ GUIDE_REF("dark-mode") }}.
- For text and UI contrast in both color schemes, see {{ GUIDE_REF("color") }}.
- For respecting the user's reduced-motion preference, see {{ GUIDE_REF("motion") }}.
- For following the operating system's text-size setting, see {{ GUIDE_REF("respect-os-text-scale") }}.

## Implementation

### Format for the user's locale

Format numbers, currencies, and dates with `Intl` using `navigator.languages`, the user's preferred languages in order. DO NOT hardcode a locale such as `'en-US'` or build date strings by hand. If the formatter's locale (`resolvedOptions().locale`) is in a different language from the page, set `lang` to it on the element that holds the formatted text so screen readers pronounce it correctly (WCAG 3.1.2):

```js
const price = new Intl.NumberFormat(navigator.languages, { style: 'currency', currency: order.currency }).format(order.total);
const date = new Intl.DateTimeFormat(navigator.languages, { dateStyle: 'medium' }).format(new Date());
```

### Save data when asked

When data saving is requested, avoid loading heavy, optional media, but keep the content users need:

- On the server, when the request has `Save-Data: on`, serve lower-resolution images with the same `alt` text, and replace autoplaying videos and third-party embeds with a link or `<button>` that loads them on request. Send `Vary: Save-Data` on responses that change with the header so caches don't serve the lighter page to everyone.
- In the browser, when `navigator.connection.saveData` is `true`, insert optional media only after the user asks for it.
- For a `<video>` in static markup that you can't omit, set `preload="none"`, omit `autoplay`, and include `controls` so nothing downloads until the user presses play, including with the keyboard.

## Fallback strategies

### Save-Data

{{ BASELINE_STATUS("savedata") }}
{{ BASELINE_STATUS("network-information", "api.Navigator.connection") }}

Detect the property before reading it, and treat missing support as "data saving off":

```js
const saveData = Boolean(navigator.connection?.saveData);
```

Browsers without support send neither signal, so they get the full page. To let those users save data too, optionally offer a data-saving setting in the page.
