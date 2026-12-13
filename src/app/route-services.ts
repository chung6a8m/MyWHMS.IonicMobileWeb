import { createContext, useContext } from 'react';
import type { DraftRecoveryCoordinator } from '../features/recovery/draft-recovery';
import type { DraftStore } from '../features/sales/draft-store';
import type { OperationRegistry } from '../features/sales/operation-registry';
import type { OrderLifecycleController } from '../features/sales/order-lifecycle';
import type { SaveController } from '../features/sales/save-controller';
import type { MobileBootstrapV1 } from '../shared/api/contracts';
import { GatewayError, type SalesGateway } from '../shared/api/gateway';
import type { Messages } from '../shared/i18n/messages';

export type RouteServices = {
  context: MobileBootstrapV1;
  generation: number;
  gateway: SalesGateway;
  drafts: DraftStore;
  operations: OperationRegistry;
  save: SaveController;
  lifecycle?: OrderLifecycleController;
  recovery?: DraftRecoveryCoordinator;
  allowWrites: boolean;
  releaseWritesBlocked: boolean;
  showCatalog: boolean;
  messages: Messages;
};

export const RouteServicesContext = createContext<RouteServices | undefined>(undefined);

export function useRouteServices() {
  const services = useContext(RouteServicesContext);
  if (!services) throw new Error('Route services are unavailable.');
  return services;
}

export function salesKey(context: MobileBootstrapV1, generation: number) {
  return ['sales', context.ApiContractVersion, context.UserId, generation] as const;
}

export function salesOrderKey(context: MobileBootstrapV1, generation: number, orderId: string) {
  return [...salesKey(context, generation), 'order', orderId, context.Warehouses.map(item => item.Id)] as const;
}

export function canUseSalesDraft(context: MobileBootstrapV1) {
  return context.Capabilities.CanReadSalesDrafts && context.Permissions.includes('MasterData:Read');
}

export function readErrorMessage(error: unknown, messages: Messages) {
  if (error instanceof GatewayError) {
    switch (error.code) {
      case 'DocumentUnavailable':
        return messages.unavailableDocument;
      case 'WarehouseScopeDenied':
      case 'AccessDenied':
        return messages.forbidden;
      case 'AntiforgeryRejected':
        return messages.antiforgeryFailed;
      case 'UnsupportedContract':
        return messages.unsupportedContract;
    }
  }
  return messages.readFailed;
}
