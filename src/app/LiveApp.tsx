import { IonButton } from '@ionic/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { DraftRecoveryCoordinator } from '../features/recovery/draft-recovery';
import { IndexedDraftRecoveryStorage } from '../features/recovery/recovery-storage';
import { RecoveryNotice } from '../features/recovery/RecoveryNotice';
import { DraftStore } from '../features/sales/draft-store';
import { OrderLifecycleController } from '../features/sales/order-lifecycle';
import { OperationRegistry } from '../features/sales/operation-registry';
import { SaveController } from '../features/sales/save-controller';
import { LiveSessionBlock } from '../features/session/LiveSessionBlock';
import { SessionBoundary } from '../features/session/SessionBoundary';
import { SessionCoordinator } from '../features/session/session-coordinator';
import { setAccountMask } from '../features/session/visibility-mask';
import { createLiveEnvironment } from '../shared/api/live-gateway';
import { AppRoutes } from './AppRoutes';
import { AssetBoundary } from './AssetBoundary';
import { ClientReleaseMonitor, readClientRelease } from './client-release';
import { createQueryClient } from './query-client';
import { ReleaseNotice } from './ReleaseNotice';

function createEnvironment() {
  const live = createLiveEnvironment();
  const session = new SessionCoordinator(live.context);
  const queryClient = createQueryClient();
  const drafts = new DraftStore();
  const operations = new OperationRegistry();
  const entry = readClientRelease(document);
  const matchesBuild = typeof entry === 'object' && entry.buildId === __IMW_TRIAL_BUILD_ID__
    && entry.draftRecovery === __IMW_DRAFT_RECOVERY__;
  const ordinaryBuild = entry === 'untracked' && !__IMW_TRIAL_BUILD_ID__;
  const release = new ClientReleaseMonitor(matchesBuild || ordinaryBuild ? entry : 'invalid');
  const verifyRelease = ordinaryBuild ? undefined : release.verifyBeforeWrite;
  const recovery = __IMW_DRAFT_RECOVERY__ && (ordinaryBuild || matchesBuild)
    ? new DraftRecoveryCoordinator(new IndexedDraftRecoveryStorage(), session, drafts, owner => live.gatewayFor(owner))
    : undefined;
  const lifecycle = new OrderLifecycleController(
    session, drafts, operations, owner => live.gatewayFor(owner), verifyRelease, undefined, recovery,
  );
  const save = new SaveController(
    session, drafts, operations, owner => live.gatewayFor(owner), undefined, undefined, verifyRelease, lifecycle.isBlocking, recovery,
  );
  return { live, session, queryClient, drafts, operations, save, release, lifecycle, recovery };
}

function SessionExpiry({ session, expiration }: { session: SessionCoordinator; expiration: string | null }) {
  useEffect(() => {
    if (!expiration) return;
    const delay = Date.parse(expiration) - Date.now();
    if (!(delay > 0)) return;
    const timer = window.setTimeout(() => {
      if (document.visibilityState === 'hidden') {
        session.invalidate('hidden');
      } else {
        session.invalidate('expired');
        void session.revalidate();
      }
    }, delay);
    return () => window.clearTimeout(timer);
  }, [expiration, session]);
  return null;
}

export default function LiveApp() {
  const [{ live, session, queryClient, drafts, operations, save, release, lifecycle, recovery }] = useState(createEnvironment);
  const releaseWritable = useSyncExternalStore(release.subscribe, release.canWrite);

  useEffect(() => {
    if (release.getSnapshot() === 'untracked' || release.getSnapshot() === 'incompatible') return;
    const check = () => {
      if (document.visibilityState !== 'hidden') void release.verify();
    };
    check();
    const timer = window.setInterval(check, 30_000);
    window.addEventListener('focus', check);
    window.addEventListener('pageshow', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', check);
      window.removeEventListener('pageshow', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [release]);

  useLayoutEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    let channel: BroadcastChannel | undefined;
    const connect = () => {
      if (channel || document.visibilityState === 'hidden') return;
      try {
        channel = new BroadcastChannel('MyWHMS.Session');
      } catch {
        return;
      }
      channel.onmessage = event => {
        if (event.data !== 'changed' || document.visibilityState === 'hidden') return;
        session.invalidate('changed');
        void session.revalidate();
      };
    };
    const disconnect = () => {
      channel?.close();
      channel = undefined;
    };
    const visibility = () => {
      if (document.visibilityState === 'hidden') disconnect();
      else connect();
    };
    connect();
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', disconnect);
    window.addEventListener('pageshow', connect);
    return () => {
      disconnect();
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', disconnect);
      window.removeEventListener('pageshow', connect);
    };
  }, [session]);

  return (
    <QueryClientProvider client={queryClient}>
      <div className="imw-live">
        {recovery && <RecoveryNotice recovery={recovery} session={session} />}
        <ReleaseNotice release={release} drafts={drafts} operations={operations} lifecycle={lifecycle} session={session} />
        <SessionBoundary
          session={session}
          queryClient={queryClient}
          drafts={drafts}
          renderBlocked={(code, recheck) => (
            <LiveSessionBlock
              code={code}
              initialSession={!session.hasVerifiedContext()}
              owner={session.getRecoveryOwner()}
              recheck={recheck}
              reauthenticate={live.reauthenticate}
            />
          )}
        >
          {({ context, token }) => (
            <>
              <SessionExpiry session={session} expiration={context.ExpiresUtc} />
              <AssetBoundary fallback={retry => (
                <div className="imw-session-status">
                  <p role="alert">Không mở được màn hình hiện tại.</p>
                  <IonButton onClick={retry}>Mở lại màn hình</IonButton>
                </div>
              )}>
                <AppRoutes
                  context={context}
                  generation={token.generation}
                  gateway={live.gatewayFor(token.accountId, error => {
                    if (!session.isCurrent(token)) return;
                    if (error.code === 'NotLoggedIn' || error.code === 'AccountInactive') {
                      session.rejectContext(error.code);
                      return;
                    }
                    if (error.code === 'AccountChanged') {
                      session.invalidate('changed');
                    } else {
                      // Recheck permissions without refetching the same refused document on unchanged scope.
                      setAccountMask(document, true);
                    }
                    void session.revalidate();
                  })}
                  drafts={drafts}
                  operations={operations}
                  save={save}
                  lifecycle={lifecycle}
                  recovery={recovery}
                  releaseWritesBlocked={!releaseWritable}
                  showCatalog
                />
              </AssetBoundary>
            </>
          )}
        </SessionBoundary>
      </div>
    </QueryClientProvider>
  );
}
