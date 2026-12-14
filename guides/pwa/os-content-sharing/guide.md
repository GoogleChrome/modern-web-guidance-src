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
* **Validate URLs and check `navigator.canShare()`:** Parse candidate URLs with `new URL()` and allow only `http:` or `https:` (unparseable schemes throw `TypeError`). Feature-detect with `'share' in navigator` and `'canShare' in navigator`, and verify `navigator.canShare({ files })` as well as `navigator.canShare(shareData)` because browsers that share text and links may still reject `files` or specific MIME types.

### 2. Trigger `navigator.share()` and handle cancellation

Keep a single `"Share…"` button (or an icon button with a descriptive `aria-label`, such as `"Share note"`). Do not hide or disable the button when `navigator.share()` is unavailable if you provide an in-app fallback dialog—route unsupported payloads directly to that fallback instead.

* **Prevent concurrent calls without losing focus:** Calling `navigator.share()` while a share sheet is already open rejects with `InvalidStateError`. Guard re-entry with `aria-disabled="true"` instead of the HTML `disabled` attribute so keyboard focus stays on the trigger button, and always clear `aria-disabled` in `finally`.
* **Treat `AbortError` as normal user dismissal:** Closing the OS share sheet without picking a target rejects with `AbortError`. Do not treat `AbortError` as an error or open the fallback dialog when the user intentionally canceled; route only genuine failures (`NotAllowedError`, `DataError`, `TypeError`) to the fallback UI.

```js
function normalizeHttpUrl(rawUrl) {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) return '';
  try {
    // Allow relative URLs resolved against the current page, but restrict schemes to HTTP(S).
    const parsed = new URL(trimmed, location.href);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : '';
  } catch {
    return '';
  }
}

function toShareData({ title, text, url, files }) {
  const data = {};
  if (title) data.title = title;
  if (text) data.text = text;
  if (url) data.url = url;
  // Omit empty file arrays so canShare() only evaluates files when attachments exist.
  if (files?.length) data.files = files;
  return data;
}

function canUseNativeShare(shareData) {
  if (!('share' in navigator)) return false;
  if (shareData.files && (!('canShare' in navigator) || !navigator.canShare({ files: shareData.files }))) {
    return false;
  }
  return !('canShare' in navigator) || navigator.canShare(shareData);
}

export async function shareContent(payload, triggerButton, statusEl, openFallbackDialog) {
  if (triggerButton.getAttribute('aria-disabled') === 'true') return;

  const shareData = toShareData({ ...payload, url: normalizeHttpUrl(payload.url) });
  if (Object.keys(shareData).length === 0) return;

  if (!canUseNativeShare(shareData)) {
    openFallbackDialog(payload);
    return;
  }

  // Use aria-disabled instead of disabled so activating the button never drops keyboard focus.
  triggerButton.setAttribute('aria-disabled', 'true');
  try {
    // MANDATORY: Invoke immediately from the user gesture without preceding network awaits.
    await navigator.share(shareData);
    statusEl.textContent = 'Shared with the system share sheet.';
  } catch (error) {
    if (error.name === 'AbortError') {
      // User dismissed the OS share sheet; do not open fallback UI.
      statusEl.textContent = 'Sharing canceled.';
    } else {
      openFallbackDialog(payload);
    }
  } finally {
    triggerButton.removeAttribute('aria-disabled');
  }
}
```

## Receive shared content from other apps

### 1. Declare `share_target` in the web app manifest

Link a web app manifest (`<link rel="manifest" href="/manifest.webmanifest">`) with a stable `id`, `name`, `icons`, `start_url`, and standalone-compatible `display`. A manifest may declare at most **one** `share_target`, and its `action` URL must be same-origin and within the manifest's `scope`. {# PENDING_GUIDE_REF: For full manifest identity, icons, and display mode setup, see {{ GUIDE_REF("installable-web-app-metadata") }}. #}

Choose the HTTP method based on the accepted payload:

* **Text and links only (`"method": "GET"`):** Omit `enctype` (defaults to `application/x-www-form-urlencoded`). The browser opens `action` with `?title=…&text=…&url=…` query parameters and requires no Service Worker `POST` handler.
* **Files with optional text and links (`"method": "POST"`, `"enctype": "multipart/form-data"`):** Required whenever `params.files` is declared. Include **both** MIME types (or wildcards like `"image/*"`) and file extensions (like `".png"`) in `accept`, because some OS share sources match MIME types while others match extensions.

```json
{
  "id": "/",
  "name": "Share Drop",
  "short_name": "Share Drop",
  "start_url": "/",
  "scope": "/",
  "display": "standalone",
  "icons": [
    { "src": "/icons/icon-192.png", "sizes": "192x192", "type": "image/png" },
    { "src": "/icons/icon-512.png", "sizes": "512x512", "type": "image/png" }
  ],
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
          "accept": ["image/*", "text/*", "application/pdf", ".png", ".jpg", ".jpeg", ".webp", ".txt", ".md", ".pdf"]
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

```js
// sw.js — Service Worker intercepting POST multipart/form-data shares
const DB_NAME = 'os-content-sharing-db';
const STORE_NAME = 'incoming-shares';

function saveIncomingShare(record) {
  return new Promise((resolve, reject) => {
    const openReq = indexedDB.open(DB_NAME, 1);
    openReq.onupgradeneeded = () => {
      if (!openReq.result.objectStoreNames.contains(STORE_NAME)) {
        openReq.result.createObjectStore(STORE_NAME, { keyPath: 'id', autoIncrement: true });
      }
    };
    openReq.onerror = () => reject(openReq.error);
    openReq.onsuccess = () => {
      const db = openReq.result;
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).add(record);
      // Wait for transaction completion before closing the database connection.
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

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
  * Validate incoming URLs with `new URL()` and only assign `http:` or `https:` URLs to `<a href>` (rejecting `javascript:`, `data:`, and `file:` schemes). Add `rel="noopener noreferrer"` when opening external links in a new tab.
  * Revoke preview and download URLs created with `URL.createObjectURL(file)` via `URL.revokeObjectURL()` whenever the list re-renders or items are removed.

```js
// Extract an HTTP(S) link from `text` when the sending app omits the explicit `url` field.
export function extractEmbeddedUrl(text, explicitUrl) {
  const checkHttp = (candidate) => {
    try {
      const parsed = new URL(String(candidate ?? '').trim());
      return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : '';
    } catch {
      return '';
    }
  };

  const safeExplicit = checkHttp(explicitUrl);
  if (safeExplicit) return { cleanText: String(text ?? '').trim(), resolvedUrl: safeExplicit };

  const match = String(text ?? '').match(/https?:\/\/[^\s<>")]+/i);
  const embedded = match ? checkHttp(match[0]) : '';
  if (!embedded) return { cleanText: String(text ?? '').trim(), resolvedUrl: '' };

  return {
    cleanText: String(text).replace(match[0], '').trim(),
    resolvedUrl: embedded,
  };
}

export async function consumeUrlShareParams(saveShare, statusEl) {
  const url = new URL(location.href);
  const params = url.searchParams;
  const title = (params.get('title') ?? '').trim();
  const text = (params.get('text') ?? '').trim();
  const sharedUrl = (params.get('url') ?? '').trim();
  const hasGetShare = Boolean(title || text || sharedUrl);
  const fromPostRedirect = params.has('shared');

  if (hasGetShare) {
    const { cleanText, resolvedUrl } = extractEmbeddedUrl(text, sharedUrl);
    await saveShare({ title, text: cleanText, url: resolvedUrl, files: [], receivedAt: Date.now() });
  }

  if (hasGetShare || fromPostRedirect || params.has('share-target')) {
    for (const key of ['shared', 'share-target', 'title', 'text', 'url']) {
      params.delete(key);
    }
    // Clean the URL so reloading the page does not duplicate the incoming share.
    history.replaceState(null, '', `${url.pathname}${params.size ? `?${params}` : ''}${url.hash}`);
    if (hasGetShare || fromPostRedirect) {
      statusEl.textContent = 'Received shared content.';
    }
  }
}
```

## Fallback strategies

### Outbound sharing (`navigator.share()`)

{{ BASELINE_STATUS("share") }}

If your Baseline target does not support `navigator.share()`, or when `navigator.canShare()` rejects a payload (for example, `files` on desktop browsers that only share text and links), fall back to a native modal `<dialog>` offering clipboard copy, optional `mailto:` handoff, and per-file `<a download>` links. This custom fallback is compact, reliable, and provides **feature-detected graceful degradation** that completes the user's sharing task in every browser (see {{ GUIDE_REF("dialog") }} and {{ GUIDE_REF("copy-button") }}).

```html
<dialog id="share-fallback-dialog" aria-labelledby="share-fallback-title">
  <h2 id="share-fallback-title">Share options</h2>
  <p id="fallback-summary"></p>
  <button id="fallback-copy-btn" type="button" autofocus>Copy message</button>
  <span id="fallback-copy-status" role="status"></span>
  <a id="fallback-mailto" href="mailto:">Share via email</a>
  <div id="fallback-files" hidden></div>
  <form method="dialog">
    <button type="submit">Done</button>
  </form>
</dialog>
```

```js
const dialog = document.querySelector('#share-fallback-dialog');
const summaryEl = dialog.querySelector('#fallback-summary');
const copyBtn = dialog.querySelector('#fallback-copy-btn');
const copyStatus = dialog.querySelector('#fallback-copy-status');
const mailtoLink = dialog.querySelector('#fallback-mailto');
const filesBox = dialog.querySelector('#fallback-files');
let activeObjectUrls = [];

copyBtn.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(summaryEl.innerText.trim());
    copyStatus.textContent = 'Copied';
  } catch {
    copyStatus.textContent = 'Copy failed — select the text above to copy manually.';
  }
});

dialog.addEventListener('close', () => {
  copyStatus.textContent = '';
  for (const url of activeObjectUrls) URL.revokeObjectURL(url);
  activeObjectUrls = [];
});

export function openShareFallback(payload) {
  for (const url of activeObjectUrls) URL.revokeObjectURL(url);
  activeObjectUrls = [];

  summaryEl.textContent = [payload.title, payload.text, payload.url].filter(Boolean).join('\n\n');
  mailtoLink.href = `mailto:?subject=${encodeURIComponent(payload.title || '')}&body=${encodeURIComponent(
    [payload.text, payload.url].filter(Boolean).join('\n\n')
  )}`;

  filesBox.replaceChildren();
  const files = payload.files ?? [];
  filesBox.hidden = files.length === 0;

  for (const file of files) {
    // Create temporary download links so users can save and attach files manually.
    const objectUrl = URL.createObjectURL(file);
    activeObjectUrls.push(objectUrl);
    const link = Object.assign(document.createElement('a'), {
      href: objectUrl,
      download: file.name || 'shared-file',
      textContent: `Download ${file.name || 'file'}`,
    });
    filesBox.append(link);
  }

  dialog.showModal();
}
```

### Inbound share targets (`share_target`)

{{ BASELINE_STATUS("app-share-targets") }}

No polyfill can add an uninstalled or unsupported web app to the operating system's share sheet, so treat `share_target` as a **progressive enhancement** for installed apps and pair it with **in-app clipboard paste and file-import fallbacks** that feed into the same ingestion pipeline:

1. **Clipboard paste (`paste` event and Paste button):** Listen for `paste` on `document` (ignoring editable controls) to capture `event.clipboardData.getData('text/plain')` and `event.clipboardData.files` when users press <kbd>Ctrl</kbd>+<kbd>V</kbd> or <kbd>Cmd</kbd>+<kbd>V</kbd>, paired with an optional button calling `navigator.clipboard.read()`.
2. **In-app import form (`<input type="file" multiple>`):** Point a `<form method="POST" enctype="multipart/form-data">` at your `share_target.action` URL with matching `title`, `text`, `url`, and `files` field names. Allow native submission when `navigator.serviceWorker?.controller` is active so it uses the same Service Worker route, and intercept with `event.preventDefault()` to save locally when no Service Worker controls the page.
3. **Progressive installation:** Reveal an install button only when installation is supported so users on capable platforms can install the app and unlock OS share-sheet delivery (see {{ GUIDE_REF("install-web-app") }}).

```js
// In-page paste and clipboard fallbacks when OS share_target is unavailable or uninstalled.
export function registerPasteFallback(ingestSharedContent) {
  document.addEventListener('paste', (event) => {
    if (
      event.target instanceof Element &&
      event.target.closest('input, textarea, [contenteditable="true"]')
    ) {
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

export async function pasteFromClipboardButton(ingestSharedContent, statusEl) {
  try {
    if ('clipboard' in navigator && 'read' in navigator.clipboard) {
      const items = await navigator.clipboard.read();
      const files = [];
      let text = '';
      for (const item of items) {
        for (const type of item.types) {
          if (type === 'text/plain' && !text) {
            text = await (await item.getType(type)).text();
          } else if (type.startsWith('image/')) {
            const blob = await item.getType(type);
            const ext = type.split('/')[1]?.replace(/[^a-z0-9]/gi, '') || 'png';
            files.push(new File([blob], `pasted-image.${ext}`, { type }));
          }
        }
      }
      await ingestSharedContent({ text, files });
      return;
    }
    if ('clipboard' in navigator && 'readText' in navigator.clipboard) {
      await ingestSharedContent({ text: await navigator.clipboard.readText(), files: [] });
      return;
    }
    statusEl.textContent = 'Press Ctrl+V or Cmd+V on the page to paste shared content.';
  } catch {
    statusEl.textContent = 'Clipboard access denied. Press Ctrl+V or Cmd+V on the page instead.';
  }
}
```

### Web app manifest

{{ BASELINE_STATUS("manifest") }}

If your Baseline target does not support web app manifests, browsers ignore `manifest.webmanifest` (including `share_target`) and open the application as a standard browser tab. Keep all outbound share controls and inbound paste or file-import flows available in regular browser tabs without gating functionality behind standalone display mode.

### Async Clipboard API

{{ BASELINE_STATUS("async-clipboard") }}

If your Baseline target does not support the Async Clipboard API—or when clipboard access is denied or unavailable outside secure contexts (`https:` or `localhost`)—degrade gracefully:

* **Outbound copy fallback:** Render the shareable text and URL inside selectable elements (or a `readonly` `<input>`) alongside the copy button in the fallback `<dialog>` so users can select and copy manually when `navigator.clipboard.writeText()` rejects.
* **Inbound paste fallback:** Feature-detect `'clipboard' in navigator && 'read' in navigator.clipboard` (falling back to `'readText' in navigator.clipboard`), and rely on the `document` `paste` event (<kbd>Ctrl</kbd>+<kbd>V</kbd> or <kbd>Cmd</kbd>+<kbd>V</kbd>) when programmatic clipboard reading is unsupported or denied.
