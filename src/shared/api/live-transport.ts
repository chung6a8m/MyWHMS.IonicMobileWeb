import { GatewayError, salesWriteTimeoutMs, type SalesOrderAction } from './gateway';
import { isSalesOrderAction } from './order-actions';

const csrfCookie = 'CSRF-TOKEN=';
const sessionErrorHeader = 'X-MyWHMS-Session-Error';
const sessionStatuses = new Map([
  ['NotLoggedIn', 401], ['AccountInactive', 401], ['AccountChanged', 409], ['AntiforgeryRejected', 400],
]);
const knownReadRejections = new Set([
  'AccessDenied', 'WarehouseScopeDenied', 'DocumentUnavailable', 'InvalidRequest', 'InventoryBusy',
]);
// MyWHMS SalesOrderEndpoint/SalesOrders and their authorization/sequence guards use 400 before save commit.
const knownDraftRejections = new Set([
  'AccessDenied', 'WarehouseScopeDenied', 'InvalidRequest', 'InvalidSalesOrder', 'InventoryBusy',
  'SalesOrderRevisionConflict', 'SalesOrderTransitionInvalid', 'SalesOrderNotFound', 'NumberSequenceUnavailable',
]);
// SalesOrders and InventoryReservations rollback these explicit business rejections at the pinned MyWHMS baseline.
const commonActionRejections = [
  'AccessDenied', 'WarehouseScopeDenied', 'InvalidRequest', 'InventoryBusy', 'SalesOrderRevisionConflict',
  'SalesOrderTransitionInvalid', 'SalesOrderNotFound', 'InvalidReservation', 'InventoryReservationConflict',
];
const finishRejections = new Set([...commonActionRejections, 'SalesOrderPendingDeliveries', 'InventoryReservationNotFound']);
const actionRejections = {
  Confirm: new Set([
    ...commonActionRejections, 'InvalidSalesOrder', 'ProductNotPhysical', 'SalesAmountOverflow', 'InvalidInputQuantity',
    'UnknownProductUnit', 'InvalidConversionFactor', 'BaseQuantityOverflow', 'InexactBaseQuantity',
    'InventoryBaseUnitMismatch', 'InsufficientAvailableStock',
  ]),
  Cancel: finishRejections,
  Close: finishRejections,
};
const loginRejections = new Map([
  ['AccountChanged', 'AccountChanged'], ['AuthenticationError', 'LoginRejected'],
  ['InactivatedAccount', 'AccountInactive'], ['AntiforgeryRejected', 'AntiforgeryRejected'],
]);

type TransportOptions = { fetch?: typeof fetch; readCookie?: () => string; timeoutMs?: number };
type RequestKind = 'read' | 'draft' | 'login' | SalesOrderAction;
type RequestOptions = { expectedAccount?: string; body?: object } & (
  { kind?: 'read' | 'login'; signal?: AbortSignal } |
  { kind: 'draft' | SalesOrderAction; signal?: never }
);

function currentCsrf(cookie: string) {
  const token = cookie.split(';').map((entry) => entry.trim())
    .find((entry) => entry.startsWith(csrfCookie))?.slice(csrfCookie.length);
  if (!token) throw new GatewayError('AntiforgeryRejected', true);
  return token;
}

function getErrorCode(payload: unknown, invalid: string): string | undefined {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) throw new GatewayError(invalid);
  const { Error: error } = payload as { Error?: unknown };
  if (error == null) return undefined;
  if (typeof error !== 'object' || Array.isArray(error) || !('Code' in error) || typeof error.Code !== 'string') {
    throw new GatewayError(invalid);
  }
  return error.Code;
}

function rejectKnownError(kind: RequestKind, status: number, code: string) {
  if (sessionStatuses.get(code) === status) throw new GatewayError(code, true);
  if (kind === 'read' && knownReadRejections.has(code)) throw new GatewayError(code, true);
  if (status !== 400) return;
  if (kind === 'draft' && knownDraftRejections.has(code)) throw new GatewayError(code, true);
  if (isSalesOrderAction(kind) && actionRejections[kind].has(code)) throw new GatewayError(code, true);
  const loginCode = kind === 'login' && loginRejections.get(code);
  if (loginCode) throw new GatewayError(loginCode, true);
}

export function createLiveTransport({
  fetch: fetchRequest = (path, options) => fetch(path, options),
  readCookie = () => document.cookie,
  timeoutMs = 15_000,
}: TransportOptions = {}) {
  return async function requestJson(path: string, { kind = 'read', expectedAccount, body, signal }: RequestOptions = {}): Promise<unknown> {
    signal?.throwIfAborted();
    const headers = new Headers({ Accept: 'application/json' });
    if (expectedAccount !== undefined) headers.set('X-MyWHMS-Account', expectedAccount);
    if (body) {
      headers.set('Content-Type', 'application/json');
      headers.set('X-CSRF-TOKEN', currentCsrf(readCookie()));
    }

    const businessWrite = kind === 'draft' || isSalesOrderAction(kind);
    const unavailable = businessWrite ? 'OutcomeUnknown' : 'ServiceUnavailable';
    const invalid = businessWrite ? 'OutcomeUnknown' : 'UnsupportedContract';
    const timeout = AbortSignal.timeout(businessWrite ? salesWriteTimeoutMs : timeoutMs);
    const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
    let response: Response;
    try {
      response = await fetchRequest(path, {
        method: body ? 'POST' : 'GET',
        body: body ? JSON.stringify(body) : undefined,
        headers,
        credentials: 'same-origin',
        mode: 'same-origin',
        redirect: 'manual',
        cache: 'no-store',
        signal: requestSignal,
      });
    } catch {
      signal?.throwIfAborted();
      throw new GatewayError(unavailable);
    }
    signal?.throwIfAborted();
    if (timeout.aborted) throw new GatewayError(unavailable);

    const sessionCode = response.headers.get(sessionErrorHeader);
    if (sessionCode && sessionStatuses.get(sessionCode) === response.status) throw new GatewayError(sessionCode, true);
    if (response.status >= 500) throw new GatewayError(unavailable);
    if (response.status === 429 && !businessWrite) throw new GatewayError('RateLimited');
    if (response.status === 403 && kind === 'read') throw new GatewayError('AccessDenied', true);
    const mediaType = response.headers.get('Content-Type')?.split(';')[0]?.trim().toLowerCase();
    if (mediaType !== 'application/json') {
      // The public MVC Login antiforgery failure is an empty 400 without a session header.
      if (kind === 'login' && response.status === 400 && !mediaType) {
        let text: string;
        try {
          text = await response.text();
        } catch {
          signal?.throwIfAborted();
          throw new GatewayError(unavailable);
        }
        signal?.throwIfAborted();
        if (timeout.aborted) throw new GatewayError(unavailable);
        if (!text) throw new GatewayError('AntiforgeryRejected', true);
      }
      throw new GatewayError(invalid);
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      signal?.throwIfAborted();
      throw new GatewayError(timeout.aborted ? unavailable : invalid);
    }
    signal?.throwIfAborted();
    if (timeout.aborted) throw new GatewayError(unavailable);
    const code = getErrorCode(payload, invalid);
    if (code) rejectKnownError(kind, response.status, code);
    if (code !== undefined || !response.ok) throw new GatewayError(invalid);
    return payload;
  };
}
