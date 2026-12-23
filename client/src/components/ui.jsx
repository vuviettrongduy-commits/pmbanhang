/* ==========================================================================
   ui.jsx — Các component dùng chung: Card, Badge, Modal, Toast, EmptyState
   Chuẩn thiết kế SaaS hiện đại, tương thích hoàn toàn Dark / Light mode
   ========================================================================== */
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { X, AlertCircle, CheckCircle2, Info, Inbox, Eye, EyeOff } from 'lucide-react';

export function PasswordField({ style, className = 'field', ...props }) {
  const [show, setShow] = useState(false);
  return (
    <div style={{ position: 'relative', display: 'flex', alignItems: 'center', width: '100%' }}>
      <input
        {...props}
        className={className}
        type={show ? 'text' : 'password'}
        style={{ paddingRight: 36, ...style }}
      />
      <button
        type="button"
        onClick={() => setShow(s => !s)}
        tabIndex={-1}
        title={show ? 'Ẩn mật khẩu' : 'Xem mật khẩu'}
        aria-label={show ? 'Ẩn mật khẩu' : 'Xem mật khẩu'}
        style={{
          position: 'absolute',
          right: 8,
          background: 'transparent',
          border: 'none',
          padding: 4,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'var(--muted)',
          cursor: 'pointer',
        }}
      >
        {show ? <EyeOff size={16} /> : <Eye size={16} />}
      </button>
    </div>
  );
}

export function Card({ title, sub, right, icon: Icon, children, className = '', bodyClass = '' }) {
  return (
    <section className={`card ${className}`}>
      {(title || right) && (
        <div className="card-head">
          <div>
            {title && (
              <h2>
                {Icon && <Icon size={17} style={{ color: 'var(--primary)', flexShrink: 0 }} />}
                {title}
              </h2>
            )}
            {sub && <div className="sub">{sub}</div>}
          </div>
          {right && <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>{right}</div>}
        </div>
      )}
      <div className={`card-body ${bodyClass}`}>{children}</div>
    </section>
  );
}

export function Badge({ tone = 'gray', dot = false, children }) {
  return (
    <span className={`badge ${tone}`}>
      {dot && (
        <span
          style={{
            width: 6,
            height: 6,
            borderRadius: '50%',
            backgroundColor: 'currentColor',
            display: 'inline-block',
          }}
        />
      )}
      {children}
    </span>
  );
}

export function EmptyState({ icon, title, desc, action }) {
  return (
    <div className="empty">
      <div className="ico">
        {icon || <Inbox size={26} strokeWidth={1.5} />}
      </div>
      <b>{title}</b>
      {desc && <span>{desc}</span>}
      {action && <div style={{ marginTop: 6 }}>{action}</div>}
    </div>
  );
}

export function Modal({ title, onClose, children, footer, width }) {
  // Đóng bằng phím Escape
  useEffect(() => {
    const onKey = e => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="modal-mask" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={width ? { maxWidth: width } : undefined}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Đóng" title="Đóng (Esc)">
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

/* ================= ẢNH MÃ VIETQR (có xử lý lỗi mạng) ================= */
export function QrImage({ src, size = 110, alt = 'VietQR' }) {
  const [failed, setFailed] = useState(false);
  if (!src) return null;
  if (failed) {
    return (
      <div
        style={{
          width: size,
          height: size,
          border: '1px dashed var(--line)',
          borderRadius: 8,
          display: 'grid',
          placeItems: 'center',
          fontSize: 10,
          color: 'var(--muted)',
          textAlign: 'center',
          padding: 8,
          lineHeight: 1.4,
          background: 'var(--bg-subtle)',
        }}
      >
        <AlertCircle size={18} style={{ margin: '0 auto 4px', color: 'var(--amber)' }} />
        Không tải được QR<br />(cần Internet)
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      width={size}
      height={size}
      style={{
        borderRadius: 8,
        border: '1px solid var(--line)',
        objectFit: 'contain',
        background: '#fff',
        padding: 4,
      }}
      onError={() => setFailed(true)}
    />
  );
}

/* ================= TOAST ================= */
const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }) {
  const [msg, setMsg] = useState('');
  const [show, setShow] = useState(false);

  const toast = useCallback(text => {
    setMsg(text);
    setShow(true);
    window.clearTimeout(toast._t);
    toast._t = window.setTimeout(() => setShow(false), 2400);
  }, []);

  return (
    <ToastCtx.Provider value={toast}>
      {children}
      <div className={`toast ${show ? 'show' : ''}`}>
        <CheckCircle2 size={16} style={{ color: 'var(--green)', flexShrink: 0 }} />
        <span>{msg}</span>
      </div>
    </ToastCtx.Provider>
  );
}
