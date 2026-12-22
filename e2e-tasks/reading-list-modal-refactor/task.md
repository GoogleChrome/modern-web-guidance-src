---
id: reading-list-modal-refactor
base_app: devtools-times
expected_guides:
  - dialog
  - light-dismiss-a-dialog
  - prevent-page-scroll-under-modal-dialog
  - animate-to-from-top-layer
baseline_target: widely
origin: "v0 prototype (agent-drafted; telemetry sourcing TBD)"
---
Refactor the Reading List flyout (`ReadingListButton.tsx` and `ReadingListFlyout.tsx`) into a proper modal dialog with a smooth open/close transition and a confirmation step before removing a saved article. Keep existing bookmarking and reading-list persistence working.
