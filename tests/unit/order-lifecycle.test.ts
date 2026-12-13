import { expect, test } from 'vitest';
import { createFixtureOrders, fixtureOrderId, getFixtureContext } from '../../src/mocks/fixtures';
import type { SalesDocumentResponse } from '../../src/shared/api/contracts';
import { GatewayError, type SalesGateway } from '../../src/shared/api/gateway';
import { SessionCoordinator } from '../../src/features/session/session-coordinator';
import { DraftStore } from '../../src/features/sales/draft-store';
import { OperationRegistry } from '../../src/features/sales/operation-registry';
import { OrderLifecycleController } from '../../src/features/sales/order-lifecycle';

const owner = '101';
const key = `existing:${fixtureOrderId}`;

async function environment(transitionOrder: NonNullable<SalesGateway['transitionOrder']>) {
  const context = getFixtureContext('101');
  context.Permissions.push('Warehouse:Confirm', 'Warehouse:Close', 'Warehouse:Cancel');
  const initial = { ...createFixtureOrders().get(fixtureOrderId)!, lifecycleSupported: true };
  const server = { current: structuredClone(initial) };
  const draftOperations = new OperationRegistry();
  const drafts = new DraftStore();
  const session = new SessionCoordinator({ async check() { return context; } });
  await session.resume();
  const gateway: SalesGateway = {
    transitionOrder,
    async retrieveOrder() { return structuredClone(server.current); },
    async listOrders() { return { items: [], total: 0 }; },
    async listCustomers() { return { items: [], total: 0 }; },
    async listProducts() { return { items: [], total: 0 }; },
    async saveDraft() { throw new Error('Draft mutation unneeded'); },
  };
  const controller = new OrderLifecycleController(session, drafts, draftOperations, () => gateway, undefined, () => true);
  return { controller, server, initial, drafts };
}

test('lost lifecycle ACK holds the document until a server read observes an advanced revision', async () => {
  let dispatches = 0;
  const { controller, server, initial } = await environment(async () => {
    dispatches++;
    throw new GatewayError('OutcomeUnknown');
  });
  expect(await controller.run(owner, 'Confirm', initial)).toMatchObject({ status: 'unknown' });
  expect(controller.isBlocking(owner, fixtureOrderId)).toBe(true);
  expect(await controller.run(owner, 'Confirm', initial)).toMatchObject({ status: 'blocked' });
  expect(await controller.reconcile(owner, fixtureOrderId)).toMatchObject({ status: 'unknown', code: 'RevisionNotAdvanced' });
  expect(controller.isBlocking(owner, fixtureOrderId)).toBe(true);
  server.current.document = { ...initial.document, Revision: (BigInt(initial.document.Revision) + 1n).toString(), State: 2 };
  expect(await controller.reconcile(owner, fixtureOrderId)).toMatchObject({ status: 'reconciled' });
  expect(controller.isBlocking(owner, fixtureOrderId)).toBe(false);
  expect(dispatches).toBe(1);
});

test('a pending delivery rejection requires a fresh read without the open delivery before another Close', async () => {
  let count = 0;
  const { controller, server, initial } = await environment(async (_action, request) => {
    count++;
    if (count === 1) throw new GatewayError('SalesOrderPendingDeliveries', true);
    const ack: SalesDocumentResponse = { Id: request.Id, Revision: (BigInt(request.Revision) + 1n).toString(), State: 3 };
    server.current.document = { ...server.current.document, ...ack };
    return ack;
  });
  initial.document.State = 2;
  server.current.document.State = 2;
  expect(await controller.run(owner, 'Close', initial)).toMatchObject({ status: 'rejected', code: 'SalesOrderPendingDeliveries' });
  expect(await controller.run(owner, 'Close', initial)).toMatchObject({ status: 'blocked', code: 'SalesOrderPendingDeliveries' });
  server.current.hasOpenDeliveries = true;
  expect(await controller.reconcile(owner, fixtureOrderId)).toMatchObject({ status: 'rejected', code: 'SalesOrderPendingDeliveries' });
  expect(count).toBe(1);
  server.current.hasOpenDeliveries = false;
  expect(await controller.reconcile(owner, fixtureOrderId)).toMatchObject({ status: 'reconciled' });
  expect(await controller.run(owner, 'Close', initial)).toMatchObject({ status: 'applied', order: { document: { State: 3 } } });
  expect(count).toBe(2);
});

test('a dirty draft or a changed server revision prevents dispatch against the saved order', async () => {
  let attempts = 0;
  const { controller, server, initial, drafts } = await environment(async () => {
    attempts++;
    throw new Error('Must not dispatch');
  });
  drafts.upsert({ ownerId: owner, key, input: initial.document, id: fixtureOrderId, revision: initial.document.Revision,
    dirty: true, nextLineId: '9007199254740994' });
  expect(await controller.run(owner, 'Confirm', initial)).toMatchObject({ status: 'blocked', code: 'DraftPending' });
  drafts.discardInput(owner, key);
  server.current.document.Revision = (BigInt(initial.document.Revision) + 1n).toString();
  expect(await controller.run(owner, 'Confirm', initial)).toMatchObject({ status: 'rejected', code: 'SalesOrderRevisionConflict' });
  expect(attempts).toBe(0);
});
