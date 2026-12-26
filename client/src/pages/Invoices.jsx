/* ==========================================================================
   Invoices.jsx — Danh sách hóa đơn: xem, in (kèm VietQR), huỷ, xuất CSV
   ========================================================================== */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Calendar, Search, Download, Receipt, FileText, CheckCircle2, Clock, XCircle } from 'lucide-react';
import { api } from '../api';
import {
  fmt, num, fmtDate, rangeFromPreset, PRESET_LABEL, custTypeLabel,
  downloadCsv, vietQrUrl, docTienBangChu,
} from '../format';
import { Card, Badge, Modal, EmptyState, QrImage, useToast } from '../components/ui';

const PRESETS = ['all', 'today', 'last7', 'this_month', 'last_month', 'this_year'];

const STATUS = {
  paid: { tone: 'green', label: 'Đã thanh toán' },
  partial: { tone: 'amber', label: 'Trả một phần' },
  unpaid: { tone: 'red', label: 'Ghi nợ' },
  cancel: { tone: 'red', label: 'Đã huỷ' },
};

export default function Invoices({ settings = {}, customers = [], isAdmin = false }) {
  const toast = useToast();
  const [preset, setPreset] = useState('all');
  const [statusFilter, setStatusFilter] = useState('');
  const [q, setQ] = useState('');
  const [list, setList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState(null);   // hóa đơn đang xem
  const [printing, setPrinting] = useState(null); // hóa đơn đang in
  const [paying, setPaying] = useState(null);     // { invoice, amount, note }
  const [printSize, setPrintSize] = useState(() => localStorage.getItem('pmbanhang_print_size') || 'a4');

  const changePrintSize = sz => {
    setPrintSize(sz);
    localStorage.setItem('pmbanhang_print_size', sz);
  };

  const range = useMemo(() => rangeFromPreset(preset), [preset]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setList(await api.invoices.list({ ...range, q, status: statusFilter }));
    } catch (e) {
      toast(e.message);
    } finally {
      setLoading(false);
    }
  }, [range.from, range.to, q, statusFilter]);

  useEffect(() => {
    const t = setTimeout(load, 200);   // debounce ô tìm kiếm
    return () => clearTimeout(t);
  }, [load]);

  const totals = useMemo(() => {
    const active = list.filter(i => i.status !== 'cancel');
    return {
      count: active.length,
      revenue: active.reduce((s, i) => s + i.total, 0),
      debt: active.reduce((s, i) => s + Math.max(0, i.total - Number(i.customerPaid || 0)), 0),
    };
  }, [list]);

  const doPay = async () => {
    const amount = Number(paying.amount) || 0;
    if (amount <= 0) { toast('Số tiền thu phải lớn hơn 0'); return; }
    try {
      const res = await api.invoices.pay(paying.invoice.id, { amount, note: paying.note });
      toast(`Đã thu ${fmt(amount)} cho hóa đơn ${paying.invoice.id}`);
      setPaying(null);
      if (detail && detail.id === res.invoice.id) setDetail(res.invoice);
      load();
    } catch (e) { toast(e.message); }
  };

  const cancel = async inv => {
    if (!window.confirm(`Huỷ hóa đơn ${inv.id}? Hàng sẽ được hoàn lại kho.`)) return;
    try {
      await api.invoices.cancel(inv.id);
      toast('Đã huỷ hóa đơn, tồn kho được hoàn lại');
      setDetail(null);
      load();
    } catch (e) { toast(e.message); }
  };

  /* Xuất danh sách hóa đơn ra CSV */
  const exportCsv = () => {
    const rows = [['Mã HĐ', 'Khách hàng', 'Loại giá', 'Ngày', 'Số mặt hàng', 'Tổng tiền', 'Đã trả', 'Trạng thái']];
    list.forEach(i => rows.push([
      i.id, i.customer, custTypeLabel(i.custType), fmtDate(i.date),
      i.items.length, i.total, i.customerPaid, STATUS[i.status]?.label || i.status,
    ]));
    downloadCsv(`hoa-don-${new Date().toISOString().slice(0, 10)}.csv`, rows);
    toast('Đã xuất CSV');
  };

  return (
    <>
      <div className="card filter-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Calendar size={16} style={{ color: 'var(--primary)' }} />
          <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>Thời gian:</span>
        </div>
        <select className="field preset-select" value={preset} onChange={e => setPreset(e.target.value)}>
          {PRESETS.map(p => <option key={p} value={p}>{PRESET_LABEL[p]}</option>)}
        </select>
        <select className="field" style={{ width: 150 }} value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
          <option value="">Tất cả trạng thái</option>
          <option value="debt">Còn nợ</option>
          <option value="paid">Đã thanh toán</option>
          <option value="cancel">Đã huỷ</option>
        </select>
        <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
          <Search size={14} style={{ position: 'absolute', left: 10, color: 'var(--muted)', pointerEvents: 'none' }} />
          <input className="field" style={{ width: 250, paddingLeft: 32 }} placeholder="Tìm mã HĐ, khách, ghi chú, SP…"
            value={q} onChange={e => setQ(e.target.value)} />
        </div>
        <div className="grow" />
        <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>
          {totals.count} hóa đơn · tổng <b style={{ color: 'var(--text)' }}>{fmt(totals.revenue)}</b>
          {totals.debt > 0 && <> · nợ <b style={{ color: 'var(--red)' }}>{fmt(totals.debt)}</b></>}
        </span>
        <button className="btn ghost" onClick={exportCsv}>
          <Download size={14} />
          <span>Xuất CSV</span>
        </button>
      </div>

      <Card title="Hóa đơn bán" sub={`${list.length} bản ghi · hóa đơn đã huỷ tự xoá sau 7 ngày`}>
        {loading ? (
          <div style={{ padding: 30, textAlign: 'center', color: 'var(--muted)' }}>Đang tải…</div>
        ) : !list.length ? (
          <EmptyState icon="▧" title="Không có hóa đơn" desc="Thử đổi khoảng thời gian hoặc tạo hóa đơn mới ở tab Bán hàng." />
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Mã HĐ</th><th>Khách hàng</th><th>Loại</th><th>Ngày</th>
                  <th className="center">Mặt hàng</th>
                  <th className="money">Tổng tiền</th>
                  <th className="money">Đã trả</th>
                  <th className="money">Còn nợ</th>
                  <th>Trạng thái</th>
                  <th className="center">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {list.map(inv => {
                  const st = STATUS[inv.status] || STATUS.paid;
                  const rem = inv.status === 'cancel' ? 0 : Math.max(0, inv.total - Number(inv.customerPaid || 0));
                  return (
                    <tr key={inv.id} style={inv.status === 'cancel' ? { opacity: .55 } : undefined}>
                      <td><b>{inv.id}</b></td>
                      <td>
                        {inv.customer}
                        {inv.note && <div style={{ fontSize: 11, color: 'var(--muted)' }}>📝 {inv.note}</div>}
                      </td>
                      <td>
                        <Badge tone={inv.custType === 'wholesale' ? 'purple' : 'blue'}>
                          {custTypeLabel(inv.custType)}
                        </Badge>
                      </td>
                      <td>{fmtDate(inv.date)}</td>
                      <td className="center">{inv.items.length}</td>
                      <td className="money">{fmt(inv.total)}</td>
                      <td className="money">{fmt(inv.customerPaid)}</td>
                      <td className="money" style={{ color: rem > 0 ? 'var(--red)' : 'var(--muted)' }}>{fmt(rem)}</td>
                      <td><Badge tone={st.tone}>{st.label}</Badge></td>
                      <td className="center">
                        {rem > 0 && (
                          <button className="btn ghost sm" onClick={() => setPaying({ invoice: inv, amount: rem, note: `Thu nợ ${inv.id}` })}>Thu nợ</button>
                        )}{' '}
                        <button className="btn ghost sm" onClick={() => setDetail(inv)}>Xem</button>{' '}
                        <button className="btn ghost sm" onClick={() => setPrinting(inv)}>In</button>{' '}
                        {isAdmin && inv.status !== 'cancel' && (
                          <button className="btn ghost sm" onClick={() => cancel(inv)}>Huỷ</button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* ===== Chi tiết hóa đơn ===== */}
      {detail && (
        <Modal
          title={`Hóa đơn ${detail.id}`}
          width={600}
          onClose={() => setDetail(null)}
          footer={
            <>
              <button className="btn ghost" onClick={() => setDetail(null)}>Đóng</button>
              {detail.status !== 'cancel' && detail.total - Number(detail.customerPaid || 0) > 0 && (
                <button
                  className="btn green"
                  onClick={() => setPaying({
                    invoice: detail,
                    amount: detail.total - Number(detail.customerPaid || 0),
                    note: `Thu nợ ${detail.id}`,
                  })}
                >
                  Thu nợ ({fmt(detail.total - Number(detail.customerPaid || 0))})
                </button>
              )}
              <button className="btn" onClick={() => { setPrinting(detail); setDetail(null); }}>🖨 In hóa đơn</button>
            </>
          }
        >
          <div className="summary-box mb12">
            <div className="summary-row"><span>Khách hàng</span><b>{detail.customer}</b></div>
            <div className="summary-row"><span>Loại giá</span><span>{custTypeLabel(detail.custType)}</span></div>
            <div className="summary-row"><span>Ngày bán</span><span>{fmtDate(detail.date)}</span></div>
            <div className="summary-row"><span>Người lập</span><span>{detail.createdBy}</span></div>
            {detail.note && <div className="summary-row"><span>Ghi chú</span><span>{detail.note}</span></div>}
          </div>

          <div className="table-wrap mb12">
            <table>
              <thead>
                <tr><th>Sản phẩm</th><th className="center">SL</th><th className="money">Đơn giá</th><th className="money">Thành tiền</th></tr>
              </thead>
              <tbody>
                {detail.items.map((it, i) => (
                  <tr key={i}>
                    <td>{it.name}</td>
                    <td className="center">{num(it.qty)}{it.unit ? ` ${it.unit}` : ''}</td>
                    <td className="money">{fmt(it.price)}</td>
                    <td className="money">{fmt(Math.round(it.price * it.qty))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="summary-box">
            <div className="summary-row"><span>Tạm tính</span><span>{fmt(detail.subtotal)}</span></div>
            <div className="summary-row">
              <span>Chiết khấu</span>
              <span>−{fmt(detail.discountAmt + (detail.subtotal * detail.discountPct) / 100)}</span>
            </div>
            <div className="summary-row total"><span>Khách thanh toán</span><span>{fmt(detail.total)}</span></div>
            <div className="summary-row"><span>Đã trả</span><span>{fmt(detail.customerPaid)}</span></div>
            {detail.total - detail.customerPaid > 0 && (
              <div className="summary-row">
                <span>Còn nợ</span>
                <span style={{ color: 'var(--red)' }}>{fmt(detail.total - detail.customerPaid)}</span>
              </div>
            )}
          </div>
        </Modal>
      )}

      {/* ===== Bản in hóa đơn (có VietQR) ===== */}
      {printing && (
        <Modal
          title={`In hóa đơn ${printing.id}`}
          width={printSize === 'k80' ? 420 : 640}
          onClose={() => setPrinting(null)}
          footer={
            <>
              <div className="no-print" style={{ display: 'flex', gap: 6, marginRight: 'auto' }}>
                <button
                  type="button"
                  className={`btn sm ${printSize === 'a4' ? '' : 'ghost'}`}
                  onClick={() => changePrintSize('a4')}
                >
                  Khổ A4 / A5
                </button>
                <button
                  type="button"
                  className={`btn sm ${printSize === 'k80' ? '' : 'ghost'}`}
                  onClick={() => changePrintSize('k80')}
                >
                  Khổ K80 (80mm)
                </button>
              </div>
              <button className="btn ghost no-print" onClick={() => setPrinting(null)}>Đóng</button>
              <button className="btn no-print" onClick={() => window.print()}>🖨 In ngay</button>
            </>
          }
        >
          <div className={`print-area ${printSize === 'k80' ? 'k80' : ''}`}>
            {(() => {
              const cust = customers.find(c =>
                (printing.customerId && c.id === printing.customerId) || c.name === printing.customer
              );
              const discountTotal = Math.round(
                (printing.discountAmt || 0) + ((printing.subtotal || 0) * (printing.discountPct || 0)) / 100
              );
              const remaining = Math.max(0, printing.total - Number(printing.customerPaid || 0));
              const stLabel = (STATUS[printing.status] || STATUS.paid).label;
              const qrAmount = remaining > 0 ? remaining : printing.total;
              const qr = vietQrUrl(settings, qrAmount, printing.id);
              const isK80 = printSize === 'k80';
              const [y, m, d] = (printing.date || '').split('-');
              const dateText = y && m && d ? `Ngày ${d} tháng ${m} năm ${y}` : fmtDate(printing.date);

              return (
                <div className={isK80 ? 'inv-k80-wrap' : 'inv-sheet'}>
                  {/* Đầu trang: Tên cửa hàng | Tiêu đề đỏ | Số HĐ */}
                  <div className="inv-head">
                    <div className="inv-store">
                      <div className="shop-name">{settings.storeName || 'CỬA HÀNG'}</div>
                      <div className="shop-sub">
                        {settings.address && <div>Địa chỉ: {settings.address}</div>}
                        {settings.phone && <div>Điện thoại: {settings.phone}</div>}
                      </div>
                    </div>
                    <div className="inv-title-box">
                      <div className="inv-doc-title">HÓA ĐƠN BÁN HÀNG</div>
                      <div className="inv-doc-date">{dateText}</div>
                    </div>
                    <div className="inv-no-box">
                      <div>Số HĐ: <b className="inv-no-red">{printing.id}</b></div>
                      {printing.createdBy && <div className="inv-cashier">Thu ngân: {printing.createdBy}</div>}
                    </div>
                  </div>

                  {/* Khung thông tin Người bán (trái) & Người mua (phải) */}
                  <div className="inv-info-grid">
                    <div className="inv-info-col">
                      <div>Nơi bán: <b>{settings.storeName || 'CỬA HÀNG'}</b></div>
                      {settings.address && <div>Địa chỉ bán: {settings.address}</div>}
                      {settings.phone && <div>Điện thoại: {settings.phone}</div>}
                      {settings.accountNo && (
                        <div>
                          Thông tin TK: <b>{settings.accountNo}</b>
                          {settings.bankName ? ` - ${settings.bankName}` : ''}
                          {settings.accountName ? ` (${settings.accountName})` : ''}
                        </div>
                      )}
                    </div>
                    <div className="inv-info-col">
                      <div>Họ tên người mua: <b>{printing.customer}</b></div>
                      <div>Điện thoại: {cust?.phone || '—'}</div>
                      <div>Địa chỉ: {cust?.address || '—'}</div>
                      <div>
                        Hình thức: <b>{custTypeLabel(printing.custType)}</b> · Trạng thái: <b>{stLabel}</b>
                      </div>
                      {printing.note && <div>Ghi chú: <i>{printing.note}</i></div>}
                    </div>
                  </div>

                  {/* Bảng hàng hóa kẻ ô dọc/ngang chuẩn form hóa đơn */}
                  <table className="inv-table">
                    <thead>
                      <tr>
                        <th style={{ width: 34, textAlign: 'center' }}>STT</th>
                        <th style={{ textAlign: 'left' }}>Tên hàng hóa, dịch vụ</th>
                        <th style={{ width: 52, textAlign: 'center' }}>ĐVT</th>
                        <th style={{ width: 64, textAlign: 'center' }}>Số lượng</th>
                        <th style={{ width: 96, textAlign: 'right' }}>Đơn giá</th>
                        <th style={{ width: 108, textAlign: 'right' }}>Thành tiền</th>
                      </tr>
                    </thead>
                    <tbody>
                      {printing.items.map((it, i) => (
                        <tr key={i}>
                          <td style={{ textAlign: 'center' }}>{i + 1}</td>
                          <td>{it.name}</td>
                          <td style={{ textAlign: 'center' }}>{it.unit || 'cái'}</td>
                          <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>{num(it.qty)}</td>
                          <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{fmt(it.price)}</td>
                          <td style={{ textAlign: 'right', fontWeight: 600, whiteSpace: 'nowrap' }}>
                            {fmt(Math.round(it.price * it.qty))}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>

                  {/* Khung tổng tiền & Số tiền viết bằng chữ */}
                  <div className="inv-sum-section">
                    <div className="inv-sum-rows">
                      <div className="inv-sum-line">
                        <span>Cộng tiền hàng:</span>
                        <b>{fmt(printing.subtotal)}</b>
                      </div>
                      {discountTotal > 0 && (
                        <div className="inv-sum-line">
                          <span>Chiết khấu:</span>
                          <b>−{fmt(discountTotal)}</b>
                        </div>
                      )}
                      <div className="inv-sum-line grand">
                        <span>Tổng cộng tiền thanh toán:</span>
                        <b>{fmt(printing.total)}</b>
                      </div>
                      <div className="inv-sum-line">
                        <span>Khách đã thanh toán:</span>
                        <b>{fmt(printing.customerPaid)}</b>
                      </div>
                      {remaining > 0 && (
                        <div className="inv-sum-line debt">
                          <span>Còn nợ lại:</span>
                          <b>{fmt(remaining)}</b>
                        </div>
                      )}
                    </div>
                    <div className="inv-words">
                      Số tiền viết bằng chữ: <i><b>{docTienBangChu(printing.total)}</b></i>
                    </div>
                  </div>

                  {/* Chữ ký 2 bên + VietQR */}
                  <div className="inv-bottom-sign">
                    <div className="inv-sign-col">
                      <b>Bên mua</b>
                      <span>(Ký, ghi rõ họ tên)</span>
                    </div>

                    {qr && (
                      <div className="inv-qr-box">
                        <QrImage src={qr} size={76} />
                        <div className="inv-qr-info">
                          <b>VietQR chuyển khoản</b>
                          <div>{settings.bankId} · {settings.accountNo}</div>
                          <div>Số tiền: <b>{fmt(qrAmount)}</b></div>
                          <div>ND: <b>{printing.id}</b></div>
                        </div>
                      </div>
                    )}

                    <div className="inv-sign-col">
                      <b>Bên bán</b>
                      <span>(Ký, ghi rõ họ tên)</span>
                    </div>
                  </div>

                  {settings.footerNote && (
                    <div className="inv-footer">
                      {settings.footerNote}
                      <div>(Cần kiểm tra, đối chiếu khi lập, giao, nhận hóa đơn)</div>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        </Modal>
      )}
      {/* ===== Modal thu nợ theo hóa đơn ===== */}
      {paying && (
        <Modal
          title={`Thu nợ hóa đơn ${paying.invoice.id}`}
          onClose={() => setPaying(null)}
          footer={
            <>
              <button className="btn ghost" onClick={() => setPaying(null)}>Hủy</button>
              <button className="btn green" onClick={doPay}>Xác nhận thu</button>
            </>
          }
        >
          <div className="summary-box mb12">
            <div className="summary-row"><span>Khách hàng</span><b>{paying.invoice.customer}</b></div>
            <div className="summary-row"><span>Tổng hóa đơn</span><span>{fmt(paying.invoice.total)}</span></div>
            <div className="summary-row"><span>Đã trả</span><span>{fmt(paying.invoice.customerPaid)}</span></div>
            <div className="summary-row">
              <span>Còn nợ</span>
              <b style={{ color: 'var(--red)' }}>{fmt(paying.invoice.total - Number(paying.invoice.customerPaid || 0))}</b>
            </div>
          </div>

          <div className="form-row mb12">
            <div>
              <label className="lbl">Số tiền thu (đ) *</label>
              <input
                className="field"
                type="number"
                min="1"
                max={paying.invoice.total - Number(paying.invoice.customerPaid || 0)}
                autoFocus
                value={paying.amount}
                onChange={e => setPaying(p => ({ ...p, amount: e.target.value }))}
              />
            </div>
            <div>
              <label className="lbl">Ghi chú</label>
              <input
                className="field"
                value={paying.note}
                onChange={e => setPaying(p => ({ ...p, note: e.target.value }))}
              />
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
