import { describe, expect, test, vi } from 'vitest';
import type { MobileBootstrapV1 } from '../../src/shared/api/contracts';
import { createLiveEnvironment } from '../../src/shared/api/live-gateway';
import { createValidDraft } from '../../src/mocks/fixtures';
import { buildSaveRequest } from '../../src/shared/api/validation';

const id = '9007199254740993';
const scope: MobileBootstrapV1 = {
  SchemaVersion: 1,
  ApiContractVersion: 'mobile-v1',
  UserId: '101',
  Username: 'synthetic',
  DisplayName: 'Synthetic',
  Permissions: ['Warehouse:View', 'Warehouse:Update', 'MasterData:Read'],
  Capabilities: { CanReadSalesDrafts: true, CanCreateSalesDraft: false, CanUpdateSalesDraft: true },
  Warehouses: [{ Id: 1, Name: 'Test warehouse' }],
  IssuedUtc: '2026-12-13T21:20:00.1234567+00:00',
  ExpiresUtc: '2026-12-13T21:50:00.1234567+00:00',
};
const summary = {
  Id: id, Revision: '9223372036854775806', State: 1, CustomerId: 12, WarehouseId: 1,
  Number: 'SO-101', CustomerName: 'Synthetic customer', WarehouseName: 'Test warehouse',
  OrderDate: '2026-12-14T00:00:00+07:00',
};
const detail = {
  Entity: summary,
  Lines: [{
    LineId: '9223372036854775807', ProductId: 5, ProductName: 'Synthetic product', UnitMeasureId: 2, UnitName: 'Each',
    Quantity: '0.125000', UnitPrice: '9999999999999.999999',
  }],
  HasOpenDeliveries: false,
};

function response(payload: unknown, status = 200, headers?: HeadersInit) {
  return Response.json(payload, { status, headers });
}

function environment() {
  let cookie = 'theme=light; CSRF-TOKEN=first; CSRF-TOKEN-OTHER=fake';
  const fetch = vi.fn<typeof globalThis.fetch>();
  return { fetch, live: createLiveEnvironment({ fetch, readCookie: () => cookie }), setCookie: (value: string) => { cookie = value; } };
}

function sentOptions(requests: ReturnType<typeof environment>['fetch'], index: number) {
  const call = requests.mock.calls[index];
  if (!call) throw new Error('Expected a request');
  const [path, options] = call;
  return { path, headers: new Headers(options?.headers), options, body: typeof options?.body === 'string' ? JSON.parse(options.body) : undefined };
}

describe('mobile-v1 live reads', () => {
  test('binds every read POST, reads the current CSRF, and projects List without prefixing /im', async () => {
    const { fetch, live, setCookie } = environment();
    fetch.mockResolvedValueOnce(response(scope));
    await expect(live.context.check()).resolves.toEqual(scope);
    const gateway = live.gatewayFor('101');

    fetch.mockResolvedValueOnce(response({ Entities: [summary], TotalCount: 26 }));
    await expect(gateway.listOrders(1, 20, 10, ' 50% [_ ')).resolves.toMatchObject({
      items: [{ document: { Id: id, Revision: summary.Revision, OrderDate: '2026-12-14' }, supported: false }], total: 26,
    });
    setCookie('CSRF-TOKEN=rotated');
    fetch.mockResolvedValueOnce(response({ Entities: [{ Id: 12, Number: 'KH-01', Name: 'Demo' }], TotalCount: 1 }));
    await expect(gateway.listCustomers('Demo', 0, 20)).resolves.toEqual({ items: [{ id: 12, number: 'KH-01', name: 'Demo' }], total: 1 });

    const bootstrap = sentOptions(fetch, 0);
    const orders = sentOptions(fetch, 1);
    const lookup = sentOptions(fetch, 2);
    expect(bootstrap.path).toBe('/Services/Mobile/V1/Bootstrap');
    expect(bootstrap.headers.has('X-MyWHMS-Account')).toBe(false);
    expect(orders.options).toMatchObject({ method: 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'manual' });
    expect(orders.path).toBe('/Services/Sales/SalesOrder/List');
    expect(orders.headers.get('X-MyWHMS-Account')).toBe('101');
    expect(orders.headers.get('X-CSRF-TOKEN')).toBe('first');
    expect(orders.body).toMatchObject({
      Skip: 20, Take: 10, EqualityFilter: { WarehouseId: 1 }, ColumnSelection: 3,
      IncludeColumns: expect.arrayContaining(['Id', 'Revision', 'OrderDate']),
      Criteria: [[['Number'], 'like', '%50[%] [[][_]%'], 'or', [['CustomerName'], 'like', '%50[%] [[][_]%']],
    });
    expect(lookup.headers.get('X-MyWHMS-Account')).toBe('101');
    expect(lookup.headers.get('X-CSRF-TOKEN')).toBe('rotated');
    expect(lookup.path).toBe('/Services/MasterData/Customer/List');
    expect(lookup.body).toMatchObject({ ContainsText: 'Demo', Sort: ['Name', 'Id'], IncludeColumns: ['Id', 'Number', 'Name'] });
  });

  test('parses large IDs and decimal strings, then verifies current catalog facts before treating a detail as supported', async () => {
    const { fetch, live } = environment();
    fetch.mockResolvedValueOnce(response(scope));
    await live.context.check();
    fetch.mockResolvedValueOnce(response(detail))
      .mockResolvedValueOnce(response({ Entities: [{ Id: 5, BaseUnitMeasureId: 2, Physical: true }], TotalCount: 1 }));
    const gateway = live.gatewayFor('101');
    const view = await gateway.retrieveOrder(id);
    expect(view).toMatchObject({
      document: { Id: id, Revision: summary.Revision, TaxId: null, Lines: [{
        LineId: '9223372036854775807', Quantity: '0.125000', UnitPrice: '9999999999999.999999',
      }] },
      lineLabels: { '9223372036854775807': { productName: 'Synthetic product', unitName: 'Each' } },
      total: null, supported: true, hasOpenDeliveries: false,
    });
    expect(sentOptions(fetch, 1).body).toEqual({ Id: id });
    expect(sentOptions(fetch, 2).body).toMatchObject({ Criteria: [['Id'], 'in', [[5]]], Take: 50 });

    fetch.mockResolvedValueOnce(response(detail)).mockResolvedValueOnce(response({ Entities: [], TotalCount: 0 }));
    await expect(gateway.retrieveOrder(id)).resolves.toMatchObject({ supported: false, document: view.document });

    fetch.mockResolvedValueOnce(response({ ...detail, Entity: { ...summary, TaxId: 8, Total: '10.1200' } }));
    await expect(gateway.retrieveOrder(id)).resolves.toMatchObject({ supported: false, total: '10.1200', document: { TaxId: 8 } });
    expect(fetch).toHaveBeenCalledTimes(6);
  });

  test('projects and verifies physical lookups, preserving unrounded prices', async () => {
    const { fetch, live } = environment();
    fetch.mockResolvedValueOnce(response(scope));
    await live.context.check();
    fetch.mockResolvedValueOnce(response({ TotalCount: 1, Entities: [{
      Id: 5, Number: 'P', Name: 'Test product', Physical: true,
      BaseUnitMeasureId: 2, BaseUnitMeasureName: 'Each', UnitPriceText: '9999999999999.999999',
    }] }));
    await expect(live.gatewayFor('101').listProducts('Test', 0, 20)).resolves.toMatchObject({
      items: [{ physical: true, baseUnitMeasureId: 2, unitName: 'Each', unitPriceText: '9999999999999.999999' }],
    });
    expect(sentOptions(fetch, 1).body).toMatchObject({
      IncludeColumns: expect.arrayContaining(['Physical', 'UnitPriceText']), Criteria: [['Physical'], '=', true],
    });
  });

  test('does not dispatch reads or writes outside bootstrapped scope', async () => {
    const { fetch, live } = environment();
    fetch.mockResolvedValueOnce(response({ ...scope, Permissions: ['Warehouse:View'] }));
    await live.context.check();
    const gateway = live.gatewayFor('101');
    const request = buildSaveRequest(createValidDraft());
    if (!request.ok) throw new Error('Expected a valid fixture');

    await expect(gateway.saveDraft(request.value)).rejects.toMatchObject({ code: 'AccessDenied', knownRejection: true });
    await expect(gateway.listOrders(2, 0, 20)).rejects.toMatchObject({ code: 'WarehouseScopeDenied' });
    await expect(gateway.listProducts('', 0, 20)).rejects.toMatchObject({ code: 'AccessDenied' });
    expect(fetch).toHaveBeenCalledTimes(1);

    fetch.mockResolvedValueOnce(response({ ...detail, Entity: { ...summary, WarehouseId: 2 } }));
    await expect(gateway.retrieveOrder(id)).rejects.toMatchObject({ code: 'WarehouseScopeDenied' });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  test('does not expose numeric IDs when server content violates the wire contract', async () => {
    const { fetch, live } = environment();
    fetch.mockResolvedValueOnce(response(scope));
    await live.context.check();
    fetch.mockResolvedValueOnce(response({ Entities: [{ ...summary, Id: 9007199254740992 }], TotalCount: 1 }));
    await expect(live.gatewayFor('101').listOrders(1, 0, 20)).rejects.toMatchObject({ code: 'UnsupportedContract' });
  });

  test('retains a successfully authorized order as read-only when catalog facts are unavailable', async () => {
    const { fetch, live } = environment();
    fetch.mockResolvedValueOnce(response(scope));
    await live.context.check();
    const invalidated = vi.fn();
    const gateway = live.gatewayFor('101', invalidated);
    fetch.mockResolvedValueOnce(response(detail)).mockResolvedValueOnce(new Response(null, { status: 502 }));
    await expect(gateway.retrieveOrder(id)).resolves.toMatchObject({ supported: false, document: { Id: id } });
    expect(invalidated).not.toHaveBeenCalled();

    fetch.mockResolvedValueOnce(response(detail)).mockResolvedValueOnce(response({ Error: { Code: 'AccountChanged' } }, 409));
    await expect(gateway.retrieveOrder(id)).rejects.toMatchObject({ code: 'AccountChanged' });
    expect(invalidated).toHaveBeenCalledWith(expect.objectContaining({ code: 'AccountChanged' }));
  });
});

describe('live session and request failure classification', () => {
  test.each([
    [() => response({ Error: { Code: 'NotLoggedIn' } }, 401), 'NotLoggedIn'],
    [() => response({ Error: { Code: 'NotLoggedIn' } }, 401, { 'X-MyWHMS-Session-Error': 'AccountInactive' }), 'AccountInactive'],
    [() => response({ Error: { Code: 'AccountChanged' } }, 409), 'AccountChanged'],
    [() => response({ Error: { Code: 'AntiforgeryRejected' } }, 400), 'AntiforgeryRejected'],
    [() => response({ Error: { Code: 'WarehouseScopeDenied' } }, 400), 'WarehouseScopeDenied'],
    [() => new Response('<h1>Login</h1>', { headers: { 'Content-Type': 'text/html' } }), 'UnsupportedContract'],
    [() => response({ ...scope, SchemaVersion: 2 }), 'UnsupportedContract'],
    [() => new Response(null, { status: 502 }), 'ServiceUnavailable'],
    [() => new Response(null, { status: 429 }), 'RateLimited'],
  ] as const)('classifies unexpected or rejected responses', async (createResponse, code) => {
    const { fetch, live } = environment();
    fetch.mockResolvedValueOnce(createResponse());
    await expect(live.context.check()).rejects.toMatchObject({ code });
  });

  test('rejects a bootstrap response for the wrong bound identity and never applies a late old bootstrap', async () => {
    const { fetch, live } = environment();
    let completeOld: ((value: Response) => void) | undefined;
    fetch.mockImplementationOnce(() => new Promise((resolve) => { completeOld = resolve; }));
    const old = live.context.check('101');
    fetch.mockResolvedValueOnce(response({ ...scope, UserId: '202' }));
    await expect(live.context.check()).resolves.toMatchObject({ UserId: '202' });
    completeOld?.(response(scope));
    await old;
    await expect(live.gatewayFor('101').listOrders(1, 0, 10)).rejects.toMatchObject({ code: 'AccountChanged' });

    fetch.mockResolvedValueOnce(response({ ...scope, UserId: '202' }));
    await expect(live.context.check('101')).rejects.toMatchObject({ code: 'AccountChanged' });
    expect(sentOptions(fetch, 2).headers.get('X-MyWHMS-Account')).toBe('101');
  });

  test('notifies the calling context before exposing binding failure and blocks any POST without CSRF', async () => {
    const { fetch, live, setCookie } = environment();
    fetch.mockResolvedValueOnce(response(scope));
    await live.context.check();
    const invalidated = vi.fn();
    const gateway = live.gatewayFor('101', invalidated);
    fetch.mockResolvedValueOnce(response({ Error: { Code: 'AccountChanged' } }, 409));
    await expect(gateway.listCustomers('', 0, 20)).rejects.toMatchObject({ code: 'AccountChanged' });
    expect(invalidated).toHaveBeenCalledWith(expect.objectContaining({ code: 'AccountChanged' }));

    setCookie('CSRF-TOKEN-OTHER=not-a-token');
    await expect(gateway.listCustomers('', 0, 20)).rejects.toMatchObject({ code: 'AntiforgeryRejected' });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(invalidated).toHaveBeenCalledWith(expect.objectContaining({ code: 'AntiforgeryRejected' }));
  });

  test('passes cancellation to fetch without confusing it with a session change', async () => {
    const { fetch, live } = environment();
    fetch.mockResolvedValueOnce(response(scope));
    await live.context.check();
    fetch.mockImplementationOnce((_path, options) => new Promise((_, reject) => {
      options?.signal?.addEventListener('abort', () => reject(options.signal?.reason), { once: true });
    }));
    const invalidated = vi.fn();
    const caller = new AbortController();
    const request = live.gatewayFor('101', invalidated).listCustomers('', 0, 10, caller.signal);
    caller.abort();
    await expect(request).rejects.toMatchObject({ name: 'AbortError' });
    expect(sentOptions(fetch, 1).options?.signal?.aborted).toBe(true);
    expect(invalidated).not.toHaveBeenCalled();
  });
});
