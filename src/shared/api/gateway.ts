import type { CustomerOption, MobileBootstrapV1, OrderView, Page, ProductOption, SalesDocumentResponse, SalesOrderSaveRequest } from './contracts';

export type { CustomerOption, OrderView, Page, ProductOption } from './contracts';

export interface ContextPort {
  check(expectedAccountId?: string): Promise<MobileBootstrapV1>;
}

export interface SalesGateway {
  listOrders(warehouseId: number, skip: number, take: number, text?: string): Promise<Page<OrderView>>;
  retrieveOrder(id: string): Promise<OrderView>;
  listCustomers(text: string, skip: number, take: number): Promise<Page<CustomerOption>>;
  listProducts(text: string, skip: number, take: number): Promise<Page<ProductOption>>;
  saveDraft(request: SalesOrderSaveRequest): Promise<SalesDocumentResponse>;
}

export class GatewayError extends Error {
  constructor(readonly code: string, readonly knownRejection = false) {
    super(code);
    this.name = 'GatewayError';
  }
}
