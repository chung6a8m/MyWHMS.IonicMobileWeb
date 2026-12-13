import type { MobileBootstrapV1 } from './contracts';
import { GatewayError, type ContextPort, type SalesGateway } from './gateway';
import { decodeBootstrap, decodeCustomer, decodeOrderDetail, decodeOrderSummary, decodePage, decodeProduct, decodeProductFact } from './live-contract';
import { createReadTransport } from './live-transport';
import { isPositiveInt32, isPositiveInt64 } from './validation';

const bootstrapPath = '/Services/Mobile/V1/Bootstrap';
const salesPath = '/Services/Sales/SalesOrder';
const customerListPath = '/Services/MasterData/Customer/List';
const productListPath = '/Services/MasterData/Product/List';
const lookupColumns = ['Id', 'Number', 'Name'];
const summaryColumns = ['Id', 'Revision', 'Number', 'State', 'WarehouseId', 'WarehouseName', 'CustomerId', 'CustomerName', 'OrderDate'];
const contextErrors = new Set(['NotLoggedIn', 'AccountInactive', 'AccountChanged', 'AntiforgeryRejected', 'AccessDenied', 'WarehouseScopeDenied']);

function verifyPage(skip: number, take: number) {
  if ((skip !== 0 && !isPositiveInt32(skip)) || !isPositiveInt32(take)) throw new GatewayError('InvalidRequest', true);
}

function listRequest(skip: number, take: number, columns: string[], sort = ['Name', 'Id']) {
  verifyPage(skip, take);
  return { Skip: skip, Take: take, ColumnSelection: 3, IncludeColumns: columns, Sort: sort };
}

function canReadWarehouse(current: MobileBootstrapV1, warehouseId: number) {
  if (!current.Capabilities.CanReadSalesDrafts) throw new GatewayError('AccessDenied', true);
  if (!current.Warehouses.some(({ Id }) => Id === warehouseId)) throw new GatewayError('WarehouseScopeDenied', true);
}

function requireCatalog(current: MobileBootstrapV1) {
  if (!current.Permissions.includes('MasterData:Read')) throw new GatewayError('AccessDenied', true);
}

type ContextErrorHandler = (error: GatewayError) => void;

export function createLiveEnvironment(options?: Parameters<typeof createReadTransport>[0]) {
  const json = createReadTransport(options);
  let verified: MobileBootstrapV1 | undefined;
  let checkVersion = 0;

  const context: ContextPort = {
    async check(expectedAccount, signal) {
      const version = ++checkVersion;
      try {
        const next = decodeBootstrap(await json(bootstrapPath, { expectedAccount, signal }));
        if (expectedAccount !== undefined && next.UserId !== expectedAccount) throw new GatewayError('AccountChanged', true);
        if (checkVersion === version) verified = next;
        return next;
      } catch (error) {
        if (checkVersion === version) verified = undefined;
        throw error;
      }
    },
  };

  function gatewayFor(accountId: string, onContextError?: ContextErrorHandler): SalesGateway {
    function post(path: string, body: object, signal?: AbortSignal) {
      return json(path, { expectedAccount: accountId, body, signal });
    }

    async function withContext<T>(read: (current: MobileBootstrapV1) => Promise<T>, signal?: AbortSignal): Promise<T> {
      signal?.throwIfAborted();
      try {
        if (!verified) throw new GatewayError('NotLoggedIn', true);
        if (verified.UserId !== accountId) throw new GatewayError('AccountChanged', true);
        const result = await read(verified);
        if (verified?.UserId !== accountId) throw new GatewayError('AccountChanged', true);
        return result;
      } catch (error) {
        if (error instanceof GatewayError && contextErrors.has(error.code) && !signal?.aborted) onContextError?.(error);
        throw error;
      }
    }

    return {
      listOrders(warehouseId, skip, take, text = '', signal) {
        return withContext(async (current) => {
          canReadWarehouse(current, warehouseId);
          const term = text.trim();
          const pattern = `%${term.replace(/[[%_]/g, (character) => `[${character}]`)}%`;
          const result = decodePage(await post(`${salesPath}/List`, {
            ...listRequest(skip, take, summaryColumns, ['OrderDate DESC', 'Id DESC']),
            EqualityFilter: { WarehouseId: warehouseId },
            Criteria: term ? [[['Number'], 'like', pattern], 'or', [['CustomerName'], 'like', pattern]] : undefined,
          }, signal), take, decodeOrderSummary);
          if (result.items.some(({ document }) => document.WarehouseId !== warehouseId)) {
            throw new GatewayError('WarehouseScopeDenied', true);
          }
          return result;
        }, signal);
      },

      retrieveOrder(id, signal) {
        return withContext(async (current) => {
          if (!isPositiveInt64(id) || id.startsWith('0')) throw new GatewayError('InvalidRequest', true);
          if (!current.Capabilities.CanReadSalesDrafts) throw new GatewayError('AccessDenied', true);
          const order = decodeOrderDetail(await post(`${salesPath}/Retrieve`, { Id: id }, signal));
          if (order.document.Id !== id) throw new GatewayError('UnsupportedContract');
          canReadWarehouse(current, order.document.WarehouseId);
          const { State, TaxId, Lines } = order.document;
          if (State !== 1 || TaxId !== null || !Lines.length || !current.Capabilities.CanUpdateSalesDraft ||
              !current.Permissions.includes('MasterData:Read')) return order;

          const ids = [...new Set(Lines.map(({ ProductId }) => ProductId))];
          const facts = new Map<number, ReturnType<typeof decodeProductFact>>();
          const pageSize = 50;
          for (let offset = 0; offset < ids.length; offset += pageSize) {
            const selected = ids.slice(offset, offset + pageSize);
            const wanted = new Set(selected);
            const page = decodePage(await post(productListPath, {
              ...listRequest(0, pageSize, ['Id', 'Physical', 'BaseUnitMeasureId']),
              Criteria: [['Id'], 'in', [selected]],
            }, signal), pageSize, decodeProductFact);
            for (const fact of page.items) {
              if (!wanted.has(fact.id) || facts.has(fact.id)) throw new GatewayError('UnsupportedContract');
              facts.set(fact.id, fact);
            }
          }
          return { ...order, supported: Lines.every(({ ProductId, UnitMeasureId }) => {
            const product = facts.get(ProductId);
            return product?.physical === true && product.baseUnitMeasureId === UnitMeasureId;
          }) };
        }, signal);
      },

      listCustomers(text, skip, take, signal) {
        return withContext(async (current) => {
          requireCatalog(current);
          return decodePage(await post(customerListPath, {
            ...listRequest(skip, take, lookupColumns), ContainsText: text.trim(),
          }, signal), take, decodeCustomer);
        }, signal);
      },

      listProducts(text, skip, take, signal) {
        return withContext(async (current) => {
          requireCatalog(current);
          return decodePage(await post(productListPath, {
            ...listRequest(skip, take, [...lookupColumns, 'Physical', 'BaseUnitMeasureId', 'BaseUnitMeasureName', 'UnitPriceText']),
            ContainsText: text.trim(),
            Criteria: [['Physical'], '=', true],
          }, signal), take, decodeProduct);
        }, signal);
      },

      async saveDraft() {
        throw new GatewayError('WritesDisabled', true);
      },
    };
  }

  return { context, gatewayFor };
}
