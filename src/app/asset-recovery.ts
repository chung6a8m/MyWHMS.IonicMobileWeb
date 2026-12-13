const listeners = new Set<() => void>();
let failed = false;

export function reportAssetFailure() {
  if (failed) return;
  failed = true;
  for (const listener of listeners) listener();
}

export function hasAssetFailure() {
  return failed;
}

export function subscribeAssetFailure(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function observeAssetFailures() {
  window.addEventListener('vite:preloadError', reportAssetFailure);
  window.addEventListener('error', event => {
    const target = event.target;
    const source = target instanceof HTMLScriptElement ? target.src
      : target instanceof HTMLLinkElement && /^(modulepreload|stylesheet)$/.test(target.rel) ? target.href : '';
    if (source) {
      const url = new URL(source, window.location.origin);
      if (url.origin === window.location.origin && url.pathname.startsWith('/im/assets/')) reportAssetFailure();
    }
  }, true);
  window.addEventListener('unhandledrejection', event => {
    if (event.reason instanceof Error
      && /dynamically imported module|Loading chunk|Importing a module script failed/i.test(event.reason.message)) {
      reportAssetFailure();
    }
  });
}
