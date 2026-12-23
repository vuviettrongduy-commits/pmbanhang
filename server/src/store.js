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
let lastPgUpdated = 0; // mốc updated_at cuối cùng đã đồng bộ từ Supabase

/** Tự đọc file .env ở thư mục gốc (hoặc cạnh file .exe) nếu chưa có DATABASE_URL */
function loadDotEnv() {
  if (process.env.DATABASE_URL) return;
  const candidates = [
    path.join(__dirname, '..', '..', '.env'),
    path.join(path.dirname(process.execPath), '.env'),
  ];
  for (const file of candidates) {
    try {
      if (!fs.existsSync(file)) continue;
      const lines = fs.readFileSync(file, 'utf-8').split(/\r?\n/);
      for (const line of lines) {
        const s = line.trim();
        if (!s || s.startsWith('#')) continue;
        const eq = s.indexOf('=');
        if (eq <= 0) continue;
        const key = s.slice(0, eq).trim();
        let val = s.slice(eq + 1).trim();
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
          val = val.slice(1, -1);
        }
        if (!process.env[key]) process.env[key] = val;
      }
      break;
    } catch { /* bỏ qua */ }
  }
}

function normalizeData(raw) {
  const { defaultSettings, defaultUsers } = require('./seed');
  raw.settings = { ...defaultSettings(), ...(raw.settings || {}) };
  raw.stockMoves = raw.stockMoves || [];
  raw.payments = raw.payments || [];
  raw.suppliers = raw.suppliers || [];
  raw.supplierPayments = raw.supplierPayments || [];
  raw.importOrders = raw.importOrders || [];
  raw.auditLogs = raw.auditLogs || [];
  raw.users = raw.users && raw.users.length ? raw.users : defaultUsers();
  raw.sessions = raw.sessions || [];
  return raw;
}

/** Khởi tạo store: ưu tiên PostgreSQL (Supabase) nếu có DATABASE_URL, ngược lại dùng db.json */
async function initStore() {
  loadDotEnv();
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
  const res = await pgPool.query('SELECT data, updated_at FROM app_state WHERE id = $1', ['main']);
  if (res.rows.length > 0 && res.rows[0].data) {
    cache = normalizeData(res.rows[0].data);
    lastPgUpdated = res.rows[0].updated_at ? new Date(res.rows[0].updated_at).getTime() : Date.now();
  } else {
    const { buildSeed } = require('./seed');
    cache = normalizeData(buildSeed());
    const ins = await pgPool.query(
      'INSERT INTO app_state (id, data) VALUES ($1, $2) RETURNING updated_at',
      ['main', JSON.stringify(cache)],
    );
    lastPgUpdated = ins.rows[0]?.updated_at ? new Date(ins.rows[0].updated_at).getTime() : Date.now();
  }
  console.log('• Kết nối Supabase PostgreSQL thành công');
}

/** Nếu có máy khác (Render/Local) vừa ghi dữ liệu mới lên Supabase thì nạp lại cache */
async function syncRemote() {
  if (!pgPool || writing) return;
  try {
    const meta = await pgPool.query('SELECT updated_at FROM app_state WHERE id = $1', ['main']);
    const ts = meta.rows[0]?.updated_at ? new Date(meta.rows[0].updated_at).getTime() : 0;
    if (ts > lastPgUpdated) {
      const full = await pgPool.query('SELECT data, updated_at FROM app_state WHERE id = $1', ['main']);
      if (full.rows[0]?.data) {
        cache = normalizeData(full.rows[0].data);
        lastPgUpdated = full.rows[0].updated_at ? new Date(full.rows[0].updated_at).getTime() : ts;
      }
    }
  } catch { /* bỏ qua lỗi mạng tạm thời */ }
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
      .query('UPDATE app_state SET data = $1, updated_at = NOW() WHERE id = $2 RETURNING updated_at', [JSON.stringify(cache), 'main'])
      .then(r => {
        if (r.rows[0]?.updated_at) lastPgUpdated = new Date(r.rows[0].updated_at).getTime();
      })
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

module.exports = { db, save, nextId, initStore, syncRemote, DB_FILE, DATA_DIR, isSea };
