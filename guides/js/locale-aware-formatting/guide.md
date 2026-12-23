---
name: locale-aware-formatting
description: Format numbers, dates, and other values for the user's preferred languages instead of hardcoding a locale.
draft: stub
web-feature-ids:
  - intl
  - intl-locale
  - intl-list-format
  - intl-plural-rules
  - intl-relative-time-format
---

# Locale-aware formatting

## Notes for guide authors

- **Core guidance**: Pass `navigator.languages` to `Intl` formatters (`NumberFormat`, `DateTimeFormat`, `ListFormat`, `RelativeTimeFormat`, `PluralRules`) instead of hardcoding a locale such as `'en-US'` or concatenating strings.
- **Data vs. locale**: Take currency codes, time zones, and units from your data, not from the user's locale.
- **Language of parts**: When the formatter's locale (`resolvedOptions().locale`) is in a different language from the page, set `lang` on the element holding the formatted text so screen readers pronounce it correctly (WCAG 3.1.2).
- **Once published**: replace the "Format for the user's locale" section in `guides/user-experience/preference-aware-ui/guide.md` with a `GUIDE_REF` to this guide.
