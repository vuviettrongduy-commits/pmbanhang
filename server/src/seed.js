/* ==========================================================================
   seed.js — Chuyển dữ liệu cũ (bản WinForms/LocalStorage) sang schema mới
   - Giá bán tách 2 mức: priceRetail (bán lẻ) / priceWholesale (bán buôn)
   - Khách hàng chỉ còn 2 loại: 'retail' (bán lẻ) và 'wholesale' (bán buôn)
   - Hóa đơn lưu sẵn đơn giá bán tại thời điểm bán (đây là chỗ sửa gốc lỗi
     biểu đồ "Doanh thu theo danh mục": trước đây chart tự nhân lại giá sản phẩm
     hiện tại nên lệch/không có dữ liệu khi sản phẩm đổi giá hoặc bị xoá)
   ========================================================================== */
const fs = require('fs');
const path = require('path');

const LEGACY_FILE = path.join(__dirname, '..', 'data', 'legacy.json');

/** Đọc dữ liệu cũ: ưu tiên file trên đĩa, nếu là bản .exe thì lấy từ asset nhúng */
function readLegacy() {
  try {
    if (fs.existsSync(LEGACY_FILE)) return JSON.parse(fs.readFileSync(LEGACY_FILE, 'utf-8'));
  } catch { /* bỏ qua, thử asset */ }
  const sea = require('node:sea');
  const buf = sea.getAsset('legacy.json');
  return JSON.parse(Buffer.from(buf).toString('utf-8'));
}

/** dd/mm/yyyy -> yyyy-mm-dd */
function toIso(d) {
  const s = String(d || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  const dt = new Date(s);
  return isNaN(dt) ? '' : dt.toISOString().slice(0, 10);
}

/** Giá buôn mặc định = 93% giá lẻ, làm tròn nghìn */
function wholesaleOf(price) {
  return Math.round((price * 0.93) / 1000) * 1000;
}

/** Cấu hình cửa hàng mặc định (dùng cho lần chạy đầu + bù khoá thiếu) */
function defaultSettings() {
  return {
    storeName: 'CỬA HÀNG ĐIỆN GIA DỤNG',
    address: '123 Đường Lê Lợi, P. Bến Thành, Q.1, TP.HCM',
    phone: '0987 654 321',
    footerNote: 'Cảm ơn Quý khách! Hẹn gặp lại!',
    lowStockThreshold: 5,
    currency: 'đ',
    // Thông tin chuyển khoản để sinh mã VietQR trên hóa đơn
    bankId: 'MB',
    bankName: 'MBBank (Ngân hàng Quân Đội)',
    accountNo: '0987654321',
    accountName: 'NGUYEN VAN ADMIN',
    qrEnabled: true,
    // Mật khẩu mở khoá khu vực quản lý (đổi được trong tab Cài đặt)
    managerPassword: '123456',
    maintenanceMode: false,
    maintenanceMessage: 'Hệ thống đang bảo trì & cập nhật dữ liệu, vui lòng quay lại sau ít phút.',
  };
}

/** Tài khoản mặc định: 1 quản trị viên + 1 quản lý (mật khẩu 123456) */
function defaultUsers() {
  return [
    {
      id: 'USR-01', username: 'admin', name: 'Quản trị viên', role: 'admin',
      password: '123456', active: true, createdAt: '2026-10-01',
    },
    {
      id: 'USR-02', username: 'quanly', name: 'Quản lý cửa hàng', role: 'manager',
      password: '123456', active: true, createdAt: '2026-10-01',
    },
  ];
}

function buildSeed() {
  const legacy = readLegacy();

  /* ---------- Danh mục ---------- */
  const categories = (legacy.categories || []).map(c => ({
    id: c.id,
    name: c.name,
    type: c.type || 'quantity',
    unit: c.unit || 'cái',
    desc: c.desc || '',
  }));

  /* ---------- Sản phẩm: tách giá lẻ / giá buôn ---------- */
  const products = (legacy.products || []).map(p => {
    const retail = Number(p.priceRetail || p.price || 0);
    const whole = Number(p.priceWholesale || 0);
    return {
      id: p.id,
      name: p.name,
      cat: p.cat,
      brand: p.brand || '',
      cost: Number(p.cost || 0),
      priceRetail: retail,
      // nếu dữ liệu cũ để giá buôn = giá lẻ thì sinh mức giá buôn hợp lý
      priceWholesale: whole && whole !== retail ? whole : wholesaleOf(retail),
      stock: Number(p.stock || 0),
      spec: p.spec || '',
    };
  });
  const productMap = new Map(products.map(p => [p.id, p]));

  /* ---------- Khách hàng: gộp 'agent' (đại lý) vào 'wholesale' ---------- */
  const customers = (legacy.customers || []).map(c => ({
    id: c.id,
    name: c.name,
    phone: c.phone || '',
    address: c.address || '',
    type: c.type === 'wholesale' || c.type === 'agent' ? 'wholesale' : 'retail',
    debt: Number(c.debt || 0),
    note: c.note || '',
  }));

  /* ---------- Hóa đơn: chuẩn hoá item thành object có đơn giá ---------- */
  const invoices = (legacy.invoices || []).map(inv => {
    const custType = inv.custType === 'wholesale' || inv.custType === 'agent' ? 'wholesale' : 'retail';
    const items = (inv.items || []).map(row => {
      // dữ liệu cũ: [productId, qty] hoặc [productId, qty, price]
      const productId = Array.isArray(row) ? row[0] : row.productId;
      const qty = Number(Array.isArray(row) ? row[1] : row.qty) || 0;
      const p = productMap.get(productId);
      const fallback = p ? (custType === 'wholesale' ? p.priceWholesale : p.priceRetail) : 0;
      const price = Number(Array.isArray(row) ? row[2] : row.price) || fallback;
      return { productId, name: p ? p.name : productId, qty, price };
    });

    const subtotal = items.reduce((s, it) => s + it.price * it.qty, 0);
    const discountAmt = Number(inv.discountAmt || 0);
    const discountPct = Number(inv.discountPct || 0);
    const total = Math.max(0, Math.round(subtotal - discountAmt - (subtotal * discountPct) / 100));

    // Chuẩn hoá trạng thái: dữ liệu cũ có 'pending' -> coi như ghi nợ
    const status = inv.status === 'cancel' ? 'cancel' : (inv.status === 'paid' ? 'paid' : 'unpaid');
    // Hóa đơn đã thanh toán thì số tiền khách trả luôn bằng tổng hóa đơn
    const paid = status === 'paid'
      ? total
      : (typeof inv.customerPaid === 'number' ? inv.customerPaid : 0);

    return {
      id: inv.id,
      customer: inv.customer || 'Khách lẻ',
      custType,
      date: toIso(inv.date),
      items,
      subtotal,
      discountAmt,
      discountPct,
      total,
      customerPaid: paid,
      status,
      createdBy: inv.createdBy || 'Quản trị viên',
    };
  });

  /* ---------- Cộng công nợ từ các hóa đơn chưa thanh toán đủ ---------- */
  const debtByName = new Map();
  for (const inv of invoices) {
    if (inv.status === 'unpaid') {
      const remain = inv.total - inv.customerPaid;
      if (remain > 0) debtByName.set(inv.customer, (debtByName.get(inv.customer) || 0) + remain);
    }
  }
  customers.forEach(c => {
    c.debt = Math.round((c.debt || 0) + (debtByName.get(c.name) || 0));
  });

  /* ---------- Sổ kho: ghi lại các lần nhập kho ban đầu ---------- */
  const stockMoves = products.map(p => ({
    id: `NK-${p.id}`,
    date: '2026-10-01',
    productId: p.id,
    productName: p.name,
    type: 'import',
    qty: p.stock,
    note: 'Tồn kho đầu kỳ',
  }));

  return {
    settings: defaultSettings(),
    categories,
    products,
    customers,
    invoices,
    stockMoves,
    payments: [],
    users: defaultUsers(),
    sessions: [],
  };
}

module.exports = { buildSeed, toIso, defaultSettings, defaultUsers };
