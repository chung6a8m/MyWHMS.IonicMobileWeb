import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import { getFixtureContext } from '../../src/mocks/fixtures.ts';

const fixtureContextPath = '/__imw_fixture__/context';
const fixtureAwayPath = '/__imw_fixture__/away';

function sendJson(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=UTF-8',
    'Cache-Control': 'no-store',
  });
  response.end(JSON.stringify(body));
}

async function readFixtureAccount(request: IncomingMessage): Promise<'101' | '202' | undefined> {
  request.setEncoding('utf8');
  let text = '';
  for await (const chunk of request as AsyncIterable<string>) {
    text += chunk;
    if (text.length > 128) return undefined;
  }

  try {
    const body: unknown = JSON.parse(text);
    if (!body || typeof body !== 'object' || !('accountId' in body)) return undefined;
    if (body.accountId === '101' || body.accountId === '202') return body.accountId;
  } catch {
    return undefined;
  }
  return undefined;
}

export function fixtureContextPlugin(): Plugin {
  let accountId: '101' | '202' = '101';

  return {
    name: 'imw-browser-fixture-context',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (request, response, next) => {
        const path = request.url?.split('?')[0];
        if (path === fixtureAwayPath && request.method === 'GET') {
          response.writeHead(200, { 'Content-Type': 'text/html; charset=UTF-8' });
          response.end('<!doctype html><html lang="vi"><title>Trang thử</title><h1>Trang thử ngoài ứng dụng</h1></html>');
          return;
        }
        if (path !== fixtureContextPath) return next();

        if (request.method === 'GET') {
          const expected = request.headers['x-mobile-expected-account-id'];
          if (expected !== undefined && expected !== accountId) {
            sendJson(response, 409, { Error: { Code: 'AccountChanged' } });
          } else {
            sendJson(response, 200, getFixtureContext(accountId));
          }
          return;
        }

        if (request.method === 'POST') {
          const nextAccountId = await readFixtureAccount(request).catch(() => undefined);
          if (!nextAccountId) {
            sendJson(response, 400, { Error: { Code: 'InvalidFixtureAccount' } });
          } else {
            accountId = nextAccountId;
            sendJson(response, 200, getFixtureContext(accountId));
          }
          return;
        }

        sendJson(response, 405, { Error: { Code: 'MethodNotAllowed' } });
      });
    },
  };
}
