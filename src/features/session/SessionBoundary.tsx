import { IonButton } from '@ionic/react';
import { useLayoutEffect, useSyncExternalStore, type ReactNode } from 'react';
import type { QueryClient } from '@tanstack/react-query';
import type { DraftStore } from '../sales/draft-store';
import type { SessionCoordinator, SessionSnapshot } from './session-coordinator';
import { observeVisibility, setAccountMask } from './visibility-mask';

type ReadySession = Extract<SessionSnapshot, { phase: 'ready' }>;

type Props = {
  session: SessionCoordinator;
  queryClient: QueryClient;
  drafts: DraftStore;
  children: (ready: ReadySession) => ReactNode;
  renderBlocked?: (code: string | undefined, recheck: () => void) => ReactNode;
};

function retireAccountOverlays() {
  const overlays = document.querySelectorAll<HTMLElement & { dismiss?: (data?: unknown, role?: string) => Promise<boolean> }>(
    'ion-modal, ion-alert, ion-popover, ion-action-sheet, ion-toast',
  );
  for (const overlay of overlays) {
    if (overlay.hasAttribute('data-imw-retired') || overlay.closest('.imw-demo-controls')) continue;
    overlay.setAttribute('data-imw-retired', '');
    overlay.inert = true;
    void overlay.dismiss?.(undefined, 'imw-context').catch(() => false).finally(() => {
      if (overlay.parentElement?.tagName === 'ION-APP') overlay.remove();
    });
  }
}

export function SessionBoundary({ session, queryClient, drafts, children, renderBlocked }: Props) {
  const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
  useLayoutEffect(() => {
    let generation: number | undefined;
    const update = () => {
      const next = session.getSnapshot();
      const nextGeneration = next.token?.generation;
      if (next.phase !== 'ready' || nextGeneration !== generation) {
        setAccountMask(document, true);
        retireAccountOverlays();
        void queryClient.cancelQueries();
        queryClient.clear();
      }
      generation = nextGeneration;
    };
    const unsubscribe = session.subscribe(update);
    const unobserve = observeVisibility(document, window, reason => session.invalidate(reason), () => { void session.resume(); });
    if (document.visibilityState === 'hidden') session.invalidate('hidden');
    else void session.resume();
    return () => {
      unsubscribe();
      unobserve();
    };
  }, [queryClient, session]);

  useLayoutEffect(() => {
    setAccountMask(document, snapshot.phase !== 'ready' || document.visibilityState === 'hidden');
  }, [snapshot]);

  useLayoutEffect(() => {
    let listening = false;
    let lastOwner: string | undefined;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    const update = () => {
      lastOwner = session.getSnapshot().token?.accountId ?? lastOwner;
      const required = !!lastOwner && drafts.hasDirty(lastOwner);
      if (required === listening) return;
      listening = required;
      if (required) window.addEventListener('beforeunload', beforeUnload);
      else window.removeEventListener('beforeunload', beforeUnload);
    };
    const unsubscribeDrafts = drafts.subscribe(update);
    const unsubscribeSession = session.subscribe(update);
    update();
    return () => {
      unsubscribeDrafts();
      unsubscribeSession();
      window.removeEventListener('beforeunload', beforeUnload);
    };
  }, [drafts, session]);

  if (snapshot.phase === 'ready') {
    return <div className="imw-account" key={snapshot.token.generation}>{children(snapshot)}</div>;
  }

  if (snapshot.phase === 'blocked') {
    if (renderBlocked) return renderBlocked(snapshot.code, () => { void session.resume(); });
    return (
      <div className="imw-session-status" role="status">
        <p>{snapshot.code === 'NotLoggedIn' ? 'Phiên đăng nhập đã hết.' : 'Không thể xác minh phiên.'}</p>
        <IonButton onClick={() => void session.resume()}>Kiểm tra lại phiên</IonButton>
      </div>
    );
  }
  return <div className="imw-session-status" role="status">Đang xác minh phiên…</div>;
}
