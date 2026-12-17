---
name: live-list-filtering
description: Narrow a list of items, such as select options, table rows, or cards, to those matching what the user types, updating the results as they type.
draft: stub
web-feature-ids:
  - highlight
  - intl
guides:
  - highlight-text-ranges
---

- UX best practices for the interaction
  - Debouncing?
- good defaults and considerations for the search algorithm (case- and diacritic-insensitive matching, fuzziness, ranking)
- empty state
- using the CSS highlight API to highlight matches (highlight-text-ranges guide).
- handle this in a way that works both for DOM-based cases and frameworks where what is filtered is data, and the DOM is a function of state
- Caveats around handling remote results (e.g. abort stale requests, loading state)
- Challenges:
  - Highlight offsets: matching on normalized text while highlighting the original text
- Do not prescribe a specific way to manage state, make sure the guide works for both vanilla and frameworks
