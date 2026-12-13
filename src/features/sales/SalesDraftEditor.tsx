import {
  IonButton, IonContent, IonFooter, IonInput, IonPage, IonSelect, IonSelectOption, IonToolbar,
} from '@ionic/react';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useRef, useState, useSyncExternalStore, type MouseEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { finishNewDraft, salesOrderPath, salesOrdersPath } from '../../app/navigation';
import { canUseSalesDraft, salesKey, useRouteServices } from '../../app/route-services';
import type { DraftInput, OrderView } from '../../shared/api/contracts';
import type { CustomerOption, ProductOption } from '../../shared/api/gateway';
import { validationMessage } from '../../shared/i18n/messages';
import { DecimalInput } from '../../shared/ui/DecimalInput';
import { OrderState } from '../../shared/ui/OrderState';
import { PageHeader } from '../../shared/ui/PageHeader';
import { LookupModal } from '../lookups/LookupModal';
import type { DraftRecord } from './draft-store';
import { EditorDecisionModal } from './EditorDecisionModal';
import { OrderLifecycleControls, useLifecycleWriteLock } from './OrderLifecycleControls';
import { useAccountDialog } from '../../shared/ui/use-account-dialog';
import { RecoveryPanel } from '../recovery/RecoveryPanel';
import { useRouteDraftRecovery } from '../recovery/use-route-draft-recovery';

type Props = { draftKey: string; order?: OrderView; initiallySaved?: boolean };
const maxLineId = 9223372036854775807n;

function deepestFocus(): HTMLElement | null {
  let focused = document.activeElement;
  while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
  return focused instanceof HTMLElement ? focused : null;
}

function localDate() {
  const date = new Date();
  const part = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${part(date.getMonth() + 1)}-${part(date.getDate())}`;
}

function availableLineId(start: bigint, known: Set<string>, direction: bigint) {
  let next = start;
  while (next > 0n && next <= maxLineId && known.has(next.toString())) next += direction;
  return next;
}

function emptyDraft(ownerId: string, key: string, warehouseId: number | null): DraftRecord {
  return {
    ownerId,
    key,
    input: { WarehouseId: warehouseId, CustomerId: null, OrderDate: localDate(), TaxId: null, Lines: [] },
    dirty: false,
    nextLineId: '1',
  };
}

function fromOrder(ownerId: string, key: string, order: OrderView): DraftRecord {
  const { Id, Revision, WarehouseId, CustomerId, OrderDate, TaxId, Lines } = order.document;
  const max = Lines.reduce((latest, line) => {
    const current = BigInt(line.LineId);
    return current > latest ? current : latest;
  }, 0n);
  return {
    ownerId,
    key,
    id: Id,
    revision: Revision,
    originalWarehouseId: WarehouseId,
    input: { WarehouseId, CustomerId, OrderDate, TaxId, Lines: Lines.map(line => ({ ...line })) },
    dirty: false,
    nextLineId: (max === maxLineId ? max - 1n : max + 1n).toString(),
    lineLabels: order.lineLabels,
    customerName: order.customerName,
  };
}

export function SalesDraftEditor({ draftKey, order, initiallySaved }: Props) {
  const { context, generation, messages, drafts, operations, save, lifecycle, releaseWritesBlocked } = useRouteServices();
  const ownerId = context.UserId;
  const navigate = useNavigate();
  const client = useQueryClient();
  const pageContent = useRef<HTMLElement>(null);
  const productsHeading = useId();
  const customerError = useId();
  const overlays = useAccountDialog<'customer' | 'product' | 'leave' | 'discard' | 'adopt'>();
  const recoveryRoute = useRouteDraftRecovery(draftKey);
  const [initialDate] = useState(localDate);
  const [feedback, setFeedback] = useState(initiallySaved ? messages.saved : '');
  const [formErrors, setFormErrors] = useState<Record<string, string>>();
  const [serverCopy, setServerCopy] = useState<OrderView>();
  const [reading, setReading] = useState(false);
  const stored = useSyncExternalStore(drafts.subscribe, () => drafts.get(ownerId, draftKey));
  const operation = useSyncExternalStore(operations.subscribe, () => operations.get(ownerId, draftKey));
  const shellDraft = emptyDraft(ownerId, draftKey, context.Warehouses[0]?.Id ?? null);
  shellDraft.input.OrderDate = initialDate;
  const current = stored ?? (order ? fromOrder(ownerId, draftKey, order) : shellDraft);
  const input = current.input;
  const canEdit = canUseSalesDraft(context) && [input.WarehouseId, current.originalWarehouseId ?? input.WarehouseId]
    .every(id => context.Warehouses.some(item => item.Id === id))
    && (order ? context.Capabilities.CanUpdateSalesDraft : context.Capabilities.CanCreateSalesDraft);
  const hasPending = operation?.state === 'pending';
  const lifecycleLocked = useLifecycleWriteLock(order?.document.Id);
  const unknown = canEdit && operation?.state === 'unknown';
  const unhydrated = canEdit && operation?.state === 'acknowledged' && !operation.hydrated;
  const conflict = canEdit && operation?.state === 'rejected' && operation.request.Id !== undefined
    && operation.code === 'SalesOrderRevisionConflict';
  const locked = !canEdit || hasPending || unknown || unhydrated || conflict || lifecycleLocked || recoveryRoute.blocked;
  const marker = recoveryRoute.snapshot?.marker;
  const handledRecovery = Boolean(marker && (marker.kind === 'draft'
    ? operation?.operationId === marker.operationId
    : lifecycleLocked && lifecycle?.get(ownerId, order?.document.Id ?? '')?.operationId === marker.operationId));
  const title = order ? messages.detail : messages.newDraft;
  const pendingRevision = operation?.request.Revision;
  const serverAdvanced = serverCopy && pendingRevision
    ? BigInt(serverCopy.document.Revision) > BigInt(pendingRevision)
    : false;
  const canAdopt = Boolean(current.id && (unknown || conflict) && canEdit && serverAdvanced && serverCopy?.supported);

  function update(setter: (record: DraftRecord) => DraftRecord) {
    if (locked || document.documentElement.hasAttribute('data-imw-masked')) return;
    const latest = drafts.get(ownerId, draftKey) ?? current;
    drafts.upsert({ ...setter(latest), dirty: true });
    setFormErrors(undefined);
    setFeedback('');
    setServerCopy(undefined);
  }

  function changeInput(changes: Partial<DraftInput>) {
    update(record => ({ ...record, input: { ...record.input, ...changes } }));
  }

  function pickCustomer(option: CustomerOption) {
    update(record => ({
      ...record,
      customerName: option.name,
      input: { ...record.input, CustomerId: option.id },
    }));
  }

  function pickProduct(option: ProductOption) {
    update(record => {
      const known = new Set([
        ...(order?.document.Lines ?? []),
        ...record.input.Lines,
      ].map(line => BigInt(line.LineId).toString()));
      const direction = known.has(maxLineId.toString()) ? -1n : 1n;
      const next = availableLineId(BigInt(record.nextLineId), known, direction);
      if (next <= 0n || next > maxLineId) return record;
      const id = next.toString();
      const line = {
        LineId: id,
        ProductId: option.id,
        UnitMeasureId: option.baseUnitMeasureId,
        Quantity: '1',
        UnitPrice: option.unitPriceText,
      };
      return {
        ...record,
        nextLineId: (next + direction).toString(),
        lineLabels: { ...record.lineLabels, [id]: { productName: option.name, unitName: option.unitName } },
        input: { ...record.input, Lines: [...record.input.Lines, line] },
      };
    });
  }

  function changeLine(id: string, field: 'Quantity' | 'UnitPrice', raw: string) {
    update(record => ({
      ...record,
      input: {
        ...record.input,
        Lines: record.input.Lines.map(line => line.LineId === id ? { ...line, [field]: raw } : line),
      },
    }));
  }

  function removeLine(id: string) {
    update(record => ({
      ...record,
      input: { ...record.input, Lines: record.input.Lines.filter(line => line.LineId !== id) },
    }));
  }

  function leave() {
    navigate(salesOrdersPath);
  }

  function requestExit() {
    if (canEdit && current.dirty && !hasPending) overlays.open('leave', deepestFocus());
    else leave();
  }

  async function discard(shouldLeave: boolean) {
    if (recoveryRoute.recovery) {
      if (!await recoveryRoute.recovery.discard(ownerId, draftKey)) return;
    } else {
      drafts.discardInput(ownerId, draftKey);
    }
    setFormErrors(undefined);
    setFeedback('');
    if (shouldLeave) leave();
  }

  function showSavedOrder(actionPath: string) {
    const id = operations.get(ownerId, draftKey)?.ack?.Id;
    if (!id) return;
    void client.invalidateQueries({ queryKey: salesKey(context, generation) });
    if (!order) {
      if (recoveryRoute.recovery) recoveryRoute.recovery.retireHydratedCreate(ownerId, draftKey);
      else finishNewDraft(drafts, ownerId, draftKey);
    }
    if (window.location.pathname !== actionPath) return;
    if (order) setFeedback(messages.saved);
    else navigate(salesOrderPath(id), { replace: true, state: { saved: true } });
  }

  async function submit() {
    if (locked || releaseWritesBlocked || document.documentElement.hasAttribute('data-imw-masked')) return;
    const actionPath = window.location.pathname;
    if (!drafts.get(ownerId, draftKey)) drafts.upsert(current);
    setFeedback('');
    setFormErrors(undefined);
    const result = await save.save(ownerId, draftKey);
    if (result === 'stale' || document.documentElement.hasAttribute('data-imw-masked')) return;
    const latest = operations.get(ownerId, draftKey);
    if (result === 'saved') {
      showSavedOrder(actionPath);
    } else if (window.location.pathname !== actionPath) {
      return;
    } else if (result === 'rejected') {
      const errors = save.getErrors(ownerId, draftKey);
      if (errors && Object.keys(errors).length) {
        setFormErrors(errors);
        setFeedback(messages.validation);
        requestAnimationFrame(() => {
          if (document.documentElement.hasAttribute('data-imw-masked')) return;
          const element = [...(pageContent.current?.querySelectorAll<HTMLElement>('[data-imw-field]') ?? [])]
            .find(field => errors[field.dataset.imwField ?? '']);
          element?.scrollIntoView({ block: 'nearest' });
          if (element && 'setFocus' in element) void (element as HTMLIonInputElement).setFocus();
          else (element?.shadowRoot?.querySelector<HTMLElement>('button') ?? element)?.focus();
        });
      } else {
        if (!latest?.request.Id || latest.code !== 'SalesOrderRevisionConflict') setFeedback(messages.saveRejected);
      }
    } else if (result === 'blocked' && (latest?.state !== 'acknowledged' || latest.hydrated)) {
      setFeedback(messages.saveBlocked);
    }
  }

  async function retrieveAcknowledged() {
    if (reading) return;
    const actionPath = window.location.pathname;
    setReading(true);
    try {
      const result = await save.hydrateAcknowledged(ownerId, draftKey);
      if (result === 'saved' && !document.documentElement.hasAttribute('data-imw-masked')) {
        showSavedOrder(actionPath);
      } else if (result === 'blocked' && !document.documentElement.hasAttribute('data-imw-masked')) {
        setFeedback(messages.readFailed);
      }
    } catch {
      if (!document.documentElement.hasAttribute('data-imw-masked')) setFeedback(messages.readFailed);
    } finally {
      setReading(false);
    }
  }

  async function compareServerCopy() {
    if (!current.id || reading) return;
    setReading(true);
    setFeedback('');
    try {
      const copy = await save.reconcileExisting(ownerId, draftKey);
      if (!document.documentElement.hasAttribute('data-imw-masked')) setServerCopy(copy);
    } catch {
      if (!document.documentElement.hasAttribute('data-imw-masked')) setFeedback(messages.readFailed);
    } finally {
      setReading(false);
    }
  }

  async function adoptServerCopy(revision: string) {
    if (reading || !canAdopt || document.documentElement.hasAttribute('data-imw-masked')) return;
    setReading(true);
    setFeedback('');
    try {
      const result = await save.adoptServerVersion(ownerId, draftKey, revision);
      if (result === 'stale' || document.documentElement.hasAttribute('data-imw-masked')) return;
      if (result === 'adopted') {
        setServerCopy(undefined);
        setFormErrors(undefined);
        setFeedback(messages.adopted);
        void client.invalidateQueries({ queryKey: salesKey(context, generation) });
      } else if (result === 'changed') {
        setServerCopy(undefined);
        setFeedback(messages.differentRevision);
      } else {
        setFeedback(result === 'not-advanced' ? messages.noNewRevision : messages.adoptBlocked);
      }
    } catch {
      if (!document.documentElement.hasAttribute('data-imw-masked')) setFeedback(messages.adoptBlocked);
    } finally {
      setReading(false);
    }
  }

  const lineIdExhausted = BigInt(current.nextLineId) <= 0n || BigInt(current.nextLineId) > maxLineId;
  const openLookup = (kind: 'customer' | 'product', event: MouseEvent<HTMLIonButtonElement>) =>
    overlays.open(kind, event.currentTarget.shadowRoot?.querySelector('button') ?? event.currentTarget);
  const error = (key: string) => validationMessage(messages, formErrors?.[key]);

  return (
    <IonPage>
      <PageHeader title={title} onBack={requestExit} />
      <IonContent>
        <main className="imw-content" ref={pageContent}>
          <div className="imw-heading">
            <h1>{title}</h1>
            {order && <p className="imw-order-number">{order.orderNumber || order.document.Id}</p>}
          </div>
          {!canEdit && <p role="status">{messages.forbidden}</p>}
          {feedback && <p className="imw-notice" role={feedback === messages.saved || feedback === messages.adopted ? 'status' : 'alert'}>{feedback}</p>}
          {unknown && (
            <section className="imw-notice" role="alert">
              <h2>{messages.unknown}</h2>
              <p>{current.id ? messages.unknownUpdate : messages.unknownCreate}</p>
              {current.id && <IonButton fill="outline" disabled={reading} onClick={() => void compareServerCopy()}>{messages.compare}</IonButton>}
            </section>
          )}
          {conflict && (
            <div className="imw-notice" role="alert">
              <p>{messages.conflict}</p>
              <IonButton fill="outline" disabled={reading} onClick={() => void compareServerCopy()}>{messages.compare}</IonButton>
            </div>
          )}
          {unhydrated && (
            <div className="imw-notice" role="status">
              <p>{messages.acknowledged}</p>
              {operation.ack && (
                <IonButton fill="outline" disabled={reading} onClick={() => void retrieveAcknowledged()}>
                  {messages.retryRead}
                </IonButton>
              )}
            </div>
          )}
          {canEdit && serverCopy && (
            <section className="imw-card imw-panel" aria-label={messages.compare}>
              <h2>{messages.compare}</h2>
              <dl className="imw-order-detail">
                <div><dt>{messages.revision}</dt><dd>{serverCopy.document.Revision}</dd></div>
                <div><dt>{messages.warehouse}</dt><dd>{serverCopy.warehouseName}</dd></div>
                <div><dt>{messages.customer}</dt><dd>{serverCopy.customerName}</dd></div>
                <div><dt>{messages.date}</dt><dd>{serverCopy.document.OrderDate}</dd></div>
              </dl>
              <p><OrderState state={serverCopy.document.State} /></p>
              <ul className="imw-summary-lines">
                {serverCopy.document.Lines.map(line => (
                  <li key={line.LineId}>
                    <strong>{serverCopy.lineLabels[line.LineId]?.productName}</strong>
                    <span>{line.Quantity} × {line.UnitPrice}</span>
                  </li>
                ))}
              </ul>
              {!serverAdvanced && <p role="status">{messages.noNewRevision}</p>}
              {serverAdvanced && !serverCopy.supported && <p role="status">{messages.unsupported}</p>}
              {canAdopt && (
                <IonButton
                  disabled={reading}
                  fill="outline"
                  onClick={event => overlays.open('adopt', event.currentTarget.shadowRoot?.querySelector('button') ?? event.currentTarget)}
                >
                  {messages.adopt}
                </IonButton>
              )}
            </section>
          )}
          <RecoveryPanel route={recoveryRoute} handledOperation={handledRecovery} />
          {order && <OrderLifecycleControls order={order} recoveryBlocked={recoveryRoute.blocked} />}
          {canEdit && (
            <>
              {serverCopy && <h2 className="imw-section-heading">{messages.localInput}</h2>}
              <section className="imw-card imw-panel">
                <div className="imw-fields">
                  <IonSelect
                    data-imw-field="WarehouseId"
                    disabled={locked}
                    interface="popover"
                    label={messages.warehouse}
                    labelPlacement="stacked"
                    fill="outline"
                    value={input.WarehouseId}
                    onIonChange={event => changeInput({ WarehouseId: event.detail.value })}
                  >
                    {context.Warehouses.map(item => <IonSelectOption key={item.Id} value={item.Id}>{item.Name}</IonSelectOption>)}
                  </IonSelect>
                  {error('WarehouseId') && <p className="imw-field-error">{error('WarehouseId')}</p>}
                  <IonInput
                    aria-invalid={error('OrderDate') ? 'true' : undefined}
                    className={error('OrderDate') ? 'ion-invalid ion-touched' : undefined}
                    data-imw-field="OrderDate"
                    disabled={locked}
                    errorText={error('OrderDate')}
                    fill="outline"
                    label={messages.date}
                    labelPlacement="stacked"
                    type="date"
                    value={input.OrderDate}
                    onIonInput={event => changeInput({ OrderDate: event.detail.value ?? '' })}
                  />
                </div>
                <div className="imw-lookup-field">
                  <div>
                    <p className="imw-field-caption">{messages.customer}</p>
                    {current.customerName && <p className="imw-field-value">{current.customerName}</p>}
                  </div>
                  <IonButton
                    aria-describedby={error('CustomerId') ? customerError : undefined}
                    aria-invalid={error('CustomerId') ? 'true' : undefined}
                    data-imw-field="CustomerId"
                    disabled={locked}
                    fill="outline"
                    onClick={event => openLookup('customer', event)}
                  >
                    {messages.chooseCustomer}
                  </IonButton>
                  {error('CustomerId') && <p className="imw-field-error" id={customerError}>{error('CustomerId')}</p>}
                </div>
              </section>
              <section aria-labelledby={productsHeading}>
                <div className="imw-heading imw-section-heading">
                  <h2 id={productsHeading}>{messages.products}</h2>
                  <IonButton
                    data-imw-field="Lines"
                    disabled={locked || lineIdExhausted}
                    fill="outline"
                    onClick={event => openLookup('product', event)}
                  >
                    {messages.addProduct}
                  </IonButton>
                </div>
                {lineIdExhausted && <p role="status">{messages.unavailableLineId}</p>}
                {!input.Lines.length && <p>{messages.emptyLines}</p>}
                {error('Lines') && <p className="imw-field-error">{error('Lines')}</p>}
                <ul className="imw-lines">
                  {input.Lines.map((line, index) => {
                    const label = current.lineLabels?.[line.LineId];
                    const quantityName = `${messages.quantity} ${line.LineId}`;
                    const priceName = `${messages.price} ${line.LineId}`;
                    const removeName = `${messages.remove} ${line.LineId}`;
                    const quantityField = `Lines.${index}.Quantity`;
                    const priceField = `Lines.${index}.UnitPrice`;
                    return (
                      <li className="imw-card imw-panel" key={line.LineId}>
                        <div className="imw-line-heading">
                          <div>
                            <h3>{label?.productName || `${messages.line} ${line.LineId}`}</h3>
                            {label?.unitName && <p>{label.unitName}</p>}
                          </div>
                          <IonButton aria-label={removeName} color="danger" disabled={locked} fill="clear" onClick={() => removeLine(line.LineId)}>
                            {messages.remove}
                          </IonButton>
                        </div>
                        <div className="imw-fields">
                          <DecimalInput field={quantityField} label={quantityName} value={line.Quantity} disabled={locked} error={error(quantityField)} onChange={raw => changeLine(line.LineId, 'Quantity', raw)} />
                          <DecimalInput field={priceField} label={priceName} value={line.UnitPrice} disabled={locked} error={error(priceField)} onChange={raw => changeLine(line.LineId, 'UnitPrice', raw)} />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
              {order && <p><strong>{messages.total}</strong> <span>{order.total ?? messages.totalPending}</span></p>}
              <p className="imw-limits">{messages.limits}</p>
            </>
          )}
        </main>
      </IonContent>
      {canEdit && (
        <IonFooter className="imw-footer">
          <IonToolbar>
            <div className="imw-footer-actions">
              {current.dirty && recoveryRoute.snapshot?.phase !== 'conflict' && (
                <IonButton
                  color="danger"
                  disabled={hasPending}
                  fill="clear"
                  onClick={event => overlays.open('discard', event.currentTarget.shadowRoot?.querySelector('button') ?? event.currentTarget)}
                >
                  {messages.discard}
                </IonButton>
              )}
              <IonButton disabled={locked || releaseWritesBlocked} onClick={() => void submit()}>{hasPending ? messages.saving : messages.save}</IonButton>
            </div>
          </IonToolbar>
        </IonFooter>
      )}
      {canEdit && overlays.dialog === 'customer' && (
        <LookupModal kind="customer" modalRef={overlays.modalRef} onDismiss={overlays.onDismiss} onPick={pickCustomer} />
      )}
      {canEdit && overlays.dialog === 'product' && (
        <LookupModal kind="product" modalRef={overlays.modalRef} onDismiss={overlays.onDismiss} onPick={pickProduct} />
      )}
      {(overlays.dialog === 'leave' || overlays.dialog === 'discard' || overlays.dialog === 'adopt') && (
        <EditorDecisionModal
          decision={overlays.dialog}
          modalRef={overlays.modalRef}
          onDismiss={overlays.onDismiss}
          onKeep={overlays.dialog === 'leave' ? () => overlays.confirm(leave) : undefined}
          onConfirm={() => {
            if (overlays.dialog === 'adopt') {
              const revision = serverCopy?.document.Revision;
              if (revision) overlays.confirm(() => { void adoptServerCopy(revision); });
              return;
            }
            const shouldLeave = overlays.dialog === 'leave';
            overlays.confirm(() => { void discard(shouldLeave); });
          }}
        />
      )}
    </IonPage>
  );
}
