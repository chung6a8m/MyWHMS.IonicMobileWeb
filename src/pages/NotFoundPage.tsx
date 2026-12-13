import { IonContent, IonPage } from '@ionic/react';
import { useNavigate } from 'react-router-dom';
import { salesOrdersPath } from '../app/navigation';
import { useRouteServices } from '../app/route-services';
import { PageHeader } from '../shared/ui/PageHeader';

export function NotFoundPage() {
  const { messages } = useRouteServices();
  const navigate = useNavigate();
  return (
    <IonPage>
      <PageHeader title={messages.orders} onBack={() => navigate(salesOrdersPath)} />
      <IonContent>
        <main className="imw-content">
          <h1>{messages.unknownRoute}</h1>
        </main>
      </IonContent>
    </IonPage>
  );
}
