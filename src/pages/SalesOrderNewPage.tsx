import { IonContent, IonPage } from '@ionic/react';
import { useNavigate } from 'react-router-dom';
import { newDraftKey, salesOrdersPath } from '../app/navigation';
import { canUseSalesDraft, useRouteServices } from '../app/route-services';
import { SalesDraftEditor } from '../features/sales/SalesDraftEditor';
import { PageHeader } from '../shared/ui/PageHeader';

export function SalesOrderNewPage() {
  const { context, drafts, messages, allowWrites } = useRouteServices();
  const navigate = useNavigate();
  if (allowWrites && canUseSalesDraft(context) && context.Capabilities.CanCreateSalesDraft && context.Warehouses.length) {
    return <SalesDraftEditor draftKey={newDraftKey(drafts, context.UserId)} />;
  }
  return (
    <IonPage>
      <PageHeader title={messages.newDraft} onBack={() => navigate(salesOrdersPath)} />
      <IonContent>
        <main className="imw-content">
          <h1>{messages.newDraft}</h1>
          <p role="status">{!allowWrites ? messages.readonly : context.Warehouses.length ? messages.forbidden : messages.noWarehouse}</p>
        </main>
      </IonContent>
    </IonPage>
  );
}
