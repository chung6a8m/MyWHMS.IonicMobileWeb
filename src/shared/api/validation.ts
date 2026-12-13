import type {
  DraftInput, SalesDocumentResponse, SalesOrderLineRequest, SalesOrderSaveRequest, ValidationResult,
} from './contracts';

const maxInt64 = '9223372036854775807';
const maxInt32 = 2_147_483_647;

export function isPositiveInt64(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return false;
  const digits = value.replace(/^0+/, '');
  return digits.length > 0 && (digits.length < maxInt64.length ||
    (digits.length === maxInt64.length && digits <= maxInt64));
}

export function isPositiveInt32(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= maxInt32;
}

export function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000-') || value === '0001-01-01') return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.valueOf()) && date.toISOString().startsWith(`${value}T`);
}

export function parseDecimalInput(raw: string, requirePositive: boolean): string | undefined {
  const normalized = raw.replace(',', '.');
  if (!/^\d{1,13}(?:\.\d{1,6})?$/.test(normalized)) return undefined;
  if (requirePositive && !/[1-9]/.test(normalized)) return undefined;
  return normalized;
}

export function isSalesDocumentResponse(value: unknown): value is SalesDocumentResponse {
  if (!value || typeof value !== 'object') return false;
  const ack = value as Record<string, unknown>;
  return isPositiveInt64(ack.Id) && isPositiveInt64(ack.Revision) &&
    (ack.State === 1 || ack.State === 2 || ack.State === 3 || ack.State === 4);
}

export function buildSaveRequest(
  input: DraftInput,
  existing?: { id: string; revision: string },
): ValidationResult<SalesOrderSaveRequest> {
  const errors: Record<string, string> = {};
  const { WarehouseId, CustomerId, OrderDate, TaxId } = input;
  if (!isPositiveInt32(WarehouseId)) errors.WarehouseId = 'required';
  if (!isPositiveInt32(CustomerId)) errors.CustomerId = 'required';
  if (!isCalendarDate(OrderDate)) errors.OrderDate = 'date';
  if (TaxId !== null) errors.TaxId = 'unsupportedTax';
  if (!input.Lines.length) errors.Lines = 'required';
  if (existing && !isPositiveInt64(existing.id)) errors.Id = 'invalidIdentifier';
  if (existing && !isPositiveInt64(existing.revision)) errors.Revision = 'invalidIdentifier';

  const lines: SalesOrderLineRequest[] = [];
  const lineIds = new Set<string>();
  for (const [index, line] of input.Lines.entries()) {
    const prefix = `Lines.${index}`;
    const { LineId, ProductId, UnitMeasureId } = line;
    const identity = LineId.replace(/^0+/, '');
    const validId = isPositiveInt64(LineId) && !lineIds.has(identity);
    if (!validId) errors[`${prefix}.LineId`] = 'invalidIdentifier';
    lineIds.add(identity);
    if (!isPositiveInt32(ProductId)) errors[`${prefix}.ProductId`] = 'required';
    if (!isPositiveInt32(UnitMeasureId)) errors[`${prefix}.UnitMeasureId`] = 'required';

    const Quantity = parseDecimalInput(line.Quantity, true);
    const UnitPrice = parseDecimalInput(line.UnitPrice, false);
    if (!Quantity) errors[`${prefix}.Quantity`] = 'positiveDecimal';
    if (!UnitPrice) errors[`${prefix}.UnitPrice`] = 'decimal';
    if (validId && isPositiveInt32(ProductId) && isPositiveInt32(UnitMeasureId) && Quantity && UnitPrice) {
      lines.push({ LineId, ProductId, UnitMeasureId, Quantity, UnitPrice });
    }
  }

  if (Object.keys(errors).length || WarehouseId === null || CustomerId === null) return { ok: false, errors };
  return {
    ok: true,
    value: {
      ...(existing && { Id: existing.id, Revision: existing.revision }),
      WarehouseId,
      CustomerId,
      OrderDate,
      TaxId,
      Lines: lines,
    },
  };
}
