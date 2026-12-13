import { IonApp } from '@ionic/react';
import { lazy, Suspense } from 'react';

const RuntimeApp = import.meta.env.MODE === 'demo'
  ? lazy(() => import('./DemoApp'))
  : lazy(() => import('./LiveApp'));

export function App() {
  return (
    <IonApp>
      <Suspense fallback={<p role="status">Đang tải…</p>}><RuntimeApp /></Suspense>
    </IonApp>
  );
}
