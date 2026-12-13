import { useRouteServices } from '../../app/route-services';
import type { SalesDocumentResponse } from '../api/contracts';

export function OrderState({ state }: { state: SalesDocumentResponse['State'] }) {
  const { messages } = useRouteServices();
  const keys = { 1: 'draft', 2: 'confirmed', 3: 'closed', 4: 'cancelled' } as const;
  return messages[keys[state]];
}
