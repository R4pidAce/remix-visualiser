// The playlist: every song you have remixed, kept in this browser's own storage (IndexedDB).
// Each entry holds the original file and how it was remixed, so it can be rebuilt exactly.

const STORE = 'songs';
let database = null;

function open() {
  database ||= new Promise((resolve, reject) => {
    const request = indexedDB.open('remix-visualiser', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return database;
}

async function run(mode, action) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE, mode);
    const request = action(transaction.objectStore(STORE));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onerror = transaction.onabort = () => reject(transaction.error);
  });
}

/** All saved songs, oldest first. */
export const listSongs = async () => (await run('readonly', (store) => store.getAll())).sort((a, b) => a.added - b.added);
export const saveSong = (entry) => run('readwrite', (store) => store.put(entry));
export const removeSong = (id) => run('readwrite', (store) => store.delete(id));
