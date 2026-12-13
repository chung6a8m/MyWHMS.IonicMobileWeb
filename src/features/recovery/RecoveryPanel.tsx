import { IonButton, IonContent, IonHeader, IonModal, IonTitle, IonToolbar } from '@ionic/react';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { salesKey, salesOrderKey, useRouteServices } from '../../app/route-services';
import { useAccountDialog } from '../../shared/ui/use-account-dialog';
import type { RouteDraftRecovery } from './use-route-draft-recovery';

type Props = { route: RouteDraftRecovery; handledOperation?: boolean };

export function RecoveryPanel({ route, handledOperation }: Props) {
  const { context, generation, messages } = useRouteServices();
  const client = useQueryClient();
  const dialog = useAccountDialog<'discard' | 'reconcile'>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [decisionBasis, setDecisionBasis] = useState<RouteDraftRecovery['snapshot']>();
  const { recovery, ownerId, draftKey, orderId, snapshot, inspect, inspecting } = route;
  const phase = inspecting ? 'checking' : snapshot?.phase ?? 'checking';
  if (!recovery || snapshot?.cleanupPending || phase === 'empty' || phase === 'ready') return null;

  const title = phase === 'offer' ? messages.recoveryOffer
    : phase === 'stale' ? messages.recoveryStale
    : phase === 'checking' ? messages.recoveryChecking
    : phase === 'conflict' ? messages.recoveryConflict
    : phase === 'error' ? messages.recoveryError
    : phase === 'forbidden' ? messages.recoveryForbidden
    : snapshot?.active ? messages.recoveryActive : messages.recoveryLocked;
  if (phase === 'locked' && handledOperation) {
    return <p className="imw-recovery-panel" role="status">{title}</p>;
  }
  const canDiscard = phase === 'offer' || phase === 'stale' || phase === 'conflict'
    || (phase === 'locked' && !snapshot?.active && snapshot?.marker?.kind === 'draft');
  const documentId = snapshot?.marker?.documentId;
  const canReconcile = phase === 'locked' && !snapshot?.active && Boolean(documentId && orderId === documentId);
  const discardLabel = phase === 'conflict' ? messages.recoveryDiscardLocal : messages.recoveryDiscard;
  const localOnly = decisionBasis?.phase === 'conflict';
  const confirmation = dialog.dialog === 'discard'
    ? localOnly ? messages.recoveryDiscardLocal : messages.recoveryDiscard
    : messages.recoveryReconcile;

  function openDecision(kind: 'discard' | 'reconcile', button: HTMLIonButtonElement) {
    setDecisionBasis(snapshot);
    dialog.open(kind, button.shadowRoot?.querySelector('button') ?? button);
  }

  async function perform(task: () => Promise<unknown>) {
    if (busy || document.documentElement.hasAttribute('data-imw-masked')) return;
    setFailure('');
    setBusy(true);
    try {
      await task();
    } catch {
      if (!document.documentElement.hasAttribute('data-imw-masked')) setFailure(messages.recoveryError);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="imw-card imw-panel imw-recovery-panel" aria-label={messages.recoveryTrial}>
      <p role="status">{title}</p>
      {phase === 'locked' && !snapshot?.active && !documentId && <p>{messages.recoveryUnknownCreate}</p>}
      {snapshot?.code === 'RevisionNotAdvanced' && <p role="status">{messages.noNewRevision}</p>}
      {failure && <p role="alert">{failure}</p>}
      <div className="imw-lifecycle-actions">
        {phase === 'offer' && (
          <IonButton disabled={busy} onClick={() => void perform(() => recovery.restore(ownerId, draftKey))}>
            {messages.recoveryRestore}
          </IonButton>
        )}
        {canDiscard && (
          <IonButton
            disabled={busy}
            color="danger"
            fill="outline"
            onClick={event => openDecision('discard', event.currentTarget)}
          >
            {discardLabel}
          </IonButton>
        )}
        {canReconcile && (
          <IonButton
            disabled={busy}
            fill="outline"
            onClick={event => openDecision('reconcile', event.currentTarget)}
          >
            {messages.recoveryReconcile}
          </IonButton>
        )}
        {(phase === 'conflict' || phase === 'error' || phase === 'forbidden') && (
          <IonButton disabled={busy} fill="outline" onClick={() => void perform(inspect)}>
            {messages.recoveryRetry}
          </IonButton>
        )}
      </div>
      {dialog.dialog && (
        <IonModal
          aria-label={confirmation}
          className="imw-decision"
          isOpen
          onDidDismiss={dialog.onDismiss}
          ref={dialog.modalRef}
        >
          <IonHeader><IonToolbar><IonTitle>{confirmation}</IonTitle></IonToolbar></IonHeader>
          <IonContent>
            <div className="imw-content">
              <p>{dialog.dialog === 'discard'
                ? localOnly ? messages.recoveryDiscardLocalPrompt : messages.recoveryDiscardPrompt
                : messages.recoveryReconcilePrompt}</p>
              <div className="imw-decision-actions">
                <IonButton fill="outline" onClick={() => void dialog.modalRef.current?.dismiss()}>{messages.stay}</IonButton>
                <IonButton color="danger" onClick={() => {
                  const decision = dialog.dialog;
                  dialog.confirm(() => {
                    void perform(async () => {
                      const latest = recovery.get(ownerId, draftKey);
                      if (latest?.phase !== decisionBasis?.phase || latest?.version !== decisionBasis?.version
                        || latest?.marker?.operationId !== decisionBasis?.marker?.operationId || latest?.active) {
                        await inspect();
                        return;
                      }
                      if (decision === 'discard') {
                        await recovery.discard(ownerId, draftKey);
                      } else if (orderId) {
                        const order = await recovery.reconcile(ownerId, draftKey);
                        if (!order || document.documentElement.hasAttribute('data-imw-masked')) return;
                        client.setQueryData(salesOrderKey(context, generation, orderId), order);
                        void client.invalidateQueries({ queryKey: [...salesKey(context, generation), 'orders'] });
                      }
                    });
                  });
                }}>
                  {dialog.dialog === 'discard'
                    ? localOnly ? messages.recoveryDiscardLocalConfirm : messages.recoveryDiscardConfirm
                    : messages.recoveryReconcileConfirm}
                </IonButton>
              </div>
            </div>
          </IonContent>
        </IonModal>
      )}
    </section>
  );
}
