import type { OrderView, SalesDocumentResponse, SalesOrderAction, SalesOrderActionRequest } from '../../shared/api/contracts';
import { GatewayError, type SalesGateway } from '../../shared/api/gateway';
import { canTransitionSalesOrder, salesOrderActionTarget } from '../../shared/api/order-actions';
import { isSalesDocumentResponse } from '../../shared/api/validation';
import type { DraftRecoveryCoordinator } from '../recovery/draft-recovery';
import type { ContextToken, SessionCoordinator, SessionSnapshot } from '../session/session-coordinator';
import type { DraftStore } from './draft-store';
import type { OperationRegistry } from './operation-registry';

type Phase = 'pending' | 'unknown' | 'awaiting-retrieve' | 'rejected' | 'applied' | 'reconciled';

export type LifecycleEntry = {
  phase: Phase;
  action: SalesOrderAction;
  revision: string;
  warehouseId: number;
  operationId: string;
  code?: string;
  ack?: SalesDocumentResponse;
};

export type LifecycleResult =
  | { status: 'applied' | 'reconciled'; order: OrderView }
  | { status: 'blocked' | 'stale' | 'unknown' | 'rejected' | 'awaiting-retrieve'; code: string };

type Ready = Extract<SessionSnapshot, { phase: 'ready' }>;

function inScope(state: Ready, warehouseId: number) {
  return state.context.Capabilities.CanReadSalesDrafts && state.context.Warehouses.some(({ Id }) => Id === warehouseId);
}

function boundAck(action: SalesOrderAction, input: SalesOrderActionRequest, ack: SalesDocumentResponse) {
  return isSalesDocumentResponse(ack) && ack.Id === input.Id
    && ack.State === salesOrderActionTarget(action) && ack.Revision === (BigInt(input.Revision) + 1n).toString();
}

export class OrderLifecycleController {
  private readonly records = new Map<string, LifecycleEntry>();
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly session: SessionCoordinator,
    private readonly drafts: DraftStore,
    private readonly draftOperations: OperationRegistry,
    private readonly gatewayFor: (ownerId: string) => SalesGateway,
    private readonly verifyRelease?: () => Promise<boolean>,
    private readonly online: () => boolean = () => navigator.onLine,
    private readonly recovery?: DraftRecoveryCoordinator,
  ) {
    recovery?.observeReconciled((ownerId, _key, marker) => {
      if (marker.kind !== 'lifecycle' || !marker.documentId) return;
      const previous = this.get(ownerId, marker.documentId);
      if (previous?.operationId === marker.operationId && previous.phase !== 'pending') {
        this.set(ownerId, marker.documentId, { ...previous, phase: 'reconciled', code: undefined });
      }
    });
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  get = (ownerId: string, orderId: string) => this.records.get(this.key(ownerId, orderId));

  isBlocking = (ownerId: string, orderId: string) => {
    const phase = this.get(ownerId, orderId)?.phase;
    return phase === 'pending' || phase === 'unknown' || phase === 'awaiting-retrieve';
  };

  hasPending = (ownerId: string) => this.hasPhase(ownerId, ['pending']);

  hasUnresolved = (ownerId: string) => this.hasPhase(ownerId, ['unknown', 'awaiting-retrieve']);

  private hasPhase(ownerId: string, phases: Phase[]) {
    const prefix = `${JSON.stringify(ownerId)}:`;
    return [...this.records].some(([key, record]) => key.startsWith(prefix) && phases.includes(record.phase));
  }

  private key(ownerId: string, orderId: string) {
    return `${JSON.stringify(ownerId)}:${orderId}`;
  }

  private set(ownerId: string, orderId: string, record: LifecycleEntry) {
    this.records.set(this.key(ownerId, orderId), record);
    for (const listener of this.listeners) listener();
  }

  private draftBlocks(ownerId: string, orderId: string) {
    const key = `existing:${orderId}`;
    const draft = this.drafts.get(ownerId, key);
    const operation = this.draftOperations.get(ownerId, key);
    return draft?.dirty || operation?.state === 'pending' || operation?.state === 'unknown'
      || (operation?.state === 'acknowledged' && !operation.hydrated);
  }

  async run(ownerId: string, action: SalesOrderAction, order: OrderView): Promise<LifecycleResult> {
    const { Id, Revision, WarehouseId, State } = order.document;
    const opened = this.session.getSnapshot();
    if (opened.phase !== 'ready' || opened.token.accountId !== ownerId || !inScope(opened, WarehouseId)
      || !order.lifecycleSupported || !canTransitionSalesOrder(action, State, opened.context.Permissions)) {
      return { status: 'blocked', code: 'AccessDenied' };
    }
    if (!this.online()) return { status: 'blocked', code: 'Offline' };
    if (this.isBlocking(ownerId, Id) || this.draftBlocks(ownerId, Id)) return { status: 'blocked', code: 'DraftPending' };
    if (this.get(ownerId, Id)?.code === 'SalesOrderPendingDeliveries') {
      return { status: 'blocked', code: 'SalesOrderPendingDeliveries' };
    }
    const gateway = this.gatewayFor(ownerId);
    if (!gateway.transitionOrder) return { status: 'blocked', code: 'WritesDisabled' };
    const record: LifecycleEntry = {
      operationId: crypto.randomUUID(), phase: 'pending', action, revision: Revision, warehouseId: WarehouseId,
    };
    this.set(ownerId, Id, record);
    const settle = (phase: Phase, code?: string, ack?: SalesDocumentResponse) => {
      this.set(ownerId, Id, { ...record, phase, code, ack });
    };
    const token = opened.token;
    const reject = (code: string): LifecycleResult => {
      settle('rejected', code);
      if (!this.session.isCurrent(token)) return { status: 'stale', code };
      if (['AccountChanged', 'AccountInactive', 'NotLoggedIn', 'AntiforgeryRejected',
        'AccessDenied', 'WarehouseScopeDenied', 'DocumentUnavailable'].includes(code)) {
        this.session.invalidate('changed');
        void this.session.revalidate();
        return { status: 'stale', code };
      }
      return { status: 'rejected', code };
    };

    let current: OrderView;
    try {
      await this.session.revalidate();
      if (!this.session.isCurrent(token)) return reject('ContextChanged');
      current = await gateway.retrieveOrder(Id);
      if (this.verifyRelease && this.session.isCurrent(token) && !await this.verifyRelease()) return reject('ReleaseUnavailable');
    } catch (error) {
      return reject(error instanceof GatewayError ? error.code : 'ServiceUnavailable');
    }

    const checked = this.session.getSnapshot();
    if (!this.session.isCurrent(token) || checked.phase !== 'ready') return reject('ContextChanged');
    if (!this.online()) return reject('Offline');
    if (this.draftBlocks(ownerId, Id)) return reject('DraftPending');
    if (current.document.Id !== Id || !inScope(checked, current.document.WarehouseId)) return reject('WarehouseScopeDenied');
    if (current.document.Revision !== Revision || current.document.WarehouseId !== WarehouseId) {
      return reject('SalesOrderRevisionConflict');
    }
    if (!current.lifecycleSupported || !canTransitionSalesOrder(action, current.document.State, checked.context.Permissions)) {
      return reject('SalesOrderTransitionInvalid');
    }
    if (action !== 'Confirm' && current.hasOpenDeliveries) return reject('SalesOrderPendingDeliveries');

    const key = `existing:${Id}`;
    if (this.recovery) {
      const persisted = await this.recovery.prepare(ownerId, key, {
        operationId: record.operationId, kind: 'lifecycle', action, documentId: Id, revision: Revision,
        sourceWarehouseId: WarehouseId, targetWarehouseId: WarehouseId,
      });
      if (!persisted) return reject('StorageUnavailable');
      if (!this.session.isCurrent(token) || !this.online() || this.draftBlocks(ownerId, Id)) {
        await this.recovery.finish(ownerId, key, record.operationId, false);
        return reject('ContextChanged');
      }
    }
    const request = { Id, Revision };
    let ack: SalesDocumentResponse;
    try {
      ack = await gateway.transitionOrder(action, request);
      if (!boundAck(action, request, ack)) throw new GatewayError('OutcomeUnknown');
    } catch (error) {
      if (error instanceof GatewayError && error.knownRejection) {
        const result = reject(error.code);
        await this.recovery?.finish(ownerId, key, record.operationId, false);
        return this.session.isCurrent(token) ? result : { status: 'stale', code: 'ContextChanged' };
      }
      settle('unknown', 'OutcomeUnknown');
      this.recovery?.markUnknown(ownerId, key, record.operationId);
      return this.session.isCurrent(token) ? { status: 'unknown', code: 'OutcomeUnknown' } : { status: 'stale', code: 'ContextChanged' };
    }
    settle('awaiting-retrieve', 'Acknowledged', ack);
    await this.recovery?.finish(ownerId, key, record.operationId, false, true);
    if (!this.session.isCurrent(token)) return { status: 'stale', code: 'ContextChanged' };
    return this.readAfterAction(ownerId, Id, token, true);
  }

  async reconcile(ownerId: string, orderId: string): Promise<LifecycleResult> {
    if (this.get(ownerId, orderId)?.phase === 'pending') return { status: 'blocked', code: 'DraftPending' };
    await this.session.revalidate();
    const state = this.session.getSnapshot();
    if (state.phase !== 'ready' || state.token.accountId !== ownerId) return { status: 'stale', code: 'ContextChanged' };
    return this.readAfterAction(ownerId, orderId, state.token, false);
  }

  private async readAfterAction(ownerId: string, orderId: string, token: ContextToken, acknowledged: boolean): Promise<LifecycleResult> {
    const entry = this.get(ownerId, orderId);
    const checked = this.session.getSnapshot();
    if (checked.phase !== 'ready' || !this.session.isCurrent(token)) return { status: 'stale', code: 'ContextChanged' };
    if (entry && !inScope(checked, entry.warehouseId)) return { status: 'blocked', code: 'WarehouseScopeDenied' };
    let current: OrderView;
    try {
      current = await this.gatewayFor(ownerId).retrieveOrder(orderId);
    } catch (error) {
      if (!this.session.isCurrent(token)) return { status: 'stale', code: 'ContextChanged' };
      if (entry?.phase === 'awaiting-retrieve') return { status: 'awaiting-retrieve', code: 'Acknowledged' };
      return { status: 'blocked', code: error instanceof GatewayError ? error.code : 'ServiceUnavailable' };
    }
    if (!this.session.isCurrent(token) || this.get(ownerId, orderId) !== entry) return { status: 'stale', code: 'ContextChanged' };
    if (current.document.Id !== orderId || !inScope(checked, current.document.WarehouseId)) {
      return { status: 'blocked', code: 'DocumentUnavailable' };
    }
    const revision = BigInt(current.document.Revision);
    if (entry?.phase === 'unknown' && revision <= BigInt(entry.revision)) {
      return { status: 'unknown', code: 'RevisionNotAdvanced' };
    }
    if (entry?.phase === 'awaiting-retrieve' && entry.ack && (revision < BigInt(entry.ack.Revision)
      || (current.document.Revision === entry.ack.Revision && current.document.State !== entry.ack.State))) {
      return { status: 'awaiting-retrieve', code: 'Acknowledged' };
    }
    if (entry?.code === 'SalesOrderPendingDeliveries' && current.hasOpenDeliveries) {
      return { status: 'rejected', code: 'SalesOrderPendingDeliveries' };
    }
    if (entry?.phase === 'unknown' && this.recovery) {
      await this.recovery.finish(ownerId, `existing:${orderId}`, entry.operationId, false);
      if (!this.session.isCurrent(token) || this.get(ownerId, orderId) !== entry) return { status: 'stale', code: 'ContextChanged' };
    }
    const status = acknowledged ? 'applied' : 'reconciled';
    if (entry) this.set(ownerId, orderId, { ...entry, phase: status, code: undefined });
    return { status, order: current };
  }
}
