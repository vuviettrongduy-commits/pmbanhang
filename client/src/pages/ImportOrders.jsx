/* ==========================================================================
   ImportOrders.jsx — Tạo đơn nhập hàng nhiều sản phẩm từ 1 Nhà phân phối
   - Chọn NPP 1 lần, chọn nhanh nhiều sản phẩm có sẵn (không phải nhập lại)
   - Hỗ trợ số lượng thập phân (kg, m, lít...), sửa giá nhập, ghi nợ NPP
   ========================================================================== */
import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import {
  fmt, fmtDate, num, roundQty, todayIso, productUnit, isDecimalUnit,
} from '../format';
import { Card, Badge, Modal, EmptyState, useToast } from '../components/ui';

const NEW_SUP_FORM = { name: '', phone: '', address: '', note: '' };
const STATUS_META = {
  paid: { tone: 'green', label: 'Đã trả đủ' },
  partial: { tone: 'amber', label: 'Trả một phần' },
  unpaid: { tone: 'red', label: 'Ghi nợ NPP' },
};

export default function ImportOrders({ data, reload, user }) {
  const toast = useToast();
  const [tab, setTab] = useState('create'); // 'create' | 'history'
  const [q, setQ] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [onlySupProducts, setOnlySupProducts] = useState(false);
  const [lines, setLines] = useState([]); // [{ productId, qty, qtyText, unitCost, unit }]
  const [paidAmount, setPaidAmount] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const [newSupModal, setNewSupModal] = useState(false);
  const [newSupForm, setNewSupForm] = useState(NEW_SUP_FORM);
  const [newSupErr, setNewSupErr] = useState('');
  const [savingSup, setSavingSup] = useState(false);

  const [orders, setOrders] = useState([]);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [detailOrder, setDetailOrder] = useState(null);

  const productMap = useMemo(() => new Map(data.products.map(p => [p.id, p])), [data.products]);
  const catMap = useMemo(() => new Map(data.categories.map(c => [c.id, c])), [data.categories]);
  const suppliers = data.suppliers || [];
  const selectedSup = useMemo(
    () => (supplierId ? suppliers.find(s => s.id === supplierId) || null : null),
    [suppliers, supplierId],
  );

  const loadOrders = async () => {
    setLoadingOrders(true);
    try {
      setOrders(await api.importOrders.list());
    } catch (e) {
      toast(e.message);
    } finally {
      setLoadingOrders(false);
    }
  };

  useEffect(() => {
    if (tab === 'history') loadOrders();
  }, [tab]);

  const filteredProducts = useMemo(() => {
    let arr = data.products;
    if (onlySupProducts && supplierId) {
      arr = arr.filter(p => Array.isArray(p.supplierIds) && p.supplierIds.includes(supplierId));
    }
    const k = q.trim().toLowerCase();
    if (!k) return arr;
    return arr.filter(p =>
      p.name.toLowerCase().includes(k) ||
      p.id.toLowerCase().includes(k) ||
      (p.brand || '').toLowerCase().includes(k));
  }, [data.products, onlySupProducts, supplierId, q]);

  const addLine = p => {
    const unit = productUnit(p, catMap);
    const step = isDecimalUnit(unit) ? 0.5 : 1;
    setLines(prev => {
      const found = prev.find(it => it.productId === p.id);
      if (found) {
        const next = roundQty(found.qty + step);
        return prev.map(it => it.productId === p.id ? { ...it, qty: next, qtyText: String(next) } : it);
      }
      return [...prev, { productId: p.id, qty: 1, qtyText: '1', unitCost: p.cost || 0, unit }];
    });
  };

  const setLineQtyText = (id, raw) => {
    const cleaned = String(raw).replace(',', '.');
    const parsed = parseFloat(cleaned);
    if (cleaned === '' || cleaned === '.' || cleaned.endsWith('.')) {
      setLines(prev => prev.map(it => it.productId === id ? { ...it, qtyText: cleaned, qty: Number.isFinite(parsed) ? parsed : 0 } : it));
      return;
    }
    if (!Number.isFinite(parsed)) return;
    setLines(prev => prev.map(it => it.productId === id ? { ...it, qty: roundQty(Math.max(0, parsed)), qtyText: cleaned } : it));
  };

  const stepLineQty = (id, sign) => {
    setLines(prev => prev.map(it => {
      if (it.productId !== id) return it;
      const dec = isDecimalUnit(it.unit);
      const step = dec ? 0.5 : 1;
      const min = dec ? 0.1 : 1;
      const next = roundQty(Math.max(min, (it.qty || 0) + sign * step));
      return { ...it, qty: next, qtyText: String(next) };
    }));
  };

  const blurLineQty = id => {
    setLines(prev => prev.map(it => {
      if (it.productId !== id) return it;
      const min = isDecimalUnit(it.unit) ? 0.5 : 1;
      const v = it.qty > 0 ? roundQty(it.qty) : min;
      return { ...it, qty: v, qtyText: String(v) };
    }));
  };

  const setLineCost = (id, val) => {
    const cost = Math.max(0, Math.round(Number(val) || 0));
    setLines(prev => prev.map(it => it.productId === id ? { ...it, unitCost: cost } : it));
  };

  const removeLine = id => setLines(prev => prev.filter(it => it.productId !== id));

  const totalCost = Math.round(lines.reduce((s, it) => s + it.unitCost * it.qty, 0));
  const paidVal = paidAmount === '' ? totalCost : Math.max(0, Math.min(totalCost, Math.round(Number(paidAmount) || 0)));
  const debtVal = Math.max(0, totalCost - paidVal);

  const saveOrder = async () => {
    setError('');
    if (!lines.length) { setError('Chưa chọn sản phẩm nào'); return; }
    if (lines.some(it => !(it.qty > 0))) { setError('Số lượng nhập của từng sản phẩm phải lớn hơn 0'); return; }
    if (debtVal > 0 && !supplierId) {
      setError('Đơn nhập ghi nợ cần chọn Nhà phân phối (hoặc bấm "+ NPP mới")');
      return;
    }
    setSaving(true);
    try {
      const created = await api.importOrders.create({
        supplierId,
        date: todayIso(),
        items: lines.map(it => ({ productId: it.productId, qty: it.qty, unit: it.unit, unitCost: it.unitCost })),
        paidAmount: paidVal,
        note,
        createdBy: user?.name || 'Quản trị viên',
      });
      toast(`Đã lưu đơn nhập ${created.id}${debtVal > 0 ? ` · Nợ NPP ${fmt(debtVal)}` : ''}`);
      setLines([]);
      setPaidAmount('');
      setNote('');
      await reload();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const createNewSupplier = async () => {
    setNewSupErr('');
    if (!newSupForm.name || newSupForm.name.trim().length < 2) {
      setNewSupErr('Tên nhà phân phối phải có ít nhất 2 ký tự');
      return;
    }
    setSavingSup(true);
    try {
      const created = await api.suppliers.create(newSupForm);
      await reload();
      setSupplierId(created.id);
      setNewSupModal(false);
      toast(`Đã thêm NPP "${created.name}"`);
    } catch (e) {
      setNewSupErr(e.message);
    } finally {
      setSavingSup(false);
    }
  };

  return (
    <>
      <div className="tabs mb14">
        <button className={tab === 'create' ? 'active' : ''} onClick={() => setTab('create')}>
          Tạo đơn nhập hàng
        </button>
        <button className={tab === 'history' ? 'active' : ''} onClick={() => setTab('history')}>
          Lịch sử đơn nhập
        </button>
      </div>

      {tab === 'create' ? (
        <div className="pos-layout">
          {/* CỘT TRÁI: CHỌN SẢN PHẨM CÓ SẴN */}
          <Card
            title="Chọn sản phẩm nhập kho"
            sub={`${filteredProducts.length} sản phẩm có sẵn · bấm để thêm vào đơn nhập`}
            right={
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                {supplierId && (
                  <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, color: 'var(--muted)' }}>
                    <input
                      type="checkbox"
                      checked={onlySupProducts}
                      onChange={e => setOnlySupProducts(e.target.checked)}
                    />
                    Chỉ SP của NPP này
                  </label>
                )}
                <input
                  className="field"
                  style={{ width: 220 }}
                  placeholder="Tìm mã, tên, hãng…"
                  value={q}
                  onChange={e => setQ(e.target.value)}
                />
              </div>
            }
          >
            {!filteredProducts.length ? (
              <EmptyState icon="📦" title="Không tìm thấy sản phẩm" desc="Thử bỏ bộ lọc hoặc thêm sản phẩm mới trong Quản lý sản phẩm." />
            ) : (
              <div className="pos-products">
                {filteredProducts.map(p => {
                  const unit = productUnit(p, catMap);
                  return (
                    <div
                      key={p.id}
                      className="prod-card"
                      onClick={() => addLine(p)}
                      title="Bấm để thêm vào đơn nhập"
                    >
                      <div className="pname">{p.name}</div>
                      <div className="pbrand">{p.brand || p.id}</div>
                      <div className="pprice">
                        {fmt(p.cost)}<span style={{ fontSize: 11, fontWeight: 500, color: 'var(--muted)' }}>/{unit}</span>
                      </div>
                      <div className="pstock">Tồn: {num(p.stock)} {unit}</div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          {/* CỘT PHẢI: PHIẾU NHẬP HÀNG */}
          <div className="pos-cart-col">
            <Card
              title="Đơn nhập hàng"
              right={
                <button className="btn ghost sm" onClick={() => setLines([])} disabled={!lines.length}>
                  Xóa hết
                </button>
              }
            >
              {/* Nhà phân phối */}
              <div className="mb12">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                  <label className="lbl" style={{ margin: 0 }}>Nhà phân phối *</label>
                  <button
                    type="button"
                    className="btn ghost sm"
                    onClick={() => { setNewSupForm(NEW_SUP_FORM); setNewSupErr(''); setNewSupModal(true); }}
                  >
                    ＋ NPP mới
                  </button>
                </div>
                <select className="field" value={supplierId} onChange={e => setSupplierId(e.target.value)}>
                  <option value="">-- Tự nhập (không ghi nợ) --</option>
                  {suppliers.map(s => (
                    <option key={s.id} value={s.id}>
                      {s.name}{s.phone ? ` (${s.phone})` : ''}{s.debt > 0 ? ` · Đang nợ ${fmt(s.debt)}` : ''}
                    </option>
                  ))}
                </select>
                {selectedSup && selectedSup.debt > 0 && (
                  <div className="hint" style={{ marginTop: 4 }}>
                    Nợ cũ với {selectedSup.name}: <b style={{ color: 'var(--red)' }}>{fmt(selectedSup.debt)}</b>
                  </div>
                )}
              </div>

              {/* Danh sách sản phẩm trong đơn nhập */}
              {!lines.length ? (
                <EmptyState icon="📥" title="Chọn sản phẩm bên trái để nhập hàng" />
              ) : (
                <div style={{ maxHeight: 340, overflowY: 'auto', marginBottom: 12 }}>
                  {lines.map(it => {
                    const p = productMap.get(it.productId);
                    if (!p) return null;
                    return (
                      <div className="cart-line" key={it.productId} style={{ alignItems: 'center' }}>
                        <div className="info">
                          <div className="nm">{p.name}</div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4 }}>
                            <span style={{ fontSize: 11, color: 'var(--muted)' }}>Giá nhập:</span>
                            <input
                              type="number"
                              min="0"
                              className="field"
                              style={{ width: 96, padding: '2px 6px', fontSize: 12, height: 26 }}
                              value={it.unitCost}
                              onChange={e => setLineCost(it.productId, e.target.value)}
                            />
                            <span style={{ fontSize: 11, color: 'var(--muted)' }}>/{it.unit}</span>
                          </div>
                        </div>
                        <div className="qty-box">
                          <button type="button" onClick={() => stepLineQty(it.productId, -1)}>−</button>
                          <input
                            value={it.qtyText}
                            onChange={e => setLineQtyText(it.productId, e.target.value)}
                            onBlur={() => blurLineQty(it.productId)}
                          />
                          <button type="button" onClick={() => stepLineQty(it.productId, 1)}>+</button>
                        </div>
                        <div style={{ width: 88, textAlign: 'right', fontWeight: 600, fontSize: 12.5 }}>
                          {fmt(Math.round(it.unitCost * it.qty))}
                        </div>
                        <button className="icon-btn" style={{ width: 26, height: 26 }} onClick={() => removeLine(it.productId)}>✕</button>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Thanh toán & ghi chú */}
              <div className="form-row mb12">
                <div>
                  <label className="lbl">Đã trả NPP (đ)</label>
                  <input
                    className="field"
                    type="number"
                    min="0"
                    placeholder={String(totalCost)}
                    value={paidAmount}
                    onChange={e => setPaidAmount(e.target.value)}
                  />
                  <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                    <button type="button" className="btn ghost sm" onClick={() => setPaidAmount('')}>Trả đủ</button>
                    <button type="button" className="btn ghost sm" onClick={() => setPaidAmount('0')}>Nợ hết</button>
                  </div>
                </div>
                <div>
                  <label className="lbl">Ghi chú đơn nhập</label>
                  <input
                    className="field"
                    value={note}
                    onChange={e => setNote(e.target.value)}
                    placeholder="VD: Giao đợt 1, hẹn cuối tháng…"
                  />
                </div>
              </div>

              <div className="summary-box mb12">
                <div className="summary-row"><span>Số mặt hàng</span><b>{lines.length}</b></div>
                <div className="summary-row total"><span>Tổng tiền nhập</span><span>{fmt(totalCost)}</span></div>
                <div className="summary-row"><span>Đã trả NPP</span><span>{fmt(paidVal)}</span></div>
                {debtVal > 0 && (
                  <div className="summary-row">
                    <span>Còn nợ NPP</span>
                    <b style={{ color: 'var(--red)' }}>{fmt(debtVal)}</b>
                  </div>
                )}
              </div>

              {debtVal > 0 && !supplierId && (
                <div className="hint mb12" style={{ color: 'var(--red)' }}>
                  Đơn nhập ghi nợ cần chọn Nhà phân phối hoặc bấm "+ NPP mới".
                </div>
              )}
              {error && <div className="err mb12">{error}</div>}

              <button
                className="btn green"
                style={{ width: '100%', padding: '12px' }}
                onClick={saveOrder}
                disabled={saving || !lines.length}
              >
                {saving ? 'Đang lưu…' : '✓ Lưu đơn nhập hàng'}
              </button>
            </Card>
          </div>
        </div>
      ) : (
        <Card title="Lịch sử đơn nhập hàng" sub={`${orders.length} đơn nhập`}>
          {loadingOrders ? (
            <div style={{ padding: 30, textAlign: 'center', color: 'var(--muted)' }}>Đang tải…</div>
          ) : !orders.length ? (
            <EmptyState icon="📥" title="Chưa có đơn nhập hàng nào" desc="Chuyển sang tab Tạo đơn nhập hàng để lập phiếu nhập nhiều sản phẩm." />
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Mã đơn</th><th>Ngày</th><th>Nhà phân phối</th>
                    <th className="center">Số SP</th><th className="money">Tổng tiền</th>
                    <th className="money">Đã trả</th><th className="money">Còn nợ</th>
                    <th>Trạng thái</th><th className="center">Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.map(o => {
                    const st = STATUS_META[o.status] || STATUS_META.paid;
                    return (
                      <tr key={o.id}>
                        <td><b>{o.id}</b></td>
                        <td>{fmtDate(o.date)}</td>
                        <td>
                          <b>{o.supplierName}</b>
                          {o.note && <div style={{ fontSize: 11, color: 'var(--muted)' }}>📝 {o.note}</div>}
                        </td>
                        <td className="center">{o.items.length}</td>
                        <td className="money">{fmt(o.totalCost)}</td>
                        <td className="money">{fmt(o.paidAmount)}</td>
                        <td className="money" style={{ color: o.debtAmount > 0 ? 'var(--red)' : 'var(--muted)' }}>
                          {fmt(o.debtAmount)}
                        </td>
                        <td><Badge tone={st.tone}>{st.label}</Badge></td>
                        <td className="center">
                          <button className="btn ghost sm" onClick={() => setDetailOrder(o)}>Xem</button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* Modal thêm nhanh NPP */}
      {newSupModal && (
        <Modal
          title="Thêm Nhà phân phối mới"
          onClose={() => setNewSupModal(false)}
          footer={
            <>
              <button className="btn ghost" onClick={() => setNewSupModal(false)}>Hủy</button>
              <button className="btn" onClick={createNewSupplier} disabled={savingSup}>
                {savingSup ? 'Đang lưu…' : 'Lưu & chọn NPP'}
              </button>
            </>
          }
        >
          <div className="mb12">
            <label className="lbl">Tên nhà phân phối *</label>
            <input className="field" autoFocus value={newSupForm.name}
              onChange={e => setNewSupForm(f => ({ ...f, name: e.target.value }))} placeholder="VD: Công ty Điện máy ABC" />
          </div>
          <div className="form-row mb12">
            <div>
              <label className="lbl">Điện thoại</label>
              <input className="field" value={newSupForm.phone}
                onChange={e => setNewSupForm(f => ({ ...f, phone: e.target.value }))} />
            </div>
            <div>
              <label className="lbl">Địa chỉ</label>
              <input className="field" value={newSupForm.address}
                onChange={e => setNewSupForm(f => ({ ...f, address: e.target.value }))} />
            </div>
          </div>
          <div className="mb12">
            <label className="lbl">Ghi chú</label>
            <input className="field" value={newSupForm.note}
              onChange={e => setNewSupForm(f => ({ ...f, note: e.target.value }))} />
          </div>
          {newSupErr && <div className="err">{newSupErr}</div>}
        </Modal>
      )}

      {/* Modal chi tiết đơn nhập */}
      {detailOrder && (
        <Modal
          title={`Đơn nhập hàng ${detailOrder.id}`}
          width={620}
          onClose={() => setDetailOrder(null)}
          footer={<button className="btn ghost" onClick={() => setDetailOrder(null)}>Đóng</button>}
        >
          <div className="summary-box mb12">
            <div className="summary-row"><span>Nhà phân phối</span><b>{detailOrder.supplierName}</b></div>
            <div className="summary-row"><span>Ngày nhập</span><span>{fmtDate(detailOrder.date)}</span></div>
            <div className="summary-row"><span>Người lập</span><span>{detailOrder.createdBy}</span></div>
            {detailOrder.note && <div className="summary-row"><span>Ghi chú</span><span>{detailOrder.note}</span></div>}
          </div>
          <div className="table-wrap mb12">
            <table>
              <thead>
                <tr><th>Sản phẩm</th><th className="center">SL</th><th className="money">Giá nhập</th><th className="money">Thành tiền</th></tr>
              </thead>
              <tbody>
                {detailOrder.items.map((it, idx) => (
                  <tr key={idx}>
                    <td>{it.name}</td>
                    <td className="center">{num(it.qty)} {it.unit}</td>
                    <td className="money">{fmt(it.unitCost)}</td>
                    <td className="money">{fmt(it.lineTotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="summary-box">
            <div className="summary-row total"><span>Tổng tiền nhập</span><span>{fmt(detailOrder.totalCost)}</span></div>
            <div className="summary-row"><span>Đã trả NPP</span><span>{fmt(detailOrder.paidAmount)}</span></div>
            {detailOrder.debtAmount > 0 && (
              <div className="summary-row"><span>Còn nợ NPP</span><b style={{ color: 'var(--red)' }}>{fmt(detailOrder.debtAmount)}</b></div>
            )}
          </div>
        </Modal>
      )}
    </>
  );
}
