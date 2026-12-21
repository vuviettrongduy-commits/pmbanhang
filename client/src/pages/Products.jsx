/* ==========================================================================
   Products.jsx — Quản lý sản phẩm & tồn kho
   Mỗi sản phẩm có 2 mức giá: priceRetail (bán lẻ) và priceWholesale (bán buôn)
   ========================================================================== */
import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { fmt, fmtDate, num, downloadCsv, UNIT_OPTIONS, productUnit } from '../format';
import { Card, Badge, Modal, EmptyState, useToast } from '../components/ui';

const EMPTY = {
  id: '', name: '', cat: '', brand: '', cost: 0,
  priceRetail: 0, priceWholesale: 0, stock: 0, unit: 'cái', spec: '',
};

const EMPTY_SUP = { name: '', phone: '', address: '', debt: 0, note: '' };

/** Tự động gợi ý mã sản phẩm kế tiếp (VD: SP-01, SP-02...) */
function nextProductCode(products = []) {
  let max = 0;
  for (const p of products) {
    const m = /^SP-(\d+)$/i.exec(p.id || '');
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  const n = max + 1;
  return `SP-${String(n).padStart(2, '0')}`;
}

export default function Products({ data, reload, initialSearch = '', isAdmin = false }) {
  const toast = useToast();
  const [list, setList] = useState(data.products);
  const [q, setQ] = useState(initialSearch);
  const [cat, setCat] = useState('');
  const [onlyLow, setOnlyLow] = useState(false);
  const [modal, setModal] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [err, setErr] = useState('');
  const [importing, setImporting] = useState(null);   // { product, qty, unitCost, supplierId, paidAmount, note }
  const [moves, setMoves] = useState(null);           // null = đóng sổ kho
  const [supModal, setSupModal] = useState(false);    // danh sách Nhà phân phối
  const [supList, setSupList] = useState([]);
  const [supFormModal, setSupFormModal] = useState(null); // null | { mode: 'add'|'edit', id?, fromImport? }
  const [supForm, setSupForm] = useState(EMPTY_SUP);
  const [supErr, setSupErr] = useState('');
  const [payingSup, setPayingSup] = useState(null);   // { supplier, amount, note }
  const [supDetail, setSupDetail] = useState(null);   // { supplier, moves, payments }

  const suppliers = data.suppliers || [];
  const totalSupDebt = useMemo(
    () => suppliers.reduce((s, x) => s + (Number(x.debt) || 0), 0),
    [suppliers],
  );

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
    setForm({ ...EMPTY, id: nextProductCode(data.products), unit: 'cái' });
    setErr('');
    setModal({ mode: 'add' });
  };

  const openEdit = p => {
    setForm({ ...p, unit: productUnit(p, catMap) });
    setErr('');
    setModal({ mode: 'edit', id: p.id });
  };

  const submit = async () => {
    setErr('');
    if (!form.name || form.name.trim().length < 2) { setErr('Tên sản phẩm phải có ít nhất 2 ký tự'); return; }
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

  /* Nhập thêm hàng vào kho (kèm Nhà phân phối & ghi nợ) */
  const openImport = p => {
    setImporting({
      product: p,
      qty: '',
      unitCost: p.cost || 0,
      supplierId: '',
      paidAmount: '',
      note: '',
    });
  };

  const doImport = async () => {
    const qty = Number(importing.qty) || 0;
    if (qty <= 0) { toast('Số lượng nhập phải lớn hơn 0'); return; }
    const unitCost = Math.max(0, Math.round(Number(importing.unitCost) || 0));
    const totalCost = Math.round(qty * unitCost);
    const paidAmount = importing.paidAmount === ''
      ? totalCost
      : Math.max(0, Math.min(totalCost, Math.round(Number(importing.paidAmount) || 0)));
    const debtAmount = Math.max(0, totalCost - paidAmount);
    if (debtAmount > 0 && !importing.supplierId) {
      toast('Nhập hàng ghi nợ cần chọn Nhà phân phối (hoặc bấm "+ NPP mới")');
      return;
    }
    try {
      await api.products.importStock(importing.product.id, {
        qty,
        unitCost,
        supplierId: importing.supplierId,
        paidAmount,
        note: importing.note,
      });
      toast(
        debtAmount > 0
          ? `Đã nhập ${num(qty)} ${productUnit(importing.product, catMap)} · Nợ NPP ${fmt(debtAmount)}`
          : `Đã nhập ${num(qty)} ${productUnit(importing.product, catMap)} cho ${importing.product.name}`,
      );
      setImporting(null);
      await reload();
    } catch (e) { toast(e.message); }
  };

  /* Nhà phân phối */
  const loadSuppliers = async () => {
    try { setSupList(await api.suppliers.list()); } catch (e) { toast(e.message); }
  };

  const openSuppliersModal = async () => {
    setSupModal(true);
    await loadSuppliers();
  };

  const openAddSupplier = (fromImport = false) => {
    setSupForm(EMPTY_SUP);
    setSupErr('');
    setSupFormModal({ mode: 'add', fromImport });
  };

  const openEditSupplier = s => {
    setSupForm({ name: s.name, phone: s.phone || '', address: s.address || '', debt: s.debt || 0, note: s.note || '' });
    setSupErr('');
    setSupFormModal({ mode: 'edit', id: s.id });
  };

  const submitSupplier = async () => {
    setSupErr('');
    if (!supForm.name || supForm.name.trim().length < 2) {
      setSupErr('Tên nhà phân phối phải có ít nhất 2 ký tự');
      return;
    }
    try {
      if (supFormModal.mode === 'add') {
        const created = await api.suppliers.create(supForm);
        toast(`Đã thêm NPP "${created.name}"`);
        await reload();
        if (supFormModal.fromImport && importing) {
          setImporting(i => ({ ...i, supplierId: created.id }));
        }
      } else {
        await api.suppliers.update(supFormModal.id, supForm);
        toast('Đã cập nhật nhà phân phối');
        await reload();
      }
      setSupFormModal(null);
      if (supModal) await loadSuppliers();
    } catch (e) { setSupErr(e.message); }
  };

  const removeSupplier = async s => {
    if (!window.confirm(`Xóa nhà phân phối "${s.name}"?`)) return;
    try {
      await api.suppliers.remove(s.id);
      toast('Đã xóa nhà phân phối');
      await reload();
      await loadSuppliers();
    } catch (e) { toast(e.message); }
  };

  const doPaySupplier = async () => {
    const amount = Number(payingSup.amount) || 0;
    if (amount <= 0) { toast('Số tiền trả phải lớn hơn 0'); return; }
    try {
      await api.suppliers.pay(payingSup.supplier.id, { amount, note: payingSup.note });
      toast(`Đã trả ${fmt(amount)} cho ${payingSup.supplier.name}`);
      const supId = payingSup.supplier.id;
      setPayingSup(null);
      await reload();
      await loadSuppliers();
      if (supDetail && supDetail.supplier.id === supId) {
        setSupDetail(await api.suppliers.detail(supId));
      }
    } catch (e) { toast(e.message); }
  };

  const openSupplierDetail = async s => {
    try { setSupDetail(await api.suppliers.detail(s.id)); } catch (e) { toast(e.message); }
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
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: '#5b6478' }}>
          <input type="checkbox" checked={onlyLow} onChange={e => setOnlyLow(e.target.checked)} />
          Chỉ hiện sắp hết hàng
        </label>
        <div className="grow" />
        <button className="btn ghost" onClick={openSuppliersModal}>
          🏭 Nhà phân phối{totalSupDebt > 0 ? ` · Nợ ${fmt(totalSupDebt)}` : ''}
        </button>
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
                  <th>Mã SP</th><th>Tên sản phẩm</th>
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
                        <button className="btn ghost sm" onClick={() => openImport(p)}>Nhập</button>{' '}
                        <button className="btn ghost sm" onClick={() => openEdit(p)}>Sửa</button>{' '}
                        <button className="btn ghost sm" onClick={() => remove(p)}>Xóa</button>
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
              <label className="lbl">Mã sản phẩm (tự động điền)</label>
              <input className="field" value={form.id} disabled={modal.mode === 'edit'}
                onChange={e => setForm(f => ({ ...f, id: e.target.value }))} placeholder="VD: SP-01" />
            </div>
            <div>
              <label className="lbl">Đơn vị tính *</label>
              <select className="field" value={form.unit || 'cái'}
                onChange={e => setForm(f => ({ ...f, unit: e.target.value }))}>
                {UNIT_OPTIONS.map(u => <option key={u} value={u}>{u}</option>)}
              </select>
            </div>
          </div>

          <div className="mb12">
            <label className="lbl">Tên sản phẩm *</label>
            <input className="field" value={form.name} autoFocus
              onChange={e => setForm(f => ({ ...f, name: e.target.value }))} placeholder="VD: Nồi cơm điện Sharp 1.8L" />
          </div>

          <div className="form-row mb12">
            <div>
              <label className="lbl">Thương hiệu</label>
              <input className="field" value={form.brand}
                onChange={e => setForm(f => ({ ...f, brand: e.target.value }))} />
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
      {importing && (() => {
        const impQty = Number(importing.qty) || 0;
        const impCost = Math.max(0, Math.round(Number(importing.unitCost) || 0));
        const impTotal = Math.round(impQty * impCost);
        const impPaid = importing.paidAmount === ''
          ? impTotal
          : Math.max(0, Math.min(impTotal, Math.round(Number(importing.paidAmount) || 0)));
        const impDebt = Math.max(0, impTotal - impPaid);
        const selSup = suppliers.find(s => s.id === importing.supplierId);

        return (
          <Modal
            title={`Nhập kho — ${importing.product.name}`}
            width={580}
            onClose={() => setImporting(null)}
            footer={
              <>
                <button className="btn ghost" onClick={() => setImporting(null)}>Hủy</button>
                <button className="btn green" onClick={doImport}>Xác nhận nhập kho</button>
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

            <div className="mb12">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                <label className="lbl" style={{ margin: 0 }}>Nhà phân phối</label>
                <button type="button" className="btn ghost sm" onClick={() => openAddSupplier(true)}>＋ NPP mới</button>
              </div>
              <select
                className="field"
                value={importing.supplierId}
                onChange={e => setImporting(i => ({ ...i, supplierId: e.target.value }))}
              >
                <option value="">-- Không chọn / Tự nhập --</option>
                {suppliers.map(s => (
                  <option key={s.id} value={s.id}>
                    {s.name}{s.phone ? ` (${s.phone})` : ''}{s.debt > 0 ? ` · Đang nợ ${fmt(s.debt)}` : ''}
                  </option>
                ))}
              </select>
              {selSup && selSup.debt > 0 && (
                <div className="hint" style={{ marginTop: 4 }}>
                  Nợ cũ với {selSup.name}: <b style={{ color: 'var(--red)' }}>{fmt(selSup.debt)}</b>
                </div>
              )}
            </div>

            <div className="form-row mb12">
              <div>
                <label className="lbl">Số lượng nhập ({productUnit(importing.product, catMap)}) *</label>
                <input
                  className="field"
                  type="number"
                  step="any"
                  min="0.001"
                  autoFocus
                  value={importing.qty}
                  onChange={e => setImporting(i => ({ ...i, qty: e.target.value }))}
                />
              </div>
              <div>
                <label className="lbl">Đơn giá nhập (đ)</label>
                <input
                  className="field"
                  type="number"
                  min="0"
                  value={importing.unitCost}
                  onChange={e => setImporting(i => ({ ...i, unitCost: e.target.value }))}
                />
              </div>
            </div>

            <div className="form-row mb12">
              <div>
                <label className="lbl">Đã trả Nhà phân phối (đ)</label>
                <input
                  className="field"
                  type="number"
                  min="0"
                  placeholder={String(impTotal)}
                  value={importing.paidAmount}
                  onChange={e => setImporting(i => ({ ...i, paidAmount: e.target.value }))}
                />
                <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                  <button type="button" className="btn ghost sm" onClick={() => setImporting(i => ({ ...i, paidAmount: '' }))}>Trả đủ</button>
                  <button type="button" className="btn ghost sm" onClick={() => setImporting(i => ({ ...i, paidAmount: '0' }))}>Nợ hết</button>
                </div>
              </div>
              <div>
                <label className="lbl">Ghi chú</label>
                <input
                  className="field"
                  value={importing.note}
                  placeholder="VD: nhập lô mới, hẹn cuối tháng trả"
                  onChange={e => setImporting(i => ({ ...i, note: e.target.value }))}
                />
              </div>
            </div>

            <div className="summary-box">
              <div className="summary-row"><span>Tổng tiền nhập</span><b>{fmt(impTotal)}</b></div>
              <div className="summary-row"><span>Đã trả NPP</span><span>{fmt(impPaid)}</span></div>
              {impDebt > 0 && (
                <div className="summary-row">
                  <span>Còn nợ NPP</span>
                  <b style={{ color: 'var(--red)' }}>{fmt(impDebt)}</b>
                </div>
              )}
              <div className="summary-row">
                <span>Tồn kho sau nhập</span>
                <b>{num((Number(importing.product.stock) || 0) + impQty)} {productUnit(importing.product, catMap)}</b>
              </div>
            </div>
            {impDebt > 0 && !importing.supplierId && (
              <div className="hint" style={{ color: 'var(--red)', marginTop: 8 }}>
                Cần chọn Nhà phân phối (hoặc bấm "+ NPP mới") để ghi nhận công nợ.
              </div>
            )}
          </Modal>
        );
      })()}

      {/* ===== Modal sổ kho ===== */}
      {moves && (
        <Modal title="Sổ kho — lịch sử nhập / xuất" width={760} onClose={() => setMoves(null)}
          footer={<button className="btn ghost" onClick={() => setMoves(null)}>Đóng</button>}>
          {!moves.length ? (
            <EmptyState icon="▤" title="Chưa có giao dịch kho" />
          ) : (
            <div className="table-wrap" style={{ maxHeight: 420, overflowY: 'auto' }}>
              <table>
                <thead>
                  <tr><th>Ngày</th><th>Sản phẩm</th><th>Loại</th><th className="center">Thay đổi</th><th>Nhà phân phối / Ghi chú</th></tr>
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
                      <td style={{ color: 'var(--muted)', fontSize: 12 }}>
                        {m.supplierName && <div><b>NPP: {m.supplierName}</b>{m.debtAmount > 0 ? <span style={{ color: 'var(--red)' }}> · Nợ {fmt(m.debtAmount)}</span> : ''}</div>}
                        <div>{m.note}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Modal>
      )}

      {/* ===== Modal danh sách Nhà phân phối & công nợ nhập hàng ===== */}
      {supModal && (
        <Modal
          title="Nhà phân phối & Nợ nhập hàng"
          width={820}
          onClose={() => setSupModal(false)}
          footer={
            <>
              <button className="btn ghost" onClick={() => setSupModal(false)}>Đóng</button>
              <button className="btn" onClick={() => openAddSupplier(false)}>＋ Thêm Nhà phân phối</button>
            </>
          }
        >
          <div className="summary-box mb12">
            <div className="summary-row">
              <span>Tổng số Nhà phân phối</span>
              <b>{supList.length}</b>
            </div>
            <div className="summary-row">
              <span>Tổng nợ phải trả Nhà phân phối</span>
              <b style={{ color: totalSupDebt > 0 ? 'var(--red)' : 'var(--green)' }}>{fmt(totalSupDebt)}</b>
            </div>
          </div>

          {!supList.length ? (
            <EmptyState icon="🏭" title="Chưa có nhà phân phối" desc="Bấm 'Thêm Nhà phân phối' để lưu thông tin và theo dõi nợ nhập hàng." />
          ) : (
            <div className="table-wrap" style={{ maxHeight: 380, overflowY: 'auto' }}>
              <table>
                <thead>
                  <tr>
                    <th>Mã</th><th>Nhà phân phối</th><th>Điện thoại</th>
                    <th className="center">Lần nhập</th><th className="money">Tổng nhập</th>
                    <th className="money">Còn nợ NPP</th><th className="center">Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {supList.map(s => (
                    <tr key={s.id}>
                      <td style={{ color: 'var(--muted)' }}>{s.id}</td>
                      <td>
                        <b>{s.name}</b>
                        {s.note && <div style={{ fontSize: 11, color: 'var(--muted)' }}>📝 {s.note}</div>}
                      </td>
                      <td>{s.phone || '—'}</td>
                      <td className="center">{num(s.imports || 0)}</td>
                      <td className="money">{fmt(s.totalValue || 0)}</td>
                      <td className="money" style={{ color: s.debt > 0 ? 'var(--red)' : 'var(--muted)', fontWeight: s.debt > 0 ? 700 : 400 }}>
                        {fmt(s.debt || 0)}
                      </td>
                      <td className="center">
                        <button className="btn ghost sm" onClick={() => openSupplierDetail(s)}>Chi tiết</button>{' '}
                        {s.debt > 0 && (
                          <button className="btn ghost sm" onClick={() => setPayingSup({ supplier: s, amount: s.debt, note: 'Trả nợ nhập hàng' })}>Trả nợ</button>
                        )}{' '}
                        <button className="btn ghost sm" onClick={() => openEditSupplier(s)}>Sửa</button>{' '}
                        <button className="btn ghost sm" onClick={() => removeSupplier(s)}>Xóa</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Modal>
      )}

      {/* ===== Modal thêm/sửa Nhà phân phối ===== */}
      {supFormModal && (
        <Modal
          title={supFormModal.mode === 'add' ? 'Thêm Nhà phân phối' : 'Sửa Nhà phân phối'}
          onClose={() => setSupFormModal(null)}
          footer={
            <>
              <button className="btn ghost" onClick={() => setSupFormModal(null)}>Hủy</button>
              <button className="btn" onClick={submitSupplier}>Lưu</button>
            </>
          }
        >
          <div className="mb12">
            <label className="lbl">Tên nhà phân phối *</label>
            <input className="field" autoFocus value={supForm.name}
              onChange={e => setSupForm(f => ({ ...f, name: e.target.value }))} placeholder="VD: Đại lý Điện máy Miền Bắc" />
          </div>
          <div className="form-row mb12">
            <div>
              <label className="lbl">Điện thoại</label>
              <input className="field" value={supForm.phone}
                onChange={e => setSupForm(f => ({ ...f, phone: e.target.value }))} placeholder="09xx xxx xxx" />
            </div>
            <div>
              <label className="lbl">Nợ hiện tại (đ)</label>
              <input className="field" type="number" min="0" value={supForm.debt}
                onChange={e => setSupForm(f => ({ ...f, debt: e.target.value }))} />
            </div>
          </div>
          <div className="mb12">
            <label className="lbl">Địa chỉ</label>
            <input className="field" value={supForm.address}
              onChange={e => setSupForm(f => ({ ...f, address: e.target.value }))} />
          </div>
          <div className="mb12">
            <label className="lbl">Ghi chú</label>
            <input className="field" value={supForm.note}
              onChange={e => setSupForm(f => ({ ...f, note: e.target.value }))} placeholder="VD: giao hàng thứ 3, STK..." />
          </div>
          {supErr && <div className="err">{supErr}</div>}
        </Modal>
      )}

      {/* ===== Modal trả nợ Nhà phân phối ===== */}
      {payingSup && (
        <Modal
          title={`Trả nợ — ${payingSup.supplier.name}`}
          onClose={() => setPayingSup(null)}
          footer={
            <>
              <button className="btn ghost" onClick={() => setPayingSup(null)}>Hủy</button>
              <button className="btn green" onClick={doPaySupplier}>Xác nhận trả nợ</button>
            </>
          }
        >
          <div className="summary-box mb12">
            <div className="summary-row">
              <span>Nợ hiện tại phải trả</span>
              <b style={{ color: 'var(--red)' }}>{fmt(payingSup.supplier.debt)}</b>
            </div>
          </div>
          <div className="form-row mb12">
            <div>
              <label className="lbl">Số tiền trả (đ) *</label>
              <input className="field" type="number" min="1" max={payingSup.supplier.debt} autoFocus
                value={payingSup.amount}
                onChange={e => setPayingSup(p => ({ ...p, amount: e.target.value }))} />
            </div>
            <div>
              <label className="lbl">Ghi chú</label>
              <input className="field" value={payingSup.note}
                onChange={e => setPayingSup(p => ({ ...p, note: e.target.value }))} />
            </div>
          </div>
          <div className="hint">
            Nợ còn lại sau khi trả: <b>{fmt(Math.max(0, payingSup.supplier.debt - (Number(payingSup.amount) || 0)))}</b>
          </div>
        </Modal>
      )}

      {/* ===== Modal chi tiết nhập hàng & trả nợ NPP ===== */}
      {supDetail && (
        <Modal
          title={`Chi tiết NPP — ${supDetail.supplier.name}`}
          width={740}
          onClose={() => setSupDetail(null)}
          footer={
            <>
              <button className="btn ghost" onClick={() => setSupDetail(null)}>Đóng</button>
              {supDetail.supplier.debt > 0 && (
                <button className="btn green" onClick={() => setPayingSup({ supplier: supDetail.supplier, amount: supDetail.supplier.debt, note: 'Trả nợ nhập hàng' })}>
                  Trả nợ ({fmt(supDetail.supplier.debt)})
                </button>
              )}
            </>
          }
        >
          <div className="summary-box mb12">
            <div className="summary-row"><span>Nhà phân phối</span><b>{supDetail.supplier.name}{supDetail.supplier.phone ? ` · ${supDetail.supplier.phone}` : ''}</b></div>
            {supDetail.supplier.note && <div className="summary-row"><span>Ghi chú</span><span>{supDetail.supplier.note}</span></div>}
            <div className="summary-row"><span>Còn nợ NPP</span><b style={{ color: supDetail.supplier.debt > 0 ? 'var(--red)' : 'var(--green)' }}>{fmt(supDetail.supplier.debt || 0)}</b></div>
          </div>

          <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 8 }}>Lịch sử nhập hàng ({supDetail.moves.length})</div>
          {!supDetail.moves.length ? (
            <div className="hint mb12">Chưa có phiếu nhập nào từ nhà phân phối này.</div>
          ) : (
            <div className="table-wrap mb14" style={{ maxHeight: 220, overflowY: 'auto' }}>
              <table>
                <thead><tr><th>Ngày</th><th>Sản phẩm</th><th className="center">SL</th><th className="money">Tổng nhập</th><th className="money">Đã trả</th><th className="money">Ghi nợ</th></tr></thead>
                <tbody>
                  {supDetail.moves.map(m => (
                    <tr key={m.id}>
                      <td>{fmtDate(m.date)}</td>
                      <td>{m.productName}</td>
                      <td className="center">{num(m.qty)}</td>
                      <td className="money">{fmt(m.totalCost || 0)}</td>
                      <td className="money">{fmt(m.paidAmount || 0)}</td>
                      <td className="money" style={{ color: m.debtAmount > 0 ? 'var(--red)' : 'var(--muted)' }}>{fmt(m.debtAmount || 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {supDetail.payments.length > 0 && (
            <>
              <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 8 }}>Lịch sử trả nợ ({supDetail.payments.length})</div>
              <div className="table-wrap" style={{ maxHeight: 160, overflowY: 'auto' }}>
                <table>
                  <thead><tr><th>Ngày</th><th className="money">Số tiền trả</th><th>Ghi chú</th></tr></thead>
                  <tbody>
                    {supDetail.payments.map(p => (
                      <tr key={p.id}>
                        <td>{fmtDate(p.date)}</td>
                        <td className="money" style={{ color: 'var(--green)' }}>−{fmt(p.amount)}</td>
                        <td style={{ fontSize: 12, color: 'var(--muted)' }}>{p.note || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Modal>
      )}
    </>
  );
}
