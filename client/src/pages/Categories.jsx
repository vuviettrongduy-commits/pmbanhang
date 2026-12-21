/* ==========================================================================
   Categories.jsx — Quản lý danh mục sản phẩm
   ========================================================================== */
import { useMemo, useState } from 'react';
import { api } from '../api';
import { num } from '../format';
import { Card, Badge, Modal, EmptyState, useToast } from '../components/ui';

const TYPES = {
  quantity: { label: 'Số lượng', units: ['cái', 'chiếc', 'bộ', 'hộp', 'thùng', 'gói', 'bao'] },
  weight: { label: 'Cân nặng', units: ['kg', 'gam', 'tấn', 'yến'] },
  length: { label: 'Độ dài', units: ['m', 'cm', 'mm', 'cuộn'] },
  area: { label: 'Diện tích', units: ['m²', 'cm²'] },
  volume: { label: 'Thể tích', units: ['lít', 'ml', 'm³'] },
};

const EMPTY = { name: '', type: 'quantity', unit: 'cái', desc: '' };

export default function Categories({ data, reload, isAdmin = false }) {
  const toast = useToast();
  const [q, setQ] = useState('');
  const [modal, setModal] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [err, setErr] = useState('');

  /* Đếm số sản phẩm trong từng danh mục */
  const countByCat = useMemo(() => {
    const m = new Map();
    data.products.forEach(p => m.set(p.cat, (m.get(p.cat) || 0) + 1));
    return m;
  }, [data.products]);

  const filtered = useMemo(() => {
    const k = q.trim().toLowerCase();
    if (!k) return data.categories;
    return data.categories.filter(c =>
      c.name.toLowerCase().includes(k) || c.id.toLowerCase().includes(k));
  }, [data.categories, q]);

  const openAdd = () => { setForm(EMPTY); setErr(''); setModal({ mode: 'add' }); };
  const openEdit = c => {
    setForm({ name: c.name, type: c.type, unit: c.unit, desc: c.desc || '' });
    setErr('');
    setModal({ mode: 'edit', id: c.id });
  };

  const submit = async () => {
    setErr('');
    if (!form.name || form.name.trim().length < 2) { setErr('Tên danh mục phải có ít nhất 2 ký tự'); return; }
    try {
      if (modal.mode === 'add') {
        await api.categories.create(form);
        toast('Đã thêm danh mục');
      } else {
        await api.categories.update(modal.id, form);
        toast('Đã cập nhật danh mục');
      }
      setModal(null);
      await reload();
    } catch (e) { setErr(e.message); }
  };

  const remove = async c => {
    if (!window.confirm(`Xóa danh mục "${c.name}"?`)) return;
    try {
      await api.categories.remove(c.id);
      toast('Đã xóa danh mục');
      await reload();
    } catch (e) { toast(e.message); }
  };

  return (
    <>
      <div className="card filter-bar">
        <input className="field" style={{ width: 280 }} placeholder="Tìm mã hoặc tên danh mục…"
          value={q} onChange={e => setQ(e.target.value)} />
        <div className="grow" />
        <button className="btn" onClick={openAdd}>＋ Thêm danh mục</button>
      </div>

      <Card title="Danh mục sản phẩm" sub={`${filtered.length} danh mục · kiểu hàng hóa quyết định đơn vị tính`}>
        {!filtered.length ? (
          <EmptyState icon="☰" title="Chưa có danh mục" desc="Tạo danh mục trước khi thêm sản phẩm." />
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Mã DM</th><th>Tên danh mục</th><th>Kiểu hàng hóa</th>
                  <th>Đơn vị</th><th className="center">Số sản phẩm</th>
                  <th>Mô tả</th><th className="center">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(c => (
                  <tr key={c.id}>
                    <td style={{ color: 'var(--muted)' }}>{c.id}</td>
                    <td><b>{c.name}</b></td>
                    <td><Badge tone="blue">{TYPES[c.type]?.label || c.type}</Badge></td>
                    <td>{c.unit}</td>
                    <td className="center">{num(countByCat.get(c.id) || 0)}</td>
                    <td style={{ color: 'var(--muted)', fontSize: 12.5 }}>{c.desc || '—'}</td>
                    <td className="center">
                      <button className="btn ghost sm" onClick={() => openEdit(c)}>Sửa</button>
                      {isAdmin && <>{' '}<button className="btn ghost sm" onClick={() => remove(c)}>Xóa</button></>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {modal && (
        <Modal
          title={modal.mode === 'add' ? 'Thêm danh mục' : 'Sửa danh mục'}
          onClose={() => setModal(null)}
          footer={
            <>
              <button className="btn ghost" onClick={() => setModal(null)}>Hủy</button>
              <button className="btn" onClick={submit}>Lưu</button>
            </>
          }
        >
          <div className="mb12">
            <label className="lbl">Tên danh mục *</label>
            <input className="field" value={form.name} autoFocus
              onChange={e => setForm(f => ({ ...f, name: e.target.value }))} placeholder="VD: Tủ lạnh" />
          </div>

          <div className="form-row mb12">
            <div>
              <label className="lbl">Kiểu hàng hóa</label>
              <select className="field" value={form.type}
                onChange={e => setForm(f => ({ ...f, type: e.target.value, unit: TYPES[e.target.value].units[0] }))}>
                {Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
            </div>
            <div>
              <label className="lbl">Đơn vị tính</label>
              <select className="field" value={form.unit}
                onChange={e => setForm(f => ({ ...f, unit: e.target.value }))}>
                {TYPES[form.type].units.map(u => <option key={u} value={u}>{u}</option>)}
              </select>
            </div>
          </div>

          <div className="mb12">
            <label className="lbl">Mô tả</label>
            <input className="field" value={form.desc}
              onChange={e => setForm(f => ({ ...f, desc: e.target.value }))} />
          </div>

          {err && <div className="err">{err}</div>}
        </Modal>
      )}
    </>
  );
}
