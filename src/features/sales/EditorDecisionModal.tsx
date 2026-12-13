import { IonButton, IonContent, IonHeader, IonModal, IonTitle, IonToolbar } from '@ionic/react';
import type { RefObject } from 'react';
import { useRouteServices } from '../../app/route-services';

type Props = {
  decision: 'discard' | 'leave' | 'adopt';
  modalRef: RefObject<HTMLIonModalElement | null>;
  onDismiss: () => void;
  onKeep?: () => void;
  onConfirm: () => void;
};

export function EditorDecisionModal({ decision, modalRef, onDismiss, onKeep, onConfirm }: Props) {
  const { messages } = useRouteServices();
  const title = decision === 'adopt' ? messages.adopt : decision === 'discard' ? messages.discard : messages.leavePrompt;
  const prompt = decision === 'adopt' ? messages.adoptPrompt : decision === 'discard' ? messages.discardPrompt : messages.limits;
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
          <p>{prompt}</p>
          <div className="imw-decision-actions">
            <IonButton onClick={() => void modalRef.current?.dismiss()}>{messages.stay}</IonButton>
            {onKeep && <IonButton fill="outline" onClick={onKeep}>{messages.leave}</IonButton>}
            <IonButton color="danger" fill="outline" onClick={onConfirm}>
              {decision === 'adopt' ? messages.adoptConfirm : messages.discard}
            </IonButton>
          </div>
        </div>
      </IonContent>
    </IonModal>
  );
}
