import type { MobileBootstrapV1 } from '../../shared/api/contracts';
import { GatewayError, type ContextPort } from '../../shared/api/gateway';

export type ContextToken = { accountId: string; generation: number };
export type SessionOwner = Readonly<{ accountId: string; username: string }>;
type InvalidationReason = 'hidden' | 'pagehide' | 'changed' | 'expired';

export type SessionSnapshot =
  | { phase: 'ready'; token: ContextToken; context: MobileBootstrapV1 }
  | { phase: 'checking' | 'masked' | 'blocked'; token: null; context: null; code?: string };

function scopeKey(context: MobileBootstrapV1) {
  return JSON.stringify([
    context.UserId,
    [...context.Permissions].sort(),
    Object.values(context.Capabilities),
    context.Warehouses.map(warehouse => warehouse.Id).sort((a, b) => a - b),
  ]);
}

export class SessionCoordinator {
  private snapshot: SessionSnapshot = { phase: 'checking', token: null, context: null };
  private lastContext?: MobileBootstrapV1;
  private generation = 0;
  private request?: Promise<void>;
  private checkAbort?: AbortController;
  private everReady = false;
  private suspended = false;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly port: ContextPort) {}

  getSnapshot = () => this.snapshot;

  hasVerifiedContext() {
    return this.everReady;
  }

  getRecoveryOwner(): SessionOwner | undefined {
    if (!this.lastContext) return undefined;
    return { accountId: this.lastContext.UserId, username: this.lastContext.Username };
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private publish(snapshot: SessionSnapshot) {
    this.snapshot = snapshot;
    for (const listener of this.listeners) listener();
  }

  isCurrent(token: ContextToken) {
    return this.snapshot.phase === 'ready'
      && this.snapshot.token.accountId === token.accountId
      && this.snapshot.token.generation === token.generation;
  }

  invalidate(reason: InvalidationReason) {
    this.suspended = reason === 'hidden' || reason === 'pagehide';
    this.generation++;
    this.checkAbort?.abort();
    this.checkAbort = undefined;
    this.request = undefined;
    this.publish({ phase: 'masked', token: null, context: null });
  }

  rejectContext(code: 'NotLoggedIn' | 'AccountInactive') {
    this.invalidate(code === 'NotLoggedIn' ? 'expired' : 'changed');
    this.publish({ phase: 'blocked', token: null, context: null, code });
  }

  resume() {
    this.suspended = false;
    return this.revalidate();
  }

  revalidate(): Promise<void> {
    if (this.suspended) return Promise.resolve();
    if (this.request) return this.request;
    const generation = this.generation;
    const expectedAccount = this.lastContext?.UserId;
    const checkAbort = new AbortController();
    this.checkAbort = checkAbort;
    const check = async () => {
      try {
        const context = await this.port.check(expectedAccount, checkAbort.signal);
        if (generation !== this.generation) return;
        if (expectedAccount && expectedAccount !== context.UserId) throw new GatewayError('AccountChanged', true);
        this.accept(context);
      } catch (error) {
        if (generation !== this.generation) return;
        const code = error instanceof GatewayError ? error.code : 'ServiceUnavailable';
        this.generation++;
        const recoveryGeneration = this.generation;
        this.publish({ phase: 'blocked', token: null, context: null, code });
        if (code !== 'AccountChanged') return;
        this.lastContext = undefined;
        try {
          const context = await this.port.check(undefined, checkAbort.signal);
          if (this.generation === recoveryGeneration) this.accept(context);
        } catch (recoveryError) {
          if (this.generation !== recoveryGeneration) return;
          this.publish({
            phase: 'blocked',
            token: null,
            context: null,
            code: recoveryError instanceof GatewayError ? recoveryError.code : 'ServiceUnavailable',
          });
        }
      }
    };
    const request: Promise<void> = Promise.resolve().then(check).finally(() => {
      if (this.request === request) {
        this.request = undefined;
        this.checkAbort = undefined;
      }
    });
    this.request = request;
    return request;
  }

  private accept(context: MobileBootstrapV1) {
    if (this.lastContext && scopeKey(this.lastContext) !== scopeKey(context)) this.generation++;
    this.everReady = true;
    this.lastContext = context;
    this.publish({ phase: 'ready', token: { accountId: context.UserId, generation: this.generation }, context });
  }
}
