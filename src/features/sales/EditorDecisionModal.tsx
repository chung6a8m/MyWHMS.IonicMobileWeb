import { IonButton, IonContent, IonHeader, IonModal, IonTitle, IonToolbar } from '@ionic/react';
import type { RefObject } from 'react';
import { useRouteServices } from '../../app/route-services';

type Props = {
  discardOnly: boolean;
  modalRef: RefObject<HTMLIonModalElement | null>;
  onDismiss: () => void;
  onKeep?: () => void;
  onDiscard: () => void;
};

export function EditorDecisionModal({ discardOnly, modalRef, onDismiss, onKeep, onDiscard }: Props) {
  const { messages } = useRouteServices();
  const title = discardOnly ? messages.discard : messages.leavePrompt;
  return (
    <IonModal
      aria-label={title}
      className="imw-decision"
      isOpen
      onDidDismiss={onDismiss}
      ref={modalRef}
    >
      <IonHeader>
        <IonToolbar><IonTitle>{title}</IonTitle></IonToolbar>
      </IonHeader>
      <IonContent>
        <div className="imw-content">
          <p>{discardOnly ? messages.discardPrompt : messages.limits}</p>
          <div className="imw-decision-actions">
            <IonButton onClick={() => void modalRef.current?.dismiss()}>{messages.stay}</IonButton>
            {onKeep && <IonButton fill="outline" onClick={onKeep}>{messages.leave}</IonButton>}
            <IonButton color="danger" fill="outline" onClick={onDiscard}>{messages.discard}</IonButton>
          </div>
        </div>
      </IonContent>
    </IonModal>
  );
}
