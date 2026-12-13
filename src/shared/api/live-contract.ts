import type {
  CustomerOption, MobileBootstrapV1, OrderView, Page, ProductOption, SalesDocumentResponse, SalesOrderActionRequest,
  SalesOrderLineRequest, SalesOrderSaveRequest,
} from './contracts';
import { GatewayError } from './gateway';
import { buildSaveRequest, isCalendarDate, isPositiveInt32, isPositiveInt64, isSalesDocumentResponse, parseDecimalInput } from './validation';

type RecordValue = Record<string, unknown>;

function invalid(): never {
  throw new GatewayError('UnsupportedContract');
}

function object(value: unknown): RecordValue {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) invalid();
  return value as RecordValue;
}

function text(value: unknown): string {
  if (typeof value !== 'string') invalid();
  return value;
}

function boolean(value: unknown): boolean {
  if (typeof value !== 'boolean') invalid();
  return value;
}

function entityId(value: unknown): number {
  if (!isPositiveInt32(value)) invalid();
  return value;
}

function documentId(value: unknown): string {
  if (!isPositiveInt64(value) || value.startsWith('0')) invalid();
  return value;
}

function decimal(value: unknown, positive = false): string {
  const raw = text(value);
  if (parseDecimalInput(raw, positive) !== raw) invalid();
  return raw;
}

function array<T>(value: unknown, parse: (entry: unknown) => T): T[] {
  if (!Array.isArray(value)) invalid();
  return value.map(parse);
}

function requireUnique<T>(items: readonly T[], id: (item: T) => string | number) {
  if (new Set(items.map(id)).size !== items.length) invalid();
}

const dateTimePattern = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,7})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)?$/;

function calendarDate(value: unknown): string {
  const raw = text(value);
  const date = raw.slice(0, 10);
  if (!isCalendarDate(date) || (raw !== date && !dateTimePattern.test(raw))) invalid();
  return date;
}

function sessionTime(value: unknown): string | null {
  if (value === null) return null;
  const raw = text(value);
  if (!dateTimePattern.test(raw) || !/(?:Z|[+-]\d{2}:\d{2})$/.test(raw) || !Number.isFinite(Date.parse(raw))) invalid();
  calendarDate(raw);
  return raw;
}

export function decodeBootstrap(value: unknown): MobileBootstrapV1 {
  const wire = object(value);
  if (wire.SchemaVersion !== 1 || wire.ApiContractVersion !== 'mobile-v1') invalid();
  const capabilities = object(wire.Capabilities);
  const warehouses = array(wire.Warehouses, (warehouse) => {
    const { Id, Name } = object(warehouse);
    return { Id: entityId(Id), Name: text(Name) };
  });
  requireUnique(warehouses, ({ Id }) => Id);
  return {
    SchemaVersion: 1,
    ApiContractVersion: 'mobile-v1',
    UserId: documentId(wire.UserId),
    Username: text(wire.Username),
    DisplayName: text(wire.DisplayName),
    Permissions: array(wire.Permissions, text),
    Capabilities: {
      CanReadSalesDrafts: boolean(capabilities.CanReadSalesDrafts),
      CanCreateSalesDraft: boolean(capabilities.CanCreateSalesDraft),
      CanUpdateSalesDraft: boolean(capabilities.CanUpdateSalesDraft),
    },
    Warehouses: warehouses,
    IssuedUtc: sessionTime(wire.IssuedUtc),
    ExpiresUtc: sessionTime(wire.ExpiresUtc),
  };
}

export function decodeSessionStatus(value: unknown) {
  const { UserId, AccountInactive } = object(value);
  return { UserId: UserId === '' || UserId === null ? null : documentId(UserId), AccountInactive: boolean(AccountInactive) };
}

function nextRevision(revision: string): string {
  const expected = (BigInt(revision) + 1n).toString();
  if (!isPositiveInt64(expected)) throw new GatewayError('SalesOrderRevisionConflict', true);
  return expected;
}

export function prepareDraftRequest(request: SalesOrderSaveRequest) {
  const invalidRequest = () => new GatewayError('InvalidRequest', true);
  const { Id, Revision, Lines, OrderDate } = request;
  if ((Id === undefined) !== (Revision === undefined) || !Array.isArray(Lines) || typeof OrderDate !== 'string') {
    throw invalidRequest();
  }
  if (Lines.some((line) => !line || typeof line.LineId !== 'string' ||
      typeof line.Quantity !== 'string' || typeof line.UnitPrice !== 'string' ||
      line.Quantity.includes(',') || line.UnitPrice.includes(','))) throw invalidRequest();

  const existing = Id !== undefined && Revision !== undefined ? { id: Id, revision: Revision } : undefined;
  const validated = buildSaveRequest(request, existing);
  if (!validated.ok || Id?.startsWith('0') || Revision?.startsWith('0')) throw invalidRequest();

  return { body: validated.value, expectedRevision: Revision === undefined ? '1' : nextRevision(Revision) };
}

export function prepareOrderActionRequest(request: SalesOrderActionRequest) {
  const { Id, Revision } = request;
  if (!isPositiveInt64(Id) || Id.startsWith('0') || !isPositiveInt64(Revision) || Revision.startsWith('0')) {
    throw new GatewayError('InvalidRequest', true);
  }
  return { body: { Id, Revision }, expectedRevision: nextRevision(Revision) };
}

export function decodeSalesAck(
  value: unknown,
  id: string | undefined,
  expectedRevision: string,
  state: SalesDocumentResponse['State'],
): SalesDocumentResponse {
  if (!isSalesDocumentResponse(value) || value.State !== state || value.Id.startsWith('0') ||
      (id !== undefined && value.Id !== id) || value.Revision !== expectedRevision) throw new GatewayError('OutcomeUnknown');
  return { Id: value.Id, Revision: value.Revision, State: value.State };
}

export function decodePage<T>(value: unknown, take: number, parse: (row: unknown) => T): Page<T> {
  const wire = object(value);
  const items = array(wire.Entities, parse);
  const total = wire.TotalCount;
  if (typeof total !== 'number' || total < 0 || (total !== 0 && !isPositiveInt32(total)) || items.length > take) invalid();
  return { items, total };
}

function documentState(value: unknown): SalesDocumentResponse['State'] {
  if (value !== 1 && value !== 2 && value !== 3 && value !== 4) invalid();
  return value;
}

function summary(wire: RecordValue) {
  return {
    document: {
      Id: documentId(wire.Id),
      Revision: documentId(wire.Revision),
      State: documentState(wire.State),
      WarehouseId: entityId(wire.WarehouseId),
      CustomerId: entityId(wire.CustomerId),
      OrderDate: calendarDate(wire.OrderDate),
    },
    orderNumber: text(wire.Number),
    customerName: text(wire.CustomerName),
    warehouseName: text(wire.WarehouseName),
  };
}

export function decodeOrderSummary(value: unknown): OrderView {
  const row = summary(object(value));
  return {
    ...row,
    document: { ...row.document, TaxId: null, Lines: [] },
    lineLabels: {},
    total: null,
    hasOpenDeliveries: false,
    supported: false,
  };
}

export function decodeOrderDetail(value: unknown): OrderView {
  const wire = object(value);
  const entity = object(wire.Entity);
  const row = summary(entity);
  const lineLabels: OrderView['lineLabels'] = {};
  const lines = array<SalesOrderLineRequest>(wire.Lines, (entry) => {
    const line = object(entry);
    const LineId = documentId(line.LineId);
    if (lineLabels[LineId]) invalid();
    lineLabels[LineId] = { productName: text(line.ProductName), unitName: text(line.UnitName) };
    return {
      LineId,
      ProductId: entityId(line.ProductId),
      UnitMeasureId: entityId(line.UnitMeasureId),
      Quantity: decimal(line.Quantity, true),
      UnitPrice: decimal(line.UnitPrice),
    };
  });
  const total = entity.Total == null ? null : text(entity.Total);
  if (total !== null && !/^\d+(?:\.\d+)?$/.test(total)) invalid();
  return {
    ...row,
    document: { ...row.document, TaxId: entity.TaxId == null ? null : entityId(entity.TaxId), Lines: lines },
    lineLabels,
    total,
    hasOpenDeliveries: boolean(wire.HasOpenDeliveries),
    supported: false,
    lifecycleSupported: false,
  };
}

export function decodeCustomer(value: unknown): CustomerOption {
  const wire = object(value);
  return { id: entityId(wire.Id), number: text(wire.Number), name: text(wire.Name) };
}

export function decodeProduct(value: unknown): ProductOption {
  const wire = object(value);
  if (wire.Physical !== true) invalid();
  return {
    ...decodeCustomer(wire),
    baseUnitMeasureId: entityId(wire.BaseUnitMeasureId),
    unitName: text(wire.BaseUnitMeasureName),
    unitPriceText: decimal(wire.UnitPriceText),
    physical: true,
  };
}

export function decodeProductFact(value: unknown) {
  const wire = object(value);
  return {
    id: entityId(wire.Id),
    physical: wire.Physical === true,
    baseUnitMeasureId: isPositiveInt32(wire.BaseUnitMeasureId) ? wire.BaseUnitMeasureId : null,
  };
}
