/* ==========================================================================
   format.js — Hàm định dạng số, tiền, ngày dùng chung
   ========================================================================== */

/** 13500000 -> "13.500.000đ" */
export const fmt = n => `${Math.round(Number(n) || 0).toLocaleString('vi-VN')}đ`;

/** Số không kèm ký hiệu tiền (hỗ trợ tối đa 3 chữ số thập phân cho kg, m, lít...) */
export const num = n =>
  (Number(n) || 0).toLocaleString('vi-VN', { maximumFractionDigits: 3 });

/** Làm tròn số lượng/khối lượng đến 3 chữ số thập phân */
export const roundQty = n => Math.round((Number(n) || 0) * 1000) / 1000;

export const UNIT_OPTIONS = [
  'cái', 'chiếc', 'bộ', 'hộp', 'thùng', 'gói', 'bao',
  'kg', 'gam', 'tấn', 'yến',
  'm', 'cm', 'mm', 'cuộn',
  'm²', 'cm²', 'lít', 'ml', 'm³',
];

const DECIMAL_UNITS = new Set(['kg', 'gam', 'tấn', 'yến', 'm', 'cm', 'mm', 'm²', 'cm²', 'lít', 'ml', 'm³']);

/** Đơn vị có hỗ trợ bán lẻ số thập phân (0.5, 1.25...) hay không */
export const isDecimalUnit = unit => DECIMAL_UNITS.has(String(unit || '').trim().toLowerCase());

/** Lấy đơn vị tính của sản phẩm (ưu tiên đơn vị riêng trên SP, fallback về danh mục) */
export const productUnit = (product, catMap) =>
  (product?.unit || '').trim() || catMap?.get?.(product?.cat)?.unit || 'cái';

/** Đọc số tiền thành chữ tiếng Việt (VD: 4990000 -> "Bốn triệu chín trăm chín mươi nghìn đồng") */
export function docTienBangChu(amount) {
  const n = Math.round(Math.abs(Number(amount) || 0));
  if (n === 0) return 'Không đồng';
  const digits = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];
  const units = ['', 'nghìn', 'triệu', 'tỷ', 'nghìn tỷ'];

  const readThree = (num, full) => {
    const tram = Math.floor(num / 100);
    const chuc = Math.floor((num % 100) / 10);
    const dv = num % 10;
    let out = '';
    if (tram > 0 || full) {
      out += digits[tram] + ' trăm ';
      if (chuc === 0 && dv > 0) out += 'linh ';
    }
    if (chuc > 1) {
      out += digits[chuc] + ' mươi ';
      if (dv === 1) out += 'mốt';
      else if (dv === 5) out += 'lăm';
      else if (dv > 0) out += digits[dv];
    } else if (chuc === 1) {
      out += 'mười ';
      if (dv === 5) out += 'lăm';
      else if (dv > 0) out += digits[dv];
    } else if (dv > 0) {
      out += digits[dv];
    }
    return out.trim();
  };

  const parts = [];
  let tmp = n;
  while (tmp > 0) {
    parts.push(tmp % 1000);
    tmp = Math.floor(tmp / 1000);
  }

  let res = '';
  for (let i = parts.length - 1; i >= 0; i--) {
    const g = parts[i];
    if (g === 0) continue;
    const full = i < parts.length - 1;
    res += readThree(g, full) + (units[i] ? ' ' + units[i] : '') + ' ';
  }
  const s = res.trim().replace(/\s+/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1) + ' đồng';
}

/** Rút gọn cho nhãn biểu đồ: 1.2tr, 350k */
export const fmtShort = n => {
  const v = Number(n) || 0;
  if (v >= 1e9) return `${(v / 1e9).toFixed(1).replace('.0', '')} tỷ`;
  if (v >= 1e6) return `${(v / 1e6).toFixed(1).replace('.0', '')} tr`;
  if (v >= 1e3) return `${Math.round(v / 1e3)}k`;
  return String(v);
};

/** yyyy-mm-dd -> dd/mm/yyyy */
export const fmtDate = iso => {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
};

export const pad = n => String(n).padStart(2, '0');

/** yyyy-mm-dd của hôm nay */
export const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/** Tính khoảng ngày theo preset lọc thời gian */
export function rangeFromPreset(preset) {
  const now = new Date();
  const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0);

  switch (preset) {
    case 'today':
      return { from: iso(now), to: iso(now) };
    case 'yesterday': {
      const y = new Date(now);
      y.setDate(y.getDate() - 1);
      return { from: iso(y), to: iso(y) };
    }
    case 'last7': {
      const s = new Date(now);
      s.setDate(s.getDate() - 6);
      return { from: iso(s), to: iso(now) };
    }
    case 'this_month':
      return { from: iso(startOfMonth), to: iso(endOfMonth) };
    case 'last_month': {
      const s = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const e = new Date(now.getFullYear(), now.getMonth(), 0);
      return { from: iso(s), to: iso(e) };
    }
    case 'this_year':
      return { from: `${now.getFullYear()}-01-01`, to: `${now.getFullYear()}-12-31` };
    case 'all':
      return { from: '', to: '' };
    default:
      return { from: '', to: '' };
  }
}

export const PRESET_LABEL = {
  today: 'Hôm nay',
  yesterday: 'Hôm qua',
  last7: '7 ngày qua',
  this_month: 'Tháng này',
  last_month: 'Tháng trước',
  this_year: 'Năm nay',
  all: 'Toàn bộ thời gian',
  custom: 'Tuỳ chọn',
};

/** Tên loại khách hàng */
export const custTypeLabel = t => (t === 'wholesale' ? 'Bán buôn' : 'Bán lẻ');

/** Xuất CSV (mở được bằng Excel, có BOM để không lỗi font tiếng Việt) */
export function downloadCsv(filename, rows) {
  const csv = rows.map(row => row.map(cell => {
    const s = String(cell ?? '');
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(',')).join('\r\n');

  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

/** Link ảnh VietQR theo chuẩn Napas (dùng in lên hóa đơn) */
export function vietQrUrl(settings, amount, content) {
  const s = settings || {};
  if (!s.qrEnabled || !s.bankId || !s.accountNo) return '';
  const acc = String(s.accountNo).replace(/\s+/g, '');
  const desc = encodeURIComponent(content || 'Thanh toan');
  const name = encodeURIComponent((s.accountName || '').toUpperCase());
  return `https://img.vietqr.io/image/${s.bankId}-${acc}-compact2.png?amount=${Math.round(amount || 0)}&addInfo=${desc}&accountName=${name}`;
}

