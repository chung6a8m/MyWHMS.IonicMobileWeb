import { QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { DraftStore } from '../features/sales/draft-store';
import { OperationRegistry } from '../features/sales/operation-registry';
import { SaveController } from '../features/sales/save-controller';
import { SessionBoundary } from '../features/session/SessionBoundary';
import { SessionCoordinator } from '../features/session/session-coordinator';
import { DemoControls } from '../mocks/DemoControls';
import { createMockEnvironment, type MockScenario } from '../mocks/mock-gateway';
import type { MobileBootstrapV1 } from '../shared/api/contracts';
import { GatewayError, type ContextPort } from '../shared/api/gateway';
import { AppRoutes } from './AppRoutes';
import { createQueryClient } from './query-client';

const fixtureAuthority: ContextPort | undefined = __IMW_BROWSER_FIXTURES__
  ? {
      async check(expectedAccountId) {
        const response = await fetch('/__imw_fixture__/context', {
          headers: expectedAccountId ? { 'X-Mobile-Expected-Account-Id': expectedAccountId } : undefined,
          cache: 'no-store',
        });
        if (response.status === 409) throw new GatewayError('AccountChanged', true);
        if (!response.ok) throw new GatewayError('ServiceUnavailable');
        return await response.json() as MobileBootstrapV1;
      },
    }
  : undefined;

function createEnvironment() {
  const mock = createMockEnvironment(fixtureAuthority);
  const session = new SessionCoordinator(mock.context);
  const queryClient = createQueryClient();
  const drafts = new DraftStore();
  const operations = new OperationRegistry();
  const save = new SaveController(session, drafts, operations, owner => mock.gatewayFor(owner),
    () => navigator.onLine && mock.scenario !== 'offline');
  return { mock, session, queryClient, drafts, operations, save };
}

export default function DemoApp() {
  const [{ mock, session, queryClient, drafts, operations, save }] = useState(createEnvironment);
  const [accountId, setAccountId] = useState<'101' | '202'>('101');
  const [scenario, setScenario] = useState<MockScenario>('ready');

  const changeAccount = async (nextAccount: '101' | '202') => {
    session.invalidate('changed');
    if (__IMW_BROWSER_FIXTURES__) {
      await fetch('/__imw_fixture__/context', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountId: nextAccount }),
      });
    }
    mock.setAccount(nextAccount);
    setAccountId(nextAccount);
    await session.revalidate();
  };

  const changeScenario = (nextScenario: MockScenario) => {
    mock.setScenario(nextScenario);
    setScenario(nextScenario);
    if (['ready', 'empty', 'unavailable', 'slow'].includes(nextScenario)) {
      session.invalidate('changed');
      void session.revalidate();
    }
  };

  return (
    <QueryClientProvider client={queryClient}>
      <div className="imw-demo">
        <DemoControls
          accountId={accountId}
          scenario={scenario}
          onAccountChange={next => { void changeAccount(next); }}
          onScenarioChange={changeScenario}
        />
        <SessionBoundary session={session} queryClient={queryClient} drafts={drafts}>
          {({ context, token }) => (
            <AppRoutes context={context} generation={token.generation} gateway={mock.gatewayFor(token.accountId)}
              drafts={drafts} operations={operations} save={save} />
          )}
        </SessionBoundary>
      </div>
    </QueryClientProvider>
  );
}
