import { IonApp, IonButton } from '@ionic/react';
import { lazy, Suspense } from 'react';
import { AssetBoundary } from './AssetBoundary';

const RuntimeApp = import.meta.env.MODE === 'demo'
  ? lazy(() => import('./DemoApp'))
  : lazy(() => import('./LiveApp'));

export function App() {
  return (
    <IonApp>
      <AssetBoundary fallback={(
        <div className="imw-session-status">
          <p role="alert">Không tải được một phần ứng dụng.</p>
          <IonButton onClick={() => window.location.reload()}>Tải lại ứng dụng</IonButton>
        </div>
      )}>
        <Suspense fallback={<p role="status">Đang tải…</p>}><RuntimeApp /></Suspense>
      </AssetBoundary>
    </IonApp>
  );
}
