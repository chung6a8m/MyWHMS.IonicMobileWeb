import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { connect as tlsConnect } from 'node:tls';
import { chromium } from '@playwright/test';

export const bootstrapPath = '/Services/Mobile/V1/Bootstrap';
export const salesPath = '/Services/Sales/SalesOrder';
export const pathname = (url) => new URL(url).pathname;

export function loopback(origin, secure) {
  const url = new URL(origin);
  assert.equal(url.hostname, '127.0.0.1', 'Use the isolated loopback test server.');
  assert.equal(url.protocol, secure ? 'https:' : 'http:');
  assert.equal(url.href, `${url.origin}/`);
  return url.origin;
}

export function verifiedTlsLeaf(origin, ca) {
  const target = new URL(origin);
  return new Promise((resolve, reject) => {
    // A dedicated handshake avoids losing peer certificate metadata on resumed HTTP sockets.
    const socket = tlsConnect({ host: target.hostname, port: Number(target.port || 443), ca, rejectUnauthorized: true }, () => {
      const certificate = socket.getPeerX509Certificate();
      if (socket.authorized && certificate) resolve(certificate);
      else reject(new Error('Verified TLS connection did not provide a peer certificate.'));
      socket.end();
    });
    socket.setTimeout(10_000, () => socket.destroy(new Error('Local TLS handshake timed out.')));
    socket.once('error', reject);
  });
}

export function openChromium(certificate) {
  const spki = certificate?.publicKey.export({ type: 'spki', format: 'der' });
  const pin = spki && createHash('sha256').update(spki).digest('base64');
  return chromium.launch({ channel: 'chromium', args: pin ? [`--ignore-certificate-errors-spki-list=${pin}`] : [] });
}

export async function login(page, account) {
  await page.locator('input[name="Username"]').fill(account.username);
  await page.locator('input[name="Password"]').fill(account.password);
  await page.locator('#LoginPanel button[type="submit"]').click();
}

export function browserRequest(page, path, headers = {}, data) {
  return page.evaluate(async ({ path, headers, data }) => {
    const response = await fetch(path, {
      method: data === undefined ? 'GET' : 'POST',
      headers: { ...headers, ...(data === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: data === undefined ? undefined : JSON.stringify(data),
      credentials: 'same-origin',
      cache: 'no-store',
    });
    return { status: response.status, value: await response.json() };
  }, { path, headers, data });
}

export function reportFailure(error, secrets) {
  let message = error instanceof Error ? error.stack ?? error.message : String(error);
  for (const secret of secrets) {
    if (secret) message = message.replaceAll(secret, '[redacted]');
  }
  console.error(message);
  process.exitCode = 1;
}
