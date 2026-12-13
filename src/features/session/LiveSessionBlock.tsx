import { IonButton } from '@ionic/react';
import { useEffect, useRef } from 'react';
import { loginLocation } from './login-location';
import { ReauthenticationForm, type Reauthenticate } from './ReauthenticationForm';
import type { SessionOwner } from './session-coordinator';

type Props = {
  code?: string;
  initialSession: boolean;
  owner?: SessionOwner;
  recheck: () => Promise<void>;
  reauthenticate: Reauthenticate;
};

const messages: Record<string, string> = {
  NotLoggedIn: 'Phiên đăng nhập đã hết hoặc bạn chưa đăng nhập.',
  AccountChanged: 'Tài khoản đăng nhập đã thay đổi. Hãy xác minh lại phiên.',
  AccountInactive: 'Tài khoản đã ngừng hoạt động.',
  InactivatedAccount: 'Tài khoản đã ngừng hoạt động.',
  AntiforgeryRejected: 'Không xác minh được yêu cầu bảo mật. Hãy kiểm tra lại phiên.',
  UnsupportedContract: 'Phiên bản MyWHMS hiện tại chưa tương thích.',
  RateLimited: 'Có quá nhiều yêu cầu. Vui lòng thử lại sau.',
};

function returnedFromLogin() {
  if (!document.referrer) return false;
  const previous = new URL(document.referrer);
  return previous.origin === window.location.origin && previous.pathname.toLowerCase() === '/account/login';
}

export function LiveSessionBlock({ code, initialSession, owner, recheck, reauthenticate }: Props) {
  const redirectStarted = useRef(false);
  const anonymous = code === 'NotLoggedIn';
  const loginHref = loginLocation(window.location);
  const redirect = anonymous && initialSession && !returnedFromLogin();
  useEffect(() => {
    if (!redirect || redirectStarted.current) return;
    redirectStarted.current = true;
    window.location.replace(loginHref);
  }, [loginHref, redirect]);

  const sameOwner = anonymous && owner?.username ? owner : undefined;

  return (
    <section className="imw-session-status" aria-label="Phiên MyWHMS">
      <h1>MyWHMS</h1>
      <p role="status">
        {redirect ? 'Đang chuyển tới trang đăng nhập…' : (code && messages[code]) || 'Không thể xác minh phiên.'}
      </p>
      {sameOwner ? (
        <ReauthenticationForm
          key={sameOwner.accountId}
          owner={sameOwner}
          reauthenticate={reauthenticate}
          recheck={recheck}
        />
      ) : (
        <div className="imw-session-actions">
          {anonymous && <IonButton href={loginHref}>{initialSession ? 'Đăng nhập' : 'Đăng nhập lại'}</IonButton>}
          <IonButton fill="outline" onClick={() => void recheck()}>Kiểm tra lại phiên</IonButton>
        </div>
      )}
      {anonymous && !initialSession && !sameOwner && <p>Rời trang có thể làm mất bản nhập trong tab này.</p>}
    </section>
  );
}
