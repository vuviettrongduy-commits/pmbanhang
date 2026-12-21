/* ==========================================================================
   store.js — Lớp lưu trữ JSON đơn giản (thay cho SQLite của bản WinForms)
   Đọc/ghi file data/db.json, có cache trong RAM và ghi tuần tự để tránh
   ghi đè lẫn nhau khi nhiều request cùng lúc.
   ========================================================================== */
const fs = require('fs');
const path = require('path');
const os = require('os');

/** Chạy trong file .exe (Node SEA) hay chạy bằng node bình thường? */
const isSea = (() => {
  try { return require('node:sea').isSea(); } catch { return false; }
})();

/** Thư mục chứa dữ liệu: bản .exe ghi cạnh file exe, nếu không ghi được thì về %APPDATA% */
function resolveDataDir() {
  if (!isSea) return path.join(__dirname, '..', 'data');
  const beside = path.join(path.dirname(process.execPath), 'data');
  try {
    fs.mkdirSync(beside, { recursive: true });
    fs.accessSync(beside, fs.constants.W_OK);
    return beside;
  } catch {
    const fallback = path.join(process.env.APPDATA || os.tmpdir(), 'PMBANHANG');
    fs.mkdirSync(fallback, { recursive: true });
    return fallback;
  }
}

const DATA_DIR = resolveDataDir();
const DB_FILE = path.join(DATA_DIR, 'db.json');

let cache = null;      // dữ liệu đang giữ trong RAM
let writing = false;   // cờ đang ghi file/DB
let pending = false;   // có yêu cầu ghi mới trong lúc đang ghi
let pgPool = null;     // kết nối PostgreSQL khi chạy với DATABASE_URL (Supabase)

function normalizeData(raw) {
  const { defaultSettings, defaultUsers } = require('./seed');
  raw.settings = { ...defaultSettings(), ...(raw.settings || {}) };
  raw.stockMoves = raw.stockMoves || [];
  raw.payments = raw.payments || [];
  raw.suppliers = raw.suppliers || [];
  raw.supplierPayments = raw.supplierPayments || [];
  raw.importOrders = raw.importOrders || [];
  raw.users = raw.users && raw.users.length ? raw.users : defaultUsers();
  raw.sessions = raw.sessions || [];
  return raw;
}

/** Khởi tạo store: ưu tiên PostgreSQL (Supabase) nếu có DATABASE_URL, ngược lại dùng db.json */
async function initStore() {
  const conn = process.env.DATABASE_URL;
  if (!conn) {
    load();
    return;
  }
  const { Pool } = require('pg');
  pgPool = new Pool({
    connectionString: conn,
    ssl: { rejectUnauthorized: false },
  });
  await pgPool.query(`
    CREATE TABLE IF NOT EXISTS app_state (
      id TEXT PRIMARY KEY,
      data JSONB NOT NULL,
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  const res = await pgPool.query('SELECT data FROM app_state WHERE id = $1', ['main']);
  if (res.rows.length > 0 && res.rows[0].data) {
    cache = normalizeData(res.rows[0].data);
  } else {
    const { buildSeed } = require('./seed');
    cache = normalizeData(buildSeed());
    await pgPool.query('INSERT INTO app_state (id, data) VALUES ($1, $2)', ['main', JSON.stringify(cache)]);
  }
  console.log('• Kết nối Supabase PostgreSQL thành công');
}

/** Đọc dữ liệu từ file (hoặc tạo mới từ seed nếu chưa có) */
function load() {
  if (cache) return cache;
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DB_FILE)) {
    // Lần chạy đầu tiên: sinh dữ liệu mẫu
    const { buildSeed } = require('./seed');
    cache = normalizeData(buildSeed());
    fs.writeFileSync(DB_FILE, JSON.stringify(cache, null, 1), 'utf-8');
    return cache;
  }
  cache = normalizeData(JSON.parse(fs.readFileSync(DB_FILE, 'utf-8')));
  return cache;
}

/** Ghi cache xuống PostgreSQL hoặc file (gộp nhiều lần ghi liên tiếp) */
function persist() {
  if (writing) { pending = true; return; }
  writing = true;
  if (pgPool) {
    pgPool
      .query('UPDATE app_state SET data = $1, updated_at = NOW() WHERE id = $2', [JSON.stringify(cache), 'main'])
      .catch(err => console.error('Lỗi ghi Supabase:', err.message))
      .finally(() => {
        writing = false;
        if (pending) { pending = false; persist(); }
      });
    return;
  }
  try {
    fs.writeFileSync(DB_FILE, JSON.stringify(cache, null, 1), 'utf-8');
  } finally {
    writing = false;
    if (pending) { pending = false; persist(); }
  }
}

/** Lấy toàn bộ DB (object tham chiếu — sửa trực tiếp rồi gọi save()) */
function db() { return load(); }

function save() { persist(); }

/** Sinh id kế tiếp theo tiền tố, ví dụ DM-09, KH-09, HD-1019 */
function nextId(prefix, list, startAt = 1) {
  let max = startAt - 1;
  const re = new RegExp('^' + prefix + '-(\\d+)$');
  for (const item of list) {
    const m = re.exec(item.id || '');
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  const width = String(max + 1).length < 2 ? 2 : String(max + 1).length;
  return `${prefix}-${String(max + 1).padStart(width, '0')}`;
}

module.exports = { db, save, nextId, initStore, DB_FILE, DATA_DIR, isSea };
