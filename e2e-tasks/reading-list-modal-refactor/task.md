---
id: reading-list-modal-refactor
base_app: devtools-times
expected_guides:
  - dialog
  - light-dismiss-a-dialog
  - prevent-page-scroll-under-modal-dialog
  - animate-to-from-top-layer
should_activate: true
baseline_target: widely
origin: "Telemetry cluster: modal/dialog + scroll lock + backdrop dismiss + top-layer animation in React/Tailwind apps"
---
Refactor the Reading List flyout (`ReadingListButton.tsx` and `ReadingListFlyout.tsx`) so it behaves like a proper modal dialog: block interaction and background page scrolling while it's open, let users close it by clicking outside or pressing Escape, animate it smoothly when opening and closing, and ask for confirmation before removing a saved article. Keep the existing bookmarking and reading-list persistence working.
