/* ==========================================================================
   build-exe.js — Đóng gói app thành 1 file PMBANHANG.exe chạy độc lập
   Cách làm: Node.js SEA (Single Executable Application)
     1. esbuild gộp toàn bộ backend (kể cả node_modules) thành 1 file JS
     2. Nhúng giao diện React (client/dist) + dữ liệu mẫu vào blob
     3. Tiêm blob vào bản copy của node.exe -> PMBANHANG.exe

   Chạy:  node scripts/build-exe.js
   Kết quả: dist-exe/PMBANHANG.exe
   ========================================================================== */
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');   // thư mục gốc pmbanhang
const SERVER = path.join(ROOT, 'server');
const CLIENT_DIST = path.join(ROOT, 'client', 'dist');
const OUT = path.join(ROOT, 'dist-exe');
const BUILD = path.join(OUT, 'build');
const EXE = path.join(OUT, 'PMBANHANG.exe');

const FUSE = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2';

const log = (...a) => console.log('•', ...a);
const run = (cmd, opts = {}) => execSync(cmd, { stdio: 'inherit', ...opts });

/* ---------- 0. Kiểm tra đầu vào ---------- */
if (!fs.existsSync(path.join(CLIENT_DIST, 'index.html'))) {
  console.error('Chưa có bản build giao diện. Chạy trước: npm run build');
  process.exit(1);
}
/* Giữ lại dữ liệu thật của người dùng (data/db.json) — KHÔNG được xoá khi build lại.
   Trước đây bước dọn thư mục xoá luôn cả data/ nên mỗi lần build lại là mất
   toàn bộ hoá đơn/khách hàng vừa nhập, chỉ còn dữ liệu mẫu. */
const DATA_DIR = path.join(OUT, 'data');
let dataBackup = null;
if (fs.existsSync(DATA_DIR)) {
  dataBackup = path.join(ROOT, `.data-backup-${Date.now()}`);
  fs.renameSync(DATA_DIR, dataBackup);
  console.log('• Giữ lại dữ liệu cũ trong data/ để khôi phục sau khi build');
}
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(BUILD, { recursive: true });

/* ---------- 1. Gộp backend thành 1 file JS ---------- */
log('Đang gộp backend (esbuild)…');
require('esbuild').buildSync({
  entryPoints: [path.join(SERVER, 'src', 'index.js')],
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  outfile: path.join(BUILD, 'app.js'),
  logLevel: 'warning',
  // các module có sẵn của Node giữ nguyên, không bundle
  external: ['node:sea', 'node:fs', 'node:path', 'node:os', 'node:crypto', 'node:child_process'],
});

/* ---------- 2. Thu thập asset nhúng ---------- */
const assets = {};

// dữ liệu mẫu để lần chạy đầu tự sinh db.json
assets['legacy.json'] = path.join(SERVER, 'data', 'legacy.json');

// toàn bộ giao diện đã build
function walk(dir, prefix = '') {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const rel = prefix ? `${prefix}/${name}` : name;
    if (fs.statSync(full).isDirectory()) walk(full, rel);
    else assets[`client/${rel}`] = full;
  }
}
walk(CLIENT_DIST);
log(`Nhúng ${Object.keys(assets).length} file giao diện`);

/* ---------- 3. Tạo blob SEA ---------- */
const seaConfig = {
  main: path.join(BUILD, 'app.js'),
  output: path.join(BUILD, 'app.blob'),
  disableExperimentalSEAWarning: true,
  useSnapshot: false,
  useCodeCache: false,
  assets,
};
const seaConfigFile = path.join(BUILD, 'sea-config.json');
fs.writeFileSync(seaConfigFile, JSON.stringify(seaConfig, null, 2));

log('Đang tạo blob…');
run(`"${process.execPath}" --experimental-sea-config "${seaConfigFile}"`);

/* ---------- 4. Copy node.exe và tiêm blob ---------- */
log('Đang tạo file .exe…');
fs.copyFileSync(process.execPath, EXE);

const postject = path.join(SERVER, 'node_modules', 'postject', 'dist', 'cli.js');
run(`"${process.execPath}" "${postject}" "${EXE}" NODE_SEA_BLOB "${path.join(BUILD, 'app.blob')}" --sentinel-fuse ${FUSE}`);

/* ---------- 5. Dọn dẹp ---------- */
fs.rmSync(BUILD, { recursive: true, force: true });

/* ---------- 6. Kèm file hướng dẫn + file chạy link công khai ---------- */
// Bước 1 đã xoá cả thư mục dist-exe nên phải ghi lại mỗi lần build.
fs.writeFileSync(path.join(OUT, 'HUONG-DAN.txt'), `PMBANHANG - HUONG DAN SU DUNG
=============================================================

1. CHAY TREN MAY TINH
   - Double-click file PMBANHANG.exe (khong can cai Node.js).
   - Trinh duyet tu mo: http://localhost:4000
   - Dang nhap: admin / 123456  (toan quyen)
                quanly / 123456  (quan ly, khong xoa duoc du lieu)
   - Doi mat khau ngay trong muc Cai dat (bat buoc neu mo link cong khai).

2. DUNG TREN DIEN THOAI - O BAT KY DAU (3G/4G/WiFi khac)
   - Double-click file: Mo-App-Cong-Khai.bat
   - Doi ~10 giay, cua so den hien ra:
         LINK CONG KHAI: https://abc-xyz.trycloudflare.com
     Link da tu chep vao clipboard, chi can Dan (Ctrl+V) de gui.
   - Link nay con hien trong app: dang nhap > Cai dat > "Mo tren dien thoai".
   - Giao dien tu dong chuyen sang ban dien thoai:
       + Menu hamburger goc trai de mo danh sach chuc nang
       + Thanh dieu huong 5 muc o day man hinh
       + Bang du lieu vuot ngang de xem them cot
   - Them vao man hinh chinh (Android: Chrome > 3 cham > Them vao man hinh chinh;
     iPhone: Safari > Chia se > Them vao man hinh chinh) de dung nhu mot app.

   LUU Y QUAN TRONG:
   - Link cong khai chi song khi may tinh con bat va cua so
     "PMBANHANG Tunnel" (thu nho duoi taskbar) con mo.
   - Moi lan chay lai se sinh LINK MOI. Cu dan link moi cho quan ly.
   - Ai co link deu mo duoc trang dang nhap, nen HAY DOI MAT KHAU 123456.

3. DUNG TRONG CUNG WiFi (khong can internet)
   - Mo cua so den cua PMBANHANG.exe, tim dong:
         Dien thoai: http://192.168.x.x:4000   (cung WiFi)
   - Cach nay nhanh hon va khong phu thuoc internet.

4. DU LIEU
   - Toan bo du lieu nam trong thu muc "data" ngay canh file .exe.
   - Sao luu: copy ca thu muc "data" di noi khac.
   - Chuyen may khac: chep ca file .exe va thu muc "data".

5. LUU Y KY THUAT
   - Neu cong 4000 dang ban, ung dung tu chay o cong 4001, 4002...
     (xem dong "May tinh:" trong cua so den).
   - Dien thoai khong vao duoc trong WiFi: kiem tra 2 may cung WiFi va
     tuong lua Windows dang cho phep ung dung.
   - Mat ket noi cong khai: chay lai Mo-App-Cong-Khai.bat de lay link moi.
=============================================================
`, 'utf8');

/* File .bat mo link cong khai: bat app + mo tunnel + tu chep link */
fs.writeFileSync(path.join(OUT, 'Mo-App-Cong-Khai.bat'), [
  '@echo off',
  'setlocal EnableDelayedExpansion',
  'title PMBANHANG - Mo link cong khai',
  'cd /d "%~dp0"',
  '',
  'set "PORT=4000"',
  'set "EXE=PMBANHANG.exe"',
  'set "CF=tools\\cloudflared.exe"',
  'if not exist "%CF%" set "CF=cloudflared.exe"',
  '',
  'rem Dung duong dan tuyet doi cho cong cu Windows: neu may co Git/MSYS trong PATH',
  'rem thi "ping"/"findstr" se bi goi nham ban Unix va file .bat se loi.',
  'set "SYS=%SystemRoot%\\System32"',
  'set "PING=%SYS%\\ping.exe"',
  '',
  'if not exist "%EXE%" goto noexe',
  'if not exist "%CF%" goto nocf',
  '',
  'echo.',
  'echo  ================================================',
  'echo    PMBANHANG - MO LINK CONG KHAI',
  'echo  ================================================',
  'echo.',
  '',
  'echo  [1/3] Khoi dong ung dung...',
  '%SYS%\\tasklist.exe /fi "imagename eq %EXE%" 2>nul | %SYS%\\findstr.exe /i /c:"%EXE%" >nul',
  'if errorlevel 1 (',
  '  start "" "%EXE%"',
  '  "%PING%" -n 6 127.0.0.1 >nul',
  ')',
  '%SYS%\\tasklist.exe /fi "imagename eq %EXE%" 2>nul | %SYS%\\findstr.exe /i /c:"%EXE%" >nul',
  'if errorlevel 1 goto noapp',
  '',
  ':ready',
  'echo  [2/3] Dang mo duong ham ra internet (cho ~10 giay)...',
  'del /q tunnel.log 2>nul',
  'start "PMBANHANG Tunnel" /min cmd /c "%CF% tunnel --url http://127.0.0.1:%PORT% --no-autoupdate > tunnel.log 2>&1"',
  '',
  'set "URL="',
  'set /a t=0',
  ':findurl',
  'set /a t+=1',
  'for /f "tokens=2 delims=|" %%a in (\'%SYS%\\findstr.exe /c:"trycloudflare.com" tunnel.log 2^>nul ^| %SYS%\\findstr.exe /c:"https://"\') do (',
  '  set "LINE=%%a"',
  '  set "LINE=!LINE: =!"',
  '  set "URL=!LINE!"',
  ')',
  'if defined URL goto goturl',
  'if %t% geq 40 goto nourl',
  '"%PING%" -n 2 127.0.0.1 >nul',
  'goto findurl',
  '',
  ':goturl',
  'echo  [3/3] Xong.',
  'if not exist "data" mkdir "data"',
  '> "data\\public-url.txt" echo !URL!',
  '%SYS%\\clip.exe < "data\\public-url.txt"',
  '',
  'rem Kiem tra link that su mo duoc chua (bat truong hop app chay o cong khac 4000)',
  'rem Thu lai 3 lan: ngay sau khi tao tunnel, ten mien co the chua san sang.',
  'set "CODE="',
  'set /a v=0',
  ':verify',
  'set /a v+=1',
  'set "CODE="',
  'for /f %%c in (\'%SYS%\\curl.exe -s -o nul -w "%%{http_code}" %URL%/ --max-time 25\') do set "CODE=%%c"',
  'if "%CODE%"=="200" goto verified',
  'if %v% geq 3 goto verified',
  '"%PING%" -n 4 127.0.0.1 >nul',
  'goto verify',
  ':verified',
  '',
  'echo.',
  'echo  ================================================',
  'echo    LINK CONG KHAI - dung duoc o moi noi:',
  'echo.',
  'echo      !URL!',
  'echo.',
  'echo    Da tu chep vao clipboard, chi can Dan (Ctrl+V).',
  'echo  ================================================',
  'echo.',
  'if not "%CODE%"=="200" (',
  '  echo    [CANH BAO] Link tra ve ma %CODE% - chua mo duoc.',
  '  echo    Thuong do ung dung dang chay o cong khac %PORT%.',
  '  echo    Xem dong "May tinh:" trong cua so den PMBANHANG.exe',
  '  echo    roi sua set "PORT=..." trong file nay cho dung.',
  '  echo.',
  ')',
  'echo    - Link song khi may tinh con bat va cua so',
  'echo      "PMBANHANG Tunnel" (duoi taskbar) con mo.',
  'echo    - Moi lan chay lai se co LINK MOI.',
  'echo    - Nho doi mat khau 123456 trong muc Cai dat.',
  'echo.',
  'echo    Cua so nay co the dong lai.',
  'pause',
  'exit /b 0',
  '',
  ':nourl',
  'echo.',
  'echo  KHONG LAY DUOC LINK. Kiem tra ket noi internet.',
  'echo  30 dong cuoi cua tunnel.log:',
  'echo  ------------------------------------------------',
  'if exist tunnel.log powershell -NoProfile -Command "Get-Content tunnel.log -Tail 30"',
  'echo  ------------------------------------------------',
  'pause',
  'exit /b 1',
  '',
  ':noapp',
  'echo.',
  'echo  Ung dung khong phan hoi o cong %PORT%.',
  'echo  Mo PMBANHANG.exe bang tay roi chay lai file nay.',
  'pause',
  'exit /b 1',
  '',
  ':noexe',
  'echo  Khong tim thay PMBANHANG.exe trong thu muc nay.',
  'pause',
  'exit /b 1',
  '',
  ':nocf',
  'echo  Khong tim thay cloudflared.exe.',
  'echo  Dat cloudflared.exe vao thu muc "tools" canh PMBANHANG.exe.',
  'pause',
  'exit /b 1',
  '',
].join('\r\n'), 'utf8');

/* Kèm cloudflared.exe (nếu đã tải sẵn ở tools/) để máy khác dùng được ngay */
const cfSrc = path.join(ROOT, 'tools', 'cloudflared.exe');
if (fs.existsSync(cfSrc)) {
  const cfDir = path.join(OUT, 'tools');
  fs.mkdirSync(cfDir, { recursive: true });
  fs.copyFileSync(cfSrc, path.join(cfDir, 'cloudflared.exe'));
  console.log('   + tools/cloudflared.exe');
} else {
  console.log('   ! Khong thay tools/cloudflared.exe — file .bat se khong chay duoc.');
}

/* Khôi phục dữ liệu người dùng đã tạm giữ ở bước 0 */
if (dataBackup) {
  const target = path.join(OUT, 'data');
  fs.rmSync(target, { recursive: true, force: true });
  fs.renameSync(dataBackup, target);
  const dbFile = path.join(target, 'db.json');
  const soHd = (() => {
    try { return JSON.parse(fs.readFileSync(dbFile, 'utf-8')).invoices?.length ?? 0; } catch { return 0; }
  })();
  console.log(`   + Đã khôi phục dữ liệu: data/db.json (${soHd} hoá đơn)`);
}

const mb = (fs.statSync(EXE).size / 1024 / 1024).toFixed(1);
console.log('');
console.log('✅ Xong:', EXE);
console.log(`   Dung lượng: ${mb} MB`);
console.log('   Chép file này cho người dùng khác — double-click là chạy, không cần cài Node.');
