import type {
  CustomerOption, MobileBootstrapV1, OrderView, Page, ProductOption, SalesDocumentResponse, SalesOrderAction,
  SalesOrderActionRequest, SalesOrderSaveRequest,
} from './contracts';

export type { CustomerOption, OrderView, Page, ProductOption, SalesOrderAction, SalesOrderActionRequest } from './contracts';

export type LoginCredentials = { Username: string; Password: string };
export const salesWriteTimeoutMs = 30_000;

export interface ContextPort {
  check(expectedAccountId?: string, signal?: AbortSignal): Promise<MobileBootstrapV1>;
}

export interface SalesGateway {
  listOrders(warehouseId: number, skip: number, take: number, text?: string, signal?: AbortSignal): Promise<Page<OrderView>>;
  retrieveOrder(id: string, signal?: AbortSignal): Promise<OrderView>;
  listCustomers(text: string, skip: number, take: number, signal?: AbortSignal): Promise<Page<CustomerOption>>;
  listProducts(text: string, skip: number, take: number, signal?: AbortSignal): Promise<Page<ProductOption>>;
  saveDraft(request: SalesOrderSaveRequest): Promise<SalesDocumentResponse>;
  transitionOrder?(action: SalesOrderAction, request: SalesOrderActionRequest): Promise<SalesDocumentResponse>;
}

export class GatewayError extends Error {
  constructor(readonly code: string, readonly knownRejection = false) {
    super(code);
    this.name = 'GatewayError';
  }
}
