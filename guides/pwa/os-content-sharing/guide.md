---
name: os-content-sharing
description: Integrate with the operating system's share sheet to send content from the web application and receive shared text, links, or files from other applications.
web-feature-ids:
  - share
  - app-share-targets
  - manifest
  - service-workers
  - indexeddb
  - async-clipboard
  - dialog
guides:
  - install-web-app
  - dialog
  - copy-button
---

# Sharing content with the operating system

Integrate with the host operating system's share sheet in either or both directions:

* **Outbound sharing (`navigator.share()` and `navigator.canShare()`):** Hand off titles, text, links, and `File` attachments from the page to any target application the user picks in the native share sheet.
* **Inbound sharing (`share_target` in the web app manifest):** Register an installed web application in the OS share sheet so other applications can send text, links, and files into it.

Implement only the direction(s) your application needs. Inbound `share_target` registration activates after the web app is installed; see {{ GUIDE_REF("install-web-app") }} for offering in-page installation. {# PENDING_GUIDE_REF: For opening associated local files from the OS file manager or handling custom URL schemes rather than the share sheet, see {{ GUIDE_REF("os-launch-and-file-handling") }}. #}

## Send content to the OS share sheet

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

## Receive shared content from other apps

### 1. Declare `share_target` in the web app manifest

Link a web app manifest (`<link rel="manifest" href="/manifest.webmanifest">`) with a stable `id`, `name`, `icons`, `start_url`, and standalone-compatible `display`. A manifest may declare at most **one** `share_target`, and its `action` URL must be same-origin and within the manifest's `scope`. {# PENDING_GUIDE_REF: For full manifest identity, icons, and display mode setup, see {{ GUIDE_REF("installable-web-app-metadata") }}. #}

Choose the HTTP method based on the accepted payload:

* **Text and links only (`"method": "GET"`):** Omit `enctype` (defaults to `application/x-www-form-urlencoded`). The browser opens `action` with `?title=…&text=…&url=…` query parameters and requires no Service Worker `POST` handler.
* **Files with optional text and links (`"method": "POST"`, `"enctype": "multipart/form-data"`):** Required whenever `params.files` is declared. Include **both** MIME types (or wildcards like `"image/*"`) and file extensions (like `".png"`) in `accept`, because some OS share sources match MIME types while others match extensions.

In the manifest's `"share_target"` entry, `"action"` (required) and `"params"` are set by your app: replace `"/?share-target"`, the parameter field names (`"title"`, `"text"`, `"url"`, `"files"`), and the `"accept"` list with your own route, form field names, and supported file types. For file shares, `"method": "POST"` and `"enctype": "multipart/form-data"` are fixed requirements:

```json
{
  "share_target": {
    "action": "/?share-target",
    "method": "POST",
    "enctype": "multipart/form-data",
    "params": {
      "title": "title",
      "text": "text",
      "url": "url",
      "files": [
        {
          "name": "files",
          "accept": ["image/*", ".png"]
        }
      ]
    }
  }
}
```

### 2. Intercept `POST` shares in a Service Worker

When `share_target` uses `POST`, register a Service Worker whose scope covers `share_target.action` (`if ('serviceWorker' in navigator) { navigator.serviceWorker.register('/sw.js'); }`) and intercept the `POST` navigation in its `fetch` event:

* **Activate promptly and store `File` payloads in IndexedDB before redirecting:** Call `self.skipWaiting()` on `install` and `self.clients.claim()` on `activate` so the Service Worker controls incoming shares immediately. During the `fetch` event for an incoming `POST` navigation, the destination window client does not exist yet, so `client.postMessage()` alone will drop data, and `File` blobs cannot be placed in URL query strings or `localStorage`. Save the parsed record (`title`, `text`, `url`, `files`, `receivedAt`) to IndexedDB, which stores `File` and `Blob` objects via structured clone and is shared between the Service Worker and window contexts.
* **Filter empty `File` placeholders:** `formData.getAll('files')` can return a 0-byte, empty-named `File` when an HTML `<form>` submits an unselected `<input type="file">`. Keep only entries with a non-empty name or non-zero size.
* **MANDATORY — Redirect with `303 See Other` (Post/Redirect/Get):** Return `Response.redirect(url, 303)` pointing to a clean `GET` URL (such as `/?shared=1`). Status `303` converts the navigation to `GET` so reloading the app never re-submits the `POST` payload or triggers form-resubmission prompts.

Define `saveIncomingShare(record)` in the Service Worker to add the record to an IndexedDB object store. Return a promise that resolves when the write transaction completes and rejects if it fails or is aborted.

```js
// sw.js — Service Worker intercepting POST multipart/form-data shares
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (
    url.origin === self.location.origin &&
    event.request.method === 'POST' &&
    url.searchParams.has('share-target')
  ) {
    event.respondWith(handleShareTarget(event.request));
  }
});

async function handleShareTarget(request) {
  const formData = await request.formData();
  const title = String(formData.get('title') ?? '').trim();
  const text = String(formData.get('text') ?? '').trim();
  const url = String(formData.get('url') ?? '').trim();

  // Ignore empty File placeholders from unselected <input type="file"> controls.
  const files = formData
    .getAll('files')
    .filter((entry) => entry instanceof File && (entry.size > 0 || entry.name !== ''));

  if (title || text || url || files.length > 0) {
    await saveIncomingShare({ title, text, url, files, receivedAt: Date.now() });
  }

  // MANDATORY: 303 See Other converts POST to GET so page reloads do not duplicate the share.
  return Response.redirect(new URL('/?shared=1', request.url).href, 303);
}
```

### 3. Consume, sanitize, and clean up incoming shares in the page

On page load, process incoming `GET` query parameters alongside any IndexedDB records written by the Service Worker:

* **Strip share query parameters with `history.replaceState()`:** After reading `?shared=1` or `?title=…&text=…&url=…`, remove those parameters from the address bar immediately so refreshing or bookmarking the page does not re-import the share.
* **Extract links embedded in `text`:** Many native apps leave `url` empty and append the shared link inside `text` (for example, `"Read this post https://example.com/article"`). When `url` is empty, extract an `http:` or `https:` URL from `text` rather than assuming `url` is always populated separately.
* **MANDATORY — Treat incoming shares as untrusted input:** Content comes from arbitrary external apps:
  * Render `title`, `text`, and file names with `textContent`—never `innerHTML`.
  * Validate incoming URLs with `new URL()` and only assign `http:` or `https:` URLs to `<a href>` (rejecting `javascript:`, `data:`, and `file:` schemes).

```js
export async function consumeUrlShareParams(saveShare, statusEl) {
  const url = new URL(location.href);
  const params = url.searchParams;
  const title = (params.get('title') ?? '').trim();
  const rawText = (params.get('text') ?? '').trim();
  const explicitUrl = (params.get('url') ?? '').trim();
  const hasGetShare = Boolean(title || rawText || explicitUrl);
  const fromPostRedirect = params.has('shared');

  if (hasGetShare) {
    // Extract an HTTP(S) link from text when the sending app omits the explicit url field.
    const match = explicitUrl ? null : rawText.match(/https?:\/\/[^\s<>")]+/i);
    const matchedUrl = match?.[0].replace(/[.,;:!?)\]]+$/, '') ?? '';
    let resolvedUrl = '';
    try {
      const parsed = new URL(explicitUrl || matchedUrl);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') resolvedUrl = parsed.href;
    } catch {}
    const text = matchedUrl && resolvedUrl ? rawText.replace(matchedUrl, '').trim() : rawText;
    await saveShare({ title, text, url: resolvedUrl, files: [], receivedAt: Date.now() });
  }

  if (hasGetShare || fromPostRedirect || params.has('share-target')) {
    for (const key of ['shared', 'share-target', 'title', 'text', 'url']) params.delete(key);
    // Clean the URL so reloading the page does not duplicate the incoming share.
    history.replaceState(null, '', `${url.pathname}${params.size ? `?${params}` : ''}${url.hash}`);
    if (hasGetShare || fromPostRedirect) statusEl.textContent = 'Received shared content.';
  }
}
```

## Fallback strategies

### Outbound sharing (`navigator.share()`)

{{ BASELINE_STATUS("share") }}

If your Baseline target does not support `navigator.share()`, or when `navigator.canShare()` rejects a payload (for example, `files` on desktop browsers that only share text and links), keep the share button enabled and open a native modal `<dialog>` (`showModal()`) with a clipboard copy button (via `navigator.clipboard.writeText()`), optional `mailto:` handoff, and per-file `<a download>` links whose object URLs are revoked when the dialog closes. This custom pattern provides **feature-detected graceful degradation** that completes the user's sharing task in every browser (see {{ GUIDE_REF("dialog") }} and {{ GUIDE_REF("copy-button") }}).

### Inbound share targets (`share_target`)

{{ BASELINE_STATUS("app-share-targets") }}

No polyfill can add an uninstalled or unsupported web app to the operating system's share sheet, so treat `share_target` as a **progressive enhancement** for installed apps and pair it with **in-app clipboard paste and file-import fallbacks** that feed into the same ingestion pipeline:

1. **Clipboard paste (`paste` event and Paste button):** Pair a `document` `paste` listener (ignoring editable controls) for <kbd>Ctrl</kbd>+<kbd>V</kbd> or <kbd>Cmd</kbd>+<kbd>V</kbd> with a dedicated Paste button calling `navigator.clipboard.read()` (falling back to `navigator.clipboard.readText()`), because touch devices without a hardware keyboard cannot trigger a document-level `paste` shortcut.
2. **In-app file picker (`<input type="file" multiple>`):** Provide a standard `<input type="file" multiple>` (with a matching `accept` list) that passes selected `File` objects directly into your `ingestSharedContent` handler when the OS share sheet cannot deliver files.
3. **Progressive installation:** Reveal an install button only when installation is supported so users on capable platforms can install the app and unlock OS share-sheet delivery (see {{ GUIDE_REF("install-web-app") }}).

```js
// In-page paste fallback when OS share_target is unavailable or uninstalled.
export function registerPasteFallback(ingestSharedContent) {
  document.addEventListener('paste', (event) => {
    if (event.target instanceof Element && event.target.closest('input, textarea, [contenteditable="true"]')) {
      return;
    }
    const dt = event.clipboardData;
    if (!dt) return;
    const text = dt.getData('text/plain') || '';
    const files = Array.from(dt.files || []);
    if (!text && files.length === 0) return;
    event.preventDefault();
    ingestSharedContent({ text, files });
  });
}
```

### Web app manifest

{{ BASELINE_STATUS("manifest") }}

If your Baseline target does not support web app manifests, browsers ignore `manifest.webmanifest` (including `share_target`) and open the application as a standard browser tab. Keep all outbound share controls and inbound paste or file-import flows available in regular browser tabs without gating functionality behind standalone display mode.

### Async Clipboard API

{{ BASELINE_STATUS("async-clipboard", "api.Clipboard.read") }}

`navigator.clipboard.writeText()` is Widely available, while `navigator.clipboard.read()` is Newly available; both require a secure context (`https:` or `localhost`) and can reject if clipboard access is denied. Degrade gracefully:

* **Outbound copy fallback:** Render the shareable text and URL inside selectable elements (or a `readonly` `<input>`) alongside the copy button in the fallback `<dialog>` so users can select and copy manually when `navigator.clipboard.writeText()` rejects.
* **Inbound paste fallback:** Feature-detect `'clipboard' in navigator && 'read' in navigator.clipboard` (falling back to `'readText' in navigator.clipboard`). When programmatic clipboard reading is unsupported or denied, let keyboard users trigger the `document` `paste` event and give touch users an editable input or `<textarea>` (plus the `<input type="file" multiple>` picker) so they can still paste or attach content.
