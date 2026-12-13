import { useIonViewWillEnter } from '@ionic/react';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { newSalesOrderPath, salesOrderPath } from '../../app/navigation';
import { useRouteServices } from '../../app/route-services';

const subscribeUnused = () => () => undefined;

export function useRouteDraftRecovery(draftKey: string) {
  const { context, generation, recovery } = useRouteServices();
  const ownerId = context.UserId;
  const orderId = draftKey.startsWith('existing:') ? draftKey.slice('existing:'.length) : undefined;
  const pathname = `/im${orderId ? salesOrderPath(orderId) : newSalesOrderPath}`;
  const snapshot = useSyncExternalStore(recovery?.subscribe ?? subscribeUnused, () => recovery?.get(ownerId, draftKey));
  const [inspecting, setInspecting] = useState(Boolean(recovery));
  const checkNumber = useRef(0);
  const inspect = useCallback(async () => {
    if (!recovery || window.location.pathname.replace(/\/$/, '') !== pathname
      || document.documentElement.hasAttribute('data-imw-masked')) return;
    const check = ++checkNumber.current;
    setInspecting(true);
    try {
      await recovery.inspect(ownerId, draftKey);
    } finally {
      if (checkNumber.current === check) setInspecting(false);
    }
  }, [draftKey, ownerId, pathname, recovery]);

  useEffect(() => { void inspect(); }, [generation, inspect]);
  useIonViewWillEnter(() => { void inspect(); }, [generation, inspect]);

  return {
    recovery, ownerId, draftKey, orderId, snapshot, inspect, inspecting,
    blocked: Boolean(recovery && (inspecting || (snapshot?.phase !== 'empty' && snapshot?.phase !== 'ready'))),
  };
}

export type RouteDraftRecovery = ReturnType<typeof useRouteDraftRecovery>;
