import { QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useLayoutEffect, useState } from 'react';
import { DraftStore } from '../features/sales/draft-store';
import { OperationRegistry } from '../features/sales/operation-registry';
import { SaveController } from '../features/sales/save-controller';
import { LiveSessionBlock } from '../features/session/LiveSessionBlock';
import { SessionBoundary } from '../features/session/SessionBoundary';
import { SessionCoordinator } from '../features/session/session-coordinator';
import { setAccountMask } from '../features/session/visibility-mask';
import { createLiveEnvironment } from '../shared/api/live-gateway';
import { AppRoutes } from './AppRoutes';
import { createQueryClient } from './query-client';

function createEnvironment() {
  const live = createLiveEnvironment();
  const session = new SessionCoordinator(live.context);
  const queryClient = createQueryClient();
  const drafts = new DraftStore();
  const operations = new OperationRegistry();
  const save = new SaveController(session, drafts, operations, owner => live.gatewayFor(owner));
  return { live, session, queryClient, drafts, operations, save };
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
  const [{ live, session, queryClient, drafts, operations, save }] = useState(createEnvironment);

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
                showCatalog
              />
            </>
          )}
        </SessionBoundary>
      </div>
    </QueryClientProvider>
  );
}
