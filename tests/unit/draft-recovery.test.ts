import { expect, test } from 'vitest';
import { createMockEnvironment } from '../../src/mocks/mock-gateway';
import { createValidDraft, fixtureOrderId } from '../../src/mocks/fixtures';
import { DraftStore, type DraftRecord } from '../../src/features/sales/draft-store';
import { SessionCoordinator } from '../../src/features/session/session-coordinator';
import { DraftRecoveryCoordinator, recoveryNewDraftKey } from '../../src/features/recovery/draft-recovery';
import { RecoveryStorageError, type RecoveryMarker, type RecoverySlot } from '../../src/features/recovery/recovery-storage';

const owner = '101';
const newKey = recoveryNewDraftKey;
type Stored = RecoverySlot & { failFinish?: boolean };

async function context(stored: Stored) {
  const mock = createMockEnvironment();
  const session = new SessionCoordinator(mock.context);
  const drafts = new DraftStore();
  await session.revalidate();
  const counts = { loads: 0, begins: 0, finishes: 0 };
  const storage = {
    async read() { counts.loads++; return { version: stored.version, draft: stored.draft, marker: stored.marker }; },
    async write(_ownerId: string, _key: string, _version: number, draft: DraftRecord) {
      stored.draft = draft;
      return ++stored.version;
    },
    async discard() { stored.draft = undefined; return ++stored.version; },
    async begin(_ownerId: string, _key: string, expected: number, marker: RecoveryMarker) {
      counts.begins++;
      if (expected !== stored.version) throw new RecoveryStorageError('StorageConflict');
      stored.marker = marker;
    },
    async finish(_ownerId: string, _key: string, operationId: string, consume: boolean) {
      counts.finishes++;
      if (stored.failFinish) throw new RecoveryStorageError('StorageWriteFailed');
      if (stored.marker?.operationId !== operationId) throw new RecoveryStorageError('OperationMismatch');
      stored.marker = undefined;
      if (consume) {
        stored.draft = undefined;
        stored.version++;
      }
      return stored.version;
    },
  };
  const recovery = new DraftRecoveryCoordinator(storage, session, drafts, id => mock.gatewayFor(id));
  return { mock, session, drafts, recovery, counts };
}

function record(key: string): DraftRecord {
  const input = createValidDraft();
  input.Lines[0]!.Quantity = '0,';
  return { ownerId: owner, key, input, nextLineId: '2', dirty: true };
}

test('an old recovery offer cannot restore when recheck changes the active account', async () => {
  const { mock, recovery, drafts, counts } = await context({ version: 1, draft: record(newKey) });
  await recovery.inspect(owner, newKey);
  expect(recovery.get(owner, newKey)).toMatchObject({ phase: 'offer' });
  mock.setAccount('202');
  expect(await recovery.restore(owner, newKey)).toBe(false);
  expect(drafts.get(owner, newKey)).toBeUndefined();
  expect(drafts.get('202', newKey)).toBeUndefined();
  expect(counts.loads).toBe(1);
});

test('restore observes a revision changed after the original offer without replacing tab input', async () => {
  const key = `existing:${fixtureOrderId}`;
  const stored = { version: 1, draft: record(key) };
  const { mock, recovery, drafts } = await context(stored);
  const gateway = mock.gatewayFor(owner);
  const original = await gateway.retrieveOrder(fixtureOrderId);
  stored.draft = { ...stored.draft, id: fixtureOrderId, revision: original.document.Revision,
    originalWarehouseId: original.document.WarehouseId, input: { ...original.document,
      Lines: original.document.Lines.map((line, index) => index ? line : { ...line, Quantity: '0,' }) } };
  await recovery.inspect(owner, key);
  expect(recovery.get(owner, key)?.phase).toBe('offer');
  await gateway.saveDraft({ ...original.document, Lines: original.document.Lines.map(line => ({ ...line })) });
  expect(await recovery.restore(owner, key)).toBe(false);
  expect(recovery.get(owner, key)?.phase).toBe('stale');
  expect(drafts.get(owner, key)).toBeUndefined();
});

test('valid server ACK can leave local cleanup pending, then retry removes only its durable marker', async () => {
  const stored: Stored = { version: 0 };
  const { recovery, counts } = await context(stored);
  await recovery.inspect(owner, newKey);
  const marker: RecoveryMarker = { operationId: crypto.randomUUID(), kind: 'draft', sourceWarehouseId: 1, targetWarehouseId: 1 };
  expect(await recovery.prepare(owner, newKey, marker)).toBe(true);
  stored.failFinish = true;
  expect(await recovery.finish(owner, newKey, marker.operationId, true)).toBe(false);
  expect(recovery.getPendingCleanup(owner)).toMatchObject({ key: newKey, operationId: marker.operationId, confirmed: true });
  expect(stored.marker?.operationId).toBe(marker.operationId);
  stored.failFinish = false;
  expect(await recovery.retryCleanup(owner, newKey)).toBe(true);
  expect(recovery.getPendingCleanup(owner)).toBeUndefined();
  expect(stored.marker).toBeUndefined();
  expect(counts).toMatchObject({ begins: 1, finishes: 2 });
});
