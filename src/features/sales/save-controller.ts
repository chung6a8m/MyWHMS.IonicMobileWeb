import type { OrderView, SalesDocumentResponse, SalesOrderSaveRequest } from '../../shared/api/contracts';
import { GatewayError, salesWriteTimeoutMs, type SalesGateway } from '../../shared/api/gateway';
import { buildSaveRequest, isSalesDocumentResponse } from '../../shared/api/validation';
import type { DraftRecoveryCoordinator } from '../recovery/draft-recovery';
import type { ContextToken, SessionCoordinator } from '../session/session-coordinator';
import type { DraftRecord, DraftStore } from './draft-store';
import type { OperationRegistry } from './operation-registry';

type SaveResult = 'saved' | 'rejected' | 'unknown' | 'blocked' | 'stale';
type AdoptResult = 'adopted' | 'not-advanced' | 'changed' | 'blocked' | 'stale';

function validAck(ack: SalesDocumentResponse, request: SalesOrderSaveRequest) {
  const revision = request.Revision ? (BigInt(request.Revision) + 1n).toString() : '1';
  return isSalesDocumentResponse(ack)
    && (!request.Id || ack.Id === request.Id)
    && ack.Revision === revision && ack.State === 1;
}

function withAckTimeout<T>(pending: Promise<T>, timeoutMs: number) {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new GatewayError('OutcomeUnknown')), timeoutMs);
    pending.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

function contextWasInvalidated(code: string) {
  return ['AccountChanged', 'AccountInactive', 'NotLoggedIn', 'AntiforgeryRejected',
    'AccessDenied', 'WarehouseScopeDenied', 'DocumentUnavailable', 'SalesOrderNotFound', 'SalesOrderTransitionInvalid'].includes(code);
}

function recordFromOrder(ownerId: string, key: string, view: OrderView, previous?: DraftRecord): DraftRecord {
  const { Id, Revision, WarehouseId, CustomerId, OrderDate, TaxId, Lines } = view.document;
  const limit = 9223372036854775807n;
  const prior = BigInt(previous?.nextLineId ?? '1');
  const next = Lines.reduce((candidate, { LineId }) => {
    const line = BigInt(LineId);
    return line >= candidate ? line + 1n : candidate;
  }, prior > 0n ? prior : 1n);
  return {
    ownerId, key, id: Id, revision: Revision, originalWarehouseId: WarehouseId,
    input: { WarehouseId, CustomerId, OrderDate, TaxId, Lines: Lines.map(line => ({ ...line })) },
    customerName: view.customerName, lineLabels: view.lineLabels,
    dirty: false, nextLineId: (next > limit ? limit - 1n : next).toString(),
  };
}

export class SaveController {
  private readonly errors = new Map<string, Record<string, string>>();

  constructor(
    private readonly session: SessionCoordinator,
    private readonly drafts: DraftStore,
    private readonly operations: OperationRegistry,
    private readonly gatewayFor: (ownerId: string) => SalesGateway,
    private readonly online: () => boolean = () => navigator.onLine,
    private readonly timeoutMs = salesWriteTimeoutMs,
    private readonly verifyRelease?: () => Promise<boolean>,
    private readonly lifecycleBlocks?: (ownerId: string, orderId: string) => boolean,
    private readonly recovery?: DraftRecoveryCoordinator,
  ) {
    recovery?.observeReconciled((ownerId, key, marker) => {
      if (marker.kind === 'draft') this.operations.releaseReconciledUpdate(ownerId, key, marker.operationId);
    });
  }

  getErrors(ownerId: string, key: string) {
    return this.errors.get(JSON.stringify([ownerId, key]));
  }

  async save(ownerId: string, key: string): Promise<SaveResult> {
    const current = this.session.getSnapshot();
    const draft = this.drafts.get(ownerId, key);
    if (current.phase !== 'ready' || current.token.accountId !== ownerId || !draft || !this.online()
      || (draft.id && this.lifecycleBlocks?.(ownerId, draft.id))) {
      return 'blocked';
    }
    const errorKey = JSON.stringify([ownerId, key]);
    const validated = buildSaveRequest(draft.input,
      draft.id && draft.revision ? { id: draft.id, revision: draft.revision } : undefined);
    if (!validated.ok) {
      this.errors.set(errorKey, validated.errors);
      return 'rejected';
    }
    this.errors.delete(errorKey);
    const request = validated.value;
    const token = current.token;
    const operationId = crypto.randomUUID();
    const sourceWarehouseId = draft.originalWarehouseId ?? request.WarehouseId;
    if (!this.operations.begin(ownerId, key, { operationId, token, request, sourceWarehouseId })) return 'blocked';

    await this.session.revalidate();
    if (this.verifyRelease && this.session.isCurrent(token) && !await this.verifyRelease()) {
      this.operations.settle(ownerId, key, operationId, { state: 'rejected', code: 'ReleaseUnavailable' });
      return this.session.isCurrent(token) ? 'blocked' : 'stale';
    }
    const checked = this.session.getSnapshot();
    if (!this.session.isCurrent(token) || checked.phase !== 'ready') {
      this.operations.settle(ownerId, key, operationId, { state: 'rejected', code: 'ContextChanged' });
      return 'stale';
    }
    const { Capabilities, Permissions, Warehouses } = checked.context;
    const hasWarehouses = [request.WarehouseId, sourceWarehouseId].every(id => Warehouses.some(warehouse => warehouse.Id === id));
    const online = this.online();
    if (!online || !hasWarehouses || !Permissions.includes('MasterData:Read')
      || !Capabilities.CanReadSalesDrafts
      || !(request.Id ? Capabilities.CanUpdateSalesDraft : Capabilities.CanCreateSalesDraft)) {
      this.operations.settle(ownerId, key, operationId, { state: 'rejected', code: online ? 'AccessDenied' : 'Offline' });
      return 'blocked';
    }

    if (this.recovery) {
      const persisted = await this.recovery.prepare(ownerId, key, {
        operationId, kind: 'draft', documentId: request.Id, revision: request.Revision,
        sourceWarehouseId, targetWarehouseId: request.WarehouseId,
      });
      if (!persisted) {
        this.operations.settle(ownerId, key, operationId, { state: 'rejected', code: 'StorageUnavailable' });
        return this.session.isCurrent(token) ? 'blocked' : 'stale';
      }
      if (!this.session.isCurrent(token) || !this.online()) {
        await this.recovery.finish(ownerId, key, operationId, false);
        this.operations.settle(ownerId, key, operationId, { state: 'rejected', code: 'ContextChanged' });
        return this.session.isCurrent(token) ? 'blocked' : 'stale';
      }
    }

    const gateway = this.gatewayFor(ownerId);
    let ack: SalesDocumentResponse;
    try {
      ack = await withAckTimeout(gateway.saveDraft(request), this.timeoutMs);
      if (!validAck(ack, request)) throw new GatewayError('OutcomeUnknown');
    } catch (error) {
      const stillCurrent = this.session.isCurrent(token);
      if (error instanceof GatewayError && error.knownRejection) {
        this.operations.settle(ownerId, key, operationId, { state: 'rejected', code: error.code });
        if (stillCurrent && contextWasInvalidated(error.code)) {
          this.session.invalidate('changed');
          void this.session.revalidate();
          await this.recovery?.finish(ownerId, key, operationId, false);
          return 'stale';
        }
        await this.recovery?.finish(ownerId, key, operationId, false);
        return this.session.isCurrent(token) ? 'rejected' : 'stale';
      }
      this.operations.settle(ownerId, key, operationId, { state: 'unknown' });
      this.recovery?.markUnknown(ownerId, key, operationId);
      return stillCurrent ? 'unknown' : 'stale';
    }

    this.operations.settle(ownerId, key, operationId, { state: 'acknowledged', ack, hydrated: false });
    await this.recovery?.finish(ownerId, key, operationId, true);
    return this.retrieveAcknowledged(ownerId, key, token, operationId, ack);
  }

  async hydrateAcknowledged(ownerId: string, key: string): Promise<'saved' | 'blocked' | 'stale'> {
    await this.session.revalidate();
    const checked = this.session.getSnapshot();
    const operation = this.operations.get(ownerId, key);
    if (checked.phase !== 'ready' || checked.token.accountId !== ownerId) return 'stale';
    if (operation?.state !== 'acknowledged') return 'blocked';
    if (operation.hydrated) return 'saved';
    if (!checked.context.Warehouses.some(({ Id }) => Id === operation.request.WarehouseId)) return 'blocked';
    return this.retrieveAcknowledged(ownerId, key, checked.token, operation.operationId, operation.ack);
  }

  private async retrieveAcknowledged(ownerId: string, key: string, token: ContextToken, operationId: string,
    ack: SalesDocumentResponse): Promise<'saved' | 'blocked' | 'stale'> {
    if (!this.session.isCurrent(token)) return 'stale';
    try {
      const current = await this.gatewayFor(ownerId).retrieveOrder(ack.Id);
      if (!this.session.isCurrent(token)) return 'stale';
      if (current.document.Id !== ack.Id || BigInt(current.document.Revision) < BigInt(ack.Revision)) return 'blocked';
      const operation = this.operations.get(ownerId, key);
      if (operation?.operationId !== operationId || operation.state !== 'acknowledged') return 'stale';
      if (operation.hydrated) return 'saved';
      this.drafts.upsert(recordFromOrder(ownerId, key, current, this.drafts.get(ownerId, key)));
      this.operations.markHydrated(ownerId, key, operationId);
      return 'saved';
    } catch {
      return this.session.isCurrent(token) ? 'blocked' : 'stale';
    }
  }

  async reconcileExisting(ownerId: string, key: string): Promise<OrderView> {
    return (await this.readReconciliation(ownerId, key)).order;
  }

  async adoptServerVersion(ownerId: string, key: string, displayedRevision: string): Promise<AdoptResult> {
    const operation = this.operations.get(ownerId, key);
    const sentRevision = operation?.request.Revision;
    if (!operation?.request.Id || !sentRevision || (operation.state !== 'unknown'
      && !(operation.state === 'rejected' && operation.code === 'SalesOrderRevisionConflict'))) return 'blocked';

    try {
      const { order, token } = await this.readReconciliation(ownerId, key);
      if (!this.session.isCurrent(token) || this.operations.get(ownerId, key) !== operation) return 'stale';
      if (order.document.Revision !== displayedRevision) return 'changed';
      if (BigInt(order.document.Revision) <= BigInt(sentRevision)) return 'not-advanced';

      if (this.recovery) {
        const local = operation.state === 'unknown'
          ? await this.recovery.finish(ownerId, key, operation.operationId, true, false)
          : await this.recovery.discard(ownerId, key);
        const cleanup = this.recovery.getPendingCleanup(ownerId);
        if (!local && (cleanup?.key !== key || cleanup.operationId !== operation.operationId)) return 'blocked';
        if (!this.session.isCurrent(token) || this.operations.get(ownerId, key) !== operation) return 'stale';
      }

      if (order.supported) {
        this.drafts.upsert(recordFromOrder(ownerId, key, order, this.drafts.get(ownerId, key)));
      } else {
        this.drafts.discardInput(ownerId, key);
      }
      return this.operations.releaseReconciledUpdate(ownerId, key, operation.operationId) ? 'adopted' : 'stale';
    } catch (error) {
      return error instanceof GatewayError && error.code === 'AccountChanged' ? 'stale' : 'blocked';
    }
  }

  private async readReconciliation(ownerId: string, key: string) {
    await this.session.revalidate();
    const current = this.session.getSnapshot();
    const operation = this.operations.get(ownerId, key);
    const draft = this.drafts.get(ownerId, key);
    const id = operation?.ack?.Id ?? operation?.request.Id ?? draft?.id;
    if (current.phase !== 'ready' || current.token.accountId !== ownerId || !id) {
      throw new GatewayError('DocumentUnavailable', true);
    }
    const { Capabilities, Permissions, Warehouses } = current.context;
    if (!Capabilities.CanReadSalesDrafts || !Capabilities.CanUpdateSalesDraft || !Permissions.includes('MasterData:Read')) {
      throw new GatewayError('AccessDenied', true);
    }
    const checkWarehouse = (warehouseId: number | null | undefined) => warehouseId == null
      || Warehouses.some(({ Id }) => Id === warehouseId);
    if (![operation?.sourceWarehouseId, operation?.request.WarehouseId, draft?.input.WarehouseId].every(checkWarehouse)) {
      throw new GatewayError('WarehouseScopeDenied', true);
    }
    const order = await this.gatewayFor(ownerId).retrieveOrder(id);
    if (!this.session.isCurrent(current.token)) throw new GatewayError('AccountChanged', true);
    if (order.document.Id !== id || !checkWarehouse(order.document.WarehouseId)) {
      throw new GatewayError('DocumentUnavailable', true);
    }
    return { order, token: current.token };
  }
}
