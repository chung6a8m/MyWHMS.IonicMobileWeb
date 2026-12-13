import type { DraftStore } from '../features/sales/draft-store';

export const salesOrdersPath = '/sales/orders';
export const newSalesOrderPath = `${salesOrdersPath}/new`;
const newDraftKeys = new WeakMap<DraftStore, Map<string, string>>();

export function salesOrderPath(id: string) {
  return `${salesOrdersPath}/${encodeURIComponent(id)}`;
}

export function newDraftKey(store: DraftStore, ownerId: string) {
  let keys = newDraftKeys.get(store);
  if (!keys) {
    keys = new Map();
    newDraftKeys.set(store, keys);
  }
  const existing = keys.get(ownerId);
  if (existing) return existing;
  const key = `new:${crypto.randomUUID()}`;
  keys.set(ownerId, key);
  return key;
}

export function finishNewDraft(store: DraftStore, ownerId: string, key: string) {
  const keys = newDraftKeys.get(store);
  if (keys?.get(ownerId) === key) keys.delete(ownerId);
}
