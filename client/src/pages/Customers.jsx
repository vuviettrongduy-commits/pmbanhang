/* ==========================================================================
   Customers.jsx — Quản lý khách hàng, PHÂN LOẠI THEO GIÁ BÁN BUÔN / BÁN LẺ
   - Tab lọc: Tất cả / Bán lẻ / Bán buôn (kèm số lượng + doanh thu từng nhóm)
   - Thêm/sửa khách: chọn loại -> POS tự áp đúng mức giá
   ========================================================================== */
import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { fmt, num, fmtDate, custTypeLabel, downloadCsv } from '../format';
import { Card, Badge, Modal, EmptyState, useToast } from '../components/ui';

const EMPTY_FORM = { name: '', phone: '', address: '', type: 'retail', debt: 0, note: '' };
const INV_STATUS = {
  paid: { tone: 'green', label: 'Đã thanh toán' },
  partial: { tone: 'amber', label: 'Trả một phần' },
  unpaid: { tone: 'red', label: 'Ghi nợ' },
};

export default function Customers({ data, reload, isAdmin = false }) {
  const toast = useToast();
  const [list, setList] = useState([]);
  const [tab, setTab] = useState('all');
  const [q, setQ] = useState('');
  const [modal, setModal] = useState(null);   // null | {id?} form
  const [form, setForm] = useState(EMPTY_FORM);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(true);
  const [paying, setPaying] = useState(null);   // { customer, amount, note }
  const [debtDetail, setDebtDetail] = useState(null); // { customer, invoices, payments }
  const [payingInv, setPayingInv] = useState(null);   // { invoice, amount, note }

  const load = async () => {
    setLoading(true);
    try { setList(await api.customers.list()); } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  /* Số liệu tổng hợp cho 2 tab */
  const stats = useMemo(() => {
    const retail = list.filter(c => c.type !== 'wholesale');
    const whole = list.filter(c => c.type === 'wholesale');
    const sum = arr => arr.reduce((s, c) => s + (c.revenue || 0), 0);
    return {
      retail: { count: retail.length, revenue: sum(retail), debt: retail.reduce((s, c) => s + (c.debt || 0), 0) },
      wholesale: { count: whole.length, revenue: sum(whole), debt: whole.reduce((s, c) => s + (c.debt || 0), 0) },
    };
  }, [list]);

  const filtered = useMemo(() => {
    let arr = list;
    if (tab === 'debt') arr = arr.filter(c => (c.debt || 0) > 0);
    else if (tab !== 'all') arr = arr.filter(c => c.type === tab);
    const k = q.trim().toLowerCase();
    if (k) arr = arr.filter(c => c.name.toLowerCase().includes(k) || (c.phone || '').includes(k));
    return arr;
  }, [list, tab, q]);

  const openAdd = () => {
    setForm({ ...EMPTY_FORM, type: tab === 'wholesale' ? 'wholesale' : 'retail' });
    setErr('');
    setModal({ mode: 'add' });
  };

  const openEdit = c => {
    setForm({ name: c.name, phone: c.phone || '', address: c.address || '', type: c.type, debt: c.debt || 0, note: c.note || '' });
    setErr('');
    setModal({ mode: 'edit', id: c.id });
  };

  const submit = async () => {
    setErr('');
    if (!form.name || form.name.trim().length < 2) { setErr('Tên khách hàng phải có ít nhất 2 ký tự'); return; }
    try {
      if (modal.mode === 'add') {
        await api.customers.create(form);
        toast('Đã thêm khách hàng');
      } else {
        await api.customers.update(modal.id, form);
        toast('Đã cập nhật khách hàng');
      }
      setModal(null);
      await load();
      await reload();
    } catch (e) { setErr(e.message); }
  };

  const remove = async c => {
    if (!window.confirm(`Xóa khách hàng "${c.name}"?`)) return;
    try {
      await api.customers.remove(c.id);
      toast('Đã xóa khách hàng');
      await load();
    } catch (e) { toast(e.message); }
  };

  /* Thu nợ: giảm công nợ của khách (tự động trừ dần từ hóa đơn cũ nhất) */
  const doPay = async () => {
    const amount = Number(paying.amount) || 0;
    if (amount <= 0) { toast('Số tiền thu phải lớn hơn 0'); return; }
    try {
      const res = await api.customers.pay(paying.customer.id, { amount, note: paying.note });
      const allocCount = (res.allocations || []).length;
      toast(allocCount > 0
        ? `Đã thu ${fmt(amount)} của ${paying.customer.name} (cập nhật ${allocCount} hóa đơn)`
        : `Đã thu ${fmt(amount)} của ${paying.customer.name}`);
      const custId = paying.customer.id;
      setPaying(null);
      await load();
      await reload();
      if (debtDetail && debtDetail.customer.id === custId) {
        setDebtDetail(await api.customers.debtDetail(custId));
      }
    } catch (e) { toast(e.message); }
  };

  /* Xem chi tiết công nợ theo từng hóa đơn của khách */
  const openDebtDetail = async c => {
    try {
      setDebtDetail(await api.customers.debtDetail(c.id));
    } catch (e) { toast(e.message); }
  };

  /* Thu nợ trực tiếp trên 1 hóa đơn cụ thể */
  const doPayInvoice = async () => {
    const amount = Number(payingInv.amount) || 0;
    if (amount <= 0) { toast('Số tiền thu phải lớn hơn 0'); return; }
    try {
      await api.invoices.pay(payingInv.invoice.id, { amount, note: payingInv.note });
      toast(`Đã thu ${fmt(amount)} cho hóa đơn ${payingInv.invoice.id}`);
      const custId = debtDetail?.customer?.id;
      setPayingInv(null);
      await load();
      await reload();
      if (custId) setDebtDetail(await api.customers.debtDetail(custId));
    } catch (e) { toast(e.message); }
  };

  /* Xuất danh sách khách hàng ra CSV */
  const exportCsv = () => {
    const rows = [['Mã KH', 'Tên khách hàng', 'Điện thoại', 'Địa chỉ', 'Loại khách', 'Đơn hàng', 'Doanh thu', 'Công nợ']];
    filtered.forEach(c => rows.push([
      c.id, c.name, c.phone || '', c.address || '', custTypeLabel(c.type),
      c.orders || 0, c.revenue || 0, c.debt || 0,
    ]));
    downloadCsv(`khach-hang-${new Date().toISOString().slice(0, 10)}.csv`, rows);
    toast('Đã xuất CSV');
  };

  const debtCount = useMemo(() => list.filter(c => (c.debt || 0) > 0).length, [list]);

  const TABS = [
    { key: 'all', label: `Tất cả (${list.length})` },
    { key: 'debt', label: `Đang nợ (${debtCount})` },
    { key: 'retail', label: `Bán lẻ (${stats.retail.count})` },
    { key: 'wholesale', label: `Bán buôn (${stats.wholesale.count})` },
  ];

  return (
    <>
      {/* ===== Thẻ tổng hợp 2 loại khách ===== */}
      <div className="grid-2 mb14">
        <div className="card kpi">
          <div className="top">
            <span className="label">Khách bán lẻ</span>
            <span className="chip" style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}>◉</span>
          </div>
          <div className="value">{num(stats.retail.count)}</div>
          <div className="delta mute">Doanh thu {fmt(stats.retail.revenue)} · Nợ {fmt(stats.retail.debt)}</div>
        </div>
        <div className="card kpi">
          <div className="top">
            <span className="label">Khách bán buôn</span>
            <span className="chip" style={{ background: 'var(--purple-soft)', color: 'var(--purple)' }}>◈</span>
          </div>
          <div className="value">{num(stats.wholesale.count)}</div>
          <div className="delta mute">Doanh thu {fmt(stats.wholesale.revenue)} · Nợ {fmt(stats.wholesale.debt)}</div>
        </div>
      </div>

      <Card
        title="Danh sách khách hàng"
        sub="Loại khách quyết định mức giá áp dụng khi bán hàng"
        right={
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input className="field" style={{ width: 200 }} placeholder="Tìm tên / số điện thoại…"
              value={q} onChange={e => setQ(e.target.value)} />
            <button className="btn ghost" onClick={exportCsv}>⬇ CSV</button>
            <button className="btn" onClick={openAdd}>＋ Thêm khách</button>
          </div>
        }
      >
        <div className="tabs mb12">
          {TABS.map(t => (
            <button key={t.key} className={tab === t.key ? 'active' : ''} onClick={() => setTab(t.key)}>{t.label}</button>
          ))}
        </div>

        {loading ? (
          <div style={{ padding: 30, textAlign: 'center', color: 'var(--muted)' }}>Đang tải…</div>
        ) : !filtered.length ? (
          <EmptyState icon="👥" title="Chưa có khách hàng nào" desc="Bấm “Thêm khách” để tạo khách bán lẻ hoặc bán buôn." />
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Mã</th><th>Tên khách hàng</th><th>Điện thoại</th><th>Loại</th>
                  <th className="center">Đơn hàng</th><th className="money">Doanh thu</th>
                  <th className="money">Công nợ</th><th className="center">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(c => (
                  <tr key={c.id}>
                    <td style={{ color: 'var(--muted)' }}>{c.id}</td>
                    <td>
                      <b>{c.name}</b>
                      {c.address && <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{c.address}</div>}
                      {c.note && <div style={{ fontSize: 11.5, color: 'var(--primary)' }}>📝 {c.note}</div>}
                    </td>
                    <td>{c.phone || '—'}</td>
                    <td>
                      <Badge tone={c.type === 'wholesale' ? 'purple' : 'blue'}>{custTypeLabel(c.type)}</Badge>
                    </td>
                    <td className="center">{c.orders || 0}</td>
                    <td className="money">{fmt(c.revenue)}</td>
                    <td className="money" style={{ color: c.debt > 0 ? 'var(--red)' : 'var(--muted)' }}>
                      {fmt(c.debt)}
                      {c.debtInvoices > 0 && (
                        <div style={{ fontSize: 11, color: 'var(--muted)' }}>{c.debtInvoices} HĐ nợ</div>
                      )}
                    </td>
                    <td className="center">
                      <button className="btn ghost sm" onClick={() => openDebtDetail(c)}>HĐ &amp; Nợ</button>{' '}
                      {c.debt > 0 && (
                        <button className="btn ghost sm" onClick={() => setPaying({ customer: c, amount: c.debt, note: 'Thu nợ' })}>Thu nợ</button>
                      )}{' '}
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

      {/* ===== Modal thêm/sửa ===== */}
      {modal && (
        <Modal
          title={modal.mode === 'add' ? 'Thêm khách hàng' : 'Sửa khách hàng'}
          onClose={() => setModal(null)}
          footer={
            <>
              <button className="btn ghost" onClick={() => setModal(null)}>Hủy</button>
              <button className="btn" onClick={submit}>Lưu</button>
            </>
          }
        >
          <div className="mb12">
            <label className="lbl">Tên khách hàng *</label>
            <input className="field" value={form.name} autoFocus
              onChange={e => setForm(f => ({ ...f, name: e.target.value }))} placeholder="VD: Nguyễn Văn An" />
          </div>

          <div className="form-row mb12">
            <div>
              <label className="lbl">Điện thoại</label>
              <input className="field" value={form.phone}
                onChange={e => setForm(f => ({ ...f, phone: e.target.value }))} placeholder="09xx xxx xxx" />
            </div>
            <div>
              <label className="lbl">Loại khách (áp giá) *</label>
              <select className="field" value={form.type}
                onChange={e => setForm(f => ({ ...f, type: e.target.value }))}>
                <option value="retail">Bán lẻ — giá lẻ</option>
                <option value="wholesale">Bán buôn — giá sỉ</option>
              </select>
            </div>
          </div>

          <div className="mb12">
            <label className="lbl">Địa chỉ</label>
            <input className="field" value={form.address}
              onChange={e => setForm(f => ({ ...f, address: e.target.value }))} placeholder="Số nhà, đường, quận…" />
          </div>

          <div className="form-row mb12">
            <div>
              <label className="lbl">Công nợ hiện tại (đ)</label>
              <input className="field" type="number" value={form.debt}
                onChange={e => setForm(f => ({ ...f, debt: e.target.value }))} />
            </div>
            <div>
              <label className="lbl">Ghi chú</label>
              <input className="field" value={form.note}
                onChange={e => setForm(f => ({ ...f, note: e.target.value }))} placeholder="VD: lấy hàng thứ 2 hằng tuần" />
            </div>
          </div>

          <div className="hint">
            Khách <b>bán buôn</b> sẽ tự động được áp giá sỉ khi lập hóa đơn ở tab Bán hàng (POS).
          </div>

          {err && <div className="err">{err}</div>}
        </Modal>
      )}

      {/* ===== Modal thu nợ ===== */}
      {paying && (
        <Modal
          title={`Thu nợ — ${paying.customer.name}`}
          onClose={() => setPaying(null)}
          footer={
            <>
              <button className="btn ghost" onClick={() => setPaying(null)}>Hủy</button>
              <button className="btn green" onClick={doPay}>Xác nhận thu</button>
            </>
          }
        >
          <div className="summary-box mb12">
            <div className="summary-row">
              <span>Công nợ hiện tại</span>
              <b style={{ color: 'var(--red)' }}>{fmt(paying.customer.debt)}</b>
            </div>
            <div className="summary-row">
              <span>Loại khách</span>
              <span>{custTypeLabel(paying.customer.type)}</span>
            </div>
          </div>

          <div className="form-row mb12">
            <div>
              <label className="lbl">Số tiền thu (đ) *</label>
              <input className="field" type="number" min="1" max={paying.customer.debt} autoFocus
                value={paying.amount}
                onChange={e => setPaying(p => ({ ...p, amount: e.target.value }))} />
            </div>
            <div>
              <label className="lbl">Ghi chú</label>
              <input className="field" value={paying.note}
                onChange={e => setPaying(p => ({ ...p, note: e.target.value }))} />
            </div>
          </div>

          <div className="hint">
            Công nợ còn lại sau khi thu:{' '}
            <b>{fmt(Math.max(0, paying.customer.debt - (Number(paying.amount) || 0)))}</b>.{' '}
            Số tiền thu sẽ tự động trừ dần vào các hóa đơn còn nợ (từ cũ nhất đến mới nhất).
          </div>
        </Modal>
      )}

      {/* ===== Modal chi tiết hóa đơn & công nợ của khách ===== */}
      {debtDetail && (
        <Modal
          title={`Công nợ & Hóa đơn — ${debtDetail.customer.name}`}
          width={760}
          onClose={() => setDebtDetail(null)}
          footer={
            <>
              <button className="btn ghost" onClick={() => setDebtDetail(null)}>Đóng</button>
              {debtDetail.customer.debt > 0 && (
                <button
                  className="btn green"
                  onClick={() => setPaying({ customer: debtDetail.customer, amount: debtDetail.customer.debt, note: 'Thu nợ' })}
                >
                  Thu tổng nợ ({fmt(debtDetail.customer.debt)})
                </button>
              )}
            </>
          }
        >
          <div className="summary-box mb12">
            <div className="summary-row">
              <span>Khách hàng</span>
              <b>
                {debtDetail.customer.name}
                {debtDetail.customer.phone ? ` · ${debtDetail.customer.phone}` : ''}
              </b>
            </div>
            {debtDetail.customer.note && (
              <div className="summary-row">
                <span>Ghi chú</span>
                <span>{debtDetail.customer.note}</span>
              </div>
            )}
            <div className="summary-row">
              <span>Tổng công nợ hiện tại</span>
              <b style={{ color: debtDetail.customer.debt > 0 ? 'var(--red)' : 'var(--green)' }}>
                {fmt(debtDetail.customer.debt)}
              </b>
            </div>
          </div>

          <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 8 }}>
            Danh sách hóa đơn ({debtDetail.invoices.length})
          </div>
          {!debtDetail.invoices.length ? (
            <div className="hint mb12">Khách hàng chưa có hóa đơn nào.</div>
          ) : (
            <div className="table-wrap mb14" style={{ maxHeight: 280, overflowY: 'auto' }}>
              <table>
                <thead>
                  <tr>
                    <th>Mã HĐ</th>
                    <th>Ngày</th>
                    <th className="money">Tổng tiền</th>
                    <th className="money">Đã trả</th>
                    <th className="money">Còn nợ</th>
                    <th>Trạng thái</th>
                    <th className="center">Thu tiền</th>
                  </tr>
                </thead>
                <tbody>
                  {debtDetail.invoices.map(inv => {
                    const rem = Math.max(0, inv.total - Number(inv.customerPaid || 0));
                    const st = INV_STATUS[inv.status] || INV_STATUS.paid;
                    return (
                      <tr key={inv.id}>
                        <td>
                          <b>{inv.id}</b>
                          {inv.note && <div style={{ fontSize: 11, color: 'var(--muted)' }}>📝 {inv.note}</div>}
                        </td>
                        <td>{fmtDate(inv.date)}</td>
                        <td className="money">{fmt(inv.total)}</td>
                        <td className="money">{fmt(inv.customerPaid)}</td>
                        <td className="money" style={{ color: rem > 0 ? 'var(--red)' : 'var(--muted)' }}>
                          {fmt(rem)}
                        </td>
                        <td><Badge tone={st.tone}>{st.label}</Badge></td>
                        <td className="center">
                          {rem > 0 ? (
                            <button
                              className="btn ghost sm"
                              onClick={() => setPayingInv({ invoice: inv, amount: rem, note: `Thu nợ ${inv.id}` })}
                            >
                              Thu tiền
                            </button>
                          ) : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {debtDetail.payments.length > 0 && (
            <>
              <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 8 }}>
                Lịch sử thu nợ ({debtDetail.payments.length})
              </div>
              <div className="table-wrap" style={{ maxHeight: 180, overflowY: 'auto' }}>
                <table>
                  <thead>
                    <tr>
                      <th>Ngày</th>
                      <th className="money">Số tiền thu</th>
                      <th>Phân bổ hóa đơn</th>
                      <th>Ghi chú</th>
                    </tr>
                  </thead>
                  <tbody>
                    {debtDetail.payments.map(p => (
                      <tr key={p.id}>
                        <td>{fmtDate(p.date)}</td>
                        <td className="money" style={{ color: 'var(--green)' }}>+{fmt(p.amount)}</td>
                        <td style={{ fontSize: 12 }}>
                          {(p.allocations && p.allocations.length)
                            ? p.allocations.map(a => `${a.invoiceId} (${fmt(a.amount)})`).join(', ')
                            : (p.invoiceId || 'Thu nợ chung')}
                        </td>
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

      {/* ===== Modal thu nợ cho 1 hóa đơn cụ thể ===== */}
      {payingInv && (
        <Modal
          title={`Thu nợ hóa đơn ${payingInv.invoice.id}`}
          onClose={() => setPayingInv(null)}
          footer={
            <>
              <button className="btn ghost" onClick={() => setPayingInv(null)}>Hủy</button>
              <button className="btn green" onClick={doPayInvoice}>Xác nhận thu</button>
            </>
          }
        >
          <div className="summary-box mb12">
            <div className="summary-row"><span>Tổng hóa đơn</span><span>{fmt(payingInv.invoice.total)}</span></div>
            <div className="summary-row"><span>Đã trả trước đó</span><span>{fmt(payingInv.invoice.customerPaid)}</span></div>
            <div className="summary-row">
              <span>Còn nợ hóa đơn</span>
              <b style={{ color: 'var(--red)' }}>{fmt(payingInv.invoice.total - Number(payingInv.invoice.customerPaid || 0))}</b>
            </div>
          </div>

          <div className="form-row mb12">
            <div>
              <label className="lbl">Số tiền thu (đ) *</label>
              <input
                className="field"
                type="number"
                min="1"
                max={payingInv.invoice.total - Number(payingInv.invoice.customerPaid || 0)}
                autoFocus
                value={payingInv.amount}
                onChange={e => setPayingInv(p => ({ ...p, amount: e.target.value }))}
              />
            </div>
            <div>
              <label className="lbl">Ghi chú</label>
              <input
                className="field"
                value={payingInv.note}
                onChange={e => setPayingInv(p => ({ ...p, note: e.target.value }))}
              />
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
