import type { SalesOrderAction } from '../../shared/api/contracts';
import { isSalesOrderAction } from '../../shared/api/order-actions';
import { isPositiveInt32, isPositiveInt64 } from '../../shared/api/validation';
import type { DraftRecord } from '../sales/draft-store';

const databaseName = 'imw.drafts.v1';
const slotStore = 'slots';
const schemaVersion = 1;
const draftLifetimeMs = 24 * 60 * 60 * 1000;
const maxLineCounter = 9223372036854775808n;

export type RecoveryMarker = {
  operationId: string;
  kind: 'draft' | 'lifecycle';
  documentId?: string;
  revision?: string;
  sourceWarehouseId: number;
  targetWarehouseId: number;
  action?: SalesOrderAction;
};

export type RecoverySlot = { version: number; draft?: DraftRecord; marker?: RecoveryMarker };

export type RecoveryStorageErrorCode = 'StorageUnavailable' | 'StorageWriteFailed' | 'StorageConflict' |
  'PendingOperation' | 'OperationMismatch' | 'UnsupportedRecord';

export class RecoveryStorageError extends Error {
  constructor(readonly code: RecoveryStorageErrorCode, options?: ErrorOptions) {
    super(code, options);
    this.name = 'RecoveryStorageError';
  }
}

type PersistedSlot = RecoverySlot & { schemaVersion: 1; ownerId: string; key: string; expiresAt?: number };
type StorageOptions = { factory?: IDBFactory; now?: () => number };
type SlotUpdate<T> = { result: T; next?: PersistedSlot };

function unsupported(): never {
  throw new RecoveryStorageError('UnsupportedRecord');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

function fields(value: unknown, keys: string[]): Record<string, unknown> {
  if (!isRecord(value) || Object.keys(value).some((key) => !keys.includes(key))) unsupported();
  return value;
}

function isWireId(value: unknown): value is string {
  return isPositiveInt64(value) && !value.startsWith('0');
}

function isVersion(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function optionalText(value: unknown) {
  return value === undefined || typeof value === 'string';
}

function optionalId(value: unknown) {
  return value === undefined || isWireId(value);
}

function nullableInt32(value: unknown) {
  return value === null || isPositiveInt32(value);
}

function validCounter(value: unknown) {
  return typeof value === 'string' && /^(?:0|[1-9]\d{0,18})$/.test(value) && BigInt(value) <= maxLineCounter;
}

function nonEmptyText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function matchesDocumentKey(key: string, documentId: unknown): boolean {
  return key.startsWith('existing:') ? isWireId(documentId) && key === `existing:${documentId}` : documentId === undefined;
}

function decodeDraft(value: unknown, ownerId: string, key: string): DraftRecord {
  const draft = fields(value, [
    'ownerId', 'key', 'input', 'id', 'revision', 'originalWarehouseId', 'dirty', 'nextLineId', 'lineLabels', 'customerName',
  ]);
  if (draft.ownerId !== ownerId || draft.key !== key || (draft.id === undefined) !== (draft.revision === undefined) ||
      !optionalId(draft.id) || !optionalId(draft.revision) || !matchesDocumentKey(key, draft.id) ||
      (draft.originalWarehouseId !== undefined && !isPositiveInt32(draft.originalWarehouseId)) ||
      typeof draft.dirty !== 'boolean' || !validCounter(draft.nextLineId) || !optionalText(draft.customerName)) unsupported();

  const input = fields(draft.input, ['WarehouseId', 'CustomerId', 'OrderDate', 'TaxId', 'Lines']);
  if (!nullableInt32(input.WarehouseId) || !nullableInt32(input.CustomerId) || !nullableInt32(input.TaxId) ||
      typeof input.OrderDate !== 'string' || !Array.isArray(input.Lines)) unsupported();
  const lineIds = new Set<string>();
  for (const value of input.Lines) {
    const line = fields(value, ['LineId', 'ProductId', 'UnitMeasureId', 'Quantity', 'UnitPrice']);
    if (!isWireId(line.LineId) || lineIds.has(line.LineId) || !nullableInt32(line.ProductId) ||
        !nullableInt32(line.UnitMeasureId) || typeof line.Quantity !== 'string' || typeof line.UnitPrice !== 'string') unsupported();
    lineIds.add(line.LineId);
  }

  if (draft.lineLabels !== undefined) {
    if (!isRecord(draft.lineLabels)) unsupported();
    for (const [id, value] of Object.entries(draft.lineLabels)) {
      const label = fields(value, ['productName', 'unitName']);
      if (!isWireId(id) || typeof label.productName !== 'string' || typeof label.unitName !== 'string') unsupported();
    }
  }
  return draft as DraftRecord;
}

function decodeMarker(value: unknown, key: string): RecoveryMarker {
  const marker = fields(value, [
    'operationId', 'kind', 'documentId', 'revision', 'sourceWarehouseId', 'targetWarehouseId', 'action',
  ]);
  if (!nonEmptyText(marker.operationId) || (marker.kind !== 'draft' && marker.kind !== 'lifecycle') ||
      (marker.documentId === undefined) !== (marker.revision === undefined) || !optionalId(marker.documentId) ||
      !optionalId(marker.revision) || !matchesDocumentKey(key, marker.documentId) ||
      !isPositiveInt32(marker.sourceWarehouseId) || !isPositiveInt32(marker.targetWarehouseId)) {
    unsupported();
  }
  if (marker.kind === 'lifecycle') {
    if (!marker.documentId || !isSalesOrderAction(marker.action)) unsupported();
  } else if (marker.action !== undefined) unsupported();
  return marker as RecoveryMarker;
}

function decodeSlot(value: unknown, ownerId: string, key: string): PersistedSlot {
  if (value === undefined) return { schemaVersion, ownerId, key, version: 0 };
  const slot = fields(value, ['schemaVersion', 'ownerId', 'key', 'version', 'draft', 'expiresAt', 'marker']);
  if (slot.schemaVersion !== schemaVersion || slot.ownerId !== ownerId || slot.key !== key || !isVersion(slot.version) ||
      (slot.draft === undefined) !== (slot.expiresAt === undefined) ||
      (slot.expiresAt !== undefined && !isVersion(slot.expiresAt))) unsupported();
  if (slot.draft !== undefined) decodeDraft(slot.draft, ownerId, key);
  if (slot.marker !== undefined) decodeMarker(slot.marker, key);
  return slot as PersistedSlot;
}

function clearDraft(slot: PersistedSlot): PersistedSlot {
  const version = slot.version + 1;
  if (!isVersion(version)) unsupported();
  const { schemaVersion, ownerId, key, marker } = slot;
  return { schemaVersion, ownerId, key, version, ...(marker && { marker }) };
}

function compareVersion(slot: RecoverySlot, expected: number) {
  if (slot.version !== expected) throw new RecoveryStorageError('StorageConflict');
}

function describeFailure(error: unknown, fallback: RecoveryStorageErrorCode): RecoveryStorageError {
  return error instanceof RecoveryStorageError ? error : new RecoveryStorageError(fallback, { cause: error });
}

export class IndexedDraftRecoveryStorage {
  private database?: Promise<IDBDatabase>;

  constructor(private readonly options: StorageOptions = {}) {}

  read(ownerId: string, key: string): Promise<RecoverySlot> {
    return this.access(ownerId, key, ({ version, draft, marker }) => ({
      result: { version, ...(draft && { draft }), ...(marker && { marker }) },
    }));
  }

  async write(ownerId: string, key: string, expectedVersion: number, draft: DraftRecord): Promise<number> {
    const snapshot = structuredClone(decodeDraft(draft, ownerId, key));
    return this.access(ownerId, key, (slot, now) => {
      compareVersion(slot, expectedVersion);
      if (slot.marker) throw new RecoveryStorageError('PendingOperation');
      const next = { ...clearDraft(slot), draft: snapshot, expiresAt: now + draftLifetimeMs };
      return { result: next.version, next };
    });
  }

  discard(ownerId: string, key: string, expectedVersion: number): Promise<number> {
    return this.access(ownerId, key, (slot) => {
      compareVersion(slot, expectedVersion);
      const next = clearDraft(slot);
      return { result: next.version, next };
    });
  }

  async begin(ownerId: string, key: string, expectedVersion: number, marker: RecoveryMarker): Promise<void> {
    const intent = structuredClone(decodeMarker(marker, key));
    return this.access(ownerId, key, (slot) => {
      compareVersion(slot, expectedVersion);
      if (slot.marker) throw new RecoveryStorageError('PendingOperation');
      return { result: undefined, next: { ...slot, marker: intent } };
    });
  }

  finish(ownerId: string, key: string, operationId: string, consumeDraft: boolean): Promise<number> {
    return this.access(ownerId, key, (slot) => {
      if (!slot.marker || slot.marker.operationId !== operationId) throw new RecoveryStorageError('OperationMismatch');
      const completed = { ...slot };
      delete completed.marker;
      const next = consumeDraft ? clearDraft(completed) : completed;
      return { result: next.version, next };
    });
  }

  private open(): Promise<IDBDatabase> {
    if (this.database) return this.database;
    let settled = false;
    const promise = new Promise<IDBDatabase>((resolve, reject) => {
      const factory = this.options.factory ?? globalThis.indexedDB;
      if (!factory) throw new RecoveryStorageError('StorageUnavailable');
      const request = factory.open(databaseName, schemaVersion);
      request.onblocked = () => {
        settled = true;
        reject(new RecoveryStorageError('StorageUnavailable'));
      };
      request.onupgradeneeded = () => {
        request.result.createObjectStore(slotStore, { keyPath: ['ownerId', 'key'] });
      };
      request.onerror = () => {
        settled = true;
        reject(new RecoveryStorageError(request.error?.name === 'VersionError' ? 'UnsupportedRecord' : 'StorageUnavailable', { cause: request.error }));
      };
      request.onsuccess = () => {
        const database = request.result;
        if (settled) {
          database.close();
          return;
        }
        settled = true;
        const clear = () => {
          if (this.database === promise) this.database = undefined;
        };
        database.onclose = clear;
        database.onversionchange = () => {
          database.close();
          clear();
        };
        resolve(database);
      };
    });
    this.database = promise;
    void promise.catch(() => {
      if (this.database === promise) this.database = undefined;
    });
    return promise;
  }

  private async access<T>(ownerId: string, key: string, update: (slot: PersistedSlot, now: number) => SlotUpdate<T>): Promise<T> {
    if (!isWireId(ownerId) || !nonEmptyText(key)) unsupported();
    let database: IDBDatabase;
    try {
      database = await this.open();
    } catch (error) {
      throw describeFailure(error, 'StorageUnavailable');
    }
    if (!database.objectStoreNames.contains(slotStore)) unsupported();

    return new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(slotStore, 'readwrite', { durability: 'strict' });
      const store = transaction.objectStore(slotStore);
      if (store.autoIncrement || !Array.isArray(store.keyPath) || store.keyPath.join() !== 'ownerId,key') unsupported();
      const request = store.get([ownerId, key]);
      let result: T;
      let failure: RecoveryStorageError | undefined;
      transaction.oncomplete = () => failure ? reject(failure) : resolve(result);
      transaction.onabort = () => reject(transaction.error || !failure
        ? new RecoveryStorageError('StorageWriteFailed', { cause: transaction.error }) : failure);
      request.onsuccess = () => {
        try {
          const initial = decodeSlot(request.result, ownerId, key);
          const now = this.options.now?.() ?? Date.now();
          if (!isVersion(now) || !isVersion(now + draftLifetimeMs)) unsupported();
          const current = initial.expiresAt !== undefined && initial.expiresAt <= now ? clearDraft(initial) : initial;
          let next = current !== initial ? current : undefined;
          try {
            const updateResult = update(current, now);
            result = updateResult.result;
            next = updateResult.next ?? next;
          } catch (error) {
            failure = describeFailure(error, 'StorageWriteFailed');
          }
          // Expiration advances the tombstone even if a stale caller loses its compare-and-swap.
          if (next) store.put(next);
        } catch (error) {
          failure = describeFailure(error, 'StorageWriteFailed');
          try {
            transaction.abort();
          } catch {
            reject(failure);
          }
        }
      };
    }).catch((error: unknown) => { throw describeFailure(error, 'StorageWriteFailed'); });
  }
}
