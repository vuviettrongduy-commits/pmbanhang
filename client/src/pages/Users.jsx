/* ==========================================================================
   Users.jsx — Quản lý người dùng & phân quyền (chỉ admin)
   Vai trò: admin (toàn quyền) | manager (quản lý bán hàng, kho, khách, báo cáo)
   ========================================================================== */
import { useEffect, useState } from 'react';
import { api } from '../api';
import { fmtDate } from '../format';
import { Card, Badge, Modal, EmptyState, PasswordField, useToast } from '../components/ui';

const ROLE = {
  admin: { label: 'Quản trị viên', tone: 'red', desc: 'Toàn quyền: cài đặt, người dùng, xoá dữ liệu, sao lưu' },
  manager: { label: 'Quản lý', tone: 'blue', desc: 'Bán hàng, kho, khách hàng, báo cáo — không xoá, không vào cài đặt' },
};

const EMPTY = { username: '', name: '', role: 'manager', password: '', confirmPassword: '', active: true };

const LEVEL_TONE = { info: 'blue', warn: 'amber', danger: 'red' };
const fmtTime = iso => {
  if (!iso) return '—';
  const d = new Date(iso);
  return isNaN(d) ? iso : d.toLocaleString('vi-VN', { hour12: false });
};

export default function Users({ me }) {
  const toast = useToast();
  const [tab, setTab] = useState('users'); // 'users' | 'sessions' | 'logs'
  const [list, setList] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(null);   // { mode, id }
  const [form, setForm] = useState(EMPTY);
  const [err, setErr] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const [uList, sList, lList] = await Promise.all([
        api.users.list(),
        api.auth.sessions(),
        api.auditLogs.list(),
      ]);
      setList(uList);
      setSessions(sList);
      setLogs(lList);
    } catch (e) { toast(e.message); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const revokeSession = async s => {
    try {
      await api.auth.revokeSession(s.id);
      toast(`Đã thu hồi phiên ${s.id}`);
      load();
    } catch (e) { toast(e.message); }
  };

  const logoutAllOthers = async () => {
    if (!window.confirm('Đăng xuất toàn bộ các thiết bị khác (trừ thiết bị hiện tại)?')) return;
    try {
      const res = await api.auth.logoutAll(true);
      toast(`Đã đăng xuất ${res.removed || 0} thiết bị khác`);
      load();
    } catch (e) { toast(e.message); }
  };

  const openAdd = () => { setForm(EMPTY); setErr(''); setModal({ mode: 'add' }); };
  const openEdit = u => {
    setForm({ username: u.username, name: u.name, role: u.role, password: '', confirmPassword: '', active: u.active });
    setErr('');
    setModal({ mode: 'edit', id: u.id });
  };

  const submit = async () => {
    setErr('');
    if (modal.mode === 'add') {
      if (!form.username.trim()) { setErr('Nhập tên đăng nhập'); return; }
      if (form.password.length < 6) { setErr('Mật khẩu phải có ít nhất 6 ký tự'); return; }
    }
    if (form.password) {
      if (form.password.length < 6) { setErr('Mật khẩu mới phải có ít nhất 6 ký tự'); return; }
      if (form.password !== form.confirmPassword) { setErr('Mật khẩu nhập lại không khớp'); return; }
    }
    try {
      if (modal.mode === 'add') {
        await api.users.create(form);
        toast('Đã thêm tài khoản');
      } else {
        const body = { name: form.name, role: form.role, active: form.active };
        if (form.password) body.password = form.password;
        await api.users.update(modal.id, body);
        toast('Đã cập nhật tài khoản');
      }
      setModal(null);
      load();
    } catch (e) { setErr(e.message); }
  };

  const toggleActive = async u => {
    try {
      await api.users.update(u.id, { active: !u.active });
      toast(u.active ? `Đã khoá ${u.username}` : `Đã mở khoá ${u.username}`);
      load();
    } catch (e) { toast(e.message); }
  };

  const remove = async u => {
    if (!window.confirm(`Xoá tài khoản "${u.username}"?`)) return;
    try {
      await api.users.remove(u.id);
      toast('Đã xoá tài khoản');
      load();
    } catch (e) { toast(e.message); }
  };

  return (
    <>
      <div className="grid-2 mb14">
        <div className="card kpi">
          <div className="top">
            <span className="label">Quản trị viên</span>
            <span className="chip" style={{ background: 'var(--red-soft)', color: 'var(--red)' }}>★</span>
          </div>
          <div className="value">{list.filter(u => u.role === 'admin').length}</div>
          <div className="delta mute">Toàn quyền hệ thống</div>
        </div>
        <div className="card kpi">
          <div className="top">
            <span className="label">Quản lý</span>
            <span className="chip" style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}>◉</span>
          </div>
          <div className="value">{list.filter(u => u.role === 'manager').length}</div>
          <div className="delta mute">Chỉ nghiệp vụ bán hàng &amp; kho</div>
        </div>
      </div>

      <div className="tabs mb14">
        <button className={tab === 'users' ? 'active' : ''} onClick={() => setTab('users')}>
          Tài khoản ({list.length})
        </button>
        <button className={tab === 'sessions' ? 'active' : ''} onClick={() => setTab('sessions')}>
          Phiên đăng nhập ({sessions.length})
        </button>
        <button className={tab === 'logs' ? 'active' : ''} onClick={() => setTab('logs')}>
          Nhật ký bảo mật ({logs.length})
        </button>
      </div>

      {tab === 'users' && (
        <Card
          title="Tài khoản &amp; phân quyền"
          sub="Mật khẩu được mã hóa scrypt + salt ngẫu nhiên"
          right={<button className="btn" onClick={openAdd}>＋ Thêm tài khoản</button>}
        >
        {loading ? (
          <div style={{ padding: 30, textAlign: 'center', color: 'var(--muted)' }}>Đang tải…</div>
        ) : !list.length ? (
          <EmptyState icon="👤" title="Chưa có tài khoản" />
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Tên đăng nhập</th><th>Họ tên</th><th>Vai trò</th>
                  <th>Trạng thái</th><th>Ngày tạo</th><th className="center">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {list.map(u => (
                  <tr key={u.id}>
                    <td>
                      <b>{u.username}</b>
                      {u.id === me.id && <span className="badge blue" style={{ marginLeft: 6 }}>bạn</span>}
                    </td>
                    <td>{u.name}</td>
                    <td>
                      <Badge tone={ROLE[u.role]?.tone || 'gray'}>{ROLE[u.role]?.label || u.role}</Badge>
                    </td>
                    <td>
                      {u.active
                        ? <Badge tone="green">Đang hoạt động</Badge>
                        : <Badge tone="gray">Đã khoá</Badge>}
                    </td>
                    <td>{fmtDate(u.createdAt) || u.createdAt || '—'}</td>
                    <td className="center">
                      <button className="btn ghost sm" onClick={() => openEdit(u)}>Sửa</button>{' '}
                      <button className="btn ghost sm" onClick={() => toggleActive(u)}>
                        {u.active ? 'Khoá' : 'Mở khoá'}
                      </button>{' '}
                      <button className="btn ghost sm" onClick={() => remove(u)} disabled={u.id === me.id}>Xoá</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="hint" style={{ marginTop: 12 }}>
          <b>Quản trị viên</b>: {ROLE.admin.desc}.<br />
          <b>Quản lý</b>: {ROLE.manager.desc}.
        </div>
      </Card>
      )}

      {tab === 'sessions' && (
        <Card
          title="Phiên đăng nhập &amp; thiết bị"
          sub={`${sessions.length} phiên đang hoạt động`}
          right={
            <button className="btn ghost sm" onClick={logoutAllOthers} disabled={sessions.length <= 1}>
              Đăng xuất mọi thiết bị khác
            </button>
          }
        >
          {!sessions.length ? (
            <EmptyState icon="🔐" title="Không có phiên đăng nhập" />
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Tài khoản</th><th>Vai trò</th><th>Địa chỉ IP</th>
                    <th>Thiết bị / Trình duyệt</th><th>Hoạt động cuối</th><th className="center">Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {sessions.map(s => (
                    <tr key={s.id}>
                      <td>
                        <b>{s.userName}</b> <span style={{ color: 'var(--muted)', fontSize: 12 }}>({s.username})</span>
                        {s.isCurrent && <> <Badge tone="green">Thiết bị này</Badge></>}
                      </td>
                      <td><Badge tone={ROLE[s.role]?.tone || 'gray'}>{ROLE[s.role]?.label || s.role}</Badge></td>
                      <td style={{ fontFamily: 'monospace', fontSize: 12 }}>{s.ip}</td>
                      <td style={{ fontSize: 11.5, color: 'var(--muted)', maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={s.userAgent}>
                        {s.userAgent}
                      </td>
                      <td style={{ fontSize: 12 }}>{fmtTime(s.lastSeen)}</td>
                      <td className="center">
                        {s.isCurrent ? '—' : (
                          <button className="btn ghost sm" onClick={() => revokeSession(s)}>Thu hồi</button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {tab === 'logs' && (
        <Card
          title="Nhật ký bảo mật (Audit Log)"
          sub="Ghi lại đăng nhập, đổi mật khẩu, xoá dữ liệu và thu hồi phiên"
          right={<button className="btn ghost sm" onClick={load}>Làm mới</button>}
        >
          {!logs.length ? (
            <EmptyState icon="🛡" title="Chưa có nhật ký bảo mật" />
          ) : (
            <div className="table-wrap" style={{ maxHeight: 500, overflowY: 'auto' }}>
              <table>
                <thead>
                  <tr><th>Thời gian</th><th>Tài khoản</th><th>IP</th><th>Hành động</th><th>Chi tiết</th></tr>
                </thead>
                <tbody>
                  {logs.map(l => (
                    <tr key={l.id}>
                      <td style={{ fontSize: 12, whiteSpace: 'nowrap' }}>{fmtTime(l.time)}</td>
                      <td><b>{l.userName || l.username || '—'}</b></td>
                      <td style={{ fontFamily: 'monospace', fontSize: 12 }}>{l.ip || '—'}</td>
                      <td><Badge tone={LEVEL_TONE[l.level] || 'blue'}>{l.action}</Badge></td>
                      <td style={{ fontSize: 12.5 }}>{l.detail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {modal && (
        <Modal
          title={modal.mode === 'add' ? 'Thêm tài khoản' : 'Sửa tài khoản'}
          onClose={() => setModal(null)}
          footer={
            <>
              <button className="btn ghost" onClick={() => setModal(null)}>Hủy</button>
              <button className="btn" onClick={submit}>Lưu</button>
            </>
          }
        >
          <div className="form-row mb12">
            <div>
              <label className="lbl">Tên đăng nhập *</label>
              <input className="field" value={form.username} autoFocus
                disabled={modal.mode === 'edit'}
                onChange={e => setForm(f => ({ ...f, username: e.target.value }))}
                placeholder="vd: nhanvien1" />
            </div>
            <div>
              <label className="lbl">Họ tên</label>
              <input className="field" value={form.name}
                onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                placeholder="vd: Nguyễn Văn A" />
            </div>
          </div>

          <div className="mb12">
            <label className="lbl">Vai trò *</label>
            <select className="field" value={form.role}
              onChange={e => setForm(f => ({ ...f, role: e.target.value }))}>
              <option value="manager">Quản lý</option>
              <option value="admin">Quản trị viên</option>
            </select>
          </div>

          <div className="form-row mb12">
            <div>
              <label className="lbl">
                {modal.mode === 'add' ? 'Mật khẩu *' : 'Mật khẩu mới (bỏ trống nếu giữ nguyên)'}
              </label>
              <PasswordField value={form.password}
                onChange={e => setForm(f => ({ ...f, password: e.target.value }))}
                placeholder="Tối thiểu 6 ký tự" />
            </div>
            <div>
              <label className="lbl">Nhập lại mật khẩu {modal.mode === 'add' ? '*' : ''}</label>
              <PasswordField value={form.confirmPassword || ''}
                onChange={e => setForm(f => ({ ...f, confirmPassword: e.target.value }))}
                placeholder="Xác nhận lại mật khẩu" />
            </div>
          </div>

          {modal.mode === 'edit' && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: '#5b6478' }}>
              <input type="checkbox" checked={!!form.active}
                onChange={e => setForm(f => ({ ...f, active: e.target.checked }))} />
              Cho phép đăng nhập
            </label>
          )}

          <div className="hint" style={{ marginTop: 10 }}>{ROLE[form.role]?.desc}</div>
          {err && <div className="err">{err}</div>}
        </Modal>
      )}
    </>
  );
}
