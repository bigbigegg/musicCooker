import { store, useStore } from '../state/store';
import { Alert, Check, Music, X } from './Icons';

export default function Toasts() {
  const { ui } = useStore();
  return (
    <div className="toasts" role="status" aria-live="polite">
      {ui.toasts.map((toast) => (
        <div key={toast.id} className={`toast ${toast.tone}`}>
          <span className="toast-icon">
            {toast.tone === 'success' ? <Check size={14} /> : toast.tone === 'error' ? <Alert size={14} /> : <Music size={14} />}
          </span>
          <span className="toast-text">{toast.text}</span>
          <button className="toast-close" onClick={() => store.dismissToast(toast.id)} aria-label="关闭提示">
            <X size={12} />
          </button>
        </div>
      ))}
    </div>
  );
}
