/* ==========================================================================
   Reports.jsx — Báo cáo doanh thu / lợi nhuận
   Nhóm theo: danh mục | sản phẩm | loại khách (bán lẻ / bán buôn)
   ========================================================================== */
import { useEffect, useMemo, useState } from 'react';
import { Calendar, BarChart3, Filter } from 'lucide-react';
import { api } from '../api';
import { fmt, num, rangeFromPreset, PRESET_LABEL } from '../format';
import { Card, EmptyState } from '../components/ui';
import { BarList } from '../components/Donut';

const PRESETS = ['this_month', 'last_month', 'last7', 'this_year', 'all', 'custom'];
const GROUPS = [
  { key: 'category', label: 'Theo danh mục' },
  { key: 'product', label: 'Theo sản phẩm' },
  { key: 'customer-type', label: 'Theo loại khách (lẻ / buôn)' },
];

export default function Reports() {
  const [preset, setPreset] = useState('all');
  const [custom, setCustom] = useState({ from: '', to: '' });
  const [groupBy, setGroupBy] = useState('category');
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');

  const range = useMemo(() => (preset === 'custom' ? custom : rangeFromPreset(preset)), [preset, custom]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    api.reports.revenue({ ...range, groupBy })
      .then(r => { if (alive) { setRows(r.rows); setErr(''); } })
      .catch(e => { if (alive) setErr(e.message); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [range.from, range.to, groupBy]);

  const totalRevenue = rows.reduce((s, r) => s + r.revenue, 0);
  const totalProfit = rows.reduce((s, r) => s + r.profit, 0);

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
        {preset === 'custom' && (
          <>
            <input type="date" className="field" style={{ width: 150 }} value={custom.from}
              onChange={e => setCustom(c => ({ ...c, from: e.target.value }))} />
            <input type="date" className="field" style={{ width: 150 }} value={custom.to}
              onChange={e => setCustom(c => ({ ...c, to: e.target.value }))} />
          </>
        )}
        <select className="field" style={{ width: 240 }} value={groupBy} onChange={e => setGroupBy(e.target.value)}>
          {GROUPS.map(g => <option key={g.key} value={g.key}>{g.label}</option>)}
        </select>
        <div className="grow" />
        <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>
          Doanh thu <b style={{ color: 'var(--text)' }}>{fmt(totalRevenue)}</b> · Lợi nhuận{' '}
          <b style={{ color: 'var(--green)' }}>{fmt(totalProfit)}</b>
        </span>
      </div>

      <div className="grid-2">
        <Card title="Biểu đồ doanh thu" sub={GROUPS.find(g => g.key === groupBy)?.label}>
          {loading ? (
            <div style={{ padding: 30, textAlign: 'center', color: 'var(--muted)' }}>Đang tính…</div>
          ) : !rows.length ? (
            <EmptyState icon="📈" title="Chưa có dữ liệu" desc="Không có hóa đơn nào trong khoảng thời gian đã chọn." />
          ) : (
            <BarList
              rows={rows.slice(0, 10).map(r => ({ name: r.name, value: r.revenue }))}
              color={['#2f6bff', '#12a878', '#f5a623', '#8b5cf6', '#0ea5e9', '#e5484d', '#ec4899', '#84cc16']}
              labelWidth={150}
            />
          )}
        </Card>

        <Card title="Bảng chi tiết" sub={`${rows.length} nhóm`}>
          {err && <div className="err mb12">{err}</div>}
          {!rows.length ? (
            <EmptyState icon="🧾" title="Chưa có số liệu" />
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Nhóm</th>
                    {groupBy !== 'customer-type' && <th className="center">SL bán</th>}
                    <th className="money">Doanh thu</th>
                    <th className="money">Lợi nhuận</th>
                    <th className="money">Tỷ suất</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(r => (
                    <tr key={r.name}>
                      <td><b>{r.name}</b></td>
                      {groupBy !== 'customer-type' && <td className="center">{num(r.qty || 0)}</td>}
                      <td className="money">{fmt(r.revenue)}</td>
                      <td className="money" style={{ color: r.profit >= 0 ? 'var(--green)' : 'var(--red)' }}>
                        {fmt(r.profit)}
                      </td>
                      <td className="money">{r.revenue ? ((r.profit / r.revenue) * 100).toFixed(1) : '0'}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </>
  );
}
