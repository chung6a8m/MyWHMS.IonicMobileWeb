const maskAttribute = 'data-imw-masked';

export function setAccountMask(document: Document, masked: boolean) {
  document.documentElement.toggleAttribute(maskAttribute, masked);
}

export function observeVisibility(
  document: Document,
  window: Window,
  suspend: (reason: 'hidden' | 'pagehide') => void,
  resume: () => void,
) {
  const hide = (reason: 'hidden' | 'pagehide') => {
    setAccountMask(document, true);
    suspend(reason);
  };
  const visibility = () => {
    if (document.visibilityState === 'hidden') hide('hidden');
    else resume();
  };
  const pagehide = () => hide('pagehide');
  const pageshow = () => {
    if (document.visibilityState !== 'hidden') resume();
  };
  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('pagehide', pagehide);
  window.addEventListener('pageshow', pageshow);
  return () => {
    document.removeEventListener('visibilitychange', visibility);
    window.removeEventListener('pagehide', pagehide);
    window.removeEventListener('pageshow', pageshow);
  };
}
