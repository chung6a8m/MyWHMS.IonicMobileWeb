import { useIonViewWillLeave } from '@ionic/react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

type Dialog = 'customer' | 'product' | 'leave' | 'discard';

export function useEditorDialog() {
  const [dialog, setDialog] = useState<Dialog>();
  const navigate = useNavigate();
  const location = useLocation();
  const modalRef = useRef<HTMLIonModalElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const entry = useRef<{ token: string; pathname: string; search: string } | undefined>(undefined);
  const pending = useRef<(() => void) | undefined>(undefined);
  const afterPop = useRef<(() => void) | undefined>(undefined);
  const mounted = useRef(false);

  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const onDismiss = useCallback(() => {
    const active = entry.current;
    const action = pending.current;
    const target = opener.current;
    entry.current = undefined;
    pending.current = undefined;
    opener.current = null;
    setDialog(undefined);
    if (!mounted.current || !active || document.documentElement.hasAttribute('data-imw-masked')) return;
    const sameRoute = window.location.pathname === active.pathname && window.location.search === active.search;
    if (!sameRoute) return;

    const restore = () => {
      if (!mounted.current
        || document.documentElement.hasAttribute('data-imw-masked')
        || window.location.pathname !== active.pathname
        || window.location.search !== active.search) return;
      if (action) action();
      else if (target?.isConnected) target.focus();
    };
    // The extra entry owns only this overlay. Do not consume the editor entry after a browser pop.
    if (window.history.state?.usr?.imwDialog === active.token) {
      afterPop.current = restore;
      navigate(-1);
    } else {
      requestAnimationFrame(restore);
    }
  }, [navigate]);

  useEffect(() => {
    const onPop = () => {
      if (afterPop.current) {
        const restore = afterPop.current;
        afterPop.current = undefined;
        requestAnimationFrame(restore);
      }
      if (entry.current && window.history.state?.usr?.imwDialog !== entry.current.token) {
        const modal = modalRef.current;
        if (modal) void modal.dismiss(undefined, 'history').then(closed => { if (!closed) onDismiss(); });
        else onDismiss();
      }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [onDismiss]);

  useIonViewWillLeave(() => {
    if (entry.current) void modalRef.current?.dismiss(undefined, 'navigation');
  }, []);

  function open(next: Dialog, target: HTMLElement | null) {
    if (entry.current || afterPop.current) return;
    const token = crypto.randomUUID();
    opener.current = target;
    entry.current = { token, pathname: window.location.pathname, search: window.location.search };
    navigate({ pathname: location.pathname, search: location.search, hash: location.hash }, { state: { imwDialog: token } });
    setDialog(next);
  }

  function confirm(action: () => void) {
    pending.current = action;
    void modalRef.current?.dismiss(undefined, 'confirm');
  }

  return { dialog, modalRef, onDismiss, open, confirm };
}
