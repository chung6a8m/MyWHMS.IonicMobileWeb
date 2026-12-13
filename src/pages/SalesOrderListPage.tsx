import {
  IonBadge, IonButton, IonContent, IonInput, IonPage, IonSelect, IonSelectOption, IonSpinner,
  useIonViewWillEnter,
} from '@ionic/react';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { newSalesOrderPath, salesOrderPath } from '../app/navigation';
import { canUseSalesDraft, readErrorMessage, salesKey, useRouteServices } from '../app/route-services';
import { LookupModal } from '../features/lookups/LookupModal';
import { OrderState } from '../shared/ui/OrderState';
import { PageHeader } from '../shared/ui/PageHeader';
import { useAccountDialog } from '../shared/ui/use-account-dialog';

const pageSize = 20;

export function SalesOrderListPage() {
  const { context, gateway, generation, messages, allowWrites, showCatalog } = useRouteServices();
  const navigate = useNavigate();
  const [selectedWarehouse, setSelectedWarehouse] = useState<number>();
  const [filter, setFilter] = useState('');
  const [page, setPage] = useState(0);
  const catalog = useAccountDialog<'customer' | 'product'>();
  const warehouse = context.Warehouses.find(item => item.Id === selectedWarehouse) ?? context.Warehouses[0];
  const canRead = context.Capabilities.CanReadSalesDrafts && warehouse !== undefined;
  const canReadCatalog = showCatalog && context.Permissions.includes('MasterData:Read');
  const orders = useQuery({
    queryKey: [...salesKey(context, generation), 'orders', warehouse?.Id, filter, page],
    enabled: canRead,
    queryFn: ({ signal }) => {
      if (!warehouse) throw new Error(messages.noWarehouse);
      return gateway.listOrders(warehouse.Id, page * pageSize, pageSize, filter, signal);
    },
    retry: false,
  });
  const refresh = orders.refetch;
  useIonViewWillEnter(() => {
    if (canRead) void refresh();
  }, [canRead, refresh]);

  return (
    <IonPage>
      <PageHeader title={messages.orders} />
      <IonContent>
        <main className="imw-content">
          <div className="imw-heading">
            <h1>{messages.orders}</h1>
            {allowWrites && canUseSalesDraft(context) && context.Capabilities.CanCreateSalesDraft && warehouse && (
              <IonButton onClick={() => navigate(newSalesOrderPath)}>{messages.newDraft}</IonButton>
            )}
          </div>
          <p className="imw-list-account">{context.DisplayName || context.Username}</p>
          {canReadCatalog && (
            <div className="imw-catalog-actions">
              <IonButton
                fill="outline"
                onClick={event => catalog.open('customer', event.currentTarget.shadowRoot?.querySelector('button') ?? event.currentTarget)}
              >
                {messages.customerCatalog}
              </IonButton>
              <IonButton
                fill="outline"
                onClick={event => catalog.open('product', event.currentTarget.shadowRoot?.querySelector('button') ?? event.currentTarget)}
              >
                {messages.productCatalog}
              </IonButton>
            </div>
          )}
          {!warehouse && <p role="status">{messages.noWarehouse}</p>}
          {warehouse && !canRead && <p role="status">{messages.forbidden}</p>}
          {canRead && (
            <>
              <div className="imw-filters">
                <IonSelect
                  interface="popover"
                  label={messages.warehouse}
                  labelPlacement="stacked"
                  fill="outline"
                  value={warehouse.Id}
                  onIonChange={event => {
                    setSelectedWarehouse(event.detail.value);
                    setPage(0);
                  }}
                >
                  {context.Warehouses.map(item => <IonSelectOption key={item.Id} value={item.Id}>{item.Name}</IonSelectOption>)}
                </IonSelect>
                <IonInput
                  aria-label={messages.searchOrders}
                  fill="outline"
                  placeholder={messages.searchOrders}
                  type="search"
                  value={filter}
                  onIonInput={event => {
                    setFilter(event.detail.value ?? '');
                    setPage(0);
                  }}
                />
              </div>
              {orders.isPending && <p className="imw-status" role="status"><IonSpinner aria-hidden="true" /> {messages.loading}</p>}
              {orders.isError && (
                <div className="imw-notice" role="alert">
                  <p>{readErrorMessage(orders.error, messages)}</p>
                  <IonButton fill="outline" onClick={() => void refresh()}>{messages.retryRead}</IonButton>
                </div>
              )}
              {orders.isSuccess && orders.data.items.length === 0 && <p role="status">{messages.noOrders}</p>}
              {orders.isSuccess && orders.data.items.length > 0 && (
                <ul className="imw-order-list">
                  {orders.data.items.map(order => (
                    <li key={order.document.Id} className="imw-card">
                      <button
                        type="button"
                        className="imw-order-link"
                        onClick={() => navigate(salesOrderPath(order.document.Id))}
                      >
                        <span className="imw-order-primary">
                          <strong>{order.customerName}</strong>
                          <span>{order.orderNumber || order.document.Id}</span>
                        </span>
                        <span className="imw-order-secondary">
                          <IonBadge color="light"><OrderState state={order.document.State} /></IonBadge>
                          <time dateTime={order.document.OrderDate}>{order.document.OrderDate}</time>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {orders.isSuccess && (page > 0 || (page + 1) * pageSize < orders.data.total) && (
                <div className="imw-pagination">
                  <IonButton fill="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>{messages.previous}</IonButton>
                  <IonButton fill="outline" disabled={(page + 1) * pageSize >= orders.data.total} onClick={() => setPage(page + 1)}>{messages.next}</IonButton>
                </div>
              )}
            </>
          )}
        </main>
      </IonContent>
      {canReadCatalog && catalog.dialog && (
        <LookupModal kind={catalog.dialog} modalRef={catalog.modalRef} onDismiss={catalog.onDismiss} />
      )}
    </IonPage>
  );
}
