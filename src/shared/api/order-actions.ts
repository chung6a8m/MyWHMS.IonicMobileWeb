import type { SalesDocumentResponse, SalesOrderAction } from './contracts';

type SalesOrderState = SalesDocumentResponse['State'];
type ActionRule = { permission: string; from: readonly SalesOrderState[]; to: SalesOrderState };

export const salesOrderActions: readonly SalesOrderAction[] = ['Confirm', 'Cancel', 'Close'];

const rules: Readonly<Record<SalesOrderAction, ActionRule>> = {
  Confirm: { permission: 'Warehouse:Confirm', from: [1], to: 2 },
  Cancel: { permission: 'Warehouse:Cancel', from: [1, 2], to: 4 },
  Close: { permission: 'Warehouse:Close', from: [2], to: 3 },
};

export function isSalesOrderAction(action: unknown): action is SalesOrderAction {
  return action === 'Confirm' || action === 'Cancel' || action === 'Close';
}

export function salesOrderActionTarget(action: SalesOrderAction): SalesOrderState {
  return rules[action].to;
}

export function hasSalesOrderActionPermission(action: SalesOrderAction, permissions: readonly string[]): boolean {
  return permissions.includes(rules[action].permission);
}

export function canTransitionSalesOrder(action: SalesOrderAction, state: SalesOrderState, permissions: readonly string[]): boolean {
  return rules[action].from.includes(state) && hasSalesOrderActionPermission(action, permissions);
}
