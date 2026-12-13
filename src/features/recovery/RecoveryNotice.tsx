import { IonButton } from '@ionic/react';
import { useState, useSyncExternalStore } from 'react';
import { dictionaries } from '../../shared/i18n/messages';
import type { SessionCoordinator } from '../session/session-coordinator';
import type { DraftRecoveryCoordinator } from './draft-recovery';

type Props = { recovery: DraftRecoveryCoordinator; session: SessionCoordinator };

export function RecoveryNotice({ recovery, session }: Props) {
  const { vi: messages } = dictionaries;
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const owner = useSyncExternalStore(session.subscribe, () => session.getSnapshot().token?.accountId);
  const cleanup = useSyncExternalStore(recovery.subscribe, () => owner ? recovery.getPendingCleanup(owner) : undefined);

  async function retry() {
    if (!owner || !cleanup || busy || document.documentElement.hasAttribute('data-imw-masked')) return;
    setBusy(true);
    setFailed(false);
    try {
      const cleaned = await recovery.retryCleanup(owner, cleanup.key);
      if (session.getSnapshot().token?.accountId === owner) setFailed(!cleaned);
    } catch {
      if (session.getSnapshot().token?.accountId === owner) setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <aside className="imw-release-notice imw-recovery-notice" aria-label={messages.recoveryTrial}>
      <div>
        <p><strong>{messages.recoveryTrial}</strong></p>
        <p>{messages.recoveryLimits}</p>
        {cleanup && (
          <p role="status">
            {cleanup.confirmed ? messages.recoveryCleanup : messages.recoveryCleanupIncomplete}
          </p>
        )}
        {cleanup && failed && <p role="alert">{messages.recoveryError}</p>}
      </div>
      {cleanup && (
        <IonButton disabled={busy} fill="outline" onClick={() => void retry()}>
          {messages.recoveryRetryCleanup}
        </IonButton>
      )}
    </aside>
  );
}
