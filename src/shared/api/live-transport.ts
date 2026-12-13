import { GatewayError } from './gateway';

const csrfCookie = 'CSRF-TOKEN=';
const sessionErrorHeader = 'X-MyWHMS-Session-Error';
const sessionStatuses = new Map([
  ['NotLoggedIn', 401], ['AccountInactive', 401], ['AccountChanged', 409], ['AntiforgeryRejected', 400],
]);
const knownReadRejections = new Set([
  'AccessDenied', 'WarehouseScopeDenied', 'DocumentUnavailable', 'InvalidRequest', 'InventoryBusy',
]);

type TransportOptions = { fetch?: typeof fetch; readCookie?: () => string; timeoutMs?: number };
type RequestOptions = { expectedAccount?: string; body?: object; signal?: AbortSignal };

function currentCsrf(cookie: string) {
  const token = cookie.split(';').map((entry) => entry.trim())
    .find((entry) => entry.startsWith(csrfCookie))?.slice(csrfCookie.length);
  if (!token) throw new GatewayError('AntiforgeryRejected', true);
  return token;
}

function getErrorCode(payload: unknown): string | undefined {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) throw new GatewayError('UnsupportedContract');
  const { Error: error } = payload as { Error?: unknown };
  if (error == null) return undefined;
  if (typeof error !== 'object' || Array.isArray(error) || !('Code' in error) || typeof error.Code !== 'string') {
    throw new GatewayError('UnsupportedContract');
  }
  return error.Code;
}

export function createReadTransport({
  fetch: fetchRequest = (path, options) => fetch(path, options),
  readCookie = () => document.cookie,
  timeoutMs = 15_000,
}: TransportOptions = {}) {
  return async function readJson(path: string, { expectedAccount, body, signal }: RequestOptions = {}): Promise<unknown> {
    signal?.throwIfAborted();
    const headers = new Headers({ Accept: 'application/json' });
    if (expectedAccount !== undefined) headers.set('X-MyWHMS-Account', expectedAccount);
    if (body) {
      headers.set('Content-Type', 'application/json');
      headers.set('X-CSRF-TOKEN', currentCsrf(readCookie()));
    }

    const timeout = AbortSignal.timeout(timeoutMs);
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
      throw new GatewayError('ServiceUnavailable');
    }
    signal?.throwIfAborted();
    if (timeout.aborted) throw new GatewayError('ServiceUnavailable');

    const sessionCode = response.headers.get(sessionErrorHeader);
    if (sessionCode && sessionStatuses.get(sessionCode) === response.status) throw new GatewayError(sessionCode, true);
    if (response.status >= 500) throw new GatewayError('ServiceUnavailable');
    if (response.status === 429) throw new GatewayError('RateLimited');
    const mediaType = response.headers.get('Content-Type')?.split(';')[0]?.trim().toLowerCase();
    if (mediaType !== 'application/json') {
      if (response.status === 403) throw new GatewayError('AccessDenied', true);
      throw new GatewayError('UnsupportedContract');
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      signal?.throwIfAborted();
      if (response.status === 403) throw new GatewayError('AccessDenied', true);
      throw new GatewayError(timeout.aborted ? 'ServiceUnavailable' : 'UnsupportedContract');
    }
    signal?.throwIfAborted();
    if (timeout.aborted) throw new GatewayError('ServiceUnavailable');
    if (response.status === 403) throw new GatewayError('AccessDenied', true);
    const code = getErrorCode(payload);
    if (code && (sessionStatuses.get(code) === response.status || knownReadRejections.has(code))) {
      throw new GatewayError(code, true);
    }
    if (code !== undefined || !response.ok) throw new GatewayError('UnsupportedContract');
    return payload;
  };
}
