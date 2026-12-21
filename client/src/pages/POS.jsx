/* ==========================================================================
   POS.jsx — Lập hóa đơn bán hàng
   ĐIỂM MỚI: giá bán tự động theo LOẠI KHÁCH HÀNG
   - Khách bán lẻ  -> dùng priceRetail
   - Khách bán buôn -> dùng priceWholesale (giá sỉ)
   - Có thể ghi đè loại giá bằng tay khi cần
   ========================================================================== */
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { fmt, num, roundQty, todayIso, custTypeLabel, productUnit, isDecimalUnit } from '../format';
import { Card, Badge, Modal, EmptyState, useToast } from '../components/ui';

const NEW_CUST_FORM = { name: '', phone: '', address: '', type: 'retail', note: '' };

export default function POS({ data, reload }) {
  const toast = useToast();
  const cartRef = useRef(null);   // dùng để cuộn xuống phần hóa đơn trên điện thoại
  const [custType, setCustType] = useState('retail');
  const [customerId, setCustomerId] = useState('');
  const [customerName, setCustomerName] = useState('Khách lẻ');
  const [q, setQ] = useState('');
  const [cart, setCart] = useState([]);          // [{productId, qty, price}]
  const [discountAmt, setDiscountAmt] = useState(0);
  const [discountPct, setDiscountPct] = useState(0);
  const [paid, setPaid] = useState('');
  const [invoiceNote, setInvoiceNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [cartInView, setCartInView] = useState(false);   // ẩn thanh giỏ nổi khi đã thấy hóa đơn
  const [newCustModal, setNewCustModal] = useState(false);
  const [newCustForm, setNewCustForm] = useState(NEW_CUST_FORM);
  const [newCustErr, setNewCustErr] = useState('');
  const [savingCust, setSavingCust] = useState(false);

  const productMap = useMemo(() => new Map(data.products.map(p => [p.id, p])), [data.products]);
  const catMap = useMemo(() => new Map(data.categories.map(c => [c.id, c])), [data.categories]);

  /* Theo dõi xem cột hóa đơn đã vào màn hình chưa.
     Đã thấy hóa đơn rồi thì ẩn thanh giỏ nổi đi để không che các ô nhập. */
  useEffect(() => {
    const el = cartRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      ([entry]) => setCartInView(entry.isIntersecting),
      { threshold: 0.15 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  /** Giá theo loại khách */
  const priceOf = (p, type = custType) => (type === 'wholesale' ? p.priceWholesale : p.priceRetail);

  /* Tìm sản phẩm theo mã / tên / hãng (không phân biệt dấu) */
  const filtered = useMemo(() => {
    const k = q.trim().toLowerCase();
    if (!k) return data.products;
    return data.products.filter(p =>
      p.name.toLowerCase().includes(k) ||
      p.id.toLowerCase().includes(k) ||
      (p.brand || '').toLowerCase().includes(k));
  }, [data.products, q]);

  /* Đổi khách hàng -> tự cập nhật loại giá + giá trong giỏ */
  const selectedCustomer = useMemo(
    () => (customerId ? data.customers.find(x => x.id === customerId) || null : null),
    [data.customers, customerId],
  );

  const applyCustomer = c => {
    if (!c) {
      setCustomerId('');
      setCustomerName('Khách lẻ');
      setCustType('retail');
      setCart(prev => prev.map(it => {
        const p = productMap.get(it.productId);
        return p ? { ...it, price: priceOf(p, 'retail') } : it;
      }));
      return;
    }
    setCustomerId(c.id);
    setCustomerName(c.name);
    const type = c.type === 'wholesale' ? 'wholesale' : 'retail';
    setCustType(type);
    setCart(prev => prev.map(it => {
      const p = productMap.get(it.productId);
      return p ? { ...it, price: priceOf(p, type) } : it;
    }));
  };

  const chooseCustomer = id => {
    if (!id) { applyCustomer(null); return; }
    const c = data.customers.find(x => x.id === id);
    applyCustomer(c || null);
  };

  const openNewCustomer = () => {
    setNewCustForm({ ...NEW_CUST_FORM, type: custType });
    setNewCustErr('');
    setNewCustModal(true);
  };

  const createNewCustomer = async () => {
    setNewCustErr('');
    if (!newCustForm.name || newCustForm.name.trim().length < 2) {
      setNewCustErr('Tên khách hàng phải có ít nhất 2 ký tự');
      return;
    }
    setSavingCust(true);
    try {
      const created = await api.customers.create(newCustForm);
      await reload();
      applyCustomer(created);
      setNewCustModal(false);
      toast(`Đã thêm khách "${created.name}"`);
    } catch (e) {
      setNewCustErr(e.message);
    } finally {
      setSavingCust(false);
    }
  };

  const changeCustType = type => {
    setCustType(type);
    setCart(prev => prev.map(it => {
      const p = productMap.get(it.productId);
      return p ? { ...it, price: priceOf(p, type) } : it;
    }));
  };

  const addToCart = p => {
    if (p.stock <= 0) { toast('Sản phẩm đã hết hàng'); return; }
    const unit = productUnit(p, catMap);
    const step = isDecimalUnit(unit) ? 0.5 : 1;
    setCart(prev => {
      const found = prev.find(it => it.productId === p.id);
      if (found) {
        const nextQty = roundQty(found.qty + step);
        if (nextQty > p.stock) { toast(`Chỉ còn ${num(p.stock)} ${unit} trong kho`); return prev; }
        return prev.map(it => it.productId === p.id ? { ...it, qty: nextQty, qtyText: String(nextQty) } : it);
      }
      const initQty = Math.min(p.stock, 1);
      return [...prev, { productId: p.id, qty: initQty, qtyText: String(initQty), price: priceOf(p), unit }];
    });
  };

  const setQtyText = (id, raw) => {
    const cleaned = String(raw).replace(',', '.');
    const p = productMap.get(id);
    const max = p ? p.stock : 0;
    const unit = p ? productUnit(p, catMap) : 'cái';
    const parsed = parseFloat(cleaned);
    if (cleaned === '' || cleaned === '.' || cleaned.endsWith('.')) {
      setCart(prev => prev.map(it => it.productId === id ? { ...it, qtyText: cleaned, qty: Number.isFinite(parsed) ? Math.min(max, parsed) : 0 } : it));
      return;
    }
    if (!Number.isFinite(parsed)) return;
    if (parsed > max) {
      toast(`Chỉ còn ${num(max)} ${unit} trong kho`);
      setCart(prev => prev.map(it => it.productId === id ? { ...it, qty: max, qtyText: String(max) } : it));
      return;
    }
    const v = roundQty(Math.max(0, parsed));
    setCart(prev => prev.map(it => it.productId === id ? { ...it, qty: v, qtyText: cleaned } : it));
  };

  const stepQty = (id, deltaSign) => {
    const p = productMap.get(id);
    const max = p ? p.stock : 0;
    const unit = p ? productUnit(p, catMap) : 'cái';
    const dec = isDecimalUnit(unit);
    const step = dec ? 0.5 : 1;
    const min = dec ? 0.1 : 1;
    setCart(prev => prev.map(it => {
      if (it.productId !== id) return it;
      const next = roundQty(Math.max(min, Math.min(max, (it.qty || 0) + deltaSign * step)));
      return { ...it, qty: next, qtyText: String(next) };
    }));
  };

  const pickQuickQty = (id, val) => {
    const p = productMap.get(id);
    const max = p ? p.stock : 0;
    const unit = p ? productUnit(p, catMap) : 'cái';
    const next = roundQty(Math.min(max, val));
    if (val > max) toast(`Chỉ còn ${num(max)} ${unit} trong kho`);
    setCart(prev => prev.map(it => it.productId === id ? { ...it, qty: next, qtyText: String(next) } : it));
  };

  const blurQty = id => {
    const p = productMap.get(id);
    const max = p ? p.stock : 0;
    const unit = p ? productUnit(p, catMap) : 'cái';
    const min = isDecimalUnit(unit) ? Math.min(max, 0.5) : Math.min(max, 1);
    setCart(prev => prev.map(it => {
      if (it.productId !== id) return it;
      const v = it.qty > 0 ? roundQty(Math.min(max, it.qty)) : min;
      return { ...it, qty: v, qtyText: String(v) };
    }));
  };

  const removeLine = id => setCart(prev => prev.filter(it => it.productId !== id));

  /* ===== TÍNH TIỀN ===== */
  const subtotal = Math.round(cart.reduce((s, it) => s + it.price * it.qty, 0));
  const costTotal = Math.round(cart.reduce((s, it) => s + (productMap.get(it.productId)?.cost || 0) * it.qty, 0));
  const discount = Math.min(subtotal, Number(discountAmt || 0) + (subtotal * Number(discountPct || 0)) / 100);
  const total = Math.max(0, Math.round(subtotal - discount));
  const profit = Math.round(total - costTotal);
  const paidValue = paid === '' ? total : Math.max(0, Math.min(total, Number(paid) || 0));
  const debtValue = Math.max(0, total - paidValue);
  const autoStatus = paidValue >= total ? 'paid' : (paidValue > 0 ? 'partial' : 'unpaid');
  const autoStatusMeta = autoStatus === 'paid'
    ? { tone: 'green', label: 'Đã thanh toán' }
    : autoStatus === 'partial'
      ? { tone: 'amber', label: 'Trả một phần' }
      : { tone: 'red', label: 'Ghi nợ' };

  const saveInvoice = async () => {
    setError('');
    if (!cart.length) { setError('Chưa chọn sản phẩm nào'); return; }
    if (cart.some(it => !(it.qty > 0))) { setError('Số lượng / khối lượng sản phẩm phải lớn hơn 0'); return; }
    if (debtValue > 0 && !customerId) {
      setError('Hóa đơn ghi nợ cần chọn khách hàng cụ thể hoặc bấm "+ Khách mới"');
      return;
    }
    setSaving(true);
    try {
      await api.invoices.create({
        customerId,
        customer: customerName,
        custType,
        date: todayIso(),
        items: cart.map(it => ({ productId: it.productId, qty: it.qty, unit: it.unit, price: it.price })),
        discountAmt: Number(discountAmt) || 0,
        discountPct: Number(discountPct) || 0,
        customerPaid: paidValue,
        note: invoiceNote,
      });
      toast('Đã lưu hóa đơn');
      setCart([]);
      setDiscountAmt(0);
      setDiscountPct(0);
      setPaid('');
      setInvoiceNote('');
      setCustomerId('');
      setCustomerName('Khách lẻ');
      setCustType('retail');
      await reload();     // cập nhật lại tồn kho & công nợ
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="pos-layout">
      {/* ============ CỘT TRÁI: CHỌN SẢN PHẨM ============ */}
      <Card
        title="Chọn sản phẩm"
        sub={`${filtered.length} sản phẩm · giá đang áp dụng: ${custTypeLabel(custType)}`}
        right={
          <input
            className="field"
            style={{ width: 240 }}
            placeholder="Tìm mã, tên, hãng…"
            value={q}
            onChange={e => setQ(e.target.value)}
          />
        }
      >
        {!filtered.length ? (
          <EmptyState icon="🔍" title="Không tìm thấy sản phẩm" desc="Thử từ khóa khác hoặc thêm sản phẩm mới trong tab Quản lý sản phẩm." />
        ) : (
          <div className="pos-products">
            {filtered.map(p => {
              const out = p.stock <= 0;
              const unit = productUnit(p, catMap);
              return (
                <div
                  key={p.id}
                  className={`prod-card ${out ? 'out' : ''}`}
                  onClick={() => !out && addToCart(p)}
                  title={out ? 'Hết hàng' : 'Bấm để thêm vào hóa đơn'}
                >
                  <div className="pname">{p.name}</div>
                  <div className="pbrand">{p.brand || catMap.get(p.cat)?.name || '—'}</div>
                  <div className="pprice">{fmt(priceOf(p))}<span style={{ fontSize: 11, fontWeight: 500, color: 'var(--muted)' }}>/{unit}</span></div>
                  <div className="pstock">Tồn: {num(p.stock)} {unit}</div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* ============ CỘT PHẢI: HÓA ĐƠN ============ */}
      <div ref={cartRef} className="pos-cart-col">
        <Card
          title="Hóa đơn hiện tại"
          right={<button className="btn ghost sm" onClick={() => setCart([])} disabled={!cart.length}>Xóa hết</button>}
        >
          {/* Khách hàng + loại giá */}
          <div className="mb12">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
              <label className="lbl" style={{ margin: 0 }}>Khách hàng *</label>
              <button type="button" className="btn ghost sm" onClick={openNewCustomer}>＋ Khách mới</button>
            </div>
            <select className="field" value={customerId} onChange={e => chooseCustomer(e.target.value)}>
              <option value="">Khách lẻ (không lưu công nợ)</option>
              {data.customers.map(c => (
                <option key={c.id} value={c.id}>
                  {c.name}{c.phone ? ` (${c.phone})` : ''} — {custTypeLabel(c.type)}{c.debt > 0 ? ` · Nợ ${fmt(c.debt)}` : ''}
                </option>
              ))}
            </select>
            {selectedCustomer && (selectedCustomer.debt > 0 || selectedCustomer.note) && (
              <div className="hint" style={{ marginTop: 4 }}>
                {selectedCustomer.debt > 0 && (
                  <span style={{ color: 'var(--red)', fontWeight: 600 }}>Nợ cũ: {fmt(selectedCustomer.debt)}</span>
                )}
                {selectedCustomer.debt > 0 && selectedCustomer.note && ' · '}
                {selectedCustomer.note && <span>Ghi chú: {selectedCustomer.note}</span>}
              </div>
            )}
          </div>

          <div className="mb12">
            <label className="lbl">Loại giá áp dụng</label>
            <select className="field" value={custType} onChange={e => changeCustType(e.target.value)}>
              <option value="retail">Bán lẻ (giá lẻ)</option>
              <option value="wholesale">Bán buôn (giá sỉ)</option>
            </select>
            <div className="hint">
              Tự chọn theo khách — sửa tay nếu khách đặc biệt.
            </div>
          </div>

          {/* Giỏ hàng */}
          {!cart.length ? (
            <EmptyState icon="🛒" title="Chọn sản phẩm bên trái để thêm vào giỏ" />
          ) : (
            <div style={{ maxHeight: 330, overflowY: 'auto', marginBottom: 12 }}>
              {cart.map(it => {
                const p = productMap.get(it.productId);
                if (!p) return null;
                const unit = it.unit || productUnit(p, catMap);
                const dec = isDecimalUnit(unit);
                return (
                  <div className="cart-line" key={it.productId}>
                    <div className="info">
                      <div className="nm">{p.name}</div>
                      <div className="pr">{fmt(it.price)}/{unit} · tồn {num(p.stock)} {unit}</div>
                      {dec && (
                        <div style={{ display: 'flex', gap: 4, marginTop: 4 }}>
                          {[0.5, 1, 2].map(v => (
                            <button
                              key={v}
                              type="button"
                              className="btn ghost sm"
                              style={{ padding: '1px 6px', fontSize: 10.5, height: 20 }}
                              onClick={() => pickQuickQty(it.productId, v)}
                            >
                              {v} {unit}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="qty-box">
                      <button type="button" onClick={() => stepQty(it.productId, -1)}>−</button>
                      <input
                        value={it.qtyText ?? String(it.qty)}
                        onChange={e => setQtyText(it.productId, e.target.value)}
                        onBlur={() => blurQty(it.productId)}
                      />
                      <button type="button" onClick={() => stepQty(it.productId, 1)}>+</button>
                    </div>
                    <div style={{ width: 92, textAlign: 'right', fontWeight: 600, fontSize: 12.5 }}>
                      {fmt(Math.round(it.price * it.qty))}
                    </div>
                    <button className="icon-btn" style={{ width: 26, height: 26 }} onClick={() => removeLine(it.productId)}>✕</button>
                  </div>
                );
              })}
            </div>
          )}

          {/* Chiết khấu + trạng thái */}
          <div className="form-row mb12">
            <div>
              <label className="lbl">Chiết khấu (đ)</label>
              <input className="field" type="number" min="0" value={discountAmt}
                onChange={e => setDiscountAmt(e.target.value)} />
            </div>
            <div>
              <label className="lbl">Chiết khấu (%)</label>
              <input className="field" type="number" min="0" max="100" value={discountPct}
                onChange={e => setDiscountPct(e.target.value)} />
            </div>
          </div>

          <div className="form-row mb12">
            <div>
              <label className="lbl">Khách thanh toán (đ)</label>
              <input className="field" type="number" min="0" placeholder={String(total)}
                value={paid} onChange={e => setPaid(e.target.value)} />
              <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                <button type="button" className="btn ghost sm" onClick={() => setPaid('')}>Trả đủ</button>
                <button type="button" className="btn ghost sm" onClick={() => setPaid('0')}>Nợ hết</button>
              </div>
            </div>
            <div>
              <label className="lbl">Trạng thái tự động</label>
              <div style={{ paddingTop: 8 }}>
                <Badge tone={autoStatusMeta.tone}>{autoStatusMeta.label}</Badge>
              </div>
              {debtValue > 0 && !customerId && (
                <div className="hint" style={{ color: 'var(--red)', marginTop: 6 }}>
                  Cần chọn khách hoặc bấm "+ Khách mới" để ghi nợ.
                </div>
              )}
            </div>
          </div>

          <div className="mb12">
            <label className="lbl">Ghi chú hóa đơn</label>
            <input
              className="field"
              value={invoiceNote}
              onChange={e => setInvoiceNote(e.target.value)}
              placeholder="VD: Hẹn cuối tuần trả, giao hàng buổi chiều…"
            />
          </div>

          {/* Tổng kết */}
          <div className="summary-box mb12">
            <div className="summary-row"><span>Tổng tiền hàng</span><span>{fmt(subtotal)}</span></div>
            <div className="summary-row"><span>Tổng giá vốn</span><span>{fmt(costTotal)}</span></div>
            <div className="summary-row"><span>Chiết khấu</span><span>−{fmt(discount)}</span></div>
            <div className="summary-row total"><span>Khách thanh toán</span><span>{fmt(total)}</span></div>
            <div className="summary-row"><span>Lợi nhuận</span><span className="profit">{fmt(profit)}</span></div>
            {paidValue < total && (
              <div className="summary-row"><span>Còn nợ</span><span style={{ color: 'var(--red)' }}>{fmt(total - paidValue)}</span></div>
            )}
          </div>

          {error && <div className="err mb12">{error}</div>}

          <button className="btn green" style={{ width: '100%', padding: '12px' }}
            onClick={saveInvoice} disabled={saving || !cart.length}>
            {saving ? 'Đang lưu…' : '✓ Lưu hóa đơn'}
          </button>

          <div style={{ marginTop: 10, display: 'flex', gap: 6, alignItems: 'center' }}>
            <Badge tone={custType === 'wholesale' ? 'purple' : 'blue'}>{custTypeLabel(custType)}</Badge>
            <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>
              {custType === 'wholesale' ? 'Đang bán theo giá buôn (giá sỉ)' : 'Đang bán theo giá lẻ niêm yết'}
            </span>
          </div>
        </Card>
      </div>

      {/* Thanh giỏ hàng nổi — chỉ hiện trên điện thoại (CSS ẩn ở desktop).
          Bấm vào để cuộn xuống phần "Hóa đơn hiện tại" mà không phải vuốt tay. */}
      {cart.length > 0 && !cartInView && (
        <button
          type="button"
          className="pos-cart-bar"
          onClick={() => cartRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
        >
          <span className="pcb-count">{cart.length} mặt hàng</span>
          <span className="pcb-total">{fmt(total)}</span>
          <span className="pcb-go">Xem giỏ →</span>
        </button>
      )}

      {/* Modal thêm nhanh khách hàng mới ngay tại POS */}
      {newCustModal && (
        <Modal
          title="Thêm khách hàng mới"
          onClose={() => setNewCustModal(false)}
          footer={
            <>
              <button className="btn ghost" onClick={() => setNewCustModal(false)}>Hủy</button>
              <button className="btn" onClick={createNewCustomer} disabled={savingCust}>
                {savingCust ? 'Đang lưu…' : 'Lưu & chọn vào đơn'}
              </button>
            </>
          }
        >
          <div className="mb12">
            <label className="lbl">Tên khách hàng *</label>
            <input
              className="field"
              autoFocus
              value={newCustForm.name}
              onChange={e => setNewCustForm(f => ({ ...f, name: e.target.value }))}
              placeholder="VD: Anh Hùng - Thợ điện"
            />
          </div>

          <div className="form-row mb12">
            <div>
              <label className="lbl">Số điện thoại</label>
              <input
                className="field"
                value={newCustForm.phone}
                onChange={e => setNewCustForm(f => ({ ...f, phone: e.target.value }))}
                placeholder="09xx xxx xxx"
              />
            </div>
            <div>
              <label className="lbl">Loại khách (áp giá)</label>
              <select
                className="field"
                value={newCustForm.type}
                onChange={e => setNewCustForm(f => ({ ...f, type: e.target.value }))}
              >
                <option value="retail">Bán lẻ — giá lẻ</option>
                <option value="wholesale">Bán buôn — giá sỉ</option>
              </select>
            </div>
          </div>

          <div className="mb12">
            <label className="lbl">Địa chỉ</label>
            <input
              className="field"
              value={newCustForm.address}
              onChange={e => setNewCustForm(f => ({ ...f, address: e.target.value }))}
              placeholder="Số nhà, đường, khu vực…"
            />
          </div>

          <div className="mb12">
            <label className="lbl">Ghi chú khách hàng</label>
            <input
              className="field"
              value={newCustForm.note}
              onChange={e => setNewCustForm(f => ({ ...f, note: e.target.value }))}
              placeholder="VD: Khách quen, hay lấy nợ cuối tháng trả…"
            />
          </div>

          {newCustErr && <div className="err">{newCustErr}</div>}
        </Modal>
      )}
    </div>
  );
}
