import { expect, test } from 'vitest';
import { DraftStore } from '../../src/features/sales/draft-store';
import { OperationRegistry } from '../../src/features/sales/operation-registry';
import { SaveController } from '../../src/features/sales/save-controller';
import { SessionCoordinator } from '../../src/features/session/session-coordinator';
import { createValidDraft, fixtureOrderId } from '../../src/mocks/fixtures';
import { createMockEnvironment } from '../../src/mocks/mock-gateway';
import type { SalesDocumentResponse } from '../../src/shared/api/contracts';
import { GatewayError } from '../../src/shared/api/gateway';

const owner = '101';
const draftKey = 'new:save';

async function setup(verifyRelease?: () => Promise<boolean>) {
  const mock = createMockEnvironment();
  const session = new SessionCoordinator(mock.context);
  const drafts = new DraftStore();
  const operations = new OperationRegistry();
  drafts.upsert({ ownerId: owner, key: draftKey, input: createValidDraft(), dirty: true, nextLineId: '2' });
  await session.revalidate();
  const gateway = mock.gatewayFor(owner);
  const dispatched = { count: 0 };
  const network = { online: true };
  const save = new SaveController(session, drafts, operations, () => ({
    ...gateway,
    async saveDraft(request) {
      dispatched.count++;
      return gateway.saveDraft(request);
    },
  }), () => network.online, undefined, verifyRelease);
  return { mock, session, drafts, operations, dispatched, save, network, gateway };
}

test('a lost ACK locks the draft key across repeated taps, removal and restoration of input', async () => {
  const { mock, drafts, operations, dispatched, save, gateway } = await setup();
  mock.setScenario('commit-then-drop-ack');
  const original = drafts.get(owner, draftKey)!;
  const before = await gateway.listOrders(1, 0, 100);
  const first = save.save(owner, draftKey);
  expect(await save.save(owner, draftKey)).toBe('blocked');
  expect(await first).toBe('unknown');
  drafts.discardInput(owner, draftKey);
  drafts.upsert(original);
  mock.setScenario('ready');
  expect(await save.save(owner, draftKey)).toBe('blocked');
  expect(dispatched.count).toBe(1);
  expect(operations.get(owner, draftKey)?.state).toBe('unknown');
  const after = await gateway.listOrders(1, 0, 100);
  expect(after.total).toBe(before.total + 1);
});

test('offline before dispatch does not enqueue any work when the connection returns', async () => {
  const { network, save, dispatched } = await setup();
  network.online = false;
  expect(await save.save(owner, draftKey)).toBe('blocked');
  network.online = true;
  await Promise.resolve();
  expect(dispatched.count).toBe(0);
});

test('release compatibility locks dispatch without clearing or replaying the draft', async () => {
  let compatible = false;
  const { drafts, save, dispatched, operations } = await setup(async () => compatible);
  const raw = drafts.get(owner, draftKey)?.input;
  expect(await save.save(owner, draftKey)).toBe('blocked');
  expect(operations.get(owner, draftKey)).toMatchObject({ state: 'rejected', code: 'ReleaseUnavailable' });
  expect(drafts.get(owner, draftKey)?.input).toEqual(raw);
  compatible = true;
  await Promise.resolve();
  expect(dispatched.count).toBe(0);
  expect(await save.save(owner, draftKey)).toBe('saved');
  expect(dispatched.count).toBe(1);
});

test('validation preserves raw input and a known rejection allows one later explicit dispatch', async () => {
  const { mock, drafts, save, dispatched } = await setup();
  const draft = drafts.get(owner, draftKey)!;
  const input = structuredClone(draft.input);
  input.Lines[0]!.Quantity = '0,';
  drafts.upsert({ ...draft, input });
  expect(await save.save(owner, draftKey)).toBe('rejected');
  expect(drafts.get(owner, draftKey)?.input.Lines[0]?.Quantity).toBe('0,');
  expect(dispatched.count).toBe(0);

  drafts.upsert(draft);
  mock.setScenario('validation');
  expect(await save.save(owner, draftKey)).toBe('rejected');
  mock.setScenario('ready');
  expect(await save.save(owner, draftKey)).toBe('saved');
  expect(dispatched.count).toBe(2);
  expect(drafts.get(owner, draftKey)).toMatchObject({ dirty: false, revision: '1' });
});

test('a valid old-context ACK is recorded without hydrating the input in the new generation', async () => {
  const { mock, session, drafts, operations, gateway } = await setup();
  let release!: (ack: SalesDocumentResponse) => void;
  let signalDispatch!: () => void;
  const didDispatch = new Promise<void>(resolve => { signalDispatch = resolve; });
  const save = new SaveController(session, drafts, operations, () => ({
    ...gateway,
    saveDraft() {
      signalDispatch();
      return new Promise(resolve => { release = resolve; });
    },
  }), () => true);
  const pending = save.save(owner, draftKey);
  await didDispatch;
  mock.setAccount('202');
  await session.revalidate();
  release({ Id: '9007199254741000', Revision: '1', State: 1 });
  expect(await pending).toBe('stale');
  expect(operations.get(owner, draftKey)).toMatchObject({ state: 'acknowledged', hydrated: false });
  expect(drafts.get(owner, draftKey)).toMatchObject({ dirty: true });
  expect(drafts.get('202', draftKey)).toBeUndefined();
});

test('an unknown Update stays locked until the user adopts the exact advanced server revision', async () => {
  const { mock, drafts, operations, save, gateway } = await setup();
  const key = `existing:${fixtureOrderId}`;
  const baseline = await gateway.retrieveOrder(fixtureOrderId);
  const input = structuredClone(baseline.document);
  input.Lines[0]!.Quantity = '0,5';
  drafts.upsert({ ownerId: owner, key, id: fixtureOrderId, revision: baseline.document.Revision,
    originalWarehouseId: baseline.document.WarehouseId, input, dirty: true, nextLineId: '9007199254740994' });
  mock.setScenario('commit-then-drop-ack');
  expect(await save.save(owner, key)).toBe('unknown');
  mock.setScenario('ready');
  const compared = await save.reconcileExisting(owner, key);
  expect(compared.document.Lines[0]?.Quantity).toBe('0.5');
  expect(await save.adoptServerVersion(owner, key, baseline.document.Revision)).toBe('changed');
  expect(operations.get(owner, key)?.state).toBe('unknown');
  expect(drafts.get(owner, key)?.input.Lines[0]?.Quantity).toBe('0,5');
  expect(await save.adoptServerVersion(owner, key, compared.document.Revision)).toBe('adopted');
  expect(operations.get(owner, key)).toBeUndefined();
  expect(drafts.get(owner, key)).toMatchObject({ revision: compared.document.Revision, dirty: false });
});

test('an unchanged server revision cannot release an unknown Update', async () => {
  const { session, drafts, operations, gateway } = await setup();
  const key = `existing:${fixtureOrderId}`;
  const { document } = await gateway.retrieveOrder(fixtureOrderId);
  drafts.upsert({ ownerId: owner, key, id: fixtureOrderId, revision: document.Revision,
    originalWarehouseId: document.WarehouseId, input: document, dirty: true, nextLineId: '9007199254740994' });
  const save = new SaveController(session, drafts, operations, () => ({
    ...gateway,
    async saveDraft() { throw new GatewayError('OutcomeUnknown'); },
  }), () => true);
  expect(await save.save(owner, key)).toBe('unknown');
  expect(await save.adoptServerVersion(owner, key, document.Revision)).toBe('not-advanced');
  expect(operations.get(owner, key)?.state).toBe('unknown');
  expect(drafts.get(owner, key)?.dirty).toBe(true);
});
