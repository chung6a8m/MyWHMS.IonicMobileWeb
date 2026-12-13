import type { CustomerOption, OrderView, Page, SalesDocumentResponse } from '../shared/api/contracts';
import { GatewayError, type ContextPort, type SalesGateway } from '../shared/api/gateway';
import { buildSaveRequest, isPositiveInt64 } from '../shared/api/validation';
import { createFixtureOrders, customers, getFixtureContext, makeFixtureOrder, products, type FixtureAccountId } from './fixtures';

export type MockScenario = 'ready' | 'validation' | 'expired' | 'account-changed' | 'scope-revoked' | 'offline' |
  'revision-conflict' | 'commit-then-drop-ack' | 'delayed-ack' | 'malformed-ack' | 'empty' | 'unavailable' | 'slow';
export type DemoScenario = MockScenario;

type FixtureStore = { orders: Map<string, OrderView>; nextId: bigint };
const stores = new WeakMap<ContextPort, FixtureStore>();

function fixtureStore(context: ContextPort) {
  const existing = stores.get(context);
  if (existing) return existing;
  const store: FixtureStore = { orders: createFixtureOrders(), nextId: 9007199254741000n };
  stores.set(context, store);
  return store;
}

function rejected(code: string): never {
  throw new GatewayError(code, true);
}

function searchTerm(text: string): string {
  return text.trim().toLocaleLowerCase('vi').normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/đ/g, 'd');
}

function page<T>(items: readonly T[], skip: number, take: number): Page<T> {
  if (!Number.isSafeInteger(skip) || skip < 0 || !Number.isSafeInteger(take) || take < 1) rejected('InvalidRequest');
  return { items: structuredClone(items.slice(skip, skip + take)), total: items.length };
}

function matching<T extends CustomerOption>(options: readonly T[], text: string): T[] {
  const term = searchTerm(text);
  return options.filter(({ name, number }) => searchTerm(`${name} ${number}`).includes(term))
    .sort((left, right) => left.name.localeCompare(right.name, 'vi') || left.id - right.id);
}

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function bindGateway(context: ContextPort, expectedAccountId: string, getScenario: () => MockScenario): SalesGateway {
  const store = fixtureStore(context);

  async function verify() {
    const current = await context.check(expectedAccountId);
    if (current.UserId !== expectedAccountId) rejected('AccountChanged');
    return current;
  }

  function findOrder(id: string) {
    if (!isPositiveInt64(id)) rejected('InvalidRequest');
    const order = store.orders.get(BigInt(id).toString());
    if (!order) rejected('DocumentUnavailable');
    return order;
  }

  async function lookup<T extends CustomerOption>(options: readonly T[], text: string, skip: number, take: number) {
    const current = await verify();
    if (!current.Permissions.includes('MasterData:Read')) rejected('AccessDenied');
    const scenario = getScenario();
    const result = page(scenario === 'empty' ? [] : matching(options, text), skip, take);
    if (scenario === 'slow') await wait(text.length <= 1 ? 750 : 30);
    return result;
  }

  return {
    async listOrders(warehouseId, skip, take, text = '') {
      const current = await verify();
      if (!current.Capabilities.CanReadSalesDrafts) rejected('AccessDenied');
      if (!current.Warehouses.some(({ Id }) => Id === warehouseId)) rejected('WarehouseScopeDenied');
      const term = searchTerm(text);
      const orders = [...store.orders.values()].filter((order) => order.document.WarehouseId === warehouseId &&
        searchTerm(`${order.orderNumber ?? ''} ${order.customerName} ${order.document.Id}`).includes(term));
      const scenario = getScenario();
      const result = page(scenario === 'empty' ? [] : orders, skip, take);
      if (scenario === 'slow') await wait(text.length <= 1 ? 750 : 30);
      return result;
    },

    async retrieveOrder(id) {
      const current = await verify();
      if (!current.Capabilities.CanReadSalesDrafts) rejected('AccessDenied');
      const order = findOrder(id);
      if (!current.Warehouses.some(({ Id }) => Id === order.document.WarehouseId)) rejected('DocumentUnavailable');
      const result = structuredClone(order);
      if (getScenario() === 'slow') await wait(750);
      return result;
    },

    listCustomers: (text, skip, take) => lookup(customers, text, skip, take),
    listProducts: (text, skip, take) => lookup(products.filter((product) => product.physical), text, skip, take),

    async saveDraft(request) {
      const current = await verify();
      const scenario = getScenario();
      if (scenario === 'offline') rejected('Offline');
      const updating = request.Id !== undefined;
      if (!(updating ? current.Capabilities.CanUpdateSalesDraft : current.Capabilities.CanCreateSalesDraft)) {
        rejected('AccessDenied');
      }
      if (!current.Warehouses.some(({ Id }) => Id === request.WarehouseId)) rejected('WarehouseScopeDenied');
      if (updating !== (request.Revision !== undefined)) rejected('InvalidRequest');
      const existing = request.Id !== undefined && request.Revision !== undefined
        ? { id: request.Id, revision: request.Revision }
        : undefined;
      const validated = buildSaveRequest(request, existing);
      if (!validated.ok || scenario === 'validation' || request.Lines.some(({ Quantity, UnitPrice }) =>
        Quantity.includes(',') || UnitPrice.includes(','))) rejected('InvalidRequest');

      let ack: SalesDocumentResponse;
      if (existing) {
        const order = findOrder(existing.id);
        if (!current.Warehouses.some(({ Id }) => Id === order.document.WarehouseId)) rejected('WarehouseScopeDenied');
        if (BigInt(order.document.Revision) !== BigInt(existing.revision) || scenario === 'revision-conflict') {
          rejected('SalesOrderRevisionConflict');
        }
        if (!order.supported) rejected('InvalidRequest');
        ack = { Id: order.document.Id, Revision: (BigInt(order.document.Revision) + 1n).toString(), State: 1 };
      } else {
        if (scenario === 'revision-conflict') rejected('SalesOrderRevisionConflict');
        ack = { Id: store.nextId.toString(), Revision: '1', State: 1 };
      }

      const document = { ...validated.value, ...ack, Lines: validated.value.Lines.map((line) => ({
        ...line, LineId: BigInt(line.LineId).toString(),
      })) };
      const order = makeFixtureOrder(document);
      if (!order.supported || !isPositiveInt64(ack.Revision)) rejected('InvalidRequest');
      store.orders.set(ack.Id, order);
      if (!existing) store.nextId += 1n;

      if (scenario === 'commit-then-drop-ack') throw new GatewayError('OutcomeUnknown');
      if (scenario === 'malformed-ack') return { ...ack, Revision: '' };
      if (scenario === 'delayed-ack') await wait(1800);
      return ack;
    },
  };
}

export function createMockGateway(context: ContextPort, expectedAccountId: string): SalesGateway {
  return bindGateway(context, expectedAccountId, () => 'ready');
}

export function createMockEnvironment(authority?: ContextPort) {
  let accountId: FixtureAccountId = '101';
  let scenario: MockScenario = 'ready';

  const context: ContextPort = {
    async check(expectedAccountId) {
      if (scenario === 'unavailable') throw new GatewayError('ServiceUnavailable');
      if (scenario === 'expired') rejected('NotLoggedIn');
      const externalExpected = scenario === 'account-changed' ? undefined : expectedAccountId;
      let current = authority ? await authority.check(externalExpected) : getFixtureContext(accountId);
      if (scenario === 'account-changed') current = getFixtureContext(current.UserId === '101' ? '202' : '101');
      if (expectedAccountId !== undefined && current.UserId !== expectedAccountId) rejected('AccountChanged');
      return scenario === 'scope-revoked' ? { ...current, Warehouses: [] } : current;
    },
  };

  return {
    context,
    gatewayFor: (expectedAccountId: string) => bindGateway(context, expectedAccountId, () => scenario),
    get accountId() { return accountId; },
    get scenario() { return scenario; },
    setAccount(nextAccount: FixtureAccountId) { accountId = nextAccount; },
    setScenario(nextScenario: MockScenario) { scenario = nextScenario; },
    reset() {
      Object.assign(fixtureStore(context), { orders: createFixtureOrders(), nextId: 9007199254741000n });
      accountId = '101';
      scenario = 'ready';
    },
  };
}
