---
name: autocomplete-suggestions
description: Suggest completions for all or part of a text field's value as the user types, letting them accept a suggestion without leaving the field.
draft: stub
web-feature-ids:
  - popover
  - anchor-positioning
  - datalist
  - scroll-into-view
guides:
  - live-list-filtering
  - caret-anchored-popups
  - viewport-aware-dropdowns
---

- Not autofill. Owns the active option while focus stays in the text field. Ensure autofill popup never competes with autocomplete suggestions.
- Cases: whole-value suggestions, partial-value completion (e.g. email domains), trigger characters in a textarea (e.g. @).
- Esc to dismiss, Enter/Tab to accept, Up/Down Arrow keys to navigate. Ensure Enter never submits the form when an autocomplete suggestion is active.
- UX considerations.
  - It's often nice to preview what will be inserted if the user accepts the suggestion, but needs to be visually distinct from the existing text (e.g. grayed out)
  - Don't assume a single modality (e.g. users may switch from mouse to keyboard)
  - What to do on a phone where the on-screen keyboard shrinks the space for a popup?
- Markup: Explore `customizable-select-listbox` in a popup vs more traditional approaches. The former may not be worth it. Is what it gives us worth it? Can its `<option>`s work as an `aria-activedescendant` target while focus stays in the text field?

- Don't recommend datalist as a universal fallback. It only works for single line text fields, where it's the whole value, and where you want to insert the actual value and not the label.
- IME composition: don't filter or accept mid-composition.
