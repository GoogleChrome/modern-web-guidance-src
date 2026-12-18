---
name: multi-value-token-field
description: "Collect multiple values in a single field, such as tags or recipients, showing each entered value as a removable token (chip)."
draft: stub
web-feature-ids:
  - focusgroup
  - field-sizing
  - tmp-customizable-select-listbox # maybe. Needs research.
---

- Consumers: dropdown multiselect, tag-style combobox, recipient fields.
- UX considerations:
  - What should backspace do? Three dominant patterns, how to pick:
    - Remove the last chip
    - Make the last chip editable
    - Select the last chip
  - keyboard navigation among chips
  - Tension between the noise of showing X buttons at all times vs only showing them on hover and focus. If the latter, how to handle touch?
  - where does focus go after a removal?
  - how to handle overflow? (wrapping vs scrolling)
  - typed entry- new chip on enter/comma, dealing with pasted input
  - how to edit- double click, delete and retype, backspace (already mentioned)
  - dealing with duplicate entries
- form submission of multiple values
- Long shot: Would a `customizable-select-listbox` be useful here? Styled with the options as chips?
