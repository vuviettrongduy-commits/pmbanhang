/* ==========================================================================
   Login.jsx — Màn hình Đăng nhập Quản trị & Bán Hàng
   Thiết kế hiện đại, tinh tế với hiệu ứng ánh sáng nền và icon Lucide
   ========================================================================== */
import { useState } from 'react';
import { Store, User, Lock, ArrowRight, AlertCircle } from 'lucide-react';
import { api, setToken } from '../api';
import { PasswordField } from '../components/ui';

export default function Login({ onSuccess, notice = '' }) {
  const [form, setForm] = useState({ username: '', password: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const submit = async e => {
    e.preventDefault();
    setErr('');
    if (!form.username.trim() || !form.password) {
      setErr('Vui lòng nhập tên đăng nhập và mật khẩu');
      return;
    }
    setBusy(true);
    try {
      const res = await api.auth.login(form.username.trim(), form.password);
      setToken(res.token);
      onSuccess(res.user);
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'grid',
        placeItems: 'center',
        padding: 20,
        background: 'var(--bg)',
        position: 'relative',
        overflow: 'hidden',
      }}
    >
      {/* Ambient background glow */}
      <div
        style={{
          position: 'absolute',
          width: 500,
          height: 500,
          borderRadius: '50%',
          background: 'radial-gradient(circle, rgba(59, 130, 246, 0.12) 0%, transparent 70%)',
          top: '20%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
          pointerEvents: 'none',
        }}
      />

      <form
        className="card"
        onSubmit={submit}
        style={{
          width: '100%',
          maxWidth: 420,
          padding: '36px 32px',
          boxShadow: 'var(--shadow-lg)',
          position: 'relative',
          zIndex: 1,
        }}
      >
        {/* Brand header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 24 }}>
          <div
            className="mark"
            style={{
              width: 44,
              height: 44,
              borderRadius: 12,
              background: 'linear-gradient(135deg, #3b82f6 0%, #1d4ed8 100%)',
              color: '#fff',
              display: 'grid',
              placeItems: 'center',
              boxShadow: '0 4px 14px rgba(37, 99, 235, 0.35)',
            }}
          >
            <Store size={22} />
          </div>
          <div>
            <div style={{ fontSize: 17, fontWeight: 800, color: 'var(--text)', letterSpacing: '-0.02em' }}>
              Điện Gia Dụng
            </div>
            <div style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 500 }}>
              Hệ thống Kho &amp; Bán hàng
            </div>
          </div>
        </div>

        <h2 style={{ fontSize: 18, margin: '0 0 6px', fontWeight: 700, color: 'var(--text)' }}>
          Đăng nhập hệ thống
        </h2>
        <p style={{ fontSize: 13, color: 'var(--muted)', margin: '0 0 20px', lineHeight: 1.5 }}>
          Đăng nhập để quản lý kho, sản phẩm, khách hàng và lập hóa đơn bán hàng.
        </p>

        <div className="mb12">
          <label className="lbl">Tên đăng nhập</label>
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <User
              size={16}
              style={{ position: 'absolute', left: 12, color: 'var(--muted)', pointerEvents: 'none' }}
            />
            <input
              className="field"
              style={{ paddingLeft: 38 }}
              autoFocus
              autoComplete="off"
              value={form.username}
              onChange={e => set('username', e.target.value)}
              placeholder="Nhập tên đăng nhập"
            />
          </div>
        </div>

        <div className="mb12" style={{ marginBottom: 16 }}>
          <label className="lbl">Mật khẩu</label>
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <Lock
              size={16}
              style={{ position: 'absolute', left: 12, color: 'var(--muted)', pointerEvents: 'none', zIndex: 1 }}
            />
            <PasswordField
              style={{ paddingLeft: 38 }}
              value={form.password}
              onChange={e => set('password', e.target.value)}
              placeholder="Nhập mật khẩu"
            />
          </div>
        </div>

        {notice && !err && (
          <div
            className="mb12"
            style={{
              padding: '10px 12px',
              borderRadius: 8,
              background: 'var(--primary-soft)',
              color: 'var(--primary)',
              border: '1px solid var(--primary-border)',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              fontSize: 13,
              lineHeight: 1.5,
            }}
          >
            <AlertCircle size={16} style={{ flexShrink: 0 }} />
            <span>{notice}</span>
          </div>
        )}

        {err && (
          <div
            className="err mb12"
            style={{
              padding: '10px 12px',
              borderRadius: 8,
              background: 'var(--red-soft)',
              color: 'var(--red)',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <AlertCircle size={16} style={{ flexShrink: 0 }} />
            <span>{err}</span>
          </div>
        )}

        <button
          className="btn"
          type="submit"
          style={{ width: '100%', padding: '11px', marginTop: 8, fontSize: 14 }}
          disabled={busy}
        >
          {busy ? 'Đang kiểm tra tài khoản…' : 'Đăng nhập'}
          {!busy && <ArrowRight size={16} />}
        </button>
      </form>
    </div>
  );
}
