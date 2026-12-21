/* ==========================================================================
   Products.jsx — Quản lý sản phẩm & tồn kho
   Mỗi sản phẩm có 2 mức giá: priceRetail (bán lẻ) và priceWholesale (bán buôn)
   ========================================================================== */
import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { fmt, num, downloadCsv, UNIT_OPTIONS, productUnit } from '../format';
import { Card, Badge, Modal, EmptyState, useToast } from '../components/ui';

const EMPTY = {
  id: '', name: '', cat: '', brand: '', cost: 0,
  priceRetail: 0, priceWholesale: 0, stock: 0, unit: '', spec: '',
};

export default function Products({ data, reload, initialSearch = '', isAdmin = false }) {
  const toast = useToast();
  const [list, setList] = useState(data.products);
  const [q, setQ] = useState(initialSearch);
  const [cat, setCat] = useState('');
  const [onlyLow, setOnlyLow] = useState(false);
  const [modal, setModal] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [err, setErr] = useState('');
  const [importing, setImporting] = useState(null);   // { product, qty, note }
  const [moves, setMoves] = useState(null);           // null = đóng sổ kho

  /* data.products thay đổi sau khi reload() -> đồng bộ lại list */
  useEffect(() => { setList(data.products); }, [data.products]);
  useEffect(() => { setQ(initialSearch); }, [initialSearch]);

  const catMap = useMemo(() => new Map(data.categories.map(c => [c.id, c])), [data.categories]);
  const threshold = data.settings.lowStockThreshold || 5;

  const filtered = useMemo(() => {
    let arr = list;
    if (cat) arr = arr.filter(p => p.cat === cat);
    if (onlyLow) arr = arr.filter(p => p.stock <= threshold);
    const k = q.trim().toLowerCase();
    if (k) {
      arr = arr.filter(p =>
        p.name.toLowerCase().includes(k) ||
        p.id.toLowerCase().includes(k) ||
        (p.brand || '').toLowerCase().includes(k));
    }
    return arr;
  }, [list, cat, onlyLow, q, threshold]);

  const openAdd = () => {
    const firstCat = data.categories[0];
    setForm({ ...EMPTY, cat: firstCat?.id || '', unit: '' });
    setErr('');
    setModal({ mode: 'add' });
  };

  const openEdit = p => {
    setForm({ ...p, unit: p.unit || '' });
    setErr('');
    setModal({ mode: 'edit', id: p.id });
  };

  const submit = async () => {
    setErr('');
    if (!form.name || form.name.trim().length < 2) { setErr('Tên sản phẩm phải có ít nhất 2 ký tự'); return; }
    if (!form.cat) { setErr('Vui lòng chọn danh mục'); return; }
    if (Number(form.priceRetail) <= 0) { setErr('Giá bán lẻ phải lớn hơn 0'); return; }
    if (Number(form.priceWholesale) <= 0) { setErr('Giá bán buôn phải lớn hơn 0'); return; }
    try {
      if (modal.mode === 'add') {
        await api.products.create(form);
        toast('Đã thêm sản phẩm');
      } else {
        await api.products.update(modal.id, form);
        toast('Đã cập nhật sản phẩm');
      }
      setModal(null);
      await reload();
    } catch (e) { setErr(e.message); }
  };

  const remove = async p => {
    if (!window.confirm(`Xóa sản phẩm "${p.name}"?`)) return;
    try {
      await api.products.remove(p.id);
      toast('Đã xóa sản phẩm');
      await reload();
    } catch (e) { toast(e.message); }
  };

  /* Nhập thêm hàng vào kho */
  const doImport = async () => {
    const qty = Number(importing.qty) || 0;
    if (qty <= 0) { toast('Số lượng nhập phải lớn hơn 0'); return; }
    try {
      await api.products.importStock(importing.product.id, { qty, note: importing.note });
      toast(`Đã nhập ${num(qty)} ${productUnit(importing.product, catMap)} cho ${importing.product.name}`);
      setImporting(null);
      await reload();
    } catch (e) { toast(e.message); }
  };

  /* Mở sổ kho (lịch sử nhập/xuất) */
  const openMoves = async () => {
    try { setMoves(await api.stockMoves.list()); } catch (e) { toast(e.message); }
  };

  /* Xuất danh sách sản phẩm ra CSV */
  const exportCsv = () => {
    const rows = [['Mã SP', 'Tên sản phẩm', 'Danh mục', 'Thương hiệu', 'Giá vốn', 'Giá bán lẻ', 'Giá bán buôn', 'Tồn kho', 'Đơn vị']];
    filtered.forEach(p => rows.push([
      p.id, p.name, catMap.get(p.cat)?.name || '', p.brand || '',
      p.cost, p.priceRetail, p.priceWholesale, p.stock, productUnit(p, catMap),
    ]));
    downloadCsv(`san-pham-${new Date().toISOString().slice(0, 10)}.csv`, rows);
    toast('Đã xuất CSV');
  };

  /* Gợi ý giá buôn = 93% giá lẻ khi nhập giá lẻ (nếu người dùng chưa sửa tay) */
  const autoWholesale = v => Math.round(((Number(v) || 0) * 0.93) / 1000) * 1000;
  const onRetailChange = v => {
    setForm(f => {
      const prevAuto = autoWholesale(f.priceRetail);
      const wasAuto = !Number(f.priceWholesale) || Number(f.priceWholesale) === prevAuto;
      return { ...f, priceRetail: v, priceWholesale: wasAuto ? autoWholesale(v) : f.priceWholesale };
    });
  };

  return (
    <>
      <div className="card filter-bar">
        <input className="field" style={{ width: 260 }} placeholder="Tìm mã, tên, hãng…"
          value={q} onChange={e => setQ(e.target.value)} />
        <select className="field" style={{ width: 190 }} value={cat} onChange={e => setCat(e.target.value)}>
          <option value="">Tất cả danh mục</option>
          {data.categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: '#5b6478' }}>
          <input type="checkbox" checked={onlyLow} onChange={e => setOnlyLow(e.target.checked)} />
          Chỉ hiện sắp hết hàng
        </label>
        <div className="grow" />
        <button className="btn ghost" onClick={openMoves}>▤ Sổ kho</button>
        <button className="btn ghost" onClick={exportCsv}>⬇ Xuất CSV</button>
        <button className="btn" onClick={openAdd}>＋ Thêm sản phẩm</button>
      </div>

      <Card
        title="Sản phẩm & tồn kho"
        sub={`${filtered.length} sản phẩm · ngưỡng cảnh báo ≤ ${threshold}`}
      >
        {!filtered.length ? (
          <EmptyState icon="📦" title="Không tìm thấy sản phẩm" desc="Thử bỏ bộ lọc hoặc thêm sản phẩm mới." />
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Mã SP</th><th>Tên sản phẩm</th><th>Danh mục</th>
                  <th className="money">Giá vốn</th>
                  <th className="money">Giá bán lẻ</th>
                  <th className="money">Giá bán buôn</th>
                  <th className="center">Tồn kho</th>
                  <th>Trạng thái</th>
                  <th className="center">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(p => {
                  const c = catMap.get(p.cat);
                  return (
                    <tr key={p.id}>
                      <td style={{ color: 'var(--muted)' }}>{p.id}</td>
                      <td>
                        <b>{p.name}</b>
                        {p.brand && <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{p.brand}</div>}
                      </td>
                      <td>{c?.name || '—'}</td>
                      <td className="money">{fmt(p.cost)}</td>
                      <td className="money">{fmt(p.priceRetail)}</td>
                      <td className="money" style={{ color: 'var(--purple)' }}>{fmt(p.priceWholesale)}</td>
                      <td className="center">{num(p.stock)} {productUnit(p, catMap)}</td>
                      <td>
                        {p.stock === 0
                          ? <Badge tone="red">Hết hàng</Badge>
                          : p.stock <= threshold
                            ? <Badge tone="amber">Sắp hết</Badge>
                            : <Badge tone="green">Còn hàng</Badge>}
                      </td>
                      <td className="center">
                        <button className="btn ghost sm" onClick={() => setImporting({ product: p, qty: '', note: '' })}>Nhập</button>{' '}
                        <button className="btn ghost sm" onClick={() => openEdit(p)}>Sửa</button>
                        {isAdmin && <>{' '}<button className="btn ghost sm" onClick={() => remove(p)}>Xóa</button></>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {modal && (
        <Modal
          title={modal.mode === 'add' ? 'Thêm sản phẩm' : 'Sửa sản phẩm'}
          onClose={() => setModal(null)}
          width={620}
          footer={
            <>
              <button className="btn ghost" onClick={() => setModal(null)}>Hủy</button>
              <button className="btn" onClick={submit}>Lưu</button>
            </>
          }
        >
          <div className="form-row mb12">
            <div>
              <label className="lbl">Mã sản phẩm {modal.mode === 'add' && '(bỏ trống để tự sinh)'}</label>
              <input className="field" value={form.id} disabled={modal.mode === 'edit'}
                onChange={e => setForm(f => ({ ...f, id: e.target.value }))} placeholder="VD: TL-005" />
            </div>
            <div>
              <label className="lbl">Danh mục *</label>
              <select className="field" value={form.cat} onChange={e => setForm(f => ({ ...f, cat: e.target.value }))}>
                {data.categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
          </div>

          <div className="mb12">
            <label className="lbl">Tên sản phẩm *</label>
            <input className="field" value={form.name} autoFocus
              onChange={e => setForm(f => ({ ...f, name: e.target.value }))} />
          </div>

          <div className="grid-3 mb12">
            <div>
              <label className="lbl">Thương hiệu</label>
              <input className="field" value={form.brand}
                onChange={e => setForm(f => ({ ...f, brand: e.target.value }))} />
            </div>
            <div>
              <label className="lbl">Đơn vị tính</label>
              <select className="field" value={form.unit || ''}
                onChange={e => setForm(f => ({ ...f, unit: e.target.value }))}>
                <option value="">Theo danh mục ({catMap.get(form.cat)?.unit || 'cái'})</option>
                {UNIT_OPTIONS.map(u => <option key={u} value={u}>{u}</option>)}
              </select>
            </div>
            <div>
              <label className="lbl">Tồn kho</label>
              <input className="field" type="number" step="any" min="0" value={form.stock}
                onChange={e => setForm(f => ({ ...f, stock: e.target.value }))} />
            </div>
          </div>

          <div className="grid-3 mb12">
            <div>
              <label className="lbl">Giá vốn (đ)</label>
              <input className="field" type="number" value={form.cost}
                onChange={e => setForm(f => ({ ...f, cost: e.target.value }))} />
            </div>
            <div>
              <label className="lbl">Giá bán lẻ (đ) *</label>
              <input className="field" type="number" value={form.priceRetail}
                onChange={e => onRetailChange(e.target.value)} />
            </div>
            <div>
              <label className="lbl">Giá bán buôn (đ) *</label>
              <input className="field" type="number" value={form.priceWholesale}
                onChange={e => setForm(f => ({ ...f, priceWholesale: e.target.value }))} />
            </div>
          </div>
          <div className="hint mb12">
            Giá bán buôn gợi ý mặc định = 93% giá bán lẻ, có thể sửa tay.
          </div>

          <div className="mb12">
            <label className="lbl">Quy cách / ghi chú</label>
            <input className="field" value={form.spec}
              onChange={e => setForm(f => ({ ...f, spec: e.target.value }))} placeholder="VD: 320L, Inverter" />
          </div>

          {err && <div className="err">{err}</div>}
        </Modal>
      )}

      {/* ===== Modal nhập kho ===== */}
      {importing && (
        <Modal
          title={`Nhập kho — ${importing.product.name}`}
          onClose={() => setImporting(null)}
          footer={
            <>
              <button className="btn ghost" onClick={() => setImporting(null)}>Hủy</button>
              <button className="btn green" onClick={doImport}>Nhập kho</button>
            </>
          }
        >
          <div className="summary-box mb12">
            <div className="summary-row"><span>Mã sản phẩm</span><b>{importing.product.id}</b></div>
            <div className="summary-row">
              <span>Tồn kho hiện tại</span>
              <span>{num(importing.product.stock)} {productUnit(importing.product, catMap)}</span>
            </div>
          </div>

          <div className="form-row mb12">
            <div>
              <label className="lbl">Số lượng nhập ({productUnit(importing.product, catMap)}) *</label>
              <input className="field" type="number" step="any" min="0.001" autoFocus value={importing.qty}
                onChange={e => setImporting(i => ({ ...i, qty: e.target.value }))} />
            </div>
            <div>
              <label className="lbl">Ghi chú</label>
              <input className="field" value={importing.note} placeholder="VD: nhập từ nhà cung cấp"
                onChange={e => setImporting(i => ({ ...i, note: e.target.value }))} />
            </div>
          </div>

          <div className="hint">
            Sau khi nhập, tồn kho mới ={' '}
            <b>{num((Number(importing.product.stock) || 0) + (Number(importing.qty) || 0))}</b>{' '}
            {productUnit(importing.product, catMap)}
          </div>
        </Modal>
      )}

      {/* ===== Modal sổ kho ===== */}
      {moves && (
        <Modal title="Sổ kho — lịch sử nhập / xuất" width={680} onClose={() => setMoves(null)}
          footer={<button className="btn ghost" onClick={() => setMoves(null)}>Đóng</button>}>
          {!moves.length ? (
            <EmptyState icon="▤" title="Chưa có giao dịch kho" />
          ) : (
            <div className="table-wrap" style={{ maxHeight: 420, overflowY: 'auto' }}>
              <table>
                <thead>
                  <tr><th>Ngày</th><th>Sản phẩm</th><th>Loại</th><th className="center">Thay đổi</th><th>Ghi chú</th></tr>
                </thead>
                <tbody>
                  {moves.map(m => (
                    <tr key={m.id}>
                      <td>{m.date}</td>
                      <td>{m.productName || m.productId}</td>
                      <td>
                        <Badge tone={m.type === 'import' ? 'green' : m.type === 'sale' ? 'blue' : m.type === 'return' ? 'purple' : 'amber'}>
                          {m.type === 'import' ? 'Nhập kho' : m.type === 'sale' ? 'Bán hàng' : m.type === 'return' ? 'Trả hàng' : 'Điều chỉnh'}
                        </Badge>
                      </td>
                      <td className="center" style={{ color: m.qty >= 0 ? 'var(--green)' : 'var(--red)', fontWeight: 600 }}>
                        {m.qty >= 0 ? '+' : ''}{num(m.qty)}
                      </td>
                      <td style={{ color: 'var(--muted)', fontSize: 12 }}>{m.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Modal>
      )}
    </>
  );
}
