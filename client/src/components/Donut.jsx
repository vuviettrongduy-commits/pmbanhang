/* ==========================================================================
   Donut.jsx — Biểu đồ vành khuyên SVG sắc nét & BarList hiện đại
   - Sửa triệt để lỗi màu chữ đen trên nền tối (dùng CSS variable var(--text) và var(--muted))
   - Hiển thị tỷ trọng thanh ngang (mini progress bar) trong legend
   - Hiệu ứng hover nổi bật từng danh mục
   ========================================================================== */
import { useState } from 'react';
import { fmt } from '../format';

const PALETTE = [
  '#3b82f6', // Electric Blue
  '#10b981', // Emerald
  '#f59e0b', // Amber
  '#ef4444', // Rose / Red
  '#8b5cf6', // Violet
  '#06b6d4', // Cyan
  '#ec4899', // Pink
  '#84cc16', // Lime
  '#6366f1', // Indigo
  '#14b8a6', // Teal
];

export default function Donut({
  data = [],
  size = 220,
  thickness = 28,
  centerLabel = 'Tổng doanh thu',
}) {
  const [hoverIndex, setHoverIndex] = useState(null);
  const total = data.reduce((s, d) => s + (d.value || 0), 0);

  if (!data.length || total <= 0) return null;

  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  let acc = 0;

  const activeItem = hoverIndex !== null ? data[hoverIndex] : null;

  return (
    <div className="donut-wrap">
      <div className="donut-chart-box">
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          role="img"
          aria-label="Doanh thu theo danh mục"
          style={{ overflow: 'visible' }}
        >
          <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
            {/* Vòng nền mờ */}
            <circle
              cx={size / 2}
              cy={size / 2}
              r={r}
              fill="none"
              stroke="var(--bg-subtle)"
              strokeWidth={thickness}
            />

            {data.map((d, i) => {
              const frac = d.value / total;
              const dash = frac * c;
              const gap = data.length > 1 ? 2.5 : 0;
              const color = PALETTE[i % PALETTE.length];
              const isHovered = hoverIndex === i;

              const strokeDash = Math.max(0, dash - gap);
              const el = (
                <circle
                  key={d.name || i}
                  cx={size / 2}
                  cy={size / 2}
                  r={r}
                  fill="none"
                  stroke={color}
                  strokeWidth={isHovered ? thickness + 4 : thickness}
                  strokeDasharray={`${strokeDash} ${c - strokeDash}`}
                  strokeDashoffset={-acc}
                  strokeLinecap="round"
                  style={{
                    cursor: 'pointer',
                    transition: 'all 0.2s cubic-bezier(0.4, 0, 0.2, 1)',
                    filter: isHovered ? `drop-shadow(0 0 8px ${color})` : 'none',
                    opacity: hoverIndex !== null && !isHovered ? 0.45 : 1,
                  }}
                  onMouseEnter={() => setHoverIndex(i)}
                  onMouseLeave={() => setHoverIndex(null)}
                >
                  <title>{`${d.name}: ${fmt(d.value)} (${(frac * 100).toFixed(1)}%)`}</title>
                </circle>
              );
              acc += dash;
              return el;
            })}
          </g>

          {/* Nhãn chính giữa - dùng class & CSS variables để đổi màu mượt theo Dark/Light */}
          <text
            x="50%"
            y="43%"
            textAnchor="middle"
            fill="var(--muted)"
            style={{
              fontSize: '11px',
              fontWeight: '600',
              textTransform: 'uppercase',
              letterSpacing: '0.06em',
            }}
          >
            {activeItem ? activeItem.name : centerLabel}
          </text>
          <text
            x="50%"
            y="57%"
            textAnchor="middle"
            fill="var(--text)"
            style={{
              fontSize: '16px',
              fontWeight: '800',
              letterSpacing: '-0.02em',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {fmt(activeItem ? activeItem.value : total)}
          </text>
          <text
            x="50%"
            y="68%"
            textAnchor="middle"
            fill="var(--muted)"
            style={{
              fontSize: '11px',
              fontWeight: '500',
            }}
          >
            {activeItem
              ? `${((activeItem.value / total) * 100).toFixed(1)}%`
              : `${data.length} danh mục`}
          </text>
        </svg>
      </div>

      {/* Legend danh sách với thanh tỷ lệ phần trăm */}
      <div className="donut-legend">
        {data.map((d, i) => {
          const color = PALETTE[i % PALETTE.length];
          const pct = ((d.value / total) * 100).toFixed(1);
          const isHovered = hoverIndex === i;

          return (
            <div
              className="row"
              key={d.name}
              style={{
                cursor: 'pointer',
                background: isHovered ? 'var(--bg-subtle)' : 'transparent',
                borderRadius: 8,
                padding: '6px 8px',
                transition: 'background-color 0.15s ease',
              }}
              onMouseEnter={() => setHoverIndex(i)}
              onMouseLeave={() => setHoverIndex(null)}
            >
              <span className="dot" style={{ background: color }} />
              <span className="name" title={d.name}>
                {d.name}
              </span>
              <div
                style={{
                  width: 50,
                  height: 4,
                  background: 'var(--bg-subtle)',
                  borderRadius: 2,
                  overflow: 'hidden',
                  margin: '0 4px',
                }}
              >
                <div
                  style={{
                    width: `${pct}%`,
                    height: '100%',
                    background: color,
                    borderRadius: 2,
                  }}
                />
              </div>
              <span className="val">{fmt(d.value)}</span>
              <span className="pct">{pct}%</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Danh sách thanh ngang — dùng cho tỷ trọng doanh thu / báo cáo */
export function BarList({ rows = [], color = '#3b82f6', labelWidth = 140 }) {
  const max = Math.max(...rows.map(r => r.value || 0), 1);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {rows.map((r, i) => {
        const c = Array.isArray(color) ? color[i % color.length] : color;
        const pct = Math.max(3, ((r.value || 0) / max) * 100);

        return (
          <div className="bar-row" key={r.name} style={{ margin: 0 }}>
            <div className="nm" style={{ width: labelWidth }} title={r.name}>
              {r.name}
            </div>
            <div className="track">
              <div
                className="fill"
                style={{
                  width: `${pct}%`,
                  background: c,
                  boxShadow: `0 0 10px ${c}33`,
                }}
              />
            </div>
            <div className="val">{fmt(r.value)}</div>
          </div>
        );
      })}
    </div>
  );
}
