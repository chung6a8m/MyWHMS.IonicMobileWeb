import { describe, expect, test, vi } from 'vitest';
import type { MobileBootstrapV1, SalesOrderSaveRequest } from '../../src/shared/api/contracts';
import { createLiveEnvironment } from '../../src/shared/api/live-gateway';

const id = '9007199254740993';
const accountId = '101';
const ack = { Id: id, State: 1, Revision: '1' };
const draft: SalesOrderSaveRequest = {
  WarehouseId: 1, CustomerId: 2, OrderDate: '2026-12-14', TaxId: null,
  Lines: [
    { LineId: '9223372036854775807', ProductId: 11, UnitMeasureId: 2, Quantity: '0.125000', UnitPrice: '9999999999999.999999' },
    { LineId: '2', ProductId: 12, UnitMeasureId: 3, Quantity: '123.123456', UnitPrice: '0' },
  ],
};
const scope: MobileBootstrapV1 = {
  SchemaVersion: 1, ApiContractVersion: 'mobile-v1', UserId: accountId, Username: 'test', DisplayName: 'Test',
  Permissions: ['MasterData:Read', 'Warehouse:View', 'Warehouse:Create', 'Warehouse:Update'],
  Capabilities: { CanReadSalesDrafts: true, CanCreateSalesDraft: true, CanUpdateSalesDraft: true },
  Warehouses: [{ Id: 1, Name: 'Test warehouse' }], IssuedUtc: null, ExpiresUtc: null,
};
const credentials = { Username: 'synthetic', Password: 'transient-fixture' };

function environment() {
  const fetch = vi.fn<typeof globalThis.fetch>();
  let cookie = 'CSRF-TOKEN=current';
  const live = createLiveEnvironment({ fetch, readCookie: () => cookie });
  return {
    fetch,
    live,
    setCookie: (value: string) => { cookie = value; },
    async verify() {
      fetch.mockResolvedValueOnce(Response.json(scope));
      await live.context.check();
      return live.gatewayFor(accountId);
    },
  };
}

function errorResponse(code: string, status: number, headers?: HeadersInit) {
  return Response.json({ Error: { Code: code } }, { status, headers });
}

function status(UserId = '', AccountInactive = false) {
  return Response.json({ UserId, AccountInactive });
}

describe('draft mutation transport', () => {
  test('uses the flat Create/Update contract, sending each user operation once with exact strings', async () => {
    const fixture = environment();
    const gateway = await fixture.verify();
    fixture.fetch.mockResolvedValueOnce(Response.json(ack));
    const withUiData = { ...draft, customerName: 'label only' };
    await expect(gateway.saveDraft(withUiData)).resolves.toEqual(ack);

    const update = { ...draft, Id: id, Revision: '9007199254740994' };
    const updateAck = { ...ack, Revision: '9007199254740995' };
    fixture.setCookie('CSRF-TOKEN=changed');
    fixture.fetch.mockResolvedValueOnce(Response.json(updateAck));
    await expect(gateway.saveDraft(update)).resolves.toEqual(updateAck);

    const calls = fixture.fetch.mock.calls;
    expect(calls.map(([path]) => path)).toEqual([
      '/Services/Mobile/V1/Bootstrap', '/Services/Sales/SalesOrder/Create', '/Services/Sales/SalesOrder/Update',
    ]);
    const createOptions = calls[1]?.[1];
    const updateOptions = calls[2]?.[1];
    expect(JSON.parse(String(createOptions?.body))).toEqual(draft);
    expect(JSON.parse(String(updateOptions?.body))).toEqual(update);
    expect(createOptions).toMatchObject({ method: 'POST', credentials: 'same-origin', redirect: 'manual', cache: 'no-store' });
    expect(new Headers(createOptions?.headers).get('X-MyWHMS-Account')).toBe(accountId);
    expect(new Headers(createOptions?.headers).get('X-CSRF-TOKEN')).toBe('current');
    expect(new Headers(updateOptions?.headers).get('X-CSRF-TOKEN')).toBe('changed');
  });

  test('rejects unsupported input, incomplete identity, exhausted revision, and missing CSRF before dispatch', async () => {
    const fixture = environment();
    const gateway = await fixture.verify();
    await expect(gateway.saveDraft({ ...draft, Id: id })).rejects.toMatchObject({ code: 'InvalidRequest', knownRejection: true });
    await expect(gateway.saveDraft({ ...draft, TaxId: 4 })).rejects.toMatchObject({ code: 'InvalidRequest', knownRejection: true });
    await expect(gateway.saveDraft({ ...draft, Id: id, Revision: '9223372036854775807' })).rejects.toMatchObject({
      code: 'SalesOrderRevisionConflict', knownRejection: true,
    });
    fixture.setCookie('theme=night');
    await expect(gateway.saveDraft(draft)).rejects.toMatchObject({ code: 'AntiforgeryRejected', knownRejection: true });
    expect(fixture.fetch).toHaveBeenCalledTimes(1);
  });

  test.each([
    [() => errorResponse('SalesOrderRevisionConflict', 400), 'SalesOrderRevisionConflict'],
    [() => errorResponse('WarehouseScopeDenied', 400), 'WarehouseScopeDenied'],
    [() => errorResponse('NotLoggedIn', 401, { 'X-MyWHMS-Session-Error': 'AccountInactive' }), 'AccountInactive'],
    [() => errorResponse('AccountChanged', 409), 'AccountChanged'],
    [() => errorResponse('AntiforgeryRejected', 400), 'AntiforgeryRejected'],
  ] as const)('only accepts source-qualified write rejection codes with their matching HTTP status', async (createResponse, code) => {
    const fixture = environment();
    const gateway = await fixture.verify();
    fixture.fetch.mockResolvedValueOnce(createResponse());
    await expect(gateway.saveDraft({ ...draft, Id: id, Revision: '1' })).rejects.toMatchObject({ code, knownRejection: true });
    expect(fixture.fetch).toHaveBeenCalledTimes(2);
  });

  test.each([
    () => errorResponse('FutureBackendError', 400),
    () => errorResponse('AccessDenied', 500),
    () => errorResponse('SalesOrderRevisionConflict', 200),
    () => new Response('<h1>Login</h1>', { headers: { 'Content-Type': 'text/html' } }),
    () => new Response('{', { headers: { 'Content-Type': 'application/json' } }),
    () => Response.json({ ...ack, Id: '9007199254740994', Revision: '2' }),
    () => Response.json({ ...ack, State: 2, Revision: '2' }),
    () => Response.json({ ...ack, Revision: 2 }),
    () => Response.json({ ...ack, Revision: '3' }),
  ])('keeps an untrusted post-dispatch result unknown and never retries', async (createResponse) => {
    const fixture = environment();
    const gateway = await fixture.verify();
    fixture.fetch.mockResolvedValueOnce(createResponse());
    await expect(gateway.saveDraft({ ...draft, Id: id, Revision: '1' })).rejects.toMatchObject({
      code: 'OutcomeUnknown', knownRejection: false,
    });
    expect(fixture.fetch).toHaveBeenCalledTimes(2);
  });

  test('treats both network failure and the 30-second transport deadline as unknown after dispatch', async () => {
    const fixture = environment();
    const gateway = await fixture.verify();
    fixture.fetch.mockRejectedValueOnce(new TypeError('response lost'));
    await expect(gateway.saveDraft(draft)).rejects.toMatchObject({ code: 'OutcomeUnknown' });

    const deadline = new AbortController();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementationOnce(() => deadline.signal);
    try {
      fixture.fetch.mockImplementationOnce((_path, options) => new Promise((_, reject) => {
        options?.signal?.addEventListener('abort', () => reject(options.signal?.reason), { once: true });
      }));
      const sending = gateway.saveDraft(draft);
      deadline.abort();
      await expect(sending).rejects.toMatchObject({ code: 'OutcomeUnknown', knownRejection: false });
      expect(timeout).toHaveBeenCalledWith(30_000);
      expect(fixture.fetch).toHaveBeenCalledTimes(3);
    } finally {
      timeout.mockRestore();
    }
  });

  test('returns a valid ACK to the dispatched operation even after a different account bootstraps', async () => {
    const fixture = environment();
    const gateway = await fixture.verify();
    let finish: ((response: Response) => void) | undefined;
    fixture.fetch.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const pending = gateway.saveDraft(draft);
    fixture.fetch.mockResolvedValueOnce(Response.json({ ...scope, UserId: '202' }));
    await fixture.live.context.check();
    finish?.(Response.json(ack));
    await expect(pending).resolves.toEqual(ack);
    await expect(gateway.saveDraft(draft)).rejects.toMatchObject({ code: 'AccountChanged', knownRejection: true });
    expect(fixture.fetch).toHaveBeenCalledTimes(3);
  });
});

describe('in-place same-owner login', () => {
  test('refreshes CSRF, binds the credential request and verifies the resulting cookie without replaying a write', async () => {
    const fixture = environment();
    fixture.fetch.mockImplementationOnce(async () => {
      fixture.setCookie('CSRF-TOKEN=fresh-for-anonymous');
      return status();
    }).mockResolvedValueOnce(Response.json({})).mockResolvedValueOnce(status(accountId));

    await expect(fixture.live.reauthenticate(accountId, credentials)).resolves.toBeUndefined();
    const calls = fixture.fetch.mock.calls;
    expect(calls.map(([path]) => path)).toEqual([
      '/Account/SessionStatus?refreshToken=true', '/Account/Login', '/Account/SessionStatus?refreshToken=true',
    ]);
    expect(calls.map(([, options]) => new Headers(options?.headers).get('X-MyWHMS-Account'))).toEqual([accountId, accountId, accountId]);
    const login = calls[1]?.[1];
    expect(JSON.parse(String(login?.body))).toEqual(credentials);
    expect(new Headers(login?.headers).get('X-CSRF-TOKEN')).toBe('fresh-for-anonymous');
    await expect(fixture.live.gatewayFor(accountId).saveDraft(draft)).rejects.toMatchObject({ code: 'NotLoggedIn' });
    expect(fixture.fetch).toHaveBeenCalledTimes(3);
  });

  test('does not send credentials when the current cookie belongs to another account', async () => {
    const fixture = environment();
    fixture.fetch.mockResolvedValueOnce(status('202'));
    await expect(fixture.live.reauthenticate(accountId, credentials)).rejects.toMatchObject({ code: 'AccountChanged' });
    expect(fixture.fetch).toHaveBeenCalledTimes(1);
  });

  test.each([
    [() => errorResponse('AccountChanged', 400), 'AccountChanged'],
    [() => errorResponse('InactivatedAccount', 400), 'AccountInactive'],
    [() => errorResponse('AuthenticationError', 400), 'LoginRejected'],
    [() => new Response(null, { status: 400 }), 'AntiforgeryRejected'],
    [() => new Response('<h1>Unexpected page</h1>', { status: 400, headers: { 'Content-Type': 'text/html' } }), 'UnsupportedContract'],
    [() => new Response(null, { status: 429 }), 'RateLimited'],
  ] as const)('keeps authentication, antiforgery, rate limit and malformed response failures distinct', async (createResponse, code) => {
    const fixture = environment();
    fixture.fetch.mockResolvedValueOnce(status()).mockResolvedValueOnce(createResponse());
    await expect(fixture.live.reauthenticate(accountId, credentials)).rejects.toMatchObject({ code });
    expect(fixture.fetch).toHaveBeenCalledTimes(2);
  });

  test('refuses success if the credential response arrived but cookie identity did not match', async () => {
    const fixture = environment();
    fixture.fetch.mockResolvedValueOnce(status()).mockResolvedValueOnce(Response.json({})).mockResolvedValueOnce(status('202'));
    await expect(fixture.live.reauthenticate(accountId, credentials)).rejects.toMatchObject({ code: 'AccountChanged' });
    expect(fixture.fetch).toHaveBeenCalledTimes(3);
  });
});
