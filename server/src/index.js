/* ==========================================================================
   index.js — Backend Express cho app quản lý kho & bán hàng
   Chạy: npm run dev  (mặc định http://localhost:4000)
   Toàn bộ API nằm dưới tiền tố /api
   ========================================================================== */
const express = require('express');
const cors = require('cors');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { db, save, nextId, initStore, syncRemote, DATA_DIR } = require('./store');
const { toIso } = require('./seed');

const app = express();
const PORT = process.env.PORT || 4000;
// Cổng thực tế đang chạy (có thể bị đổi nếu 4000 đang bận) — dùng cho /api/lan-info
let activePort = Number(PORT) || 4000;

app.disable('x-powered-by');
app.set('trust proxy', 1);

/** Lấy IP thực của client (hỗ trợ Cloudflare & Render reverse proxy) */
function clientIp(req) {
  const cf = req.headers['cf-connecting-ip'];
  if (cf) return String(cf).split(',')[0].trim();
  const xff = req.headers['x-forwarded-for'];
  if (xff) return String(xff).split(',')[0].trim();
  return String(req.ip || '').replace(/^::ffff:/, '');
}

/** HTTP Security Headers cho toàn bộ response */
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (req.secure) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});

app.use(cors());
app.use(express.json({ limit: '5mb' }));

/** Rate limit chung cho /api (tối đa 150 request/phút mỗi IP) để chống spam/DDoS nhẹ */
const apiHits = new Map();
app.use('/api', (req, res, next) => {
  const ip = clientIp(req) || 'local';
  const now = Date.now();
  const rec = apiHits.get(ip);
  if (!rec || now - rec.start > 60_000) {
    apiHits.set(ip, { count: 1, start: now });
  } else {
    rec.count += 1;
    if (rec.count > 150) {
      return res.status(429).json({ error: 'Gửi quá nhiều yêu cầu, vui lòng thử lại sau 1 phút' });
    }
  }
  next();
});

// Mọi API đều phải đăng nhập, trừ API đăng nhập & kiểm tra bảo trì
const GATE_OPEN_PATHS = new Set([
  '/api/maintenance',
  '/api/gate',
  '/manifest.webmanifest',
  '/sw.js',
  '/icon.svg',
  '/icon-192.png',
  '/icon-512.png',
]);

function parseCookies(header = '') {
  const out = {};
  for (const part of String(header).split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

function timingSafeStrEq(a, b) {
  const ba = Buffer.from(String(a || ''), 'utf8');
  const bb = Buffer.from(String(b || ''), 'utf8');
  return ba.length === bb.length && ba.length > 0 && crypto.timingSafeEqual(ba, bb);
}

function setGateCookie(res, req, gateToken) {
  const attrs = [
    `pmbh_gate=${encodeURIComponent(gateToken)}`,
    'Path=/',
    `Max-Age=${90 * 24 * 3600}`,
    'HttpOnly',
    'SameSite=Lax',
  ];
  if (req.secure) attrs.push('Secure');
  res.setHeader('Set-Cookie', attrs.join('; '));
}

const GATE_HTML = `<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Truy cập nội bộ</title>
<style>
  body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0f172a;font-family:system-ui,-apple-system,sans-serif;color:#f8fafc;padding:20px}
  .box{width:100%;max-width:360px;background:#1e293b;border:1px solid rgba(255,255,255,.1);border-radius:14px;padding:26px;box-shadow:0 20px 40px rgba(0,0,0,.4)}
  h1{margin:0 0 6px;font-size:18px}p{margin:0 0 16px;font-size:13px;color:#94a3b8;line-height:1.5}
  input{width:100%;box-sizing:border-box;padding:10px 12px;border-radius:8px;border:1px solid #334155;background:#0f172a;color:#fff;font-size:14px;margin-bottom:10px;outline:none}
  input:focus{border-color:#6366f1}
  button{width:100%;padding:10px;border:0;border-radius:8px;background:#4f46e5;color:#fff;font-weight:600;font-size:14px;cursor:pointer}
  button:hover{background:#4338ca}
  .err{color:#fca5a5;font-size:12.5px;margin-top:8px;min-height:18px}
</style></head>
<body><form class="box" onsubmit="go(event)">
  <h1>Hệ thống nội bộ</h1>
  <p>Trang này được bảo vệ riêng tư. Nhập mã truy cập để tiếp tục.</p>
  <input id="k" type="password" placeholder="Nhập mã truy cập..." autofocus required>
  <button type="submit">Mở khóa</button>
  <div class="err" id="e"></div>
</form>
<script>
async function go(ev){ev.preventDefault();var e=document.getElementById('e');e.textContent='';
  try{var r=await fetch('/api/gate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key:document.getElementById('k').value})});
  var d=await r.json();if(!r.ok){e.textContent=d.error||'Mã không đúng';return;}location.reload();}catch{e.textContent='Lỗi kết nối';}}
</script></body></html>`;

app.post('/api/gate', (req, res) => {
  const accessKey = String(process.env.ACCESS_KEY || '').trim();
  if (!accessKey) return res.json({ ok: true });
  const key = String((req.body || {}).key || '').trim();
  if (!timingSafeStrEq(key, accessKey)) {
    logAudit(req, 'GATE_FAIL', 'Nhập sai mã truy cập riêng tư', 'warn');
    save();
    return res.status(403).json({ error: 'Mã truy cập không đúng' });
  }
  const gateToken = crypto.createHmac('sha256', accessKey).update('pmbh_gate_v1').digest('hex');
  setGateCookie(res, req, gateToken);
  return res.json({ ok: true });
});

app.use((req, res, next) => {
  const accessKey = String(process.env.ACCESS_KEY || '').trim();
  if (!accessKey) return next();
  if (GATE_OPEN_PATHS.has(req.path)) return next();

  const gateToken = crypto.createHmac('sha256', accessKey).update('pmbh_gate_v1').digest('hex');
  const cookies = parseCookies(req.headers.cookie);
  if (timingSafeStrEq(cookies.pmbh_gate, gateToken)) return next();

  const qKey = String(req.query?.key || '').trim();
  if (qKey && timingSafeStrEq(qKey, accessKey)) {
    setGateCookie(res, req, gateToken);
    return res.redirect(302, req.path || '/');
  }

  if (req.path.startsWith('/api')) {
    return res.status(403).json({ error: 'Cần mã truy cập riêng tư' });
  }
  return res.status(403).type('html').send(GATE_HTML);
});

app.use('/api', (req, res, next) => {
  if (req.path === '/auth/login' || req.path === '/maintenance' || req.path === '/gate') return next();
  return auth(req, res, () => {
    const st = db().settings || {};
    if (st.maintenanceMode && req.user?.role !== 'admin' && !['/auth/logout', '/auth/me'].includes(req.path)) {
      return res.status(503).json({
        error: st.maintenanceMessage || 'Hệ thống đang bảo trì, vui lòng quay lại sau.',
        maintenance: true,
      });
    }
    return next();
  });
});

/** Trạng thái bảo trì hệ thống (public để màn hình đăng nhập và polling kiểm tra được) */
app.get('/api/maintenance', (req, res) => {
  const st = db().settings || {};
  res.json({
    maintenanceMode: Boolean(st.maintenanceMode),
    message: st.maintenanceMessage || 'Hệ thống đang bảo trì & cập nhật dữ liệu, vui lòng quay lại sau ít phút.',
  });
});


/* ================= TIỆN ÍCH ================= */
const round = n => Math.round(Number(n) || 0);
const roundQty = n => Math.round((Number(n) || 0) * 1000) / 1000;

/** Mã hóa mật khẩu bằng scrypt + salt ngẫu nhiên 16 byte */
function hashPassword(plain) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(plain), salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

/** Kiểm tra mật khẩu (hỗ trợ cả mật khẩu đã băm scrypt$ và mật khẩu cũ để tự nâng cấp) */
function verifyPassword(plain, stored) {
  const s = String(stored || '');
  if (!s.startsWith('scrypt$')) {
    return String(plain) === s;
  }
  const parts = s.split('$');
  if (parts.length !== 3) return false;
  const [, salt, hex] = parts;
  const derived = crypto.scryptSync(String(plain), salt, 64);
  const target = Buffer.from(hex, 'hex');
  return derived.length === target.length && crypto.timingSafeEqual(derived, target);
}

/** Ghi nhật ký bảo mật (giữ tối đa 500 bản ghi gần nhất) */
function logAudit(req, action, detail = '', level = 'info', explicitUser = null) {
  try {
    const d = db();
    d.auditLogs = d.auditLogs || [];
    const u = explicitUser || req.user || null;
    d.auditLogs.unshift({
      id: `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      time: new Date().toISOString(),
      userId: u ? u.id : '',
      username: u ? u.username : String((req.body || {}).username || ''),
      userName: u ? u.name : 'Khách',
      ip: clientIp(req),
      action,
      detail,
      level,
    });
    if (d.auditLogs.length > 500) d.auditLogs.length = 500;
  } catch { /* bỏ qua */ }
}

/** Lọc hóa đơn theo khoảng ngày ISO + bỏ hóa đơn đã huỷ */
function filterInvoices(list, from, to, includeCancel = false) {
  return list.filter(inv => {
    if (!includeCancel && inv.status === 'cancel') return false;
    if (from && inv.date < from) return false;
    if (to && inv.date > to) return false;
    return true;
  });
}

/** Tính lại tiền hàng của 1 hóa đơn từ items */
function calcInvoice(items, discountAmt = 0, discountPct = 0) {
  const subtotal = items.reduce((s, it) => s + it.price * it.qty, 0);
  const total = Math.max(0, round(subtotal - discountAmt - (subtotal * discountPct) / 100));
  return { subtotal: round(subtotal), total };
}

/** Lợi nhuận gộp = (giá bán - giá vốn) * số lượng - chiết khấu */
function profitOf(inv, productMap) {
  const gross = inv.items.reduce((s, it) => {
    const p = productMap.get(it.productId);
    const cost = p ? p.cost : 0;
    return s + (it.price - cost) * it.qty;
  }, 0);
  return round(gross - inv.discountAmt - (inv.subtotal * inv.discountPct) / 100);
}

/** Trạng thái thanh toán của hóa đơn dựa trên tổng tiền và số tiền đã trả */
function computeInvoiceStatus(total, paid) {
  if (paid >= total) return 'paid';
  if (paid > 0) return 'partial';
  return 'unpaid';
}

/** Tìm khách hàng gắn với hóa đơn (ưu tiên customerId, fallback theo tên) */
function findInvoiceCustomer(d, inv) {
  if (inv.customerId) {
    const byId = d.customers.find(x => x.id === inv.customerId);
    if (byId) return byId;
  }
  return d.customers.find(x => x.name === inv.customer) || null;
}

/** Giá bán đúng theo loại khách */
function priceFor(product, custType) {
  if (!product) return 0;
  return custType === 'wholesale' ? product.priceWholesale : product.priceRetail;
}

/* ================= BOOTSTRAP ================= */
app.get('/api/bootstrap', async (req, res) => {
  await syncRemote();
  const d = db();
  const { managerPassword, ...settings } = d.settings;   // không trả mật khẩu về client
  const prodSupMap = new Map();
  for (const m of d.stockMoves || []) {
    if (m.type === 'import' && m.supplierId && m.productId) {
      if (!prodSupMap.has(m.productId)) prodSupMap.set(m.productId, new Set());
      prodSupMap.get(m.productId).add(m.supplierId);
    }
  }
  const products = d.products.map(p => {
    const s = new Set(prodSupMap.get(p.id) || []);
    if (p.supplierId) s.add(p.supplierId);
    return { ...p, supplierIds: [...s] };
  });
  res.json({
    settings,
    categories: d.categories,
    products,
    customers: d.customers,
    suppliers: d.suppliers || [],
  });
});

/* ================= DASHBOARD ================= */
app.get('/api/dashboard', (req, res) => {
  const d = db();
  const { from = '', to = '' } = req.query;
  const productMap = new Map(d.products.map(p => [p.id, p]));
  const catMap = new Map(d.categories.map(c => [c.id, c]));
  const invoices = filterInvoices(d.invoices, from, to);

  /* --- KPI --- */
  let revenue = 0, profit = 0, collected = 0;
  const byCategory = new Map();   // doanh thu theo danh mục
  const byDay = new Map();        // doanh thu theo ngày
  const soldQty = new Map();      // số lượng bán theo sản phẩm
  const byCustType = {
    retail: { revenue: 0, orders: 0 },
    wholesale: { revenue: 0, orders: 0 },
  };
  const byCustomer = new Map();   // doanh thu theo khách hàng

  for (const inv of invoices) {
    revenue += inv.total;
    profit += profitOf(inv, productMap);
    collected += Number(inv.customerPaid || 0);
    byCustType[inv.custType === 'wholesale' ? 'wholesale' : 'retail'].revenue += inv.total;
    byCustType[inv.custType === 'wholesale' ? 'wholesale' : 'retail'].orders += 1;

    byCustomer.set(inv.customer, (byCustomer.get(inv.customer) || 0) + inv.total);

    byDay.set(inv.date, (byDay.get(inv.date) || 0) + inv.total);

    for (const it of inv.items) {
      const p = productMap.get(it.productId);
      // Doanh thu danh mục lấy ĐƠN GIÁ ĐÃ BÁN trong hóa đơn (không lấy giá hiện tại)
      const catName = p ? (catMap.get(p.cat)?.name || 'Khác') : 'Khác';
      byCategory.set(catName, (byCategory.get(catName) || 0) + it.price * it.qty);
      soldQty.set(it.productId, (soldQty.get(it.productId) || 0) + it.qty);
    }
  }

  const threshold = Number(d.settings.lowStockThreshold || 5);
  const lowStockList = d.products
    .filter(p => p.stock <= threshold)
    .sort((a, b) => a.stock - b.stock);

  const debtors = d.customers.filter(c => c.debt > 0);

  res.json({
    range: { from, to },
    kpi: {
      revenue: round(revenue),
      profit: round(profit),
      orders: invoices.length,
      collected: round(collected),
      stockValue: round(d.products.reduce((s, p) => s + p.cost * p.stock, 0)),
      lowStock: lowStockList.length,
      debt: round(debtors.reduce((s, c) => s + c.debt, 0)),
      debtWholesale: round(debtors.filter(c => c.type === 'wholesale').reduce((s, c) => s + c.debt, 0)),
      debtRetail: round(debtors.filter(c => c.type !== 'wholesale').reduce((s, c) => s + c.debt, 0)),
      debtorCount: debtors.length,
    },
    byCategory: [...byCategory.entries()]
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value),
    byDay: [...byDay.entries()]
      .map(([date, value]) => ({ date, value }))
      .sort((a, b) => a.date.localeCompare(b.date)),
    topProducts: [...soldQty.entries()]
      .map(([id, qty]) => {
        const p = productMap.get(id);
        const revenueP = invoices.reduce((s, inv) =>
          s + inv.items.filter(it => it.productId === id).reduce((x, it) => x + it.price * it.qty, 0), 0);
        return { id, name: p ? p.name : id, qty, revenue: round(revenueP) };
      })
      .sort((a, b) => b.qty - a.qty)
      .slice(0, 5),
    lowStockList: lowStockList.slice(0, 6),
    byCustType,
    topCustomers: [...byCustomer.entries()]
      .map(([name, revenue]) => ({ name, revenue: round(revenue) }))
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5),
  });
});

/* ================= DANH MỤC ================= */
app.get('/api/categories', (req, res) => res.json(db().categories));

app.post('/api/categories', (req, res) => {
  const d = db();
  const { name, type = 'quantity', unit = 'cái', desc = '' } = req.body || {};
  if (!name || String(name).trim().length < 2) {
    return res.status(400).json({ error: 'Tên danh mục phải có ít nhất 2 ký tự' });
  }
  if (d.categories.some(c => c.name.toLowerCase() === String(name).trim().toLowerCase())) {
    return res.status(400).json({ error: 'Tên danh mục đã tồn tại' });
  }
  const cat = { id: nextId('DM', d.categories), name: String(name).trim(), type, unit, desc };
  d.categories.push(cat);
  save();
  res.status(201).json(cat);
});

app.put('/api/categories/:id', (req, res) => {
  const d = db();
  const cat = d.categories.find(c => c.id === req.params.id);
  if (!cat) return res.status(404).json({ error: 'Không tìm thấy danh mục' });
  const { name, type, unit, desc } = req.body || {};
  if (name !== undefined) cat.name = String(name).trim();
  if (type !== undefined) cat.type = type;
  if (unit !== undefined) cat.unit = unit;
  if (desc !== undefined) cat.desc = desc;
  save();
  res.json(cat);
});

app.delete('/api/categories/:id', adminOnly, (req, res) => {
  const d = db();
  const used = d.products.filter(p => p.cat === req.params.id).length;
  if (used) return res.status(400).json({ error: `Không thể xoá: còn ${used} sản phẩm trong danh mục này` });
  d.categories = d.categories.filter(c => c.id !== req.params.id);
  save();
  res.json({ ok: true });
});

/* ================= SẢN PHẨM ================= */
app.get('/api/products', (req, res) => res.json(db().products));

app.post('/api/products', (req, res) => {
  const d = db();
  const b = req.body || {};
  if (!b.name || !String(b.name).trim()) return res.status(400).json({ error: 'Thiếu tên sản phẩm' });
  const priceRetail = round(b.priceRetail);
  const sup = b.supplierId ? (d.suppliers || []).find(s => s.id === b.supplierId) || null : null;
  const p = {
    id: b.id && String(b.id).trim() ? String(b.id).trim() : nextId('SP', d.products),
    name: String(b.name).trim(),
    cat: b.cat || '',
    brand: b.brand || '',
    cost: round(b.cost),
    priceRetail,
    priceWholesale: round(b.priceWholesale) || Math.round((priceRetail * 0.93) / 1000) * 1000,
    stock: roundQty(b.stock),
    unit: String(b.unit || '').trim(),
    supplierId: sup ? sup.id : '',
    spec: b.spec || '',
  };
  if (d.products.some(x => x.id === p.id)) return res.status(400).json({ error: 'Mã sản phẩm đã tồn tại' });
  d.products.push(p);

  // Nếu chọn Nhà phân phối & có tồn kho ban đầu + giá vốn -> ghi nhận phiếu nhập và công nợ NPP
  if (sup && p.stock > 0 && p.cost > 0) {
    const totalCost = round(p.stock * p.cost);
    const rawPaid = b.paidAmount !== undefined && b.paidAmount !== '' ? round(b.paidAmount) : totalCost;
    const paidAmount = Math.min(totalCost, Math.max(0, rawPaid));
    const debtAmount = round(totalCost - paidAmount);
    if (debtAmount > 0) {
      sup.debt = round((sup.debt || 0) + debtAmount);
    }
    d.stockMoves.push({
      id: `NK-${Date.now()}`,
      date: new Date().toISOString().slice(0, 10),
      productId: p.id,
      productName: p.name,
      type: 'import',
      qty: p.stock,
      unitCost: p.cost,
      totalCost,
      paidAmount,
      debtAmount,
      supplierId: sup.id,
      supplierName: sup.name,
      note: 'Nhập kho ban đầu khi thêm sản phẩm',
    });
  }

  save();
  res.status(201).json(p);
});

app.put('/api/products/:id', (req, res) => {
  const d = db();
  const p = d.products.find(x => x.id === req.params.id);
  if (!p) return res.status(404).json({ error: 'Không tìm thấy sản phẩm' });
  const b = req.body || {};
  ['name', 'cat', 'brand', 'spec'].forEach(k => { if (b[k] !== undefined) p[k] = b[k]; });
  if (b.unit !== undefined) p.unit = String(b.unit || '').trim();
  if (b.supplierId !== undefined) p.supplierId = String(b.supplierId || '').trim();
  ['cost', 'priceRetail', 'priceWholesale'].forEach(k => { if (b[k] !== undefined) p[k] = round(b[k]); });
  if (b.stock !== undefined) p.stock = roundQty(b.stock);
  save();
  res.json(p);
});

app.delete('/api/products/:id', (req, res) => {
  const d = db();
  const p = d.products.find(x => x.id === req.params.id);
  d.products = d.products.filter(x => x.id !== req.params.id);
  logAudit(req, 'PRODUCT_DELETE', `Xoá sản phẩm ${p ? `${p.id} (${p.name})` : req.params.id}`, 'warn');
  save();
  res.json({ ok: true });
});

/* ================= SỔ KHO (nhập / điều chỉnh) ================= */
app.get('/api/stock-moves', (req, res) => {
  const d = db();
  const { productId = '' } = req.query;
  const list = productId ? d.stockMoves.filter(m => m.productId === productId) : d.stockMoves;
  res.json([...list].sort((a, b) => (b.date + b.id).localeCompare(a.date + a.id)).slice(0, 200));
});

/** Nhập thêm hàng vào kho (có chọn Nhà phân phối & ghi nợ nhập hàng) */
app.post('/api/products/:id/import', (req, res) => {
  const d = db();
  const p = d.products.find(x => x.id === req.params.id);
  if (!p) return res.status(404).json({ error: 'Không tìm thấy sản phẩm' });
  const b = req.body || {};
  const qty = roundQty(b.qty);
  if (qty <= 0) return res.status(400).json({ error: 'Số lượng nhập phải lớn hơn 0' });

  const unitCost = b.unitCost !== undefined && b.unitCost !== '' ? Math.max(0, round(b.unitCost)) : round(p.cost);
  const totalCost = round(qty * unitCost);
  const rawPaid = b.paidAmount !== undefined && b.paidAmount !== '' ? round(b.paidAmount) : totalCost;
  const paidAmount = Math.min(totalCost, Math.max(0, rawPaid));
  const debtAmount = round(totalCost - paidAmount);

  const sup = b.supplierId ? (d.suppliers || []).find(s => s.id === b.supplierId) || null : null;
  if (debtAmount > 0 && !sup) {
    return res.status(400).json({ error: 'Nhập hàng ghi nợ cần chọn Nhà phân phối (hoặc bấm "+ NPP mới")' });
  }

  p.stock = roundQty((p.stock || 0) + qty);
  if (unitCost > 0) p.cost = unitCost;
  if (debtAmount > 0 && sup) {
    sup.debt = round((sup.debt || 0) + debtAmount);
  }

  d.stockMoves.push({
    id: `NK-${Date.now()}`,
    date: new Date().toISOString().slice(0, 10),
    productId: p.id,
    productName: p.name,
    type: 'import',
    qty,
    unitCost,
    totalCost,
    paidAmount,
    debtAmount,
    supplierId: sup ? sup.id : '',
    supplierName: sup ? sup.name : '',
    note: b.note || 'Nhập kho',
  });
  save();
  res.json(p);
});

/* ================= NHÀ PHÂN PHỐI & NỢ NHẬP HÀNG ================= */
app.get('/api/suppliers', (req, res) => {
  const d = db();
  const stats = new Map();
  for (const m of d.stockMoves || []) {
    if (m.type !== 'import' || !m.supplierId) continue;
    const s = stats.get(m.supplierId) || { imports: 0, totalValue: 0 };
    s.imports += 1;
    s.totalValue += Number(m.totalCost || 0);
    stats.set(m.supplierId, s);
  }
  res.json((d.suppliers || []).map(sup => ({
    ...sup,
    imports: stats.get(sup.id)?.imports || 0,
    totalValue: stats.get(sup.id)?.totalValue || 0,
  })));
});

app.post('/api/suppliers', (req, res) => {
  const d = db();
  const b = req.body || {};
  if (!b.name || String(b.name).trim().length < 2) {
    return res.status(400).json({ error: 'Tên nhà phân phối phải có ít nhất 2 ký tự' });
  }
  d.suppliers = d.suppliers || [];
  const sup = {
    id: nextId('NPP', d.suppliers),
    name: String(b.name).trim(),
    phone: b.phone || '',
    address: b.address || '',
    debt: round(b.debt),
    note: b.note || '',
  };
  d.suppliers.push(sup);
  save();
  res.status(201).json(sup);
});

app.put('/api/suppliers/:id', (req, res) => {
  const d = db();
  const sup = (d.suppliers || []).find(x => x.id === req.params.id);
  if (!sup) return res.status(404).json({ error: 'Không tìm thấy nhà phân phối' });
  const b = req.body || {};
  ['name', 'phone', 'address', 'note'].forEach(k => { if (b[k] !== undefined) sup[k] = b[k]; });
  if (b.debt !== undefined) sup.debt = Math.max(0, round(b.debt));
  save();
  res.json(sup);
});

app.delete('/api/suppliers/:id', (req, res) => {
  const d = db();
  d.suppliers = (d.suppliers || []).filter(s => s.id !== req.params.id);
  save();
  res.json({ ok: true });
});

app.get('/api/suppliers/:id/detail', (req, res) => {
  const d = db();
  const sup = (d.suppliers || []).find(x => x.id === req.params.id);
  if (!sup) return res.status(404).json({ error: 'Không tìm thấy nhà phân phối' });
  const moves = (d.stockMoves || [])
    .filter(m => m.supplierId === sup.id)
    .sort((a, b) => (b.date + b.id).localeCompare(a.date + a.id));
  const payments = (d.supplierPayments || [])
    .filter(p => p.supplierId === sup.id)
    .sort((a, b) => (b.date + b.id).localeCompare(a.date + a.id));

  let totalCost = 0, paidOnImport = 0, openMoveDebt = 0;
  const byProdMap = new Map();
  for (const m of moves) {
    if (m.type !== 'import') continue;
    const tc = Number(m.totalCost || 0);
    const pa = Number(m.paidAmount || 0);
    const da = Number(m.debtAmount || 0);
    totalCost += tc;
    paidOnImport += pa;
    openMoveDebt += da;
    const bp = byProdMap.get(m.productId) || {
      productId: m.productId,
      productName: m.productName,
      imports: 0,
      totalQty: 0,
      totalCost: 0,
      paidAmount: 0,
      debtAmount: 0,
    };
    bp.imports += 1;
    bp.totalQty = roundQty(bp.totalQty + Number(m.qty || 0));
    bp.totalCost += tc;
    bp.paidAmount += pa;
    bp.debtAmount += da;
    byProdMap.set(m.productId, bp);
  }
  const paidLater = payments.reduce((s, p) => s + Number(p.amount || 0), 0);
  const currentDebt = round(sup.debt || 0);
  const totalBase = Math.max(totalCost, currentDebt);
  const totalPaid = Math.max(0, totalBase - currentDebt);
  const paidPct = totalBase > 0 ? Math.round((totalPaid / totalBase) * 100) : 100;

  res.json({
    supplier: sup,
    moves,
    payments,
    byProduct: [...byProdMap.values()].sort((a, b) => b.debtAmount - a.debtAmount || b.totalCost - a.totalCost),
    summary: {
      totalImports: moves.filter(m => m.type === 'import').length,
      totalCost: round(totalCost),
      paidOnImport: round(paidOnImport),
      paidLater: round(paidLater),
      totalPaid: round(totalPaid),
      currentDebt,
      openMoveDebt: round(openMoveDebt),
      paidPct,
    },
  });
});

app.post('/api/suppliers/:id/pay', (req, res) => {
  const d = db();
  const sup = (d.suppliers || []).find(x => x.id === req.params.id);
  if (!sup) return res.status(404).json({ error: 'Không tìm thấy nhà phân phối' });
  const amount = round((req.body || {}).amount);
  if (amount <= 0) return res.status(400).json({ error: 'Số tiền trả phải lớn hơn 0' });
  if (amount > (sup.debt || 0)) return res.status(400).json({ error: `Chỉ còn nợ ${sup.debt || 0}` });

  // Tự động phân bổ trả nợ vào các phiếu nhập còn nợ cũ nhất trước (FIFO)
  let remaining = amount;
  const allocations = [];
  const openMoves = (d.stockMoves || [])
    .filter(m => m.type === 'import' && m.supplierId === sup.id && Number(m.debtAmount || 0) > 0)
    .sort((a, b) => (a.date + a.id).localeCompare(b.date + b.id));
  for (const m of openMoves) {
    if (remaining <= 0) break;
    const take = Math.min(remaining, round(m.debtAmount));
    if (take > 0) {
      m.paidAmount = round(Number(m.paidAmount || 0) + take);
      m.debtAmount = Math.max(0, round(Number(m.debtAmount || 0) - take));
      allocations.push({ moveId: m.id, productName: m.productName, amount: take });
      remaining = round(remaining - take);
    }
  }

  sup.debt = Math.max(0, round((sup.debt || 0) - amount));
  d.supplierPayments = d.supplierPayments || [];
  d.supplierPayments.push({
    id: `PC-${Date.now()}`,
    date: new Date().toISOString().slice(0, 10),
    supplierId: sup.id,
    supplierName: sup.name,
    amount,
    allocations,
    note: String((req.body || {}).note || '').trim() || 'Trả nợ nhà phân phối',
  });
  save();
  res.json({ ...sup, allocations });
});

/* ================= ĐƠN NHẬP HÀNG (nhiều SP từ 1 NPP) ================= */
app.get('/api/import-orders', (req, res) => {
  const d = db();
  res.json([...(d.importOrders || [])].sort((a, b) => (b.date + b.id).localeCompare(a.date + a.id)));
});

app.post('/api/import-orders', (req, res) => {
  const d = db();
  const b = req.body || {};
  if (!Array.isArray(b.items) || !b.items.length) {
    return res.status(400).json({ error: 'Đơn nhập hàng phải có ít nhất 1 sản phẩm' });
  }
  const productMap = new Map(d.products.map(p => [p.id, p]));
  const catMap = new Map(d.categories.map(c => [c.id, c]));
  const sup = b.supplierId ? (d.suppliers || []).find(s => s.id === b.supplierId) || null : null;

  const items = [];
  let totalCost = 0;
  for (const it of b.items) {
    const p = productMap.get(it.productId);
    if (!p) return res.status(400).json({ error: `Sản phẩm ${it.productId} không tồn tại` });
    const qty = roundQty(it.qty);
    if (qty <= 0) return res.status(400).json({ error: `Số lượng nhập của ${p.name} phải lớn hơn 0` });
    const unitCost = it.unitCost !== undefined && it.unitCost !== '' ? Math.max(0, round(it.unitCost)) : round(p.cost);
    const lineTotal = round(qty * unitCost);
    const unit = String(it.unit || p.unit || catMap.get(p.cat)?.unit || 'cái').trim();
    totalCost += lineTotal;
    items.push({ productId: p.id, name: p.name, qty, unit, unitCost, lineTotal });
  }
  totalCost = round(totalCost);

  const rawPaid = b.paidAmount !== undefined && b.paidAmount !== '' ? round(b.paidAmount) : totalCost;
  const paidAmount = Math.min(totalCost, Math.max(0, rawPaid));
  const debtAmount = round(totalCost - paidAmount);

  if (debtAmount > 0 && !sup) {
    return res.status(400).json({ error: 'Đơn nhập ghi nợ cần chọn Nhà phân phối (hoặc bấm "+ NPP mới")' });
  }

  const orderId = nextId('DN', d.importOrders || [], 1000);
  const orderDate = b.date ? toIso(b.date) : new Date().toISOString().slice(0, 10);
  const order = {
    id: orderId,
    supplierId: sup ? sup.id : '',
    supplierName: sup ? sup.name : 'Tự nhập',
    date: orderDate,
    items,
    totalCost,
    paidAmount,
    debtAmount,
    status: computeInvoiceStatus(totalCost, paidAmount),
    note: String(b.note || '').trim(),
    createdBy: b.createdBy || 'Quản trị viên',
  };

  // Phân bổ tiền trả/nợ theo tỷ lệ cho từng dòng sổ kho để thống kê NPP theo sản phẩm chính xác
  let remainPaid = paidAmount;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const p = productMap.get(it.productId);
    p.stock = roundQty((p.stock || 0) + it.qty);
    if (it.unitCost > 0) p.cost = it.unitCost;
    if (sup && !p.supplierId) p.supplierId = sup.id;

    const linePaid = i === items.length - 1
      ? remainPaid
      : Math.min(remainPaid, totalCost > 0 ? round((it.lineTotal / totalCost) * paidAmount) : 0);
    remainPaid = Math.max(0, round(remainPaid - linePaid));
    const lineDebt = Math.max(0, round(it.lineTotal - linePaid));

    d.stockMoves.push({
      id: `NK-${Date.now()}-${it.productId}`,
      orderId,
      date: orderDate,
      productId: it.productId,
      productName: it.name,
      type: 'import',
      qty: it.qty,
      unitCost: it.unitCost,
      totalCost: it.lineTotal,
      paidAmount: linePaid,
      debtAmount: lineDebt,
      supplierId: sup ? sup.id : '',
      supplierName: sup ? sup.name : '',
      note: order.note ? `${orderId}: ${order.note}` : `Đơn nhập ${orderId}`,
    });
  }

  if (debtAmount > 0 && sup) {
    sup.debt = round((sup.debt || 0) + debtAmount);
  }

  d.importOrders = d.importOrders || [];
  d.importOrders.push(order);
  save();
  res.status(201).json(order);
});

/* ================= KHÁCH HÀNG ================= */
app.get('/api/customers', (req, res) => {
  const d = db();
  const { type = '' } = req.query;
  const list = type ? d.customers.filter(c => c.type === type) : d.customers;
  // kèm thống kê mua hàng để hiển thị ở trang khách hàng
  const byId = new Map();
  const byName = new Map();
  for (const inv of d.invoices) {
    if (inv.status === 'cancel') continue;
    const invDebt = Math.max(0, inv.total - Number(inv.customerPaid || 0));
    const targetMap = inv.customerId ? byId : byName;
    const key = inv.customerId || inv.customer;
    const s = targetMap.get(key) || { orders: 0, revenue: 0, debtInvoices: 0 };
    s.orders += 1;
    s.revenue += inv.total;
    if (invDebt > 0) s.debtInvoices += 1;
    targetMap.set(key, s);
  }
  res.json(list.map(c => {
    const s1 = byId.get(c.id) || { orders: 0, revenue: 0, debtInvoices: 0 };
    const s2 = byName.get(c.name) || { orders: 0, revenue: 0, debtInvoices: 0 };
    return {
      ...c,
      orders: s1.orders + s2.orders,
      revenue: s1.revenue + s2.revenue,
      debtInvoices: s1.debtInvoices + s2.debtInvoices,
    };
  }));
});

app.post('/api/customers', (req, res) => {
  const d = db();
  const b = req.body || {};
  if (!b.name || String(b.name).trim().length < 2) {
    return res.status(400).json({ error: 'Tên khách hàng phải có ít nhất 2 ký tự' });
  }
  const c = {
    id: nextId('KH', d.customers),
    name: String(b.name).trim(),
    phone: b.phone || '',
    address: b.address || '',
    type: b.type === 'wholesale' ? 'wholesale' : 'retail',
    debt: round(b.debt),
    note: b.note || '',
  };
  d.customers.push(c);
  save();
  res.status(201).json(c);
});

app.put('/api/customers/:id', (req, res) => {
  const d = db();
  const c = d.customers.find(x => x.id === req.params.id);
  if (!c) return res.status(404).json({ error: 'Không tìm thấy khách hàng' });
  const b = req.body || {};
  ['name', 'phone', 'address', 'note'].forEach(k => { if (b[k] !== undefined) c[k] = b[k]; });
  if (b.type !== undefined) c.type = b.type === 'wholesale' ? 'wholesale' : 'retail';
  if (b.debt !== undefined) c.debt = round(b.debt);
  save();
  res.json(c);
});

app.delete('/api/customers/:id', adminOnly, (req, res) => {
  const d = db();
  d.customers = d.customers.filter(c => c.id !== req.params.id);
  save();
  res.json({ ok: true });
});

/** Chi tiết công nợ khách hàng: danh sách hóa đơn + lịch sử thu nợ */
app.get('/api/customers/:id/debt-detail', (req, res) => {
  const d = db();
  const c = d.customers.find(x => x.id === req.params.id);
  if (!c) return res.status(404).json({ error: 'Không tìm thấy khách hàng' });
  const invoices = d.invoices
    .filter(inv => inv.status !== 'cancel' && (inv.customerId === c.id || (!inv.customerId && inv.customer === c.name)))
    .sort((a, b) => (b.date + b.id).localeCompare(a.date + a.id));
  const payments = d.payments
    .filter(p => p.customerId === c.id)
    .sort((a, b) => (b.date + b.id).localeCompare(a.date + a.id));
  res.json({ customer: c, invoices, payments });
});

/** Thu nợ khách hàng: giảm công nợ + tự động phân bổ vào các hóa đơn nợ cũ nhất trước (FIFO) */
app.post('/api/customers/:id/pay', (req, res) => {
  const d = db();
  const c = d.customers.find(x => x.id === req.params.id);
  if (!c) return res.status(404).json({ error: 'Không tìm thấy khách hàng' });
  const amount = round((req.body || {}).amount);
  if (amount <= 0) return res.status(400).json({ error: 'Số tiền thu phải lớn hơn 0' });
  if (amount > c.debt) return res.status(400).json({ error: `Khách chỉ còn nợ ${c.debt}` });

  // Tự động trừ dần vào các hóa đơn còn nợ (từ cũ nhất đến mới nhất)
  let remaining = amount;
  const allocations = [];
  const openInvoices = d.invoices
    .filter(inv =>
      inv.status !== 'cancel' &&
      (inv.customerId === c.id || (!inv.customerId && inv.customer === c.name)) &&
      inv.total - Number(inv.customerPaid || 0) > 0
    )
    .sort((a, b) => (a.date + a.id).localeCompare(b.date + b.id));

  for (const inv of openInvoices) {
    if (remaining <= 0) break;
    const invDebt = round(inv.total - Number(inv.customerPaid || 0));
    const take = Math.min(remaining, invDebt);
    if (take > 0) {
      inv.customerPaid = round(Number(inv.customerPaid || 0) + take);
      inv.status = computeInvoiceStatus(inv.total, inv.customerPaid);
      allocations.push({ invoiceId: inv.id, amount: take });
      remaining = round(remaining - take);
    }
  }

  c.debt = Math.max(0, round(c.debt - amount));
  d.payments.push({
    id: `PT-${Date.now()}`,
    date: new Date().toISOString().slice(0, 10),
    customerId: c.id,
    customerName: c.name,
    amount,
    allocations,
    note: (req.body || {}).note || 'Thu nợ',
  });
  save();
  res.json({ ...c, allocations });
});

/** Lịch sử thu nợ */
app.get('/api/payments', (req, res) => {
  const d = db();
  res.json([...d.payments].sort((a, b) => (b.date + b.id).localeCompare(a.date + a.id)).slice(0, 100));
});

/* ================= HÓA ĐƠN ================= */
const CANCEL_RETENTION_MS = 7 * 24 * 3600 * 1000;

/** Tự động xoá các hóa đơn đã huỷ quá 7 ngày */
function purgeExpiredCancelledInvoices(d) {
  if (!Array.isArray(d.invoices)) return 0;
  const now = Date.now();
  const before = d.invoices.length;
  d.invoices = d.invoices.filter(inv => {
    if (inv.status !== 'cancel') return true;
    const raw = inv.canceledAt || (inv.date ? `${inv.date}T23:59:59Z` : '');
    const ts = raw ? new Date(raw).getTime() : 0;
    if (!Number.isFinite(ts) || ts <= 0) return false;
    return now - ts <= CANCEL_RETENTION_MS;
  });
  return before - d.invoices.length;
}

app.get('/api/invoices', (req, res) => {
  const d = db();
  if (purgeExpiredCancelledInvoices(d) > 0) save();
  const { from = '', to = '', q = '', status = '' } = req.query;
  let list = filterInvoices(d.invoices, from, to, true);
  if (status === 'debt') {
    list = list.filter(i => i.status !== 'cancel' && i.total - Number(i.customerPaid || 0) > 0);
  } else if (status) {
    list = list.filter(i => i.status === status);
  }
  if (q) {
    const k = String(q).toLowerCase();
    list = list.filter(i =>
      i.id.toLowerCase().includes(k) ||
      String(i.customer).toLowerCase().includes(k) ||
      String(i.note || '').toLowerCase().includes(k) ||
      i.items.some(it => String(it.name).toLowerCase().includes(k)));
  }
  res.json([...list].sort((a, b) => (b.date + b.id).localeCompare(a.date + a.id)));
});

app.post('/api/invoices', (req, res) => {
  const d = db();
  const b = req.body || {};
  if (!Array.isArray(b.items) || !b.items.length) {
    return res.status(400).json({ error: 'Hóa đơn phải có ít nhất 1 sản phẩm' });
  }
  const productMap = new Map(d.products.map(p => [p.id, p]));
  const catMap = new Map(d.categories.map(c => [c.id, c]));
  const custType = b.custType === 'wholesale' ? 'wholesale' : 'retail';

  // Chuẩn hoá item: luôn chốt đơn giá & đơn vị tính tại thời điểm bán
  const items = [];
  for (const it of b.items) {
    const p = productMap.get(it.productId);
    if (!p) return res.status(400).json({ error: `Sản phẩm ${it.productId} không tồn tại` });
    const qty = roundQty(it.qty);
    if (qty <= 0) return res.status(400).json({ error: `Số lượng của ${p.name} phải lớn hơn 0` });
    const price = Number(it.price) || priceFor(p, custType);
    const unit = String(it.unit || p.unit || catMap.get(p.cat)?.unit || '').trim();
    items.push({ productId: p.id, name: p.name, qty, unit, price: round(price) });
  }

  // Kiểm tra tồn kho
  for (const it of items) {
    const p = productMap.get(it.productId);
    if (it.qty > p.stock) {
      return res.status(400).json({ error: `${p.name} chỉ còn ${p.stock} trong kho` });
    }
  }

  const { subtotal, total } = calcInvoice(items, round(b.discountAmt), Number(b.discountPct) || 0);
  const rawPaid = b.customerPaid !== undefined ? round(b.customerPaid) : (b.status === 'unpaid' ? 0 : total);
  const paid = Math.min(total, Math.max(0, rawPaid));
  const debt = round(total - paid);

  // Tìm khách hàng gắn với hóa đơn (ưu tiên customerId)
  let cust = null;
  if (b.customerId) {
    cust = d.customers.find(x => x.id === b.customerId) || null;
  } else if (b.customer && b.customer !== 'Khách lẻ') {
    cust = d.customers.find(x => x.name === b.customer) || null;
  }

  if (debt > 0 && !cust) {
    return res.status(400).json({ error: 'Hóa đơn ghi nợ cần chọn khách hàng cụ thể (hoặc bấm "+ Khách mới")' });
  }

  const inv = {
    id: nextId('HD', d.invoices, 1000),
    customerId: cust ? cust.id : '',
    customer: cust ? cust.name : (b.customer || 'Khách lẻ'),
    custType,
    date: b.date ? toIso(b.date) : new Date().toISOString().slice(0, 10),
    items,
    subtotal,
    discountAmt: round(b.discountAmt),
    discountPct: Number(b.discountPct) || 0,
    total,
    customerPaid: paid,
    status: computeInvoiceStatus(total, paid),
    note: String(b.note || '').trim(),
    createdBy: b.createdBy || 'Quản trị viên',
  };

  // Trừ tồn kho + ghi sổ kho
  for (const it of items) {
    const p = productMap.get(it.productId);
    p.stock = roundQty(p.stock - it.qty);
    d.stockMoves.push({
      id: `XK-${Date.now()}-${it.productId}`,
      date: inv.date,
      productId: it.productId,
      productName: it.name,
      type: 'sale',
      qty: -it.qty,
      note: `Bán hàng ${inv.id}`,
    });
  }

  // Ghi công nợ nếu khách trả thiếu
  if (debt > 0 && cust) {
    cust.debt = round((cust.debt || 0) + debt);
  }

  d.invoices.push(inv);
  save();
  res.status(201).json(inv);
});

/** Thu nợ trực tiếp theo từng hóa đơn */
app.post('/api/invoices/:id/pay', (req, res) => {
  const d = db();
  const inv = d.invoices.find(i => i.id === req.params.id);
  if (!inv) return res.status(404).json({ error: 'Không tìm thấy hóa đơn' });
  if (inv.status === 'cancel') return res.status(400).json({ error: 'Hóa đơn đã huỷ' });

  const remaining = round(inv.total - Number(inv.customerPaid || 0));
  if (remaining <= 0) return res.status(400).json({ error: 'Hóa đơn này đã thanh toán đủ' });

  const amount = round((req.body || {}).amount);
  if (amount <= 0) return res.status(400).json({ error: 'Số tiền thu phải lớn hơn 0' });
  if (amount > remaining) return res.status(400).json({ error: `Hóa đơn chỉ còn nợ ${remaining}` });

  inv.customerPaid = round(Number(inv.customerPaid || 0) + amount);
  inv.status = computeInvoiceStatus(inv.total, inv.customerPaid);

  const cust = findInvoiceCustomer(d, inv);
  if (cust) {
    cust.debt = Math.max(0, round((cust.debt || 0) - amount));
  }

  d.payments.push({
    id: `PT-${Date.now()}`,
    date: new Date().toISOString().slice(0, 10),
    customerId: cust ? cust.id : (inv.customerId || ''),
    customerName: inv.customer,
    invoiceId: inv.id,
    allocations: [{ invoiceId: inv.id, amount }],
    amount,
    note: String((req.body || {}).note || '').trim() || `Thu nợ hóa đơn ${inv.id}`,
  });

  save();
  res.json({ invoice: inv, customer: cust });
});

/** Huỷ hóa đơn: hoàn kho + giảm công nợ */
app.patch('/api/invoices/:id/cancel', (req, res) => {
  const d = db();
  const inv = d.invoices.find(i => i.id === req.params.id);
  if (!inv) return res.status(404).json({ error: 'Không tìm thấy hóa đơn' });
  if (inv.status === 'cancel') return res.status(400).json({ error: 'Hóa đơn đã huỷ' });

  const productMap = new Map(d.products.map(p => [p.id, p]));
  for (const it of inv.items) {
    const p = productMap.get(it.productId);
    if (p) {
      p.stock = roundQty(p.stock + it.qty);
      d.stockMoves.push({
        id: `TH-${Date.now()}-${it.productId}`,
        date: new Date().toISOString().slice(0, 10),
        productId: it.productId,
        productName: it.name,
        type: 'return',
        qty: it.qty,
        note: `Huỷ hóa đơn ${inv.id}`,
      });
    }
  }
  const debt = inv.total - Number(inv.customerPaid || 0);
  if (debt > 0) {
    const c = findInvoiceCustomer(d, inv);
    if (c) c.debt = Math.max(0, round(c.debt - debt));
  }
  inv.status = 'cancel';
  inv.canceledAt = new Date().toISOString();
  logAudit(req, 'INVOICE_CANCEL', `Huỷ hóa đơn ${inv.id} (${inv.customer}, ${inv.total}đ)`, 'warn');
  save();
  res.json(inv);
});

/* ================= BÁO CÁO ================= */
app.get('/api/reports/revenue', (req, res) => {
  const d = db();
  const { from = '', to = '', groupBy = 'category' } = req.query;
  const productMap = new Map(d.products.map(p => [p.id, p]));
  const catMap = new Map(d.categories.map(c => [c.id, c]));
  const invoices = filterInvoices(d.invoices, from, to);

  const buckets = new Map();
  for (const inv of invoices) {
    if (groupBy === 'customer-type') {
      const k = inv.custType === 'wholesale' ? 'Bán buôn' : 'Bán lẻ';
      const b = buckets.get(k) || { name: k, revenue: 0, profit: 0, orders: 0 };
      b.revenue += inv.total; b.profit += profitOf(inv, productMap); b.orders += 1;
      buckets.set(k, b);
      continue;
    }
    for (const it of inv.items) {
      const p = productMap.get(it.productId);
      const k = groupBy === 'product'
        ? (p ? p.name : it.name)
        : (p ? (catMap.get(p.cat)?.name || 'Khác') : 'Khác');
      const b = buckets.get(k) || { name: k, revenue: 0, profit: 0, qty: 0, orders: 0 };
      b.revenue += it.price * it.qty;
      b.profit += (it.price - (p ? p.cost : 0)) * it.qty;
      b.qty += it.qty;
      buckets.set(k, b);
    }
  }

  res.json({
    groupBy,
    rows: [...buckets.values()].sort((a, b) => b.revenue - a.revenue),
  });
});

/* ================= PHÂN QUYỀN =================
   2 vai trò:
   - admin   : toàn quyền (cài đặt, người dùng, xoá dữ liệu, sao lưu)
   - manager : bán hàng, kho, khách hàng, báo cáo (không xoá, không vào cài đặt)
   Phiên đăng nhập lưu ở db.sessions, client gửi kèm header Authorization: Bearer <token>
   =============================================== */

/** Lấy user hiện tại từ token */
function currentUser(req) {
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) return null;
  const d = db();
  const s = d.sessions.find(x => x.token === token);
  if (!s) return null;
  const u = d.users.find(x => x.id === s.userId);
  if (!u || u.active === false) return null;
  s.lastSeen = new Date().toISOString();
  return u;
}

/** Bắt buộc đăng nhập */
function auth(req, res, next) {
  const u = currentUser(req);
  if (!u) return res.status(401).json({ error: 'Chưa đăng nhập hoặc phiên đã hết hạn' });
  req.user = u;
  next();
}

/** Chỉ quản trị viên */
function adminOnly(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Chỉ quản trị viên mới có quyền thực hiện thao tác này' });
  }
  next();
}

/** Bỏ mật khẩu trước khi trả user về client */
const safeUser = u => ({
  id: u.id, username: u.username, name: u.name,
  role: u.role, active: u.active !== false, createdAt: u.createdAt,
});

/* ================= ĐĂNG NHẬP / ĐĂNG XUẤT ================= */
/* ================= CHỐNG DÒ MẬT KHẨU =================
   App có thể mở ra internet (link công khai) nên phải chặn thử sai liên tục:
   quá 6 lần sai trong 5 phút cho cùng 1 IP thì tạm khoá 5 phút. */
const loginFails = new Map();   // ip -> { count, first }
const FAIL_MAX = 6;
const FAIL_WINDOW = 5 * 60 * 1000;

function loginBlocked(ip) {
  const r = loginFails.get(ip);
  if (!r) return 0;
  if (Date.now() - r.first > FAIL_WINDOW) { loginFails.delete(ip); return 0; }
  return r.count >= FAIL_MAX ? Math.ceil((FAIL_WINDOW - (Date.now() - r.first)) / 1000) : 0;
}

function noteLoginFail(ip) {
  const r = loginFails.get(ip);
  if (!r || Date.now() - r.first > FAIL_WINDOW) loginFails.set(ip, { count: 1, first: Date.now() });
  else r.count += 1;
}

app.post('/api/auth/login', (req, res) => {
  const ip = clientIp(req);
  const wait = loginBlocked(ip);
  if (wait) {
    logAudit(req, 'LOGIN_BLOCKED', `IP bị tạm khoá do thử sai nhiều lần (${Math.ceil(wait / 60)}p)`, 'danger');
    save();
    return res.status(429).json({ error: `Sai quá nhiều lần. Thử lại sau ${Math.ceil(wait / 60)} phút.` });
  }

  const { username = '', password = '' } = req.body || {};
  const d = db();
  const u = d.users.find(x => String(x.username).toLowerCase() === String(username).trim().toLowerCase());

  if (!u || !verifyPassword(password, u.password)) {
    noteLoginFail(ip);
    logAudit(req, 'LOGIN_FAIL', `Đăng nhập thất bại tài khoản "${String(username).trim()}"`, 'warn');
    save();
    return res.status(401).json({ error: 'Tên đăng nhập hoặc mật khẩu không đúng' });
  }
  if (u.active === false) {
    logAudit(req, 'LOGIN_FAIL', `Tài khoản "${u.username}" đang bị khoá`, 'warn', u);
    save();
    return res.status(403).json({ error: 'Tài khoản đã bị khoá' });
  }
  loginFails.delete(ip);   // đăng nhập đúng thì xoá bộ đếm

  // Tự động nâng cấp mật khẩu cũ (plain-text) sang scrypt$ + salt ngay khi đăng nhập
  if (!String(u.password || '').startsWith('scrypt$')) {
    u.password = hashPassword(password);
  }

  const token = crypto.randomUUID();
  // Dọn phiên cũ hơn 30 ngày cho gọn
  const cutoff = Date.now() - 30 * 24 * 3600 * 1000;
  d.sessions = d.sessions.filter(s => new Date(s.createdAt).getTime() > cutoff);
  const nowIso = new Date().toISOString();
  d.sessions.push({
    id: token.slice(0, 8),
    token,
    userId: u.id,
    ip,
    userAgent: String(req.headers['user-agent'] || '').slice(0, 120),
    createdAt: nowIso,
    lastSeen: nowIso,
  });
  logAudit(req, 'LOGIN_OK', `Đăng nhập thành công (${u.role})`, 'info', u);
  save();

  res.json({ token, user: safeUser(u) });
});

app.post('/api/auth/logout', (req, res) => {
  const d = db();
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  d.sessions = d.sessions.filter(s => s.token !== token);
  save();
  res.json({ ok: true });
});

app.get('/api/auth/me', (req, res) => res.json(safeUser(req.user)));

/** Danh sách phiên đăng nhập đang hoạt động (admin xem tất cả, manager chỉ xem của mình) */
app.get('/api/auth/sessions', (req, res) => {
  const d = db();
  const curToken = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const userMap = new Map(d.users.map(u => [u.id, u]));
  const list = d.sessions
    .filter(s => req.user.role === 'admin' || s.userId === req.user.id)
    .map(s => {
      const u = userMap.get(s.userId);
      return {
        id: s.id || s.token.slice(0, 8),
        userId: s.userId,
        username: u?.username || '—',
        userName: u?.name || '—',
        role: u?.role || 'manager',
        ip: s.ip || '—',
        userAgent: s.userAgent || 'Trình duyệt',
        createdAt: s.createdAt,
        lastSeen: s.lastSeen || s.createdAt,
        isCurrent: s.token === curToken,
      };
    })
    .sort((a, b) => String(b.lastSeen).localeCompare(String(a.lastSeen)));
  res.json(list);
});

/** Thu hồi 1 phiên đăng nhập cụ thể */
app.delete('/api/auth/sessions/:id', (req, res) => {
  const d = db();
  const target = d.sessions.find(s => (s.id || s.token.slice(0, 8)) === req.params.id);
  if (!target) return res.status(404).json({ error: 'Không tìm thấy phiên đăng nhập' });
  if (req.user.role !== 'admin' && target.userId !== req.user.id) {
    return res.status(403).json({ error: 'Không có quyền thu hồi phiên của người khác' });
  }
  d.sessions = d.sessions.filter(s => s.token !== target.token);
  logAudit(req, 'REVOKE_SESSION', `Thu hồi phiên ${req.params.id}`, 'warn');
  save();
  res.json({ ok: true });
});

/** Đăng xuất khỏi tất cả các thiết bị khác (giữ lại thiết bị hiện tại) */
app.post('/api/auth/logout-all', (req, res) => {
  const d = db();
  const curToken = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const allUsers = req.user.role === 'admin' && Boolean((req.body || {}).allUsers);
  const before = d.sessions.length;
  d.sessions = d.sessions.filter(s => {
    if (s.token === curToken) return true;
    if (allUsers) return false;
    return s.userId !== req.user.id;
  });
  const removed = before - d.sessions.length;
  logAudit(req, 'LOGOUT_ALL', `Đăng xuất ${removed} thiết bị khác${allUsers ? ' (toàn hệ thống)' : ''}`, 'warn');
  save();
  res.json({ ok: true, removed });
});

/** Nhật ký bảo mật (chỉ admin) */
app.get('/api/audit-logs', adminOnly, (req, res) => {
  const d = db();
  res.json((d.auditLogs || []).slice(0, 200));
});

/* ================= NGƯỜI DÙNG (chỉ admin) ================= */
app.get('/api/users', adminOnly, (req, res) => {
  res.json(db().users.map(safeUser));
});

app.post('/api/users', adminOnly, (req, res) => {
  const d = db();
  const b = req.body || {};
  const username = String(b.username || '').trim().toLowerCase();
  if (!/^[a-z0-9_.-]{3,}$/.test(username)) {
    return res.status(400).json({ error: 'Tên đăng nhập tối thiểu 3 ký tự, chỉ chữ thường/số/._-' });
  }
  if (d.users.some(u => u.username.toLowerCase() === username)) {
    return res.status(400).json({ error: 'Tên đăng nhập đã tồn tại' });
  }
  if (String(b.password || '').length < 6) {
    return res.status(400).json({ error: 'Mật khẩu mới phải có ít nhất 6 ký tự' });
  }
  const u = {
    id: nextId('USR', d.users),
    username,
    name: String(b.name || username).trim(),
    role: b.role === 'admin' ? 'admin' : 'manager',
    password: hashPassword(b.password),
    active: true,
    createdAt: new Date().toISOString().slice(0, 10),
  };
  d.users.push(u);
  logAudit(req, 'USER_CREATE', `Tạo tài khoản ${u.username} (${u.role})`, 'info');
  save();
  res.status(201).json(safeUser(u));
});

app.put('/api/users/:id', adminOnly, (req, res) => {
  const d = db();
  const u = d.users.find(x => x.id === req.params.id);
  if (!u) return res.status(404).json({ error: 'Không tìm thấy người dùng' });
  const b = req.body || {};

  if (b.username !== undefined) {
    const nextUsername = String(b.username || '').trim().toLowerCase();
    if (!/^[a-z0-9_.-]{3,}$/.test(nextUsername)) {
      return res.status(400).json({ error: 'Tên đăng nhập tối thiểu 3 ký tự, chỉ chữ thường/số/._-' });
    }
    if (d.users.some(x => x.id !== u.id && x.username.toLowerCase() === nextUsername)) {
      return res.status(400).json({ error: 'Tên đăng nhập đã tồn tại' });
    }
    u.username = nextUsername;
  }
  if (b.name !== undefined) u.name = String(b.name).trim();
  if (b.role !== undefined) {
    // Không cho hạ quyền admin cuối cùng
    const admins = d.users.filter(x => x.role === 'admin' && x.active !== false);
    if (u.role === 'admin' && b.role !== 'admin' && admins.length <= 1) {
      return res.status(400).json({ error: 'Phải còn ít nhất 1 quản trị viên' });
    }
    u.role = b.role === 'admin' ? 'admin' : 'manager';
  }
  if (b.active !== undefined) {
    if (u.id === req.user.id && b.active === false) {
      return res.status(400).json({ error: 'Không thể tự khoá tài khoản của mình' });
    }
    u.active = !!b.active;
    if (!u.active) d.sessions = d.sessions.filter(s => s.userId !== u.id);
  }
  if (b.password) {
    if (String(b.password).length < 6) {
      return res.status(400).json({ error: 'Mật khẩu phải có ít nhất 6 ký tự' });
    }
    u.password = hashPassword(b.password);
    d.sessions = d.sessions.filter(s => s.userId !== u.id);
  }
  logAudit(req, 'USER_UPDATE', `Cập nhật tài khoản ${u.username}`, 'warn');
  save();
  res.json(safeUser(u));
});

app.delete('/api/users/:id', adminOnly, (req, res) => {
  const d = db();
  const u = d.users.find(x => x.id === req.params.id);
  if (!u) return res.status(404).json({ error: 'Không tìm thấy người dùng' });
  if (u.id === req.user.id) return res.status(400).json({ error: 'Không thể xoá chính mình' });
  if (u.role === 'admin' && d.users.filter(x => x.role === 'admin').length <= 1) {
    return res.status(400).json({ error: 'Phải còn ít nhất 1 quản trị viên' });
  }
  d.users = d.users.filter(x => x.id !== u.id);
  d.sessions = d.sessions.filter(s => s.userId !== u.id);
  logAudit(req, 'USER_DELETE', `Xoá tài khoản ${u.username}`, 'danger');
  save();
  res.json({ ok: true });
});

/** Đổi mật khẩu của chính mình */
app.put('/api/users/me/password', (req, res) => {
  const d = db();
  const u = d.users.find(x => x.id === req.user.id);
  const { current = '', next = '' } = req.body || {};
  if (!verifyPassword(current, u.password)) {
    return res.status(400).json({ error: 'Mật khẩu hiện tại không đúng' });
  }
  if (String(next).length < 6) {
    return res.status(400).json({ error: 'Mật khẩu mới phải có ít nhất 6 ký tự' });
  }
  u.password = hashPassword(next);
  const curToken = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  d.sessions = d.sessions.filter(s => s.userId !== u.id || s.token === curToken);
  logAudit(req, 'CHANGE_PASSWORD', `Đổi mật khẩu tài khoản ${u.username}`, 'warn');
  save();
  res.json({ ok: true });
});

/* ================= CÀI ĐẶT ================= */
const SETTING_FIELDS = [
  'storeName', 'address', 'phone', 'footerNote', 'lowStockThreshold', 'currency',
  'bankId', 'bankName', 'accountNo', 'accountName', 'qrEnabled',
  'maintenanceMode', 'maintenanceMessage',
];

/** Trả cấu hình cho client (không bao giờ trả mật khẩu) */
function publicSettings() {
  const { managerPassword, ...rest } = db().settings;
  return rest;
}

app.get('/api/settings', (req, res) => res.json(publicSettings()));

/* ================= LINK CHO ĐIỆN THOẠI =================
   - lan:    địa chỉ trong WiFi nhà (chỉ dùng khi cùng mạng)
   - public: link ngoài internet, do file Mo-App-Cong-Khai.bat ghi vào
             data/public-url.txt sau khi mở đường hầm cloudflared */
app.get('/api/lan-info', (req, res) => {
  const lan = lanUrls(activePort);

  let publicUrl = '';
  try {
    const f = path.join(DATA_DIR, 'public-url.txt');
    if (fs.existsSync(f)) publicUrl = fs.readFileSync(f, 'utf-8').trim();
  } catch { /* không có file thì thôi */ }

  res.json({
    port: activePort,
    local: `http://localhost:${activePort}`,
    lan,                          // ví dụ ["http://192.168.1.13:4000"]
    best: lan[0] || `http://localhost:${activePort}`,
    public: publicUrl || null,    // ví dụ "https://abc-xyz.trycloudflare.com"
  });
});

app.put('/api/settings', adminOnly, (req, res) => {
  const d = db();
  const body = req.body || {};
  const prevMaint = Boolean(d.settings.maintenanceMode);
  SETTING_FIELDS.forEach(k => { if (body[k] !== undefined) d.settings[k] = body[k]; });
  if (d.settings.lowStockThreshold !== undefined) {
    d.settings.lowStockThreshold = Math.max(0, Number(d.settings.lowStockThreshold) || 0);
  }
  d.settings.maintenanceMode = Boolean(d.settings.maintenanceMode);
  if (body.maintenanceMode !== undefined && Boolean(body.maintenanceMode) !== prevMaint) {
    logAudit(
      req,
      d.settings.maintenanceMode ? 'MAINTENANCE_ON' : 'MAINTENANCE_OFF',
      d.settings.maintenanceMode ? `Bật bảo trì: ${d.settings.maintenanceMessage || ''}` : 'Tắt chế độ bảo trì',
      'warn',
    );
  }
  save();
  res.json(publicSettings());
});

/* ================= SAO LƯU / PHỤC HỒI ================= */
app.get('/api/backup', adminOnly, (req, res) => {
  res.setHeader('Content-Disposition', `attachment; filename="pmbanhang-backup-${new Date().toISOString().slice(0, 10)}.json"`);
  res.json(db());
});

app.post('/api/restore', adminOnly, (req, res) => {
  const b = req.body || {};
  if (!Array.isArray(b.products) || !Array.isArray(b.invoices)) {
    return res.status(400).json({ error: 'File sao lưu không hợp lệ' });
  }
  const d = db();
  d.settings = { ...d.settings, ...(b.settings || {}), managerPassword: d.settings.managerPassword };
  d.categories = b.categories || [];
  d.products = b.products;
  d.customers = b.customers || [];
  d.invoices = b.invoices;
  d.stockMoves = b.stockMoves || [];
  d.payments = b.payments || [];
  save();
  res.json({ ok: true });
});

/* ================= PHỤC VỤ GIAO DIỆN ================= */
// - Chạy bằng node: phục vụ thư mục client/dist
// - Chạy bằng file .exe (Node SEA): phục vụ giao diện đã nhúng trong file thực thi
// (fs / path đã require ở đầu file)
const { isSea } = require('./store');

const DIST = path.join(__dirname, '..', '..', 'client', 'dist');

function serveFromExe() {
  const sea = require('node:sea');
  const files = new Map();
  for (const key of sea.getAssetKeys()) {
    if (key.startsWith('client/')) {
      files.set('/' + key.slice('client/'.length), Buffer.from(sea.getAsset(key)));
    }
  }
  console.log(`[PMBANHANG] Giao diện nhúng: ${files.size} file`);

  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api')) return next();
    const hit = files.get(req.path);
    if (hit) {
      res.type(path.extname(req.path) || 'html').send(hit);
      return;
    }
    // Không tìm thấy -> trả index.html để SPA tự điều hướng
    const index = files.get('/index.html');
    if (index) res.type('html').send(index);
    else next();
  });
}

if (isSea) {
  serveFromExe();
} else if (fs.existsSync(path.join(DIST, 'index.html'))) {
  app.use(express.static(DIST));
  app.get(/^(?!\/api).*/, (req, res) => res.sendFile(path.join(DIST, 'index.html')));
}

/* ================= KHỞI ĐỘNG ================= */
/** Liệt kê địa chỉ IP trong mạng LAN để điện thoại cùng WiFi truy cập */
function lanUrls(port) {
  const os = require('os');
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const ni of list || []) {
      if (ni.family === 'IPv4' && !ni.internal) out.push(`http://${ni.address}:${port}`);
    }
  }
  return out;
}

function start(port, tried = 0) {
  activePort = port;
  // 0.0.0.0: máy khác trong cùng WiFi (điện thoại) truy cập được
  const server = app.listen(port, '0.0.0.0', () => {
    const url = `http://localhost:${port}`;
    console.log('');
    console.log('  ===============================================');
    console.log('   PMBANHANG - Quan ly kho & ban hang');
    console.log(`   May tinh  : ${url}`);
    const lan = lanUrls(port);
    if (lan.length) console.log(`   Dien thoai: ${lan[0]}   (cung WiFi)`);
    console.log(`   API       : ${url}/api`);
    console.log('   Dang nhap : admin / 123456  (hoac quanly / 123456)');
    console.log('   Tat ung dung: dong cua so nay');
    console.log('  ===============================================');
    console.log('');

    // Bản .exe: tự mở trình duyệt cho người dùng
    if (isSea) {
      try { require('child_process').exec(`start "" "${url}"`); } catch { /* bỏ qua */ }
    }
  });

  server.on('error', err => {
    if (err.code === 'EADDRINUSE' && tried < 20) {
      start(port + 1, tried + 1);       // cổng bận -> thử cổng kế tiếp
    } else {
      console.error('Không khởi động được server:', err.message);
    }
  });
}

initStore()
  .then(() => {
    if (purgeExpiredCancelledInvoices(db()) > 0) save();
    start(PORT);
  })
  .catch(err => {
    console.error('Không khởi tạo được dữ liệu:', err.message);
    process.exit(1);
  });
