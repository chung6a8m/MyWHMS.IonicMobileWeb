import type { SalesDocumentResponse, SalesOrderSaveRequest } from '../../shared/api/contracts';
import type { ContextToken } from '../session/session-coordinator';

type OperationIdentity = {
  operationId: string;
  token: ContextToken;
  request: SalesOrderSaveRequest;
  sourceWarehouseId?: number;
};

type OperationOutcome =
  | { state: 'pending'; ack?: never; code?: never; hydrated?: never }
  | { state: 'unknown'; ack?: never; code?: never; hydrated?: never }
  | { state: 'rejected'; code: string; ack?: never; hydrated?: never }
  | { state: 'acknowledged'; ack: SalesDocumentResponse; hydrated: boolean; code?: never };

export type OperationRecord = OperationIdentity & OperationOutcome;

export class OperationRegistry {
  private readonly records = new Map<string, OperationRecord>();
  private readonly listeners = new Set<() => void>();

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  hasPendingOperation = () => [...this.records.values()].some(record => record.state === 'pending');

  hasUnresolvedOperation = () => [...this.records.values()].some(record => record.state === 'pending'
    || record.state === 'unknown' || (record.state === 'acknowledged' && !record.hydrated));

  get(ownerId: string, key: string) {
    return this.records.get(JSON.stringify([ownerId, key]));
  }

  begin(ownerId: string, key: string, identity: OperationIdentity) {
    const current = this.get(ownerId, key);
    if (current?.state === 'pending' || current?.state === 'unknown'
      || (current?.state === 'rejected' && current.code === 'SalesOrderRevisionConflict' && current.request.Id)
      || (current?.state === 'acknowledged' && !current.hydrated)) return false;
    this.write(ownerId, key, { ...identity, state: 'pending' });
    return true;
  }

  settle(ownerId: string, key: string, operationId: string, outcome: Exclude<OperationOutcome, { state: 'pending' }>) {
    const current = this.get(ownerId, key);
    if (!current || current.operationId !== operationId || current.state !== 'pending') return false;
    this.write(ownerId, key, { ...current, ...outcome } as OperationRecord);
    return true;
  }

  markHydrated(ownerId: string, key: string, operationId: string) {
    const current = this.get(ownerId, key);
    if (current?.state === 'acknowledged' && current.operationId === operationId) {
      this.write(ownerId, key, { ...current, hydrated: true });
    }
  }

  releaseReconciledUpdate(ownerId: string, key: string, operationId: string) {
    const current = this.get(ownerId, key);
    if (!current?.request.Id || current.operationId !== operationId || (current.state !== 'unknown'
      && !(current.state === 'rejected' && current.code === 'SalesOrderRevisionConflict'))) return false;
    this.records.delete(JSON.stringify([ownerId, key]));
    for (const listener of this.listeners) listener();
    return true;
  }

  private write(ownerId: string, key: string, record: OperationRecord) {
    this.records.set(JSON.stringify([ownerId, key]), record);
    for (const listener of this.listeners) listener();
  }
}
