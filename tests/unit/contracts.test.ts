import { describe, expect, test } from 'vitest';
import { createValidDraft } from '../../src/mocks/fixtures';
import { buildSaveRequest } from '../../src/shared/api/validation';

describe('draft wire payload', () => {
  test('normalizes the decimal comma without changing the raw input or rounding', () => {
    const input = createValidDraft();
    input.Lines[0].Quantity = '0,125';
    input.Lines[0].UnitPrice = '9999999999999.999999';

    expect(buildSaveRequest(input)).toMatchObject({
      ok: true,
      value: { Lines: [{ Quantity: '0.125', UnitPrice: '9999999999999.999999' }] },
    });
    expect(input.Lines[0].Quantity).toBe('0,125');
  });

  test.each(['1e2', '1.000,50', '10000000000000', '0.0000001', '0', '-', '0,', ''])(
    'keeps invalid quantity %j available to correct',
    (quantity) => {
      const input = createValidDraft();
      input.Lines[0].Quantity = quantity;

      expect(buildSaveRequest(input)).toMatchObject({
        ok: false, errors: { 'Lines.0.Quantity': expect.any(String) },
      });
      expect(input.Lines[0].Quantity).toBe(quantity);
    },
  );

  test('validates the calendar date and does not accept negative prices or silently remove taxes', () => {
    const input = createValidDraft();
    input.OrderDate = '2025-02-29';
    input.TaxId = 1;
    input.Lines[0].UnitPrice = '-1';

    expect(buildSaveRequest(input)).toMatchObject({
      ok: false,
      errors: {
        OrderDate: expect.any(String), TaxId: expect.any(String), 'Lines.0.UnitPrice': expect.any(String),
      },
    });
  });

  test('whitelists wire fields and preserves Int64 values as strings', () => {
    const base = createValidDraft();
    const line = { ...base.Lines[0], LineId: '9223372036854775807', productName: 'Display only' };
    const input = { ...base, customerName: 'Display only', Lines: [line] };
    const existing = { id: '9007199254740993', revision: '9223372036854775807' };
    const wire = {
      WarehouseId: 1, CustomerId: 1, OrderDate: '2026-12-14', TaxId: null,
      Lines: [{ LineId: '9223372036854775807', ProductId: 1, UnitMeasureId: 1, Quantity: '1', UnitPrice: '10000' }],
    };

    expect(buildSaveRequest(input)).toEqual({ ok: true, value: wire });
    expect(buildSaveRequest(input, existing)).toEqual({
      ok: true, value: { ...wire, Id: existing.id, Revision: existing.revision },
    });
    expect(buildSaveRequest({ ...input, Lines: [{ ...line, LineId: '9223372036854775808' }] })).toMatchObject({ ok: false });
  });

  test('refuses repeated numeric line identities regardless of leading zeros', () => {
    const input = createValidDraft();
    input.Lines.push({ ...input.Lines[0], LineId: '01' });

    expect(buildSaveRequest(input)).toMatchObject({
      ok: false, errors: { 'Lines.1.LineId': expect.any(String) },
    });
  });
});
