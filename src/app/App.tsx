import { IonApp, IonContent, IonPage } from '@ionic/react';
import { lazy, Suspense } from 'react';

const DemoApp = import.meta.env.MODE === 'demo'
  ? lazy(() => import('./DemoApp'))
  : undefined;

export function App() {
  return (
    <IonApp>
      {DemoApp ? (
        <Suspense fallback={<p role="status">Đang tải…</p>}><DemoApp /></Suspense>
      ) : (
        <IonPage>
          <IonContent className="ion-padding">
            <h1>MyWHMS</h1>
            <p role="status">Chưa kết nối backend</p>
          </IonContent>
        </IonPage>
      )}
    </IonApp>
  );
}
