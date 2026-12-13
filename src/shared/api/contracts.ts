export type MobileBootstrapV1 = {
  SchemaVersion: 1;
  ApiContractVersion: 'mobile-v1';
  UserId: string;
  Username: string;
  DisplayName: string;
  Permissions: string[];
  Capabilities: {
    CanReadSalesDrafts: boolean;
    CanCreateSalesDraft: boolean;
    CanUpdateSalesDraft: boolean;
  };
  Warehouses: { Id: number; Name: string }[];
  IssuedUtc: string | null;
  ExpiresUtc: string | null;
};

export type SalesOrderLineRequest = {
  LineId: string;
  ProductId: number;
  UnitMeasureId: number;
  Quantity: string;
  UnitPrice: string;
};

export type SalesOrderSaveRequest = {
  Id?: string;
  Revision?: string;
  WarehouseId: number;
  CustomerId: number;
  OrderDate: string;
  TaxId: number | null;
  Lines: SalesOrderLineRequest[];
};

export type SalesDocumentResponse = {
  Id: string;
  Revision: string;
  State: 1 | 2 | 3 | 4;
};

export type SalesOrderAction = 'Confirm' | 'Cancel' | 'Close';

export type SalesOrderActionRequest = { Id: string; Revision: string };

export type DraftLineInput = Omit<SalesOrderLineRequest, 'ProductId' | 'UnitMeasureId'> & {
  ProductId: number | null;
  UnitMeasureId: number | null;
};

export type DraftInput = Pick<SalesOrderSaveRequest, 'OrderDate' | 'TaxId'> & {
  WarehouseId: number | null;
  CustomerId: number | null;
  Lines: DraftLineInput[];
};

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; errors: Record<string, string> };

export type OrderView = {
  document: SalesOrderSaveRequest & SalesDocumentResponse;
  orderNumber?: string;
  customerName: string;
  warehouseName: string;
  lineLabels: Record<string, { productName: string; unitName: string }>;
  total: string | null;
  hasOpenDeliveries: boolean;
  supported: boolean;
  lifecycleSupported?: boolean;
};

export type CustomerOption = { id: number; number: string; name: string };

export type ProductOption = CustomerOption & {
  baseUnitMeasureId: number;
  unitName: string;
  unitPriceText: string;
  physical: boolean;
};

export type Page<T> = { items: T[]; total: number };
