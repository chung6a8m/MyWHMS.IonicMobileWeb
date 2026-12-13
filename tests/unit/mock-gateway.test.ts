import { expect, test } from 'vitest';
import { createValidDraft, fixtureOrderId, readOnlyFixtureOrderId } from '../../src/mocks/fixtures';
import { createMockEnvironment } from '../../src/mocks/mock-gateway';
import { buildSaveRequest } from '../../src/shared/api/validation';

function validRequest() {
  const result = buildSaveRequest(createValidDraft());
  if (!result.ok) throw new Error('Expected valid fixture');
  return result.value;
}

test('checks current authority and warehouse when called directly', async () => {
  const environment = createMockEnvironment();
  const firstGateway = environment.gatewayFor('101');
  await expect(firstGateway.listOrders(2, 0, 10)).rejects.toMatchObject({ code: 'WarehouseScopeDenied' });

  environment.setAccount('202');
  const secondGateway = environment.gatewayFor('202');
  await expect(firstGateway.retrieveOrder(fixtureOrderId)).rejects.toMatchObject({ code: 'AccountChanged' });
  await expect(secondGateway.listOrders(2, 0, 10)).resolves.toMatchObject({ total: 1 });
  await expect(secondGateway.saveDraft({ ...validRequest(), WarehouseId: 2 })).rejects.toMatchObject({ code: 'AccessDenied' });
  await expect(secondGateway.retrieveOrder(readOnlyFixtureOrderId)).resolves.toMatchObject({ supported: false });
});

test('paginates and searches lookups with an independent total and physical filter', async () => {
  const gateway = createMockEnvironment().gatewayFor('101');
  const page = await gateway.listProducts('', 0, 1);
  const next = await gateway.listProducts('', 1, 1);
  const [firstItem] = page.items;
  const [secondItem] = next.items;
  if (!firstItem || !secondItem) throw new Error('Expected products on both pages');

  expect(page.total).toBeGreaterThan(1);
  expect(next.total).toBe(page.total);
  expect(secondItem.id).not.toBe(firstItem.id);
  await expect(gateway.listProducts(firstItem.number, 0, 10)).resolves.toEqual({ items: page.items, total: 1 });
  await expect(gateway.listProducts('XYZ-MISSING', 0, 10)).resolves.toEqual({ items: [], total: 0 });
});

test('creates and updates with stable line identity and rejects a stale revision', async () => {
  const gateway = createMockEnvironment().gatewayFor('101');
  const request = validRequest();
  const secondLine = { LineId: '8', ProductId: 2, UnitMeasureId: 2, Quantity: '0.000001', UnitPrice: '1234567890123.012345' };
  request.Lines.push(secondLine);

  const created = await gateway.saveDraft(request);
  expect(created).toMatchObject({ Revision: '1', State: 1 });
  await expect(gateway.retrieveOrder(created.Id)).resolves.toMatchObject({ document: { Lines: request.Lines }, total: null });

  const update = { ...request, Id: created.Id, Revision: created.Revision, Lines: [secondLine] };
  await expect(gateway.saveDraft(update)).resolves.toEqual({ Id: created.Id, Revision: '2', State: 1 });
  await expect(gateway.saveDraft(update)).rejects.toMatchObject({ code: 'SalesOrderRevisionConflict', knownRejection: true });
  await expect(gateway.retrieveOrder(created.Id)).resolves.toMatchObject({ document: { Lines: [secondLine], Revision: '2' } });
});

test('preserves unsupported metadata instead of overwriting an existing order', async () => {
  const gateway = createMockEnvironment().gatewayFor('101');
  const orders = await gateway.listOrders(1, 0, 100);
  const unsupported = orders.items.find((order) => order.document.TaxId !== null);
  expect(unsupported?.supported).toBe(false);
  if (!unsupported) throw new Error('Expected a tax fixture');

  const { Id, Revision } = unsupported.document;
  await expect(gateway.saveDraft({ ...validRequest(), Id, Revision })).rejects.toMatchObject({ code: 'InvalidRequest' });
  await expect(gateway.retrieveOrder(Id)).resolves.toMatchObject({ document: { TaxId: unsupported.document.TaxId, Revision } });
});

test('lost acknowledgement leaves a committed fixture without claiming a rejection', async () => {
  const environment = createMockEnvironment();
  const gateway = environment.gatewayFor('101');
  const original = await gateway.listOrders(1, 0, 100);
  environment.setScenario('commit-then-drop-ack');

  await expect(gateway.saveDraft(validRequest())).rejects.toMatchObject({ code: 'OutcomeUnknown', knownRejection: false });
  await expect(gateway.listOrders(1, 0, 100)).resolves.toMatchObject({ total: original.total + 1 });
});
