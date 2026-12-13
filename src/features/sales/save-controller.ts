import type { OrderView, SalesDocumentResponse, SalesOrderSaveRequest } from '../../shared/api/contracts';
import { GatewayError, type SalesGateway } from '../../shared/api/gateway';
import { buildSaveRequest, isSalesDocumentResponse } from '../../shared/api/validation';
import type { ContextToken, SessionCoordinator } from '../session/session-coordinator';
import type { DraftStore } from './draft-store';
import type { OperationRegistry } from './operation-registry';

type SaveResult = 'saved' | 'rejected' | 'unknown' | 'blocked' | 'stale';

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
    'AccessDenied', 'WarehouseScopeDenied', 'DocumentUnavailable'].includes(code);
}

export class SaveController {
  private readonly errors = new Map<string, Record<string, string>>();

  constructor(
    private readonly session: SessionCoordinator,
    private readonly drafts: DraftStore,
    private readonly operations: OperationRegistry,
    private readonly gatewayFor: (ownerId: string) => SalesGateway,
    private readonly online: () => boolean = () => navigator.onLine,
    private readonly timeoutMs = 30_000,
  ) {}

  getErrors(ownerId: string, key: string) {
    return this.errors.get(JSON.stringify([ownerId, key]));
  }

  async save(ownerId: string, key: string): Promise<SaveResult> {
    const current = this.session.getSnapshot();
    const draft = this.drafts.get(ownerId, key);
    if (current.phase !== 'ready' || current.token.accountId !== ownerId || !draft || !this.online()) {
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
    if (!this.operations.begin(ownerId, key, { operationId, token, request })) return 'blocked';

    await this.session.revalidate();
    const checked = this.session.getSnapshot();
    if (!this.session.isCurrent(token) || checked.phase !== 'ready') {
      this.operations.settle(ownerId, key, operationId, { state: 'rejected', code: 'ContextChanged' });
      return 'stale';
    }
    const { Capabilities, Permissions, Warehouses } = checked.context;
    const oldWarehouse = draft.originalWarehouseId ?? request.WarehouseId;
    const hasWarehouses = [request.WarehouseId, oldWarehouse].every(id => Warehouses.some(warehouse => warehouse.Id === id));
    if (!this.online() || !hasWarehouses || !Permissions.includes('MasterData:Read')
      || !Capabilities.CanReadSalesDrafts
      || !(request.Id ? Capabilities.CanUpdateSalesDraft : Capabilities.CanCreateSalesDraft)) {
      this.operations.settle(ownerId, key, operationId, { state: 'rejected', code: this.online() ? 'AccessDenied' : 'Offline' });
      return 'blocked';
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
          return 'stale';
        }
        return stillCurrent ? 'rejected' : 'stale';
      }
      this.operations.settle(ownerId, key, operationId, { state: 'unknown' });
      return stillCurrent ? 'unknown' : 'stale';
    }

    this.operations.settle(ownerId, key, operationId, { state: 'acknowledged', ack, hydrated: false });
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
      const draft = this.drafts.get(ownerId, key);
      this.drafts.upsert({
        ...draft,
        ownerId,
        key,
        input: current.document,
        customerName: current.customerName,
        lineLabels: current.lineLabels,
        originalWarehouseId: current.document.WarehouseId,
        id: ack.Id,
        revision: current.document.Revision,
        dirty: false,
        nextLineId: draft?.nextLineId ?? '1',
      });
      this.operations.markHydrated(ownerId, key, operationId);
      return 'saved';
    } catch {
      return this.session.isCurrent(token) ? 'blocked' : 'stale';
    }
  }

  async reconcileExisting(ownerId: string, key: string): Promise<OrderView> {
    await this.session.revalidate();
    const current = this.session.getSnapshot();
    const operation = this.operations.get(ownerId, key);
    const id = operation?.ack?.Id ?? operation?.request.Id ?? this.drafts.get(ownerId, key)?.id;
    if (current.phase !== 'ready' || current.token.accountId !== ownerId || !id) {
      throw new GatewayError('DocumentUnavailable', true);
    }
    const result = await this.gatewayFor(ownerId).retrieveOrder(id);
    if (!this.session.isCurrent(current.token)) throw new GatewayError('AccountChanged', true);
    return result;
  }
}
