import { IonRouterOutlet } from '@ionic/react';
import { IonReactRouter } from '@ionic/react-router';
import { Navigate, Route } from 'react-router-dom';
import { NotFoundPage } from '../pages/NotFoundPage';
import { SalesOrderDetailPage } from '../pages/SalesOrderDetailPage';
import { SalesOrderListPage } from '../pages/SalesOrderListPage';
import { SalesOrderNewPage } from '../pages/SalesOrderNewPage';
import { dictionaries, type Language } from '../shared/i18n/messages';
import { newSalesOrderPath, salesOrdersPath } from './navigation';
import { RouteServicesContext, type RouteServices } from './route-services';
import './sales.css';

type AppRoutesProps = Omit<RouteServices, 'messages' | 'allowWrites' | 'releaseWritesBlocked' | 'showCatalog'> & {
  language?: Language;
  allowWrites?: boolean;
  releaseWritesBlocked?: boolean;
  showCatalog?: boolean;
};

export function AppRoutes({ language = 'vi', allowWrites = true, releaseWritesBlocked = false, showCatalog = false, ...services }: AppRoutesProps) {
  return (
    <RouteServicesContext.Provider value={{ ...services, allowWrites, releaseWritesBlocked, showCatalog, messages: dictionaries[language] }}>
      <IonReactRouter basename="/im">
        <IonRouterOutlet swipeGesture={false}>
          <Route path="/" element={<Navigate to={salesOrdersPath} replace />} />
          <Route path={salesOrdersPath} element={<SalesOrderListPage />} />
          <Route path={newSalesOrderPath} element={<SalesOrderNewPage />} />
          <Route path={`${salesOrdersPath}/:orderId`} element={<SalesOrderDetailPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </IonRouterOutlet>
      </IonReactRouter>
    </RouteServicesContext.Provider>
  );
}
