import { expect, test, vi } from 'vitest';
import { IndexedDraftRecoveryStorage, type RecoveryMarker } from '../../src/features/recovery/recovery-storage';
import type { DraftRecord } from '../../src/features/sales/draft-store';

const owner = '101';
const key = 'new';
const now = Date.UTC(2026, 11, 14);
const draft: DraftRecord = {
  ownerId: owner, key, nextLineId: '2', dirty: true,
  input: {
    WarehouseId: 1, CustomerId: 1, OrderDate: '', TaxId: null,
    Lines: [{ LineId: '1', ProductId: 1, UnitMeasureId: 1, Quantity: '-', UnitPrice: '0,' }],
  },
};
const marker: RecoveryMarker = {
  operationId: 'attempt-a', kind: 'draft', sourceWarehouseId: 1, targetWarehouseId: 1,
};

function scriptedTransaction(result: unknown) {
  const read = { result, onsuccess: undefined as (() => void) | undefined };
  const put = vi.fn();
  let start: (() => void) | undefined;
  const started = new Promise<void>((resolve) => { start = resolve; });
  const get = vi.fn(() => { start?.(); return read; });
  const store = { autoIncrement: false, keyPath: ['ownerId', 'key'], get, put };
  const transaction = {
    objectStore: () => store,
    oncomplete: undefined as (() => void) | undefined,
    onabort: undefined as (() => void) | undefined,
    error: null,
    abort() { this.onabort?.(); },
  };
  const database = {
    objectStoreNames: { contains: () => true },
    transaction: vi.fn(() => transaction),
  };
  const factory = {
    open: vi.fn(() => {
      const opening = { result: database, onsuccess: undefined as (() => void) | undefined };
      queueMicrotask(() => opening.onsuccess?.());
      return opening;
    }),
  };
  return {
    engine: new IndexedDraftRecoveryStorage({ factory: factory as unknown as IDBFactory, now: () => now }),
    started, read, put, get, transaction, database, factory,
  };
}

function persisted({ expiresAt = now + 1000, ...extra }: { expiresAt?: number; marker?: RecoveryMarker } = {}) {
  return { ownerId: owner, key, schemaVersion: 1, version: 3, draft, expiresAt, ...extra };
}

test('record writes preserve unfinished strings and cannot resolve before IndexedDB commits', async () => {
  const script = scriptedTransaction(undefined);
  const settled = vi.fn();
  const writing = script.engine.write(owner, key, 0, draft).then(settled);
  await script.started;
  script.read.onsuccess?.();
  expect(script.get).toHaveBeenCalledWith([owner, key]);
  expect(script.database.transaction).toHaveBeenCalledWith('slots', 'readwrite', { durability: 'strict' });
  expect(script.put).toHaveBeenCalledWith(expect.objectContaining({ schemaVersion: 1, version: 1, draft,
    expiresAt: now + 24 * 60 * 60 * 1000 }));
  await Promise.resolve();
  expect(settled).not.toHaveBeenCalled();
  script.transaction.oncomplete?.();
  await writing;
  expect(settled).toHaveBeenCalledWith(1);
});

test('stale CAS after expiry writes a new tombstone version while preserving the pending marker', async () => {
  const script = scriptedTransaction(persisted({ expiresAt: now, marker }));
  const writing = script.engine.write(owner, key, 3, draft);
  await script.started;
  script.read.onsuccess?.();
  expect(script.put).toHaveBeenCalledWith({ ownerId: owner, key, schemaVersion: 1, version: 4, marker });
  script.transaction.oncomplete?.();
  await expect(writing).rejects.toMatchObject({ code: 'StorageConflict' });
});

test('a durable marker blocks replacement, and an unrelated ACK cannot consume it', async () => {
  const writing = scriptedTransaction(persisted({ marker }));
  const replacement = writing.engine.write(owner, key, 3, draft);
  await writing.started;
  writing.read.onsuccess?.();
  writing.transaction.oncomplete?.();
  await expect(replacement).rejects.toMatchObject({ code: 'PendingOperation' });
  expect(writing.put).not.toHaveBeenCalled();

  const finishing = scriptedTransaction(persisted({ marker }));
  const mismatch = finishing.engine.finish(owner, key, 'other-operation', true);
  await finishing.started;
  finishing.read.onsuccess?.();
  finishing.transaction.oncomplete?.();
  await expect(mismatch).rejects.toMatchObject({ code: 'OperationMismatch' });
  expect(finishing.put).not.toHaveBeenCalled();
});

test('reports a transaction abort as a local failure even after scheduling a valid marker write', async () => {
  const script = scriptedTransaction(persisted());
  const begin = script.engine.begin(owner, key, 3, marker);
  await script.started;
  script.read.onsuccess?.();
  expect(script.put).toHaveBeenCalledWith(expect.objectContaining({ version: 3, marker }));
  script.transaction.onabort?.();
  await expect(begin).rejects.toMatchObject({ code: 'StorageWriteFailed' });
});

test('refuses unowned or unrecognized records and never writes unknown fields', async () => {
  const unexpected = scriptedTransaction({ ...persisted(), schemaVersion: 2 });
  const restored = unexpected.engine.read(owner, key);
  await unexpected.started;
  unexpected.read.onsuccess?.();
  await expect(restored).rejects.toMatchObject({ code: 'UnsupportedRecord' });
  expect(unexpected.put).not.toHaveBeenCalled();

  const injected = scriptedTransaction(undefined);
  const shapeOutsideSchema = { ...draft, secret: 'must not be persisted' };
  await expect(injected.engine.write(owner, key, 0, shapeOutsideSchema)).rejects.toMatchObject({ code: 'UnsupportedRecord' });
  expect(injected.factory.open).not.toHaveBeenCalled();
  await expect(injected.engine.write('202', key, 0, draft)).rejects.toMatchObject({ code: 'UnsupportedRecord' });
  expect(injected.factory.open).not.toHaveBeenCalled();
});

test('refuses a draft or pending marker that names a different document than its slot', async () => {
  const existingKey = 'existing:7';
  const wrongDoc = scriptedTransaction({ ...persisted(), key: existingKey, draft: { ...draft, key: existingKey, id: '8', revision: '1' } });
  const restored = wrongDoc.engine.read(owner, existingKey);
  await wrongDoc.started;
  wrongDoc.read.onsuccess?.();
  await expect(restored).rejects.toMatchObject({ code: 'UnsupportedRecord' });
  expect(wrongDoc.put).not.toHaveBeenCalled();

  const wrongMarker = scriptedTransaction(undefined);
  await expect(wrongMarker.engine.begin(owner, existingKey, 0, { ...marker, documentId: '8', revision: '1' }))
    .rejects.toMatchObject({ code: 'UnsupportedRecord' });
  expect(wrongMarker.factory.open).not.toHaveBeenCalled();
});
