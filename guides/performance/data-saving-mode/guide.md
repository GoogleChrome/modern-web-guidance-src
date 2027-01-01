---
name: data-saving-mode
description: Serve a lighter page with less optional media when the user asks the browser to save data.
draft: stub
web-feature-ids:
  - savedata
  - network-information
---

# Data-saving mode

## Notes for guide authors

- **Server**: When the request has `Save-Data: on`, serve lower-resolution images (keeping their `alt` text) and replace autoplaying video and third-party embeds with a control that loads them on request. Send `Vary: Save-Data`.
- **Browser**: Check `navigator.connection?.saveData` before inserting optional media or starting script-driven prefetching, and treat missing support as "data saving off".
- **No signal**: Browsers without support send neither signal; optionally offer a data-saving setting in the page.
- **Once published**: replace the "Save data when asked" section in `guides/user-experience/preference-aware-ui/guide.md` with a `GUIDE_REF` to this guide.
- **Related**: link to `guides/performance/lazy-load-video-and-audio/guide.md` for deferring media.
