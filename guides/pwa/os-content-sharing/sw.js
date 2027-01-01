// @ts-nocheck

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

  // Use 303 See Other (Post/Redirect/Get) so page reloads do not duplicate the share.
  return Response.redirect(new URL('./demo.html?shared=1', request.url).href, 303);
}
