import { IonButton, IonButtons, IonHeader, IonTitle, IonToolbar } from '@ionic/react';
import { useRouteServices } from '../../app/route-services';

type Props = {
  title: string;
  onBack?: () => void;
};

export function PageHeader({ title, onBack }: Props) {
  const { messages } = useRouteServices();
  return (
    <IonHeader className="imw-page-header">
      <IonToolbar>
        <IonTitle>
          <span className="imw-brand">{messages.brand}</span>
          <span className="imw-toolbar-label">{title}</span>
        </IonTitle>
        {onBack && (
          <IonButtons slot="end">
            <IonButton onClick={onBack}>{messages.goToList}</IonButton>
          </IonButtons>
        )}
      </IonToolbar>
    </IonHeader>
  );
}
