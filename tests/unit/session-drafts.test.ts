import { expect, test } from 'vitest';
import { DraftStore } from '../../src/features/sales/draft-store';
import { SessionCoordinator } from '../../src/features/session/session-coordinator';
import type { MobileBootstrapV1 } from '../../src/shared/api/contracts';
import { GatewayError } from '../../src/shared/api/gateway';

function context(id: string): MobileBootstrapV1 {
  return {
    SchemaVersion: 1,
    ApiContractVersion: 'mobile-v1',
    UserId: id,
    Username: 'test',
    DisplayName: 'Test',
    Permissions: ['MasterData:Read'],
    Capabilities: { CanReadSalesDrafts: true, CanCreateSalesDraft: true, CanUpdateSalesDraft: true },
    Warehouses: [{ Id: 1, Name: 'Test' }],
    IssuedUtc: null,
    ExpiresUtc: null,
  };
}

test('late authority responses cannot replace a resumed generation', async () => {
  const checks: Array<(context: MobileBootstrapV1) => void> = [];
  const session = new SessionCoordinator({ check: () => new Promise(resolve => { checks.push(resolve); }) });
  const oldCheck = session.revalidate();
  expect(session.revalidate()).toBe(oldCheck);
  await Promise.resolve();
  session.invalidate('pagehide');
  const newCheck = session.resume();
  await Promise.resolve();
  checks[1]?.(context('202'));
  await newCheck;
  checks[0]?.(context('101'));
  await oldCheck;
  expect(session.getSnapshot().token?.accountId).toBe('202');
});

test('same account reopens raw input while another account cannot read its draft key', async () => {
  let account = '101';
  const session = new SessionCoordinator({
    async check(expected) {
      if (expected && expected !== account) throw new GatewayError('AccountChanged', true);
      return context(account);
    },
  });
  const drafts = new DraftStore();
  const draftKey = 'new:example';
  drafts.upsert({
    ownerId: account, key: draftKey, dirty: true, nextLineId: '2',
    input: { WarehouseId: 1, CustomerId: null, OrderDate: '', TaxId: null,
      Lines: [{ LineId: '1', ProductId: 1, UnitMeasureId: 1, Quantity: '0,', UnitPrice: '-' }] },
  });
  await session.revalidate();
  const oldToken = session.getSnapshot().token!;
  session.invalidate('hidden');
  expect(session.isCurrent(oldToken)).toBe(false);
  await session.resume();
  expect(drafts.get(session.getSnapshot().token!.accountId, draftKey)?.input.Lines[0]?.UnitPrice).toBe('-');
  account = '202';
  await session.revalidate();
  expect(session.getSnapshot().token?.accountId).toBe('202');
  expect(drafts.get(account, draftKey)).toBeUndefined();
});

test('suspension during account recovery cannot reopen the mask with a late response', async () => {
  let recover!: (value: MobileBootstrapV1) => void;
  let initial = true;
  const session = new SessionCoordinator({
    check(expected) {
      if (initial) {
        initial = false;
        return Promise.resolve(context('101'));
      }
      if (expected) return Promise.reject(new GatewayError('AccountChanged', true));
      return new Promise(resolve => { recover = resolve; });
    },
  });
  await session.revalidate();
  const recheck = session.revalidate();
  await Promise.resolve();
  await Promise.resolve();
  expect(session.getSnapshot().phase).toBe('blocked');
  session.invalidate('pagehide');
  recover(context('202'));
  await recheck;
  expect(session.getSnapshot().phase).toBe('masked');
});

test('an expired session offers only the last verified owner and drops it on mismatch', async () => {
  let state = 'ready';
  const session = new SessionCoordinator({
    async check(expected) {
      if (state === 'ready') return { ...context('101'), Username: 'owner-a' };
      if (state === 'expired') throw new GatewayError('NotLoggedIn');
      if (expected === '101') throw new GatewayError('AccountChanged');
      return { ...context('202'), Username: 'owner-b' };
    },
  });
  expect(session.getRecoveryOwner()).toBeUndefined();
  await session.revalidate();
  state = 'expired';
  await session.revalidate();
  expect(session.getSnapshot()).toMatchObject({ phase: 'blocked', code: 'NotLoggedIn' });
  expect(session.getRecoveryOwner()).toEqual({ accountId: '101', username: 'owner-a' });
  state = 'changed';
  await session.resume();
  expect(session.getRecoveryOwner()).toEqual({ accountId: '202', username: 'owner-b' });
});
