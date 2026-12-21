/* ==========================================================================
   Dashboard.jsx — Tổng quan cửa hàng Điện Gia Dụng
   - Biểu đồ Doanh thu theo ngày chuẩn tài chính với lưới tọa độ Y-axis & baseline
   - Cột bar có tỷ lệ cân đối, không bị kéo dãn thô, không có hộp xám bao quanh
   - Tooltip thích ứng cả Dark/Light mode, hiển thị chi tiết số tiền và tỷ trọng
   - Huy hiệu "Cao nhất" hiển thị an toàn, không bị cắt viền
   ========================================================================== */
import { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  TrendingUp,
  TrendingDown,
  DollarSign,
  ShoppingBag,
  Boxes,
  PieChart,
  BarChart2,
  Flame,
  AlertTriangle,
  Users,
  CreditCard,
  ArrowRight,
  Sparkles,
  ChevronRight,
  Award,
} from 'lucide-react';
import { api } from '../api';
import { fmt, num, fmtShort, fmtDate, rangeFromPreset, PRESET_LABEL, custTypeLabel } from '../format';
import { Card, Badge, Modal, EmptyState, useToast } from '../components/ui';
import Donut, { BarList } from '../components/Donut';

const PRESETS = ['today', 'yesterday', 'last7', 'this_month', 'last_month', 'this_year', 'all', 'custom'];

const QUICK_PRESETS = [
  { key: 'today', label: 'Hôm nay' },
  { key: 'last7', label: '7 ngày' },
  { key: 'this_month', label: 'Tháng này' },
  { key: 'all', label: 'Toàn bộ' },
];

/** Biểu đồ cột Doanh thu theo ngày — Thiết kế chuẩn tài chính kinh doanh */
function FinancialDayBars({ data = [] }) {
  const [hoveredDate, setHoveredDate] = useState(null);

  const max = Math.max(...data.map(d => d.value || 0), 1);
  const total = data.reduce((s, d) => s + (d.value || 0), 0);

  const bestDay = useMemo(() => {
    if (!data.length) return null;
    return [...data].sort((a, b) => b.value - a.value)[0]?.date;
  }, [data]);

  // Các vạch tham chiếu lưới trục Y
  const gridTicks = [
    { pct: 100, label: fmtShort(max) },
    { pct: 66, label: fmtShort(max * 0.66) },
    { pct: 33, label: fmtShort(max * 0.33) },
    { pct: 0, label: '0' },
  ];

  return (
    <div className="revenue-chart-wrapper">
      {/* Cột nhãn trục Y bên trái */}
      <div className="chart-y-axis">
        {gridTicks.map((t, idx) => (
          <span key={idx} className="y-tick-label">
            {t.label}
          </span>
        ))}
      </div>

      {/* Vùng vẽ biểu đồ */}
      <div className="chart-plot-area">
        {/* Lưới đường kẻ ngang mờ */}
        <div className="chart-grid-lines">
          {gridTicks.map((t, idx) => (
            <div
              key={idx}
              className="chart-grid-line"
              style={{ bottom: `${t.pct}%` }}
            />
          ))}
        </div>

        {/* Danh sách các cột Bar */}
        <div
          className="chart-bars-track"
          style={{
            justifyContent: data.length <= 5 ? 'center' : 'space-between',
            gap: data.length <= 5 ? '48px' : '12px',
          }}
        >
          {data.map((d, i) => {
            const heightPct = Math.max(4, Math.round((d.value / max) * 90));
            const isBest = d.date === bestDay && d.value > 0;
            const isHovered = hoveredDate === d.date;
            const pctOfTotal = total > 0 ? ((d.value / total) * 100).toFixed(1) : 0;

            return (
              <div
                key={d.date}
                className="chart-column"
                onMouseEnter={() => setHoveredDate(d.date)}
                onMouseLeave={() => setHoveredDate(null)}
              >
                {/* Tooltip nổi bật khi rê chuột */}
                {isHovered && (
                  <div className="chart-hover-card">
                    <div className="tip-date">{fmtDate(d.date)}</div>
                    <div className="tip-val">{fmt(d.value)}</div>
                    <div className="tip-sub">
                      Chiếm <b>{pctOfTotal}%</b> tổng doanh số
                    </div>
                  </div>
                )}

                {/* Huy hiệu ngày cao nhất */}
                {isBest && (
                  <div className="best-day-pill" title="Ngày có doanh thu cao nhất kỳ">
                    <Flame size={11} />
                    <span>Cao nhất</span>
                  </div>
                )}

                {/* Cột giá trị trực tiếp */}
                <div className="bar-val-top">{fmtShort(d.value)}</div>

                {/* Thanh Bar Gradient thực tế */}
                <div
                  className={`bar-pillar ${isBest ? 'is-best' : ''} ${isHovered ? 'is-hover' : ''}`}
                  style={{ height: `${heightPct}%` }}
                />

                {/* Nhãn ngày bên dưới */}
                <div className="bar-date-label">
                  {d.date.slice(8, 10)}/{d.date.slice(5, 7)}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export default function Dashboard({ data, onNavigate, isAdmin = true, reload }) {
  const toast = useToast();
  const [preset, setPreset] = useState(isAdmin ? 'all' : 'today');
  const [custom, setCustom] = useState({ from: '', to: '' });
  const [dash, setDash] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [tick, setTick] = useState(0);   // bam "Thu lai" -> tang len de goi lai API
  const [payingSup, setPayingSup] = useState(null); // { supplier, amount, note }

  const supDebtors = useMemo(
    () => (data.suppliers || []).filter(s => (s.debt || 0) > 0).sort((a, b) => b.debt - a.debt),
    [data.suppliers],
  );
  const totalSupDebt = useMemo(
    () => supDebtors.reduce((s, x) => s + (Number(x.debt) || 0), 0),
    [supDebtors],
  );

  const doPaySup = async () => {
    const amount = Number(payingSup.amount) || 0;
    if (amount <= 0) { toast('Số tiền trả phải lớn hơn 0'); return; }
    try {
      await api.suppliers.pay(payingSup.supplier.id, { amount, note: payingSup.note });
      toast(`Đã trả ${fmt(amount)} cho ${payingSup.supplier.name}`);
      setPayingSup(null);
      if (reload) await reload();
      setTick(t => t + 1);
    } catch (e) { toast(e.message); }
  };

  const range = useMemo(
    () => (preset === 'custom' ? custom : rangeFromPreset(preset)),
    [preset, custom]
  );

  useEffect(() => {
    let alive = true;
    setLoading(true);
    api
      .dashboard(range)
      .then(d => {
        if (alive) {
          setDash(d);
          setErr('');
        }
      })
      .catch(e => {
        if (alive) setErr(e.message);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [range.from, range.to, tick]);

  const k = dash?.kpi;
  const noOrders = (k?.orders || 0) === 0;

  const rangeLabel =
    preset === 'custom'
      ? `${range.from ? fmtDate(range.from) : '…'} → ${range.to ? fmtDate(range.to) : '…'}`
      : PRESET_LABEL[preset];

  /* Tỷ trọng doanh thu bán lẻ / bán buôn cho thanh ngang */
  const custTypeRows = dash
    ? [
        {
          name: `Khách lẻ (${dash.byCustType.retail.orders} đơn)`,
          value: dash.byCustType.retail.revenue,
        },
        {
          name: `Khách sỉ (${dash.byCustType.wholesale.orders} đơn)`,
          value: dash.byCustType.wholesale.revenue,
        },
      ]
    : [];

  const maxTopProductRevenue = Math.max(
    ...(dash?.topProducts?.map(p => p.revenue) || [1]),
    1
  );

  /* Chế độ Tổng quan tối giản cho Quản lý (mobile): ẩn Lợi nhuận, Giá trị tồn kho & biểu đồ nặng */
  if (!isAdmin) {
    const debtors = (data.customers || [])
      .filter(c => c.debt > 0)
      .sort((a, b) => b.debt - a.debt)
      .slice(0, 5);

    return (
      <>
        <div className="card filter-bar">
          <div className="filter-presets">
            {QUICK_PRESETS.map(qp => (
              <button
                key={qp.key}
                type="button"
                className={`filter-preset-btn ${preset === qp.key ? 'active' : ''}`}
                onClick={() => setPreset(qp.key)}
              >
                {qp.label}
              </button>
            ))}
          </div>
          <div className="grow" />
          <Badge tone="blue" dot>{num(k?.orders)} đơn</Badge>
        </div>

        <div className="kpi-grid">
          <div className="card kpi">
            <div className="top">
              <span className="label">Doanh thu</span>
              <span className="chip" style={{ background: 'var(--primary-soft)', color: 'var(--primary)', border: '1px solid var(--primary-border)' }}>
                <DollarSign size={18} strokeWidth={2.5} />
              </span>
            </div>
            <div className="value">{fmt(k?.revenue)}</div>
            <div className="delta up">
              <TrendingUp size={13} />
              <span>Đã thu: {fmt(k?.collected)}</span>
            </div>
          </div>

          <div className="card kpi">
            <div className="top">
              <span className="label">Số đơn hàng</span>
              <span className="chip" style={{ background: 'var(--amber-soft)', color: 'var(--amber)', border: '1px solid var(--amber-border)' }}>
                <ShoppingBag size={18} strokeWidth={2.5} />
              </span>
            </div>
            <div className="value">{num(k?.orders)}</div>
            <div className="delta mute"><span>trong {rangeLabel}</span></div>
          </div>

          <div className="card kpi" style={{ cursor: 'pointer' }} onClick={() => onNavigate('customers')}>
            <div className="top">
              <span className="label">Khách đang nợ</span>
              <span className="chip" style={{ background: 'var(--red-soft)', color: 'var(--red)', border: '1px solid var(--red-border)' }}>
                <CreditCard size={18} strokeWidth={2.5} />
              </span>
            </div>
            <div className="value" style={{ color: k?.debt > 0 ? 'var(--red)' : 'var(--text)' }}>{fmt(k?.debt)}</div>
            <div className="delta mute"><span>{k?.debtorCount || 0} khách đang nợ</span></div>
          </div>

          <div className="card kpi" style={{ cursor: 'pointer' }} onClick={() => onNavigate('products')}>
            <div className="top">
              <span className="label">SP sắp hết</span>
              <span className="chip" style={{ background: 'var(--amber-soft)', color: 'var(--amber)', border: '1px solid var(--amber-border)' }}>
                <AlertTriangle size={18} strokeWidth={2.5} />
              </span>
            </div>
            <div className="value">{num(k?.lowStock || 0)}</div>
            <div className="delta mute"><span>≤ {data.settings.lowStockThreshold || 5} đơn vị</span></div>
          </div>
        </div>

        <div className="grid-2">
          <Card
            title="Nợ Nhà phân phối (Shop nợ)"
            sub={`${supDebtors.length} NPP · Tổng ${fmt(totalSupDebt)}`}
            icon={CreditCard}
            right={<button className="btn ghost sm" onClick={() => onNavigate('products')}>QL Kho</button>}
          >
            {!supDebtors.length ? (
              <EmptyState icon={<CreditCard size={24} style={{ color: 'var(--green)' }} />} title="Shop không nợ NPP nào" />
            ) : (
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Nhà phân phối</th><th className="money">Shop nợ</th><th className="center">Thao tác</th></tr></thead>
                  <tbody>
                    {supDebtors.slice(0, 5).map(s => (
                      <tr key={s.id}>
                        <td>
                          <b>{s.name}</b>
                          {s.phone && <div style={{ fontSize: 11, color: 'var(--muted)' }}>{s.phone}</div>}
                        </td>
                        <td className="money" style={{ color: 'var(--red)', fontWeight: 700 }}>{fmt(s.debt)}</td>
                        <td className="center">
                          <button className="btn ghost sm" onClick={() => setPayingSup({ supplier: s, amount: s.debt, note: 'Trả nợ nhập hàng' })}>Trả nợ</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card
            title="Khách hàng đang nợ"
            sub={`${k?.debtorCount || 0} khách`}
            icon={CreditCard}
            right={<button className="btn ghost sm" onClick={() => onNavigate('customers')}>Thu nợ</button>}
          >
            {!debtors.length ? (
              <EmptyState icon={<CreditCard size={24} style={{ color: 'var(--green)' }} />} title="Không có nợ tồn đọng" />
            ) : (
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Khách hàng</th><th className="money">Còn nợ</th></tr></thead>
                  <tbody>
                    {debtors.map(c => (
                      <tr key={c.id}>
                        <td>
                          <b>{c.name}</b>
                          {c.phone && <div style={{ fontSize: 11, color: 'var(--muted)' }}>{c.phone}</div>}
                        </td>
                        <td className="money" style={{ color: 'var(--red)', fontWeight: 700 }}>{fmt(c.debt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card
            title="Sản phẩm sắp hết"
            sub={`Tồn ≤ ${data.settings.lowStockThreshold || 5}`}
            icon={AlertTriangle}
            right={<button className="btn ghost sm" onClick={() => onNavigate('products')}>Xem kho</button>}
          >
            {!dash?.lowStockList?.length ? (
              <EmptyState icon={<Boxes size={24} style={{ color: 'var(--green)' }} />} title="Tồn kho an toàn" />
            ) : (
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Sản phẩm</th><th className="center">Tồn</th></tr></thead>
                  <tbody>
                    {dash.lowStockList.slice(0, 6).map(p => (
                      <tr key={p.id}>
                        <td><b>{p.name}</b></td>
                        <td className="center" style={{ color: p.stock === 0 ? 'var(--red)' : 'var(--amber)', fontWeight: 700 }}>
                          {num(p.stock)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>

        {payingSup && (
          <Modal
            title={`Trả nợ NPP — ${payingSup.supplier.name}`}
            onClose={() => setPayingSup(null)}
            footer={
              <>
                <button className="btn ghost" onClick={() => setPayingSup(null)}>Hủy</button>
                <button className="btn green" onClick={doPaySup}>Xác nhận trả nợ</button>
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
      </>
    );
  }

  return (
    <>
      {/* ============ THANH LỌC THỜI GIAN ============ */}
      <div className="card filter-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Calendar size={16} style={{ color: 'var(--primary)' }} />
          <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>Thời gian:</span>
        </div>

        {/* Nút lọc nhanh */}
        <div className="filter-presets">
          {QUICK_PRESETS.map(qp => (
            <button
              key={qp.key}
              type="button"
              className={`filter-preset-btn ${preset === qp.key ? 'active' : ''}`}
              onClick={() => setPreset(qp.key)}
            >
              {qp.label}
            </button>
          ))}
        </div>

        {/* Dropdown chỉ hiện các khoảng mở rộng để không trùng với nút nhanh */}
        <select
          className="field preset-select"
          value={['yesterday', 'last_month', 'this_year', 'custom'].includes(preset) ? preset : ''}
          onChange={e => e.target.value && setPreset(e.target.value)}
        >
          <option value="" disabled>Khoảng khác…</option>
          {['yesterday', 'last_month', 'this_year', 'custom'].map(p => (
            <option key={p} value={p}>
              {PRESET_LABEL[p]}
            </option>
          ))}
        </select>

        {preset === 'custom' && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 12, color: 'var(--muted)' }}>Từ</span>
            <input
              type="date"
              className="field"
              style={{ width: 145 }}
              value={custom.from}
              onChange={e => setCustom(c => ({ ...c, from: e.target.value }))}
            />
            <span style={{ fontSize: 12, color: 'var(--muted)' }}>Đến</span>
            <input
              type="date"
              className="field"
              style={{ width: 145 }}
              value={custom.to}
              onChange={e => setCustom(c => ({ ...c, to: e.target.value }))}
            />
          </div>
        )}

        <div className="grow" />

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 12.5,
            color: 'var(--muted)',
            background: 'var(--bg-subtle)',
            padding: '5px 12px',
            borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--line-subtle)',
          }}
        >
          <span>Đang xem:</span>
          <b style={{ color: 'var(--text)' }}>{rangeLabel}</b>
          <span>·</span>
          <b style={{ color: 'var(--primary)' }}>{k?.orders || 0} đơn hàng</b>
        </div>
      </div>

      {err && (
        <div
          className="card mb14"
          style={{
            padding: '12px 16px',
            borderColor: 'var(--red-border)',
            background: 'var(--red-soft)',
            color: 'var(--red)',
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <AlertTriangle size={16} style={{ flexShrink: 0 }} />
          <span style={{ flex: 1, minWidth: 180 }}>
            Lỗi tải dữ liệu dashboard: {err}
          </span>
          <button className="btn sm" onClick={() => setTick(t => t + 1)}>
            Thử lại
          </button>
        </div>
      )}

      {/* ============ 4 THẺ CHỈ SỐ KPI CHÍNH ============ */}
      <div className="kpi-grid">
        {/* Doanh thu */}
        <div className="card kpi">
          <div className="top">
            <span className="label">Doanh thu</span>
            <span
              className="chip"
              style={{
                background: 'var(--primary-soft)',
                color: 'var(--primary)',
                border: '1px solid var(--primary-border)',
              }}
            >
              <DollarSign size={18} strokeWidth={2.5} />
            </span>
          </div>
          <div className="value">{fmt(k?.revenue)}</div>
          <div className="delta up">
            <TrendingUp size={13} />
            <span>Đã thu: {fmt(k?.collected)}</span>
          </div>
        </div>

        {/* Lợi nhuận */}
        <div className="card kpi">
          <div className="top">
            <span className="label">Lợi nhuận gộp</span>
            <span
              className="chip"
              style={{
                background: 'var(--green-soft)',
                color: 'var(--green)',
                border: '1px solid var(--green-border)',
              }}
            >
              <TrendingUp size={18} strokeWidth={2.5} />
            </span>
          </div>
          <div className="value">{fmt(k?.profit)}</div>
          <div className={`delta ${k?.revenue ? 'up' : 'mute'}`}>
            {k?.revenue ? (
              <>
                <TrendingUp size={13} />
                <span>Tỷ suất {((k.profit / k.revenue) * 100).toFixed(1)}%</span>
              </>
            ) : (
              <span>Chưa có doanh số</span>
            )}
          </div>
        </div>

        {/* Đơn hàng */}
        <div className="card kpi">
          <div className="top">
            <span className="label">Số đơn hàng</span>
            <span
              className="chip"
              style={{
                background: 'var(--amber-soft)',
                color: 'var(--amber)',
                border: '1px solid var(--amber-border)',
              }}
            >
              <ShoppingBag size={18} strokeWidth={2.5} />
            </span>
          </div>
          <div className="value">{num(k?.orders)}</div>
          <div className="delta mute">
            <span>trong {rangeLabel}</span>
          </div>
        </div>

        {/* Giá trị tồn kho */}
        <div className="card kpi">
          <div className="top">
            <span className="label">Giá trị tồn kho</span>
            <span
              className="chip"
              style={{
                background: 'var(--red-soft)',
                color: 'var(--red)',
                border: '1px solid var(--red-border)',
              }}
            >
              <Boxes size={18} strokeWidth={2.5} />
            </span>
          </div>
          <div className="value">{fmt(k?.stockValue)}</div>
          <div className="delta down">
            <AlertTriangle size={13} />
            <span>{k?.lowStock || 0} sản phẩm sắp hết</span>
          </div>
        </div>
      </div>

      {/* ============ HÀNG 1: DOANH THU THEO NGÀY (7) + DANH MỤC (5) ============ */}
      <div className="grid-7-5 mb14">
        <Card
          title="Doanh thu theo ngày"
          sub={rangeLabel}
          icon={BarChart2}
          right={
            <Badge tone="blue" dot>
              {dash?.byDay.length || 0} ngày có đơn
            </Badge>
          }
        >
          {!dash?.byDay.length ? (
            <EmptyState
              icon={<Calendar size={28} />}
              title="Chưa có doanh thu trong khoảng này"
              desc="Hãy chọn khoảng thời gian khác hoặc tạo hóa đơn mới ở màn hình Bán hàng (POS)."
            />
          ) : (
            <FinancialDayBars data={dash.byDay} />
          )}
        </Card>

        {/* Doanh thu theo danh mục */}
        <Card
          title="Doanh thu theo danh mục"
          sub={`Đang lọc: ${rangeLabel}`}
          icon={PieChart}
          right={
            noOrders ? null : (
              <Badge tone="blue" dot>
                {dash?.byCategory.length} ngành hàng
              </Badge>
            )
          }
        >
          {loading ? (
            <div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>
              Đang tổng hợp dữ liệu…
            </div>
          ) : noOrders ? (
            <EmptyState
              icon={<PieChart size={28} />}
              title="Chưa có đơn hàng trong khoảng này"
              desc={`Không tìm thấy hóa đơn nào trong "${rangeLabel}". Hãy chuyển sang "Toàn bộ thời gian" để xem tất cả.`}
              action={
                <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                  <button className="btn sm" onClick={() => setPreset('all')}>
                    Xem toàn bộ thời gian
                  </button>
                  <button className="btn ghost sm" onClick={() => onNavigate('pos')}>
                    Tạo hóa đơn
                  </button>
                </div>
              }
            />
          ) : (
            <Donut data={dash.byCategory} centerLabel="Tổng doanh thu" />
          )}
        </Card>
      </div>

      {/* ============ HÀNG 2: TOP SẢN PHẨM BÁN CHẠY + LOẠI KHÁCH ============ */}
      <div className="grid-2 mb14">

        {/* Top sản phẩm bán chạy */}
        <Card
          title="Top sản phẩm bán chạy"
          sub={`Đang lọc: ${rangeLabel}`}
          icon={Flame}
          right={
            <button
              className="btn ghost sm"
              style={{ fontSize: 11.5 }}
              onClick={() => onNavigate('products')}
            >
              Xem tất cả SP
            </button>
          }
        >
          {!dash?.topProducts.length ? (
            <EmptyState
              icon={<ShoppingBag size={28} />}
              title="Chưa có dữ liệu bán hàng"
              desc="Bán hàng ở tab POS để xem danh sách thiết bị điện máy bán chạy nhất."
            />
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th style={{ width: 36 }}>#</th>
                    <th>Thiết bị / Sản phẩm</th>
                    <th className="center" style={{ width: 80 }}>Đã bán</th>
                    <th className="money">Doanh thu</th>
                  </tr>
                </thead>
                <tbody>
                  {dash.topProducts.map((p, i) => {
                    const rankClass =
                      i === 0
                        ? 'rank-1'
                        : i === 1
                        ? 'rank-2'
                        : i === 2
                        ? 'rank-3'
                        : 'rank-other';

                    const pct = Math.max(4, (p.revenue / maxTopProductRevenue) * 100);

                    return (
                      <tr key={p.id}>
                        <td>
                          <span className={`rank-badge ${rankClass}`}>{i + 1}</span>
                        </td>
                        <td>
                          <div style={{ fontWeight: 650, color: 'var(--text)' }}>{p.name}</div>
                          {/* Thanh tỷ lệ thị phần */}
                          <div
                            style={{
                              width: '100%',
                              maxWidth: 160,
                              height: 3,
                              background: 'var(--bg-subtle)',
                              borderRadius: 2,
                              marginTop: 4,
                              overflow: 'hidden',
                            }}
                          >
                            <div
                              style={{
                                width: `${pct}%`,
                                height: '100%',
                                background: i === 0 ? '#3b82f6' : 'var(--muted)',
                                borderRadius: 2,
                              }}
                            />
                          </div>
                        </td>
                        <td className="center">
                          <span
                            className="badge gray"
                            style={{ padding: '2px 8px', fontSize: 12, fontWeight: 700 }}
                          >
                            {num(p.qty)}
                          </span>
                        </td>
                        <td className="money" style={{ color: 'var(--text)', fontWeight: 700 }}>
                          {fmt(p.revenue)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        {/* Doanh thu theo loại khách */}
        <Card
          title="Doanh thu theo loại khách"
          sub={`Khách mua lẻ vs Khách mua sỉ · ${rangeLabel}`}
          icon={Users}
          right={
            <button className="btn ghost sm" onClick={() => onNavigate('customers')}>
              Khách hàng
            </button>
          }
        >
          {noOrders ? (
            <EmptyState
              icon={<Users size={28} />}
              title="Chưa có doanh thu để phân loại"
              desc="Khi phát sinh hóa đơn, doanh số sẽ được phân tách theo giá bán lẻ và giá bán buôn."
            />
          ) : (
            <>
              <BarList rows={custTypeRows} color={['#3b82f6', '#8b5cf6']} labelWidth={150} />
              {dash.topCustomers?.length > 0 && (
                <>
                  <div style={{ borderTop: '1px solid var(--line-subtle)', margin: '16px 0 12px' }} />
                  <div
                    style={{
                      fontSize: 12,
                      fontWeight: 600,
                      color: 'var(--muted)',
                      marginBottom: 8,
                      textTransform: 'uppercase',
                      letterSpacing: '0.04em',
                    }}
                  >
                    Top khách hàng theo doanh thu
                  </div>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Khách hàng</th>
                          <th className="money">Doanh thu</th>
                        </tr>
                      </thead>
                      <tbody>
                        {dash.topCustomers.map(c => (
                          <tr key={c.name}>
                            <td>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                <div
                                  style={{
                                    width: 26,
                                    height: 26,
                                    borderRadius: '50%',
                                    background: 'var(--primary-soft)',
                                    color: 'var(--primary)',
                                    display: 'grid',
                                    placeItems: 'center',
                                    fontSize: 11,
                                    fontWeight: 700,
                                  }}
                                >
                                  {c.name.slice(0, 1).toUpperCase()}
                                </div>
                                <span style={{ fontWeight: 600 }}>{c.name}</span>
                              </div>
                            </td>
                            <td className="money" style={{ color: 'var(--text)', fontWeight: 700 }}>
                              {fmt(c.revenue)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </>
          )}
        </Card>
      </div>

      {/* ============ HÀNG 3: CÔNG NỢ + CẢNH BÁO TỒN KHO THẤP ============ */}
      <div className="grid-2">
        {/* Công nợ khách hàng */}
        <Card
          title="Công nợ khách hàng"
          sub={`${k?.debtorCount || 0} khách hàng đang có nợ`}
          icon={CreditCard}
        >
          {!k?.debt ? (
            <EmptyState
              icon={<CreditCard size={28} style={{ color: 'var(--green)' }} />}
              title="Không có nợ tồn đọng"
              desc="Toàn bộ hóa đơn bán hàng đã được thanh toán đầy đủ."
            />
          ) : (
            <>
              <div
                className="summary-box mb12"
                style={{
                  background: 'var(--red-soft)',
                  borderColor: 'var(--red-border)',
                  color: 'var(--red)',
                }}
              >
                <div className="summary-row" style={{ color: 'var(--red)' }}>
                  <span style={{ fontWeight: 600 }}>Tổng tiền đang nợ</span>
                  <b style={{ fontSize: 16, fontWeight: 800 }}>{fmt(k.debt)}</b>
                </div>
                <div className="summary-row" style={{ color: 'var(--muted)', fontSize: 12 }}>
                  <span>Nợ của khách sỉ (thợ / đại lý)</span>
                  <span style={{ fontWeight: 600 }}>{fmt(k.debtWholesale)}</span>
                </div>
                <div className="summary-row" style={{ color: 'var(--muted)', fontSize: 12 }}>
                  <span>Nợ của khách lẻ</span>
                  <span style={{ fontWeight: 600 }}>{fmt(k.debtRetail)}</span>
                </div>
              </div>

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Khách hàng</th>
                      <th>Phân loại</th>
                      <th className="money">Số tiền nợ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.customers
                      .filter(c => c.debt > 0)
                      .sort((a, b) => b.debt - a.debt)
                      .slice(0, 5)
                      .map(c => (
                        <tr key={c.id}>
                          <td style={{ fontWeight: 600 }}>{c.name}</td>
                          <td>
                            <Badge tone={c.type === 'wholesale' ? 'purple' : 'blue'}>
                              {custTypeLabel(c.type)}
                            </Badge>
                          </td>
                          <td className="money" style={{ color: 'var(--red)', fontWeight: 700 }}>
                            {fmt(c.debt)}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Card>

      {/* ============ HÀNG 3: CẢNH BÁO TỒN KHO THẤP ============ */}
      <Card
        title="Cảnh báo tồn kho thiết bị"
        sub={`Sản phẩm có số lượng ≤ ${data.settings.lowStockThreshold || 5} đơn vị`}
        icon={AlertTriangle}
        right={
          <button className="btn ghost sm" onClick={() => onNavigate('products')}>
            Xem quản lý kho
          </button>
        }
      >
        {!dash?.lowStockList.length ? (
          <EmptyState
            icon={<Boxes size={28} style={{ color: 'var(--green)' }} />}
            title="Tồn kho ở mức an toàn"
            desc="Không có sản phẩm nào chạm ngưỡng tối thiểu."
          />
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th style={{ width: 90 }}>Mã SP</th>
                  <th>Tên thiết bị điện máy</th>
                  <th>Danh mục</th>
                  <th className="center">Số lượng tồn</th>
                  <th>Trạng thái</th>
                </tr>
              </thead>
              <tbody>
                {dash.lowStockList.map(p => {
                  const cat = data.categories.find(c => c.id === p.cat);
                  return (
                    <tr key={p.id}>
                      <td style={{ color: 'var(--muted)', fontFamily: 'monospace', fontSize: 12 }}>
                        {p.id}
                      </td>
                      <td>
                        <b style={{ color: 'var(--text)' }}>{p.name}</b>
                        {p.brand && (
                          <span style={{ fontSize: 11.5, color: 'var(--muted)', marginLeft: 8 }}>
                            ({p.brand})
                          </span>
                        )}
                      </td>
                      <td>{cat?.name || '—'}</td>
                      <td className="center">
                        <span
                          style={{
                            fontWeight: 700,
                            color: p.stock === 0 ? 'var(--red)' : 'var(--amber)',
                          }}
                        >
                          {num(p.stock)}
                        </span>{' '}
                        <span style={{ fontSize: 11, color: 'var(--muted)' }}>
                          {cat?.unit || ''}
                        </span>
                      </td>
                      <td>
                        {p.stock === 0 ? (
                          <Badge tone="red" dot>
                            Hết hàng
                          </Badge>
                        ) : (
                          <Badge tone="amber" dot>
                            Sắp hết
                          </Badge>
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
      </div>

      {/* ============ HÀNG 4: NỢ SHOP PHẢI TRẢ NHÀ PHÂN PHỐI ============ */}
      <Card
        title="Nợ của Shop với Nhà phân phối"
        sub={`${supDebtors.length} nhà phân phối đang có nợ · Tổng ${fmt(totalSupDebt)}`}
        icon={CreditCard}
        className="mb14"
        right={
          <button className="btn ghost sm" onClick={() => onNavigate('products')}>
            Quản lý NPP
          </button>
        }
      >
        {!supDebtors.length ? (
          <EmptyState
            icon={<CreditCard size={28} style={{ color: 'var(--green)' }} />}
            title="Shop không nợ Nhà phân phối nào"
            desc="Các khoản nợ nhập hàng từ Nhà phân phối sẽ hiển thị tại đây."
          />
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Nhà phân phối</th>
                  <th>Điện thoại</th>
                  <th>Ghi chú</th>
                  <th className="money">Shop còn nợ</th>
                  <th className="center">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {supDebtors.map(s => (
                  <tr key={s.id}>
                    <td><b>{s.name}</b></td>
                    <td>{s.phone || '—'}</td>
                    <td style={{ fontSize: 12, color: 'var(--muted)' }}>{s.note || '—'}</td>
                    <td className="money" style={{ color: 'var(--red)', fontWeight: 700 }}>{fmt(s.debt)}</td>
                    <td className="center">
                      <button
                        className="btn ghost sm"
                        onClick={() => setPayingSup({ supplier: s, amount: s.debt, note: 'Trả nợ nhập hàng' })}
                      >
                        Trả nợ
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {payingSup && (
        <Modal
          title={`Trả nợ NPP — ${payingSup.supplier.name}`}
          onClose={() => setPayingSup(null)}
          footer={
            <>
              <button className="btn ghost" onClick={() => setPayingSup(null)}>Hủy</button>
              <button className="btn green" onClick={doPaySup}>Xác nhận trả nợ</button>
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
    </>
  );
}
