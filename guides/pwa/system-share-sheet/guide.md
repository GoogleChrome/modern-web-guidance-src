---
name: system-share-sheet
description: Send text, links, and files from a web application to the operating system's share sheet with an accessible fallback when native sharing is unavailable.
web-feature-ids:
  - share
  - async-clipboard
  - dialog
guides:
  - dialog
  - copy-button
---

# Sharing content with the system share sheet

Hand off titles, text, links, and `File` attachments from a web application to any target application the user selects in the host operating system's native share sheet using `navigator.share()` and `navigator.canShare()`.

{# PENDING_GUIDE_REF: To register an installed web application as a share target that receives content from other applications, see {{ GUIDE_REF("os-content-sharing") }}. #}

## Implementation

### 1. Validate payloads and preserve transient user activation

`navigator.share()` requires a secure context (`https:` or `localhost`). Inside a cross-origin `<iframe>`, the embedding page must delegate permission with `allow="web-share"`.

* **MANDATORY — Do not `await` slow work before `navigator.share()`:** `navigator.share()` consumes transient user activation and rejects with `NotAllowedError` if activation expires while awaiting network fetches or canvas encoding. Pre-generate dynamic `File` attachments (such as summary card images) on load or debounced input so the click or submit handler calls `navigator.share()` immediately.
* **Omit empty fields from `ShareData`:** Include only populated `title`, `text`, `url`, and `files` properties. Passing `url: ""` resolves to the current document URL, and an empty `files: []` array can fail validation.
* **Validate URLs and check `navigator.canShare()`:** Parse candidate URLs with `new URL()` and include only valid `http:` or `https:` URLs. Feature-detect with `'share' in navigator` and `'canShare' in navigator`, and check `navigator.canShare(shareData)` when available. Only attempt to share a payload with at least one populated field.

### 2. Trigger `navigator.share()` and handle cancellation

* **Do not open the fallback UI on `AbortError` or `InvalidStateError`:** Closing the OS share sheet without picking a target rejects with `AbortError`, and calling `navigator.share()` while a share sheet is already open rejects with `InvalidStateError`. Do not treat `AbortError` as an error or open the fallback dialog when either happens; route other failures to the fallback UI.

For text and links, pass the prepared, non-empty `ShareData` to this function directly from the user gesture:

```js
export async function shareContent(shareData, statusEl, openFallbackDialog) {
  if (!('share' in navigator) || ('canShare' in navigator && !navigator.canShare(shareData))) {
    openFallbackDialog(shareData);
    return;
  }

  try {
    await navigator.share(shareData);
    statusEl.textContent = 'Shared with the system share sheet.';
  } catch (error) {
    if (error.name === 'AbortError') {
      statusEl.textContent = 'Sharing canceled.';
    } else if (error.name !== 'InvalidStateError') {
      openFallbackDialog(shareData);
    }
  }
}
```

To add file sharing, check `navigator.canShare({ files })` before calling `navigator.share()`. If `navigator.canShare()` is unavailable or rejects the files, open the fallback dialog instead: a browser may support sharing text and links but not files or specific MIME types.

## Fallback strategies

### Outbound sharing (`navigator.share()`)

{{ BASELINE_STATUS("share") }}

If your Baseline target does not support `navigator.share()`, or when `navigator.canShare()` rejects a payload (for example, `files` on desktop browsers that only share text and links), keep the share button enabled and open a native modal `<dialog>` (`showModal()`) with a clipboard copy button (via `navigator.clipboard.writeText()`), optional `mailto:` handoff, and per-file `<a download>` links whose object URLs are revoked when the dialog closes. This custom pattern provides **feature-detected graceful degradation** that completes the user's sharing task in every browser (see {{ GUIDE_REF("dialog") }} and {{ GUIDE_REF("copy-button") }}).

### Async Clipboard API

{{ BASELINE_STATUS("async-clipboard", "api.Clipboard.writeText") }}

`navigator.clipboard.writeText()` is Widely available, requires a secure context (`https:` or `localhost`), and can reject if clipboard access is denied. Render the shareable text and URL inside selectable elements (or a `readonly` `<input>`) alongside the copy button in the fallback `<dialog>` so users can select and copy manually when `navigator.clipboard.writeText()` rejects.
