---
id: article-reading-perf-and-typography
base_app: devtools-times
expected_guides:
  - optimize-image-priority
  - defer-rendering-heavy-content
  - scroll-progress-indicator
  - visually-stable-font-fallbacks
  - improve-text-layout-and-legibility
should_activate: true
baseline_target: widely
origin: "Telemetry cluster: LCP image priority + off-screen rendering deferral + scroll progress bar + web font CLS + text wrapping on article pages"
---
Improve the loading performance and reading experience on article pages (`articles/[slug].astro`):
- Make sure the main article hero photo loads as high priority, while below-the-fold related article images and heavy lower-page sections don't slow down initial render.
- Add a subtle reading progress bar pinned to the top of the viewport that tracks how far through the article the reader has scrolled (respecting reduced-motion preferences).
- Reduce layout shift when our custom headline web font (`Grenze`) loads, and improve line wrapping on article headlines and body paragraphs so there aren't awkward single-word last lines.
