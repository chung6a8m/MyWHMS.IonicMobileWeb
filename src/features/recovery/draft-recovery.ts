import type { OrderView } from '../../shared/api/contracts';
import { GatewayError, type SalesGateway } from '../../shared/api/gateway';
import { hasSalesOrderActionPermission } from '../../shared/api/order-actions';
import type { DraftChange, DraftRecord, DraftStore } from '../sales/draft-store';
import type { ContextToken, SessionCoordinator, SessionSnapshot } from '../session/session-coordinator';
import { RecoveryStorageError, type IndexedDraftRecoveryStorage, type RecoveryMarker } from './recovery-storage';

export const recoveryNewDraftKey = 'new:recovery';

type Phase = 'checking' | 'empty' | 'offer' | 'stale' | 'ready' | 'locked' | 'conflict' | 'error' | 'forbidden';

export type RecoveryView = {
  phase: Phase;
  version?: number;
  draft?: DraftRecord;
  marker?: RecoveryMarker;
  active?: boolean;
  cleanupPending?: boolean;
  code?: string;
};

type Cleanup = { key: string; operationId: string; consumeDraft: boolean; confirmed: boolean };
type Ready = Extract<SessionSnapshot, { phase: 'ready' }>;
type Storage = Pick<IndexedDraftRecoveryStorage, 'read' | 'write' | 'discard' | 'begin' | 'finish'>;

function belongsToWarehouse(ready: Ready, ...warehouseIds: (number | null | undefined)[]) {
  const { Capabilities, Permissions, Warehouses } = ready.context;
  return Capabilities.CanReadSalesDrafts && Permissions.includes('MasterData:Read') && Warehouses.length > 0
    && warehouseIds.every(id => id == null || Warehouses.some(warehouse => warehouse.Id === id));
}

function orderIdFromKey(key: string) {
  return key.startsWith('existing:') ? key.slice('existing:'.length) : undefined;
}

export class DraftRecoveryCoordinator {
  private readonly listeners = new Set<() => void>();
  private readonly reconciled = new Set<(ownerId: string, key: string, marker: RecoveryMarker) => void>();
  private readonly views = new Map<string, RecoveryView>();
  private readonly writes = new Map<string, Promise<void>>();
  private readonly inspections = new Map<string, { token: ContextToken; promise: Promise<void> }>();
  private readonly muted = new Set<string>();
  private readonly cleanup = new Map<string, Map<string, Cleanup>>();

  constructor(
    private readonly storage: Storage,
    private readonly session: SessionCoordinator,
    private readonly drafts: DraftStore,
    private readonly gatewayFor: (ownerId: string) => SalesGateway,
  ) {
    drafts.observeChanges(this.onDraftChange);
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  observeReconciled(listener: (ownerId: string, key: string, marker: RecoveryMarker) => void) {
    this.reconciled.add(listener);
  }

  get = (ownerId: string, key: string) => this.views.get(this.identity(ownerId, key));

  getPendingCleanup = (ownerId: string) => this.cleanup.get(ownerId)?.values().next().value;

  retireHydratedCreate(ownerId: string, key: string) {
    if (key === recoveryNewDraftKey && this.drafts.get(ownerId, key)?.dirty === false) {
      this.withoutRecording(this.identity(ownerId, key), () => this.drafts.discardInput(ownerId, key));
    }
  }

  inspect(ownerId: string, key: string): Promise<void> {
    const ready = this.current(ownerId);
    if (!ready) return Promise.resolve();
    const identity = this.identity(ownerId, key);
    const old = this.views.get(identity);
    if (old?.active) return Promise.resolve();
    const running = this.inspections.get(identity);
    if (running?.token.generation === ready.token.generation) return running.promise;
    if (!old) this.set(identity, { phase: 'checking' });

    const check = async () => {
      try {
        await this.writes.get(identity);
        const { slot, order } = await this.load(ready, key);
        if (!this.session.isCurrent(ready.token) || this.views.get(identity)?.active) return;
        const previous = this.views.get(identity);
        const ram = this.drafts.get(ownerId, key);
        if (slot.marker) {
          this.set(identity, { phase: 'locked', version: slot.version, marker: slot.marker, draft: slot.draft,
            cleanupPending: this.cleanup.get(ownerId)?.has(key) });
        } else if (ram?.dirty && previous?.version !== undefined && previous.version !== slot.version) {
          this.set(identity, { phase: 'conflict', version: previous.version, code: 'StorageConflict' });
        } else if (slot.draft && order && (order.document.Revision !== slot.draft.revision || !order.supported)) {
          this.set(identity, { phase: 'stale', version: slot.version });
        } else if (ram?.dirty) {
          this.set(identity, { phase: 'ready', version: slot.version });
        } else if (slot.draft) {
          this.set(identity, { phase: 'offer', version: slot.version, draft: slot.draft });
        } else {
          this.set(identity, { phase: 'empty', version: slot.version });
        }
      } catch (error) {
        if (this.session.isCurrent(ready.token)) this.fail(identity, error);
      } finally {
        if (this.inspections.get(identity)?.token === ready.token) this.inspections.delete(identity);
      }
    };
    const promise = check();
    this.inspections.set(identity, { token: ready.token, promise });
    return promise;
  }

  async restore(ownerId: string, key: string): Promise<boolean> {
    const identity = this.identity(ownerId, key);
    const displayed = this.get(ownerId, key);
    if (displayed?.phase !== 'offer') return false;
    try {
      const { ready, slot, order } = await this.reload(ownerId, key);
      if (slot.version !== displayed.version || !slot.draft || slot.marker) {
        await this.inspect(ownerId, key);
        return false;
      }
      if (order && (order.document.Revision !== slot.draft.revision || !order.supported)) {
        this.set(identity, { phase: 'stale', version: slot.version });
        return false;
      }
      if (!this.session.isCurrent(ready.token)) return false;
      const editorRecord = { ...slot.draft, dirty: true };
      this.withoutRecording(identity, () => this.drafts.upsert(editorRecord));
      this.set(identity, { phase: 'ready', version: slot.version });
      return true;
    } catch (error) {
      this.failIfCurrent(ownerId, identity, error);
      return false;
    }
  }

  async discard(ownerId: string, key: string): Promise<boolean> {
    const identity = this.identity(ownerId, key);
    const view = this.get(ownerId, key);
    if (!view || view.active || !this.current(ownerId)) return false;
    if (view.phase === 'conflict') {
      // Only discard this tab's input. A different tab owns the newer durable revision.
      this.withoutRecording(identity, () => this.drafts.discardInput(ownerId, key));
      this.views.delete(identity);
      await this.inspect(ownerId, key);
      return true;
    }
    if (view.version === undefined || view.phase === 'forbidden') return false;
    try {
      const { ready, slot } = await this.reload(ownerId, key);
      if (view.version !== slot.version) throw new RecoveryStorageError('StorageConflict');
      const version = await this.storage.discard(ownerId, key, slot.version);
      if (!this.session.isCurrent(ready.token)) return false;
      this.withoutRecording(identity, () => this.drafts.discardInput(ownerId, key));
      this.set(identity, slot.marker
        ? { phase: 'locked', version, marker: slot.marker, cleanupPending: view.cleanupPending }
        : { phase: 'empty', version });
      return true;
    } catch (error) {
      this.failIfCurrent(ownerId, identity, error);
      return false;
    }
  }

  async reconcile(ownerId: string, key: string): Promise<OrderView | undefined> {
    const identity = this.identity(ownerId, key);
    if (this.get(ownerId, key)?.active || !this.current(ownerId)) return;
    try {
      const { ready, slot, order } = await this.reload(ownerId, key);
      if (!slot.marker?.documentId || !slot.marker.revision || !order) return;
      if (BigInt(order.document.Revision) <= BigInt(slot.marker.revision)) {
        this.set(identity, { phase: 'locked', version: slot.version, marker: slot.marker, draft: slot.draft, code: 'RevisionNotAdvanced' });
        return;
      }
      const settled = await this.finish(ownerId, key, slot.marker.operationId, true, false);
      if (!settled || !this.session.isCurrent(ready.token)) return;
      this.withoutRecording(identity, () => this.drafts.discardInput(ownerId, key));
      for (const listener of this.reconciled) listener(ownerId, key, slot.marker);
      return order;
    } catch (error) {
      this.failIfCurrent(ownerId, identity, error);
      return;
    }
  }

  async prepare(ownerId: string, key: string, marker: RecoveryMarker): Promise<boolean> {
    const identity = this.identity(ownerId, key);
    const ready = this.current(ownerId);
    if (!ready) return false;
    try {
      await this.writes.get(identity);
      if (!this.get(ownerId, key)) await this.inspect(ownerId, key);
      const view = this.get(ownerId, key);
      if (!this.session.isCurrent(ready.token) || !view || view.version === undefined
        || (view.phase !== 'ready' && view.phase !== 'empty')) return false;
      if (!belongsToWarehouse(ready, marker.sourceWarehouseId, marker.targetWarehouseId)) return false;
      await this.storage.begin(ownerId, key, view.version, marker);
      this.set(identity, { phase: 'locked', version: view.version, marker, active: true, draft: this.drafts.get(ownerId, key) });
      return true;
    } catch (error) {
      if (error instanceof RecoveryStorageError && error.code === 'PendingOperation') {
        await this.inspect(ownerId, key);
        return false;
      }
      this.failIfCurrent(ownerId, identity, error);
      return false;
    }
  }

  markUnknown(ownerId: string, key: string, operationId: string) {
    const view = this.get(ownerId, key);
    if (view?.marker?.operationId === operationId) {
      this.set(this.identity(ownerId, key), { ...view, active: false });
    }
  }

  async finish(ownerId: string, key: string, operationId: string, consumeDraft: boolean, confirmed = consumeDraft): Promise<boolean> {
    const identity = this.identity(ownerId, key);
    const view = this.get(ownerId, key);
    try {
      const version = await this.storage.finish(ownerId, key, operationId, consumeDraft);
      this.cleanup.get(ownerId)?.delete(key);
      this.set(identity, { phase: consumeDraft || !this.drafts.get(ownerId, key)?.dirty ? 'empty' : 'ready', version });
      return true;
    } catch (error) {
      if (error instanceof RecoveryStorageError && error.code === 'OperationMismatch') {
        this.cleanup.get(ownerId)?.delete(key);
        if (view?.active) this.set(identity, { ...view, active: false });
        if (this.current(ownerId)) await this.inspect(ownerId, key);
        return false;
      }
      const pending = this.cleanup.get(ownerId) ?? new Map<string, Cleanup>();
      pending.set(key, { key, operationId, consumeDraft, confirmed });
      this.cleanup.set(ownerId, pending);
      this.set(identity, { ...view, phase: 'locked', active: false, cleanupPending: true });
      return false;
    }
  }

  async retryCleanup(ownerId: string, key: string): Promise<boolean> {
    const pending = this.cleanup.get(ownerId)?.get(key);
    if (!pending || !this.current(ownerId)) return false;
    try {
      const { slot } = await this.reload(ownerId, key);
      if (slot.marker?.operationId !== pending.operationId) {
        this.cleanup.get(ownerId)?.delete(key);
        await this.inspect(ownerId, key);
        return true;
      }
      return this.finish(ownerId, key, pending.operationId, pending.consumeDraft, pending.confirmed);
    } catch {
      return false;
    }
  }

  private onDraftChange = (change: DraftChange) => {
    const { ownerId, key } = change;
    const identity = this.identity(ownerId, key);
    if (this.muted.has(identity) || (change.type === 'write' && !change.record.dirty)) return;
    const ready = this.current(ownerId);
    if (!ready) return;
    const previous = this.writes.get(identity) ?? Promise.resolve();
    const task = previous.then(async () => {
      const view = this.get(ownerId, key);
      if (!this.session.isCurrent(ready.token) || !view || view.version === undefined
        || (view.phase !== 'empty' && view.phase !== 'ready')) return;
      try {
        const version = change.type === 'write'
          ? await this.storage.write(ownerId, key, view.version, change.record)
          : await this.storage.discard(ownerId, key, view.version);
        if (this.session.isCurrent(ready.token)) this.set(identity, { phase: change.type === 'write' ? 'ready' : 'empty', version });
      } catch (error) {
        if (this.session.isCurrent(ready.token)) this.fail(identity, error);
      }
    }).finally(() => {
      if (this.writes.get(identity) === task) this.writes.delete(identity);
    });
    this.writes.set(identity, task);
  };

  private async reload(ownerId: string, key: string) {
    await this.session.revalidate();
    const ready = this.current(ownerId);
    if (!ready) throw new GatewayError('AccountChanged', true);
    await this.writes.get(this.identity(ownerId, key));
    return { ready, ...await this.load(ready, key) };
  }

  private async load(ready: Ready, key: string) {
    const { accountId } = ready.token;
    const slot = await this.storage.read(accountId, key);
    if (!this.session.isCurrent(ready.token)) throw new GatewayError('AccountChanged', true);
    const { draft, marker } = slot;
    const id = orderIdFromKey(key);
    if (!belongsToWarehouse(ready, draft?.input.WarehouseId, draft?.originalWarehouseId,
      marker?.sourceWarehouseId, marker?.targetWarehouseId)) throw new GatewayError('WarehouseScopeDenied', true);
    if (draft && !(id ? ready.context.Capabilities.CanUpdateSalesDraft : ready.context.Capabilities.CanCreateSalesDraft)) {
      throw new GatewayError('AccessDenied', true);
    }
    if (marker?.kind === 'draft' && !(id ? ready.context.Capabilities.CanUpdateSalesDraft : ready.context.Capabilities.CanCreateSalesDraft)) {
      throw new GatewayError('AccessDenied', true);
    }
    if (marker?.kind === 'lifecycle' && marker.action && !hasSalesOrderActionPermission(marker.action, ready.context.Permissions)) {
      throw new GatewayError('AccessDenied', true);
    }
    let order: OrderView | undefined;
    if (id && (draft || marker)) {
      order = await this.gatewayFor(accountId).retrieveOrder(id);
      if (!this.session.isCurrent(ready.token)) throw new GatewayError('AccountChanged', true);
      if (order.document.Id !== id || !belongsToWarehouse(ready, order.document.WarehouseId)) {
        throw new GatewayError('WarehouseScopeDenied', true);
      }
    }
    return { slot, order };
  }

  private current(ownerId: string) {
    const state = this.session.getSnapshot();
    return state.phase === 'ready' && state.token.accountId === ownerId ? state : undefined;
  }

  private withoutRecording(identity: string, action: () => void) {
    this.muted.add(identity);
    try { action(); } finally { this.muted.delete(identity); }
  }

  private failIfCurrent(ownerId: string, identity: string, error: unknown) {
    if (error instanceof GatewayError && error.code === 'AccountChanged') return;
    if (this.current(ownerId)) this.fail(identity, error);
  }

  private fail(identity: string, error: unknown) {
    const previous = this.views.get(identity);
    if (error instanceof GatewayError && ['AccessDenied', 'WarehouseScopeDenied', 'DocumentUnavailable', 'AccountChanged'].includes(error.code)) {
      this.set(identity, { phase: 'forbidden', code: error.code });
      return;
    }
    const code = error instanceof GatewayError || error instanceof RecoveryStorageError ? error.code : 'StorageUnavailable';
    this.set(identity, { phase: code === 'StorageConflict' ? 'conflict' : 'error', version: previous?.version, code });
  }

  private identity(ownerId: string, key: string) {
    return JSON.stringify([ownerId, key]);
  }

  private set(identity: string, view: RecoveryView) {
    this.views.set(identity, view);
    for (const listener of this.listeners) listener();
  }
}
