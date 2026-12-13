import { IonButton, IonContent, IonHeader, IonModal, IonTitle, IonToolbar } from '@ionic/react';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useState, useSyncExternalStore } from 'react';
import { salesKey, salesOrderKey, useRouteServices } from '../../app/route-services';
import type { OrderView, SalesOrderAction } from '../../shared/api/contracts';
import { canTransitionSalesOrder, salesOrderActions } from '../../shared/api/order-actions';
import type { Messages } from '../../shared/i18n/messages';
import { useAccountDialog } from '../../shared/ui/use-account-dialog';
import type { OrderLifecycleController } from './order-lifecycle';

const labels = { Confirm: 'confirmOrder', Cancel: 'cancelOrder', Close: 'closeOrder' } as const;
const prompts = { Confirm: 'confirmActionPrompt', Cancel: 'cancelActionPrompt', Close: 'closeActionPrompt' } as const;
const subscribeUnused = () => () => undefined;

function needsCurrentOrder(code: string | undefined) {
  return code === 'SalesOrderPendingDeliveries' || code === 'SalesOrderRevisionConflict' || code === 'SalesOrderTransitionInvalid';
}

function rejectionMessage(code: string, messages: Messages) {
  switch (code) {
    case 'InsufficientAvailableStock':
      return messages.actionStock;
    case 'SalesOrderPendingDeliveries':
      return messages.actionDeliveries;
    case 'SalesOrderRevisionConflict':
      return messages.actionRevision;
    case 'SalesOrderTransitionInvalid':
      return messages.actionState;
    case 'RevisionNotAdvanced':
      return messages.noNewRevision;
    case 'DraftPending':
      return messages.actionDirty;
    case 'WarehouseScopeDenied':
    case 'AccessDenied':
      return messages.forbidden;
    default:
      return messages.actionBlocked;
  }
}

export function useLifecycleWriteLock(orderId: string | undefined) {
  const { context, lifecycle } = useRouteServices();
  return useSyncExternalStore(lifecycle?.subscribe ?? subscribeUnused, () =>
    Boolean(orderId && lifecycle?.isBlocking(context.UserId, orderId)));
}

export function OrderLifecycleControls({ order, recoveryBlocked = false }: { order: OrderView; recoveryBlocked?: boolean }) {
  const { lifecycle } = useRouteServices();
  return lifecycle ? <LiveLifecycleControls order={order} lifecycle={lifecycle} recoveryBlocked={recoveryBlocked} /> : null;
}

function LiveLifecycleControls({ order, lifecycle, recoveryBlocked }: {
  order: OrderView;
  lifecycle: OrderLifecycleController;
  recoveryBlocked: boolean;
}) {
  const { context, generation, messages, drafts, operations, allowWrites, releaseWritesBlocked } = useRouteServices();
  const owner = context.UserId;
  const { Id: id, State: state } = order.document;
  const key = `existing:${id}`;
  const client = useQueryClient();
  const title = useId();
  const dialog = useAccountDialog<SalesOrderAction>();
  const [selectedOrder, setSelectedOrder] = useState<OrderView>();
  const [reading, setReading] = useState(false);
  const [feedback, setFeedback] = useState('');
  const record = useSyncExternalStore(lifecycle.subscribe, () => lifecycle.get(owner, id));
  const dirty = useSyncExternalStore(drafts.subscribe, () => drafts.get(owner, key)?.dirty ?? false);
  const save = useSyncExternalStore(operations.subscribe, () => operations.get(owner, key));
  const blockedBySave = save?.state === 'pending' || save?.state === 'unknown'
    || (save?.state === 'acknowledged' && !save.hydrated)
    || (save?.state === 'rejected' && save.code === 'SalesOrderRevisionConflict');
  const allowed = order.lifecycleSupported && allowWrites
    ? salesOrderActions.filter(action => canTransitionSalesOrder(action, state, context.Permissions))
    : [];
  const needsCheck = record?.phase === 'unknown' || record?.phase === 'awaiting-retrieve'
    || (record?.phase === 'rejected' && needsCurrentOrder(record.code)) || (Boolean(allowed.length) && order.hasOpenDeliveries);
  const locked = releaseWritesBlocked || recoveryBlocked || dirty || blockedBySave || reading || lifecycle.isBlocking(owner, id)
    || (record?.phase === 'rejected' && needsCurrentOrder(record.code));

  function showCurrent(next: OrderView) {
    client.setQueryData(salesOrderKey(context, generation, id), next);
    void client.invalidateQueries({ queryKey: [...salesKey(context, generation), 'orders'] });
  }

  async function perform(action: SalesOrderAction, selected: OrderView) {
    if (locked || document.documentElement.hasAttribute('data-imw-masked')) return;
    setFeedback('');
    try {
      const result = await lifecycle.run(owner, action, selected);
      if (result.status === 'stale' || document.documentElement.hasAttribute('data-imw-masked')) return;
      if ('order' in result) showCurrent(result.order);
      else if (result.status === 'blocked') setFeedback(rejectionMessage(result.code, messages));
    } catch {
      if (!document.documentElement.hasAttribute('data-imw-masked')) setFeedback(messages.actionBlocked);
    }
  }

  async function reconcile() {
    if (reading || document.documentElement.hasAttribute('data-imw-masked')) return;
    setFeedback('');
    setReading(true);
    try {
      const result = await lifecycle.reconcile(owner, id);
      if (result.status === 'stale' || document.documentElement.hasAttribute('data-imw-masked')) return;
      if ('order' in result) showCurrent(result.order);
      else setFeedback(rejectionMessage(result.code, messages));
    } catch {
      if (!document.documentElement.hasAttribute('data-imw-masked')) setFeedback(messages.readFailed);
    } finally {
      setReading(false);
    }
  }

  if (!allowed.length && !record && !feedback) return null;
  const selectedAction = dialog.dialog;
  return (
    <section className="imw-card imw-panel imw-lifecycle" aria-labelledby={title}>
      <h2 id={title}>{messages.orderLifecycle}</h2>
      {dirty && allowed.length > 0 && <p>{messages.actionDirty}</p>}
      {record?.phase === 'pending' && <p role="status">{messages.actionPending}</p>}
      {record?.phase === 'applied' && <p role="status">{messages.actionApplied}</p>}
      {record?.phase === 'reconciled' && <p role="status">{messages.actionReconciled}</p>}
      {record?.phase === 'awaiting-retrieve' && <p role="status">{messages.actionAwaitingRead}</p>}
      {record?.phase === 'unknown' && (
        <div role="alert">
          <h3>{messages.actionUnknown}</h3>
          <p>{messages.actionUnknownAdvice}</p>
        </div>
      )}
      {record?.phase === 'rejected' && record.code && <p role="alert">{rejectionMessage(record.code, messages)}</p>}
      {feedback && feedback !== (record?.code && rejectionMessage(record.code, messages)) && <p role="alert">{feedback}</p>}
      {order.hasOpenDeliveries && record?.code !== 'SalesOrderPendingDeliveries' && <p>{messages.actionDeliveries}</p>}
      <div className="imw-lifecycle-actions">
        {allowed.map(action => (
          <IonButton
            key={action}
            disabled={locked || (action !== 'Confirm' && order.hasOpenDeliveries)}
            fill={action === 'Confirm' ? 'solid' : 'outline'}
            onClick={event => {
              setSelectedOrder(order);
              dialog.open(action, event.currentTarget.shadowRoot?.querySelector('button') ?? event.currentTarget);
            }}
          >
            {messages[labels[action]]}
          </IonButton>
        ))}
        {needsCheck && (
          <IonButton disabled={reading || record?.phase === 'pending'} fill="outline" onClick={() => void reconcile()}>
            {reading ? messages.actionReading : messages.actionRead}
          </IonButton>
        )}
      </div>
      {selectedAction && selectedOrder && (
        <IonModal
          aria-label={messages.confirmAction}
          className="imw-decision"
          isOpen
          onDidDismiss={dialog.onDismiss}
          ref={dialog.modalRef}
        >
          <IonHeader><IonToolbar><IonTitle>{messages.confirmAction}</IonTitle></IonToolbar></IonHeader>
          <IonContent>
            <div className="imw-content">
              <p>{messages[prompts[selectedAction]]}</p>
              <p>{messages.orderId} {selectedOrder.orderNumber ?? selectedOrder.document.Id} · {messages.revision} {selectedOrder.document.Revision}</p>
              <div className="imw-decision-actions">
                <IonButton fill="outline" onClick={() => void dialog.modalRef.current?.dismiss()}>{messages.stay}</IonButton>
                <IonButton
                  color={selectedAction === 'Cancel' ? 'danger' : 'primary'}
                  disabled={locked}
                  onClick={() => dialog.confirm(() => { void perform(selectedAction, selectedOrder); })}
                >
                  {messages.submitAction}
                </IonButton>
              </div>
            </div>
          </IonContent>
        </IonModal>
      )}
    </section>
  );
}
