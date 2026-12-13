import { IonButton } from '@ionic/react';
import { useSyncExternalStore } from 'react';
import type { DraftStore } from '../features/sales/draft-store';
import type { OperationRegistry } from '../features/sales/operation-registry';
import { hasAssetFailure, subscribeAssetFailure } from './asset-recovery';
import type { ClientReleaseMonitor } from './client-release';

type Props = { release: ClientReleaseMonitor; drafts: DraftStore; operations: OperationRegistry };

const dirtyWarning = 'Tải lại có thể làm mất bản nhập chưa lưu hoặc dấu đối chiếu trong tab này.';

export function ReleaseNotice({ release, drafts, operations }: Props) {
  const status = useSyncExternalStore(release.subscribe, release.getSnapshot);
  const assetFailed = useSyncExternalStore(subscribeAssetFailure, hasAssetFailure);
  const dirty = useSyncExternalStore(drafts.subscribe, drafts.hasUnsavedInput);
  const pending = useSyncExternalStore(operations.subscribe, operations.hasPendingOperation);
  const unresolved = useSyncExternalStore(operations.subscribe, operations.hasUnresolvedOperation);
  const visible = assetFailed || status === 'update' || status === 'incompatible' || status === 'unavailable';
  if (!visible) return null;

  const reload = () => {
    if (operations.hasPendingOperation()) return;
    if (operations.hasUnresolvedOperation() && !drafts.hasUnsavedInput() && !window.confirm(dirtyWarning)) return;
    window.location.reload();
  };

  return (
    <aside className="imw-release-notice" aria-label="Phiên bản ứng dụng">
      <div role="status">
        {status === 'update' && <p>Có phiên bản mới</p>}
        {status === 'incompatible' && <p>Phiên bản đang phục vụ chưa tương thích.</p>}
        {status === 'unavailable' && <p>Chưa xác minh được phiên bản đang phục vụ.</p>}
        {assetFailed && <p>Không tải được một phần ứng dụng.</p>}
        {(status === 'incompatible' || status === 'unavailable') && <p>Tạm khóa lưu đơn.</p>}
        {(dirty || unresolved) && <p>{dirtyWarning}</p>}
      </div>
      <div className="imw-release-actions">
        {status === 'unavailable' && (
          <IonButton fill="outline" onClick={() => void release.verify()}>Kiểm tra phiên bản</IonButton>
        )}
        <IonButton fill="outline" disabled={pending} onClick={reload}>Tải lại ứng dụng</IonButton>
      </div>
    </aside>
  );
}
