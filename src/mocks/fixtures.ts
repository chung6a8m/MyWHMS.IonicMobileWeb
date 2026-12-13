import type {
  CustomerOption, DraftInput, DraftLineInput, MobileBootstrapV1, OrderView, ProductOption, SalesDocumentResponse, SalesOrderSaveRequest,
} from '../shared/api/contracts';

// Synthetic data follows the mobile-v1 contract at MyWHMS 03f70f882282daaafd5065207a0a6017d27d3df5.
export type FixtureAccountId = '101' | '202';
export const fixtureOrderId = '9007199254740993';
export const readOnlyFixtureOrderId = '9007199254740994';

const warehouses = [
  { Id: 1, Name: 'Kho mẫu Hà Nội' },
  { Id: 2, Name: 'Kho mẫu Đà Nẵng' },
] as const;

export const customers: readonly CustomerOption[] = [
  { id: 1, number: 'KH-MAU-01', name: 'Khách mẫu An Phú' },
  { id: 2, number: 'KH-MAU-02', name: 'Khách mẫu Bình Minh' },
  { id: 3, number: 'KH-MAU-03', name: 'Khách mẫu Sông Hàn' },
];

export const products: readonly ProductOption[] = [
  { id: 1, number: 'SP-MAU-01', name: 'Bút bi xanh mẫu', baseUnitMeasureId: 1, unitName: 'Cây', unitPriceText: '10000', physical: true },
  { id: 2, number: 'SP-MAU-02', name: 'Sổ ghi chép mẫu', baseUnitMeasureId: 2, unitName: 'Cuốn', unitPriceText: '25000.125000', physical: true },
  { id: 3, number: 'SP-MAU-03', name: 'Dịch vụ mẫu', baseUnitMeasureId: 3, unitName: 'Lần', unitPriceText: '1', physical: false },
];

export function getFixtureContext(accountId: FixtureAccountId): MobileBootstrapV1 {
  const canWrite = accountId === '101';
  return {
    SchemaVersion: 1,
    ApiContractVersion: 'mobile-v1',
    UserId: accountId,
    Username: canWrite ? 'mau-ghi' : 'mau-doc',
    DisplayName: canWrite ? 'Tài khoản mẫu A' : 'Tài khoản mẫu B',
    Permissions: ['MasterData:Read', 'Warehouse:View', ...(canWrite ? ['Warehouse:Create', 'Warehouse:Update'] : [])],
    Capabilities: { CanReadSalesDrafts: true, CanCreateSalesDraft: canWrite, CanUpdateSalesDraft: canWrite },
    Warehouses: [{ ...warehouses[canWrite ? 0 : 1] }],
    IssuedUtc: null,
    ExpiresUtc: null,
  };
}

export function createValidDraft(): DraftInput & { Lines: [DraftLineInput, ...DraftLineInput[]] } {
  return {
    WarehouseId: 1,
    CustomerId: 1,
    OrderDate: '2026-12-14',
    TaxId: null,
    Lines: [{ LineId: '1', ProductId: 1, UnitMeasureId: 1, Quantity: '1', UnitPrice: '10000' }],
  };
}

export function makeFixtureOrder(document: SalesOrderSaveRequest & SalesDocumentResponse, total: string | null = null): OrderView {
  const customer = customers.find((item) => item.id === document.CustomerId);
  const warehouse = warehouses.find((item) => item.Id === document.WarehouseId);
  let supported = document.State === 1 && document.TaxId === null && Boolean(customer && warehouse);
  const lineLabels: OrderView['lineLabels'] = {};
  for (const line of document.Lines) {
    const product = products.find((item) => item.id === line.ProductId);
    const usesBaseUnit = product?.baseUnitMeasureId === line.UnitMeasureId;
    if (!product?.physical || !usesBaseUnit) supported = false;
    lineLabels[line.LineId] = {
      productName: product?.name ?? `#${line.ProductId}`,
      unitName: usesBaseUnit ? product.unitName : `#${line.UnitMeasureId}`,
    };
  }

  return {
    document,
    orderNumber: `DH-MAU-${document.Id.slice(-3)}`,
    customerName: customer?.name ?? `#${document.CustomerId}`,
    warehouseName: warehouse?.Name ?? `#${document.WarehouseId}`,
    lineLabels,
    total,
    hasOpenDeliveries: false,
    supported,
  };
}

export function createFixtureOrders(): Map<string, OrderView> {
  const firstLine = { LineId: '9007199254740993', ProductId: 1, UnitMeasureId: 1, Quantity: '0.125000', UnitPrice: '9999999999999.999999' };
  const base: SalesOrderSaveRequest & SalesDocumentResponse = {
    Id: fixtureOrderId,
    Revision: '9007199254740993',
    State: 1,
    WarehouseId: 1,
    CustomerId: 1,
    OrderDate: '2026-12-14',
    TaxId: null,
    Lines: [
      firstLine,
      { LineId: '2', ProductId: 2, UnitMeasureId: 2, Quantity: '1.000000', UnitPrice: '25000.125000' },
    ],
  };
  const orders = [
    makeFixtureOrder(base),
    makeFixtureOrder({ ...base, Id: readOnlyFixtureOrderId, WarehouseId: 2, CustomerId: 3, State: 2 }, '10.125000'),
    makeFixtureOrder({ ...base, Id: '9007199254740995', CustomerId: 2, TaxId: 1 }),
    makeFixtureOrder({ ...base, Id: '9007199254740996', Lines: [{ ...firstLine, UnitMeasureId: 4 }] }),
    makeFixtureOrder({ ...base, Id: '9007199254740997', Lines: [{ ...firstLine, ProductId: 3, UnitMeasureId: 3 }] }),
    makeFixtureOrder({ ...base, Id: '9007199254740998', Lines: [{ ...firstLine, ProductId: 99 }] }),
  ];
  return new Map(orders.map((order) => [order.document.Id, order]));
}
