import { IonButton } from '@ionic/react';
import { useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { GatewayError } from '../../shared/api/gateway';
import type { SessionOwner } from './session-coordinator';

export type Reauthenticate = (
  accountId: string,
  credentials: { Username: string; Password: string },
  signal?: AbortSignal,
) => Promise<void>;

type Props = { owner: SessionOwner; recheck: () => Promise<void>; reauthenticate: Reauthenticate };

const errors: Record<string, string> = {
  LoginRejected: 'Thông tin đăng nhập không hợp lệ.',
  AccountInactive: 'Tài khoản đã ngừng hoạt động.',
  AccountChanged: 'Tài khoản đăng nhập đã thay đổi. Hãy kiểm tra lại phiên.',
  AntiforgeryRejected: 'Không xác minh được yêu cầu bảo mật. Hãy thử lại.',
  UnsupportedContract: 'Phiên bản MyWHMS hiện tại chưa tương thích.',
  RateLimited: 'Có quá nhiều yêu cầu. Vui lòng thử lại sau.',
};

export function ReauthenticationForm({ owner, recheck, reauthenticate }: Props) {
  const nameId = useId();
  const passwordId = useId();
  const password = useRef<HTMLInputElement>(null);
  const inFlight = useRef<AbortController | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');

  useLayoutEffect(() => {
    const field = password.current;
    const clear = () => {
      if (field) field.value = '';
      inFlight.current?.abort();
      inFlight.current = undefined;
    };
    const pause = () => {
      clear();
      setBusy(false);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') pause();
    };
    window.addEventListener('pagehide', pause);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clear();
      window.removeEventListener('pagehide', pause);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const field = password.current;
    if (inFlight.current || !field?.value) return;

    const controller = new AbortController();
    inFlight.current = controller;
    const credentials = { Username: owner.username, Password: field.value };
    const clearCredentials = () => { credentials.Password = ''; };
    controller.signal.addEventListener('abort', clearCredentials, { once: true });
    field.value = '';
    setFailure('');
    setBusy(true);
    try {
      try {
        await reauthenticate(owner.accountId, credentials, controller.signal);
      } finally {
        clearCredentials();
      }
      if (inFlight.current === controller) await recheck();
    } catch (error) {
      if (inFlight.current !== controller) return;
      const code = error instanceof GatewayError ? error.code : 'ServiceUnavailable';
      setFailure(errors[code] ?? 'Không thể xác thực lại phiên. Hãy kiểm tra kết nối và thử lại.');
      if (code === 'AccountChanged') await recheck();
      requestAnimationFrame(() => {
        if (field.isConnected && !field.disabled && document.visibilityState !== 'hidden') field.focus();
      });
    } finally {
      controller.signal.removeEventListener('abort', clearCredentials);
      if (inFlight.current === controller) {
        inFlight.current = undefined;
        setBusy(false);
      }
    }
  }

  return (
    <form className="imw-reauth-form" onSubmit={event => void submit(event)}>
      <p>Đăng nhập lại vào cùng tài khoản để tiếp tục bản nhập trong tab.</p>
      <label htmlFor={nameId}>Tên đăng nhập</label>
      <input id={nameId} type="text" value={owner.username} readOnly autoComplete="username" />
      <label htmlFor={passwordId}>Mật khẩu</label>
      <input
        id={passwordId}
        autoComplete="current-password"
        disabled={busy}
        ref={password}
        required
        type="password"
      />
      {failure && <p className="imw-field-error" role="alert">{failure}</p>}
      <div className="imw-session-actions">
        <IonButton type="submit" disabled={busy}>
          {busy ? 'Đang xác thực…' : 'Đăng nhập lại trong tab'}
        </IonButton>
        <IonButton fill="outline" disabled={busy} onClick={() => void recheck()}>Kiểm tra lại phiên</IonButton>
      </div>
    </form>
  );
}
