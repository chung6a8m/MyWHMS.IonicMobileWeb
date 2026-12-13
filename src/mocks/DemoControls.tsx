import { useId } from 'react';
import type { MockScenario } from './mock-gateway';
import './demo-controls.css';

type Props = {
  accountId: '101' | '202';
  scenario: MockScenario;
  onAccountChange: (accountId: '101' | '202') => void;
  onScenarioChange: (scenario: MockScenario) => void;
  onReset?: () => void;
};

const labels: Record<MockScenario, string> = {
  ready: 'Bình thường',
  validation: 'Lỗi kiểm tra dữ liệu',
  expired: 'Phiên hết hạn',
  'account-changed': 'Phiên đã đổi tài khoản',
  'scope-revoked': 'Kho bị thu hồi',
  offline: 'Mất kết nối trước khi gửi',
  'revision-conflict': 'Xung đột phiên bản',
  'commit-then-drop-ack': 'Lưu xong nhưng mất phản hồi',
  'delayed-ack': 'Phản hồi lưu chậm',
  'malformed-ack': 'Phản hồi lưu sai định dạng',
  empty: 'Danh sách trống',
  unavailable: 'Dữ liệu không sẵn sàng',
  slow: 'Đọc dữ liệu chậm',
};

export function DemoControls({ accountId, scenario, onAccountChange, onScenarioChange, onReset }: Props) {
  const accountControl = useId();
  const scenarioControl = useId();
  return (
    <aside className="imw-demo-chrome">
      <p className="imw-demo-banner">Dữ liệu mô phỏng — không lưu vào MyWHMS</p>
      <details className="imw-demo-controls">
        <summary>Điều khiển mô phỏng</summary>
        <div className="imw-demo-fields">
          <div className="imw-demo-field">
            <label htmlFor={accountControl}>Tài khoản mô phỏng</label>
            <select id={accountControl} value={accountId} onChange={event => onAccountChange(event.currentTarget.value === '202' ? '202' : '101')}>
              <option value="101">101 · Chỉnh sửa đơn</option>
              <option value="202">202 · Chỉ xem</option>
            </select>
          </div>
          <div className="imw-demo-field">
            <label htmlFor={scenarioControl}>Tình huống</label>
            <select id={scenarioControl} value={scenario} onChange={event => onScenarioChange(event.currentTarget.value as MockScenario)}>
              {Object.entries(labels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </div>
          {onReset && <button type="button" onClick={onReset}>Đặt lại mô phỏng</button>}
        </div>
      </details>
    </aside>
  );
}
