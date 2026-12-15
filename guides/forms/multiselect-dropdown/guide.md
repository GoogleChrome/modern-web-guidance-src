---
name: multiselect-dropdown
description: Let users pick several options from a dropdown list that stays compact when closed and shows what is currently selected.
draft: stub
web-feature-ids:
  - popover
  - anchor-positioning
  - tmp-customizable-select-listbox # maybe. Needs research.
guides:
  - multi-value-token-field
  - viewport-aware-dropdowns
  - checkbox # for styling
---

- Not a bare `<select multiple>`, which is an always-open listbox with no closed state (future: `<select multiple size=1>` will do this).
- Markup: checkboxes in a popover vs a customizable `<select multiple>` listbox in a popover. Is the latter worth it?
- Closed state: how to show the selection, and how to pick:
  - Tokens (see multi-value-token-field)
  - Comma-separated labels
  - A count ("3 selected")
  - Hybrid: First N options shown as tokens, the rest summarized as a count
- UX considerations:
  - Does the popup close after each pick? If not, what closes it? (probably depends on how likely multiple selections are)
  - Select all / clear all: when are they worth it? Link to `checkbox-group` guide perhaps.
  - Should selected options move to the top, or keep their order?
  - What happens when the closed control overflows?
- Form submission of multiple values
