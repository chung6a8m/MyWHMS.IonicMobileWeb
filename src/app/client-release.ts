export type ClientRelease = { buildId: string; backendTarget: string; clientCommit: string; draftRecovery: boolean };
export type ReleaseStatus = 'untracked' | 'checking' | 'current' | 'update' | 'incompatible' | 'unavailable';

export function readClientRelease(document: Document): ClientRelease | 'untracked' | 'invalid' {
  const markers = document.querySelectorAll<HTMLMetaElement>('head meta[name="imw-release"]');
  const marker = markers[0];
  if (!marker) return 'untracked';
  const { mode, basePath, apiContract, clientCommit, backendTarget, draftRecovery = 'false' } = marker.dataset;
  if (markers.length !== 1 || !/^[a-f0-9]{64}$/.test(marker.content)
    || mode !== 'live' || basePath !== '/im/' || apiContract !== 'mobile-v1'
    || !clientCommit || !/^[a-f0-9]{40}$/.test(clientCommit)
    || !backendTarget || !/^[a-f0-9]{40}$/.test(backendTarget)
    || (draftRecovery !== 'true' && draftRecovery !== 'false')) return 'invalid';
  return { buildId: marker.content, backendTarget, clientCommit, draftRecovery: draftRecovery === 'true' };
}

export class ClientReleaseMonitor {
  private status: ReleaseStatus;
  private pending?: Promise<boolean>;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly running: ReturnType<typeof readClientRelease>) {
    this.status = running === 'untracked' ? 'untracked' : running === 'invalid' ? 'incompatible' : 'checking';
  }

  getSnapshot = () => this.status;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  canWrite = () => this.status === 'untracked' || this.status === 'current' || this.status === 'update';

  verify = (): Promise<boolean> => {
    const running = this.running;
    if (running === 'untracked' || running === 'invalid') return Promise.resolve(this.canWrite());
    if (this.pending) return this.pending;

    this.pending = this.fetchActive(running).finally(() => { this.pending = undefined; });
    return this.pending;
  };

  verifyBeforeWrite = async () => {
    if (this.pending) await this.pending;
    return this.verify();
  };

  private async fetchActive(running: ClientRelease) {
    try {
      const response = await fetch('/im/index.html', {
        cache: 'no-store',
        credentials: 'same-origin',
        redirect: 'error',
        headers: { Accept: 'text/html' },
        signal: AbortSignal.timeout(8_000),
      });
      if (!response.ok || !response.headers.get('Content-Type')?.toLowerCase().startsWith('text/html')) {
        this.publish('unavailable');
        return false;
      }
      const active = readClientRelease(new DOMParser().parseFromString(await response.text(), 'text/html'));
      if (typeof active === 'string' || active.backendTarget !== running.backendTarget || active.draftRecovery !== running.draftRecovery
        || (active.buildId === running.buildId && active.clientCommit !== running.clientCommit)) {
        this.publish('incompatible');
        return false;
      }
      this.publish(active.buildId === running.buildId ? 'current' : 'update');
      return true;
    } catch {
      this.publish('unavailable');
      return false;
    }
  }

  private publish(next: ReleaseStatus) {
    if (next === this.status) return;
    this.status = next;
    for (const listener of this.listeners) listener();
  }
}
