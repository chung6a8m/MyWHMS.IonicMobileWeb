import type { DraftInput, OrderView } from '../../shared/api/contracts';

export type DraftRecord = {
  ownerId: string;
  key: string;
  input: DraftInput;
  id?: string;
  revision?: string;
  originalWarehouseId?: number;
  dirty: boolean;
  nextLineId: string;
  lineLabels?: OrderView['lineLabels'];
  customerName?: string;
};

export class DraftStore {
  private readonly records = new Map<string, Map<string, DraftRecord>>();
  private readonly listeners = new Set<() => void>();

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  get(ownerId: string, key: string): DraftRecord | undefined {
    return this.records.get(ownerId)?.get(key);
  }

  upsert(record: DraftRecord) {
    let owned = this.records.get(record.ownerId);
    if (!owned) {
      owned = new Map();
      this.records.set(record.ownerId, owned);
    }
    owned.set(record.key, record);
    for (const listener of this.listeners) listener();
  }

  hasDirty(ownerId: string) {
    return [...(this.records.get(ownerId)?.values() ?? [])].some(record => record.dirty);
  }

  hasUnsavedInput = () => [...this.records.keys()].some(ownerId => this.hasDirty(ownerId));

  discardInput(ownerId: string, key: string) {
    if (this.records.get(ownerId)?.delete(key)) {
      for (const listener of this.listeners) listener();
    }
  }
}
