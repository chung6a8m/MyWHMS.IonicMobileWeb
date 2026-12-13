import { IonButton, IonButtons, IonContent, IonFooter, IonHeader, IonInput, IonModal, IonSpinner, IonTitle, IonToolbar } from '@ionic/react';
import { useQuery } from '@tanstack/react-query';
import { useRef, useState, type RefObject } from 'react';
import { readErrorMessage, salesKey, useRouteServices } from '../../app/route-services';
import type { CustomerOption, Page, ProductOption } from '../../shared/api/gateway';

type LookupProps = {
  modalRef: RefObject<HTMLIonModalElement | null>;
  onDismiss: () => void;
} & (
  | { kind: 'customer'; onPick?: (option: CustomerOption) => void }
  | { kind: 'product'; onPick?: (option: ProductOption) => void }
);

type Choice = CustomerOption | ProductOption;
const pageSize = 20;

export function LookupModal(props: LookupProps) {
  const { messages, context, generation, gateway } = useRouteServices();
  const title = props.kind === 'customer'
    ? props.onPick ? messages.chooseCustomer : messages.customerCatalog
    : props.onPick ? messages.chooseProduct : messages.productCatalog;
  const search = useRef<HTMLIonInputElement>(null);
  const [text, setText] = useState('');
  const [page, setPage] = useState(0);
  const options = useQuery<Page<Choice>>({
    queryKey: [...salesKey(context, generation), 'lookup', props.kind, text, page],
    queryFn: ({ signal }) => props.kind === 'customer'
      ? gateway.listCustomers(text, page * pageSize, pageSize, signal)
      : gateway.listProducts(text, page * pageSize, pageSize, signal),
    retry: false,
  });
  const close = () => void props.modalRef.current?.dismiss();
  const pick = (option: Choice) => {
    if (props.kind === 'customer') {
      props.onPick?.(option);
    } else if ('physical' in option && option.physical) {
      props.onPick?.(option);
    }
    close();
  };
  return (
    <IonModal
      aria-label={title}
      isOpen
      ref={props.modalRef}
      onDidDismiss={props.onDismiss}
      onDidPresent={() => {
        if (!document.documentElement.hasAttribute('data-imw-masked')) void search.current?.setFocus();
      }}
    >
      <IonHeader>
        <IonToolbar>
          <IonTitle>{title}</IonTitle>
          <IonButtons slot="end">
            <IonButton onClick={close}>{messages.x}</IonButton>
          </IonButtons>
        </IonToolbar>
        <IonToolbar>
          <IonInput
            aria-label={messages.search}
            className="imw-lookup-search"
            fill="outline"
            placeholder={messages.search}
            ref={search}
            type="search"
            value={text}
            onIonInput={event => {
              setText(event.detail.value ?? '');
              setPage(0);
            }}
          />
        </IonToolbar>
      </IonHeader>
      <IonContent>
        <div className="imw-content">
          {options.isPending && <p className="imw-status" role="status"><IonSpinner aria-hidden="true" /> {messages.loading}</p>}
          {options.isError && (
            <div role="alert">
              <p>{readErrorMessage(options.error, messages)}</p>
              <IonButton fill="outline" onClick={() => void options.refetch()}>{messages.retryRead}</IonButton>
            </div>
          )}
          {options.isSuccess && !options.data.items.length && <p role="status">{messages.noResults}</p>}
          {options.isSuccess && (
            <ul className="imw-lookup-list">
              {options.data.items.map(option => {
                const disabled = Boolean(props.onPick) && 'physical' in option && !option.physical;
                const info = (
                  <>
                    <strong>{option.name}</strong>
                    {option.number && <span>{option.number}</span>}
                    {'physical' in option && (
                      <span>{disabled ? messages.unavailableProduct : option.unitName}</span>
                    )}
                  </>
                );
                return (
                  <li key={option.id}>
                    {props.onPick ? (
                      <button type="button" disabled={disabled} onClick={() => pick(option)}>{info}</button>
                    ) : (
                      <div className="imw-lookup-readonly">{info}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </IonContent>
      {options.isSuccess && (page > 0 || (page + 1) * pageSize < options.data.total) && (
        <IonFooter className="imw-footer">
          <IonToolbar>
            <div className="imw-pagination">
              <IonButton fill="outline" disabled={!page} onClick={() => setPage(page - 1)}>{messages.previous}</IonButton>
              <IonButton fill="outline" disabled={(page + 1) * pageSize >= options.data.total} onClick={() => setPage(page + 1)}>{messages.next}</IonButton>
            </div>
          </IonToolbar>
        </IonFooter>
      )}
    </IonModal>
  );
}
