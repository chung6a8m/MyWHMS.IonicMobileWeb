import { describe, expect, test, vi } from 'vitest';
import type { MobileBootstrapV1, SalesDocumentResponse, SalesOrderAction } from '../../src/shared/api/contracts';
import { createLiveEnvironment } from '../../src/shared/api/live-gateway';
import { canTransitionSalesOrder } from '../../src/shared/api/order-actions';

const scope: MobileBootstrapV1 = {
  SchemaVersion: 1, ApiContractVersion: 'mobile-v1', UserId: '101', Username: 'test', DisplayName: 'Test',
  Permissions: ['MasterData:Read', 'Warehouse:View', 'Warehouse:Confirm', 'Warehouse:Cancel', 'Warehouse:Close'],
  Capabilities: { CanReadSalesDrafts: true, CanCreateSalesDraft: false, CanUpdateSalesDraft: false },
  Warehouses: [{ Id: 1, Name: 'Test warehouse' }], IssuedUtc: null, ExpiresUtc: null,
};
const request = { Id: '9007199254740993', Revision: '9007199254740995' };
const nextRevision = '9007199254740996';

function environment() {
  const fetch = vi.fn<typeof globalThis.fetch>();
  let cookie = 'CSRF-TOKEN=old';
  const live = createLiveEnvironment({ fetch, readCookie: () => cookie });
  return {
    fetch,
    live,
    setCookie: (value: string) => { cookie = value; },
    async verify(context = scope) {
      fetch.mockResolvedValueOnce(Response.json(context));
      await live.context.check();
      const gateway = live.gatewayFor(context.UserId);
      if (!gateway.transitionOrder) throw new Error('Expected live lifecycle adapter');
      return { ...gateway, transition: gateway.transitionOrder };
    },
  };
}

function errorResponse(code: string, status: number, headers?: HeadersInit) {
  return Response.json({ Error: { Code: code } }, { status, headers });
}

function orderResponse(State: SalesDocumentResponse['State'], TaxId: number | null = null) {
  return Response.json({
    Entity: {
      ...request, State, TaxId, WarehouseId: 1, CustomerId: 1, Number: 'SO-1', OrderDate: '2026-12-14T00:00:00',
      WarehouseName: 'Test warehouse', CustomerName: 'Test customer',
    },
    Lines: [{ LineId: '1', ProductId: 10, ProductName: 'Test product', UnitMeasureId: 1, UnitName: 'Each', Quantity: '1', UnitPrice: '9.900000' }],
    HasOpenDeliveries: false,
  });
}

describe('live lifecycle dispatch', () => {
  test.each([['Confirm', 2], ['Cancel', 4], ['Close', 3]] as const)(
    'sends one %s with the exact flat body, fresh account-bound headers and the exact next revision',
    async (action, State) => {
      const fixture = environment();
      const gateway = await fixture.verify();
      fixture.setCookie('theme=dark; CSRF-TOKEN=rotated');
      fixture.fetch.mockResolvedValueOnce(Response.json({ Id: request.Id, Revision: nextRevision, State }));
      const withFieldFromAnotherContract = { ...request, OperationId: 'extra', WarehouseId: 1 };
      await expect(gateway.transition(action, withFieldFromAnotherContract)).resolves.toEqual({
        Id: request.Id, Revision: nextRevision, State,
      });
      expect(fixture.fetch).toHaveBeenCalledTimes(2);
      const [path, options] = fixture.fetch.mock.calls[1] ?? [];
      expect(path).toBe(`/Services/Sales/SalesOrder/${action}`);
      expect(options).toMatchObject({ method: 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'manual' });
      expect(JSON.parse(String(options?.body))).toEqual(request);
      expect(new Headers(options?.headers).get('X-MyWHMS-Account')).toBe('101');
      expect(new Headers(options?.headers).get('X-CSRF-TOKEN')).toBe('rotated');
    },
  );

  test.each([
    ['Confirm', 'InsufficientAvailableStock', 400],
    ['Close', 'SalesOrderPendingDeliveries', 400],
    ['Cancel', 'SalesOrderPendingDeliveries', 400],
    ['Cancel', 'SalesOrderRevisionConflict', 400],
    ['Close', 'SalesOrderTransitionInvalid', 400],
    ['Confirm', 'WarehouseScopeDenied', 400],
    ['Cancel', 'AccessDenied', 400],
    ['Close', 'AccountChanged', 409],
    ['Confirm', 'AntiforgeryRejected', 400],
  ] as const)('propagates source-qualified %s rejection %s without retry', async (action, code, status) => {
    const fixture = environment();
    const gateway = await fixture.verify();
    fixture.fetch.mockResolvedValueOnce(errorResponse(code, status));
    await expect(gateway.transition(action, request)).rejects.toMatchObject({ code, knownRejection: true });
    expect(fixture.fetch).toHaveBeenCalledTimes(2);
  });

  test('identifies inactivity by the protected service header', async () => {
    const fixture = environment();
    const gateway = await fixture.verify();
    fixture.fetch.mockResolvedValueOnce(errorResponse('NotLoggedIn', 401, { 'X-MyWHMS-Session-Error': 'AccountInactive' }));
    await expect(gateway.transition('Confirm', request)).rejects.toMatchObject({ code: 'AccountInactive', knownRejection: true });
    expect(fixture.fetch).toHaveBeenCalledTimes(2);
  });

  test.each([
    () => errorResponse('FutureLifecycleError', 400),
    () => errorResponse('InsufficientAvailableStock', 400), // Close cannot produce a stock shortage.
    () => errorResponse('SalesOrderPendingDeliveries', 500),
    () => errorResponse('SalesOrderPendingDeliveries', 200),
    () => new Response('<h1>Proxy error</h1>', { status: 502, headers: { 'Content-Type': 'text/html' } }),
    () => new Response('{', { headers: { 'Content-Type': 'application/json' } }),
    () => Response.json({ Id: '9007199254740997', Revision: nextRevision, State: 3 }),
    () => Response.json({ Id: request.Id, Revision: '9007199254740997', State: 3 }),
    () => Response.json({ Id: request.Id, Revision: 9007199254740996, State: 3 }),
    () => Response.json({ Id: request.Id, Revision: nextRevision, State: 4 }),
  ])('handles an ambiguous response as unknown and never retries', async (reply) => {
    const fixture = environment();
    const gateway = await fixture.verify();
    fixture.fetch.mockResolvedValueOnce(reply());
    await expect(gateway.transition('Close', request)).rejects.toMatchObject({ code: 'OutcomeUnknown', knownRejection: false });
    expect(fixture.fetch).toHaveBeenCalledTimes(2);
  });

  test('does not dispatch invalid identifiers, exhausted revisions, or ungranted actions', async () => {
    const fixture = environment();
    const gateway = await fixture.verify({ ...scope, Permissions: ['MasterData:Read', 'Warehouse:View', 'Warehouse:Confirm'] });
    await expect(gateway.transition('Other' as SalesOrderAction, request)).rejects.toMatchObject({ code: 'InvalidRequest' });
    await expect(gateway.transition('Confirm', { ...request, Id: '09007199254740993' })).rejects.toMatchObject({ code: 'InvalidRequest' });
    await expect(gateway.transition('Confirm', { ...request, Revision: '9223372036854775807' })).rejects.toMatchObject({ code: 'SalesOrderRevisionConflict' });
    await expect(gateway.transition('Close', request)).rejects.toMatchObject({ code: 'AccessDenied' });
    expect(fixture.fetch).toHaveBeenCalledTimes(1);
  });

  test('keeps network loss and expiry of the 30-second transport deadline unknown', async () => {
    const fixture = environment();
    const gateway = await fixture.verify();
    fixture.fetch.mockRejectedValueOnce(new TypeError('connection lost'));
    await expect(gateway.transition('Confirm', request)).rejects.toMatchObject({ code: 'OutcomeUnknown' });

    const deadline = new AbortController();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValueOnce(deadline.signal);
    try {
      fixture.fetch.mockImplementationOnce((_path, options) => new Promise((_, reject) => {
        options?.signal?.addEventListener('abort', () => reject(options.signal?.reason), { once: true });
      }));
      const result = gateway.transition('Confirm', request);
      deadline.abort();
      await expect(result).rejects.toMatchObject({ code: 'OutcomeUnknown', knownRejection: false });
      expect(timeout).toHaveBeenCalledWith(30_000);
      expect(fixture.fetch).toHaveBeenCalledTimes(3);
    } finally {
      timeout.mockRestore();
    }
  });
});

describe('read-only editor and lifecycle eligibility', () => {
  test('an account without Update can act on supported Draft and Confirmed orders', async () => {
    const fixture = environment();
    const gateway = await fixture.verify();
    const facts = () => Response.json({ Entities: [{ Id: 10, Physical: true, BaseUnitMeasureId: 1 }], TotalCount: 1 });
    fixture.fetch.mockResolvedValueOnce(orderResponse(1)).mockResolvedValueOnce(facts());
    await expect(gateway.retrieveOrder(request.Id)).resolves.toMatchObject({ supported: false, lifecycleSupported: true });
    fixture.fetch.mockResolvedValueOnce(orderResponse(2)).mockResolvedValueOnce(facts());
    await expect(gateway.retrieveOrder(request.Id)).resolves.toMatchObject({ supported: false, lifecycleSupported: true });
    expect(canTransitionSalesOrder('Confirm', 2, scope.Permissions)).toBe(false);
    expect(canTransitionSalesOrder('Close', 1, scope.Permissions)).toBe(false);
    expect(canTransitionSalesOrder('Cancel', 2, scope.Permissions)).toBe(true);
  });

  test('keeps converted units, tax and unavailable product facts read-only for lifecycle changes', async () => {
    const fixture = environment();
    const gateway = await fixture.verify();
    fixture.fetch.mockResolvedValueOnce(orderResponse(1)).mockResolvedValueOnce(Response.json({
      Entities: [{ Id: 10, Physical: true, BaseUnitMeasureId: 2 }], TotalCount: 1,
    }));
    await expect(gateway.retrieveOrder(request.Id)).resolves.toMatchObject({ supported: false, lifecycleSupported: false });
    fixture.fetch.mockResolvedValueOnce(orderResponse(2, 9));
    await expect(gateway.retrieveOrder(request.Id)).resolves.toMatchObject({ supported: false, lifecycleSupported: false });
    fixture.fetch.mockResolvedValueOnce(orderResponse(2)).mockResolvedValueOnce(new Response(null, { status: 502 }));
    await expect(gateway.retrieveOrder(request.Id)).resolves.toMatchObject({ supported: false, lifecycleSupported: false });
    expect(fixture.fetch).toHaveBeenCalledTimes(6);
  });
});
