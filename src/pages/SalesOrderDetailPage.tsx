import { IonBadge, IonButton, IonContent, IonPage, IonSpinner, useIonViewWillEnter } from '@ionic/react';
import { useQuery } from '@tanstack/react-query';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { salesOrdersPath } from '../app/navigation';
import { canUseSalesDraft, readErrorMessage, salesOrderKey, useRouteServices } from '../app/route-services';
import { RecoveryPanel } from '../features/recovery/RecoveryPanel';
import { useRouteDraftRecovery } from '../features/recovery/use-route-draft-recovery';
import { OrderLifecycleControls, useLifecycleWriteLock } from '../features/sales/OrderLifecycleControls';
import { SalesDraftEditor } from '../features/sales/SalesDraftEditor';
import type { OrderView } from '../shared/api/contracts';
import { OrderState } from '../shared/ui/OrderState';
import { PageHeader } from '../shared/ui/PageHeader';

function orderIdValid(id: string) {
  return /^[1-9][0-9]{0,18}$/.test(id) && BigInt(id) <= 9223372036854775807n;
}

function ReadOnlyOrder({ order, explainUnsupported }: { order: OrderView; explainUnsupported: boolean }) {
  const { context, lifecycle, messages } = useRouteServices();
  const document = order.document;
  const recoveryRoute = useRouteDraftRecovery(`existing:${document.Id}`);
  const lifecycleLocked = useLifecycleWriteLock(document.Id);
  const marker = recoveryRoute.snapshot?.marker;
  const handledRecovery = lifecycleLocked && marker?.kind === 'lifecycle'
    && lifecycle?.get(context.UserId, document.Id)?.operationId === marker.operationId;
  return (
    <>
      <div className="imw-heading">
        <p className="imw-order-number">{order.orderNumber || document.Id}</p>
        <IonBadge color="light"><OrderState state={document.State} /></IonBadge>
      </div>
      <p>
        <strong>{messages.readonly}</strong>
        {explainUnsupported && <> · {messages.unsupported}</>}
      </p>
      <dl className="imw-card imw-panel imw-order-detail">
        <div><dt>{messages.customer}</dt><dd>{order.customerName}</dd></div>
        <div><dt>{messages.warehouse}</dt><dd>{order.warehouseName}</dd></div>
        <div><dt>{messages.date}</dt><dd>{document.OrderDate}</dd></div>
        <div><dt>{messages.total}</dt><dd>{order.total ?? messages.totalPending}</dd></div>
      </dl>
      <h2>{messages.products}</h2>
      <ul className="imw-summary-lines">
        {document.Lines.map(line => (
          <li className="imw-card imw-panel" key={line.LineId}>
            <strong>{order.lineLabels[line.LineId]?.productName || `${messages.line} ${line.LineId}`}</strong>
            <span>{line.Quantity} {order.lineLabels[line.LineId]?.unitName} × {line.UnitPrice}</span>
          </li>
        ))}
      </ul>
      <RecoveryPanel route={recoveryRoute} handledOperation={handledRecovery} />
      <OrderLifecycleControls order={order} recoveryBlocked={recoveryRoute.blocked} />
    </>
  );
}

export function SalesOrderDetailPage() {
  const { messages, context, generation, gateway, allowWrites } = useRouteServices();
  const { orderId = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const valid = orderIdValid(orderId);
  const canRead = context.Capabilities.CanReadSalesDrafts && context.Warehouses.length > 0;
  const order = useQuery({
    queryKey: salesOrderKey(context, generation, orderId),
    enabled: valid && canRead,
    queryFn: ({ signal }) => gateway.retrieveOrder(orderId, signal),
    retry: false,
  });
  const refresh = order.refetch;
  useIonViewWillEnter(() => {
    if (valid && canRead) void refresh();
  }, [canRead, valid, refresh]);

  const visibleOrder = canRead && order.isSuccess && context.Warehouses.some(item => item.Id === order.data.document.WarehouseId)
    ? order.data
    : undefined;
  const saved = location.state?.saved === true;
  const mayUpdate = allowWrites && canUseSalesDraft(context) && context.Capabilities.CanUpdateSalesDraft;
  if (mayUpdate && visibleOrder?.supported) {
    return <SalesDraftEditor key={orderId} draftKey={`existing:${orderId}`} order={visibleOrder} initiallySaved={saved} />;
  }
  return (
    <IonPage>
      <PageHeader title={messages.detail} onBack={() => navigate(salesOrdersPath)} />
      <IonContent>
        <main className="imw-content">
          <h1>{messages.detail}</h1>
          {!valid && <p role="alert">{messages.invalidId}</p>}
          {valid && !canRead && <p role="status">{messages.forbidden}</p>}
          {valid && canRead && order.isPending && <p className="imw-status" role="status"><IonSpinner aria-hidden="true" /> {messages.loading}</p>}
          {valid && canRead && (order.isError || (order.isSuccess && !visibleOrder)) && (
            <div className="imw-notice" role="alert">
              <p>{order.isError ? readErrorMessage(order.error, messages) : messages.unavailableDocument}</p>
              <IonButton fill="outline" onClick={() => void refresh()}>{messages.retryRead}</IonButton>
            </div>
          )}
          {visibleOrder && <ReadOnlyOrder order={visibleOrder} explainUnsupported={mayUpdate && !visibleOrder.supported} />}
        </main>
      </IonContent>
    </IonPage>
  );
}
