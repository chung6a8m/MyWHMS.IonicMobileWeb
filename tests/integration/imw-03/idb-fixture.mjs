const name = 'imw.drafts.v1';
const store = 'slots';

export function databaseExists(page) {
  return page.evaluate(async (name) => (await indexedDB.databases()).some(({ name: current }) => current === name), name);
}

export function records(page, ownerId, change) {
  return page.evaluate(async ({ name, store, ownerId, change }) => {
    if (!(await indexedDB.databases()).some(({ name: current }) => current === name)) return [];
    const database = await new Promise((resolve, reject) => {
      const request = indexedDB.open(name);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      return await new Promise((resolve, reject) => {
        const transaction = database.transaction(store, change ? 'readwrite' : 'readonly');
        const slots = transaction.objectStore(store);
        let rows = [];
        const query = slots.getAll();
        query.onsuccess = () => {
          rows = query.result.filter((row) => !ownerId || row.ownerId === ownerId);
          if (change) {
            if (rows.length !== 1) {
              transaction.abort();
              return;
            }
            slots.put({ ...rows[0], ...change });
          }
        };
        transaction.oncomplete = () => resolve(rows);
        transaction.onabort = () => reject(transaction.error ?? new Error('Expected one synthetic recovery slot to amend.'));
        transaction.onerror = () => reject(transaction.error);
      });
    } finally {
      database.close();
    }
  }, { name, store, ownerId, change });
}

export async function injectWriteFailure(page, mode) {
  await page.evaluate(({ store, mode }) => {
    const nativePut = IDBObjectStore.prototype.put;
    window.imwStorageFaultCount = 0;
    window.imwRestoreStorage = () => { IDBObjectStore.prototype.put = nativePut; };
    IDBObjectStore.prototype.put = function (...args) {
      const [row] = args;
      const intendedWrite = mode === 'pending' ? row?.marker?.kind === 'draft' : !row?.draft && !row?.marker;
      if (this.name === store && intendedWrite) {
        window.imwStorageFaultCount++;
        throw new DOMException('Synthetic IndexedDB failure', 'QuotaExceededError');
      }
      return Reflect.apply(nativePut, this, args);
    };
  }, { store, mode });
}

export function restoreWrites(page) {
  return page.evaluate(() => window.imwRestoreStorage?.());
}

export function writeFailures(page) {
  return page.evaluate(() => window.imwStorageFaultCount ?? 0);
}
