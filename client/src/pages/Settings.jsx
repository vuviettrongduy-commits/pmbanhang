/* ==========================================================================
   Settings.jsx — Cài đặt cửa hàng
   Gồm: thông tin cửa hàng, ngưỡng cảnh báo tồn kho, tài khoản nhận tiền (VietQR),
        đổi mật khẩu quản lý, sao lưu / phục hồi dữ liệu.
   ========================================================================== */
import { useEffect, useState } from 'react';
import { api } from '../api';
import { vietQrUrl } from '../format';
import { Card, QrImage, useToast } from '../components/ui';

const BANKS = [
  { id: 'MB', name: 'MBBank (Quân Đội)' },
  { id: 'VCB', name: 'Vietcombank (Ngoại Thương)' },
  { id: 'TCB', name: 'Techcombank (Kỹ Thương)' },
  { id: 'BIDV', name: 'BIDV (Đầu tư & Phát triển)' },
  { id: 'ICB', name: 'VietinBank (Công Thương)' },
  { id: 'ACB', name: 'ACB (Á Châu)' },
  { id: 'VPB', name: 'VPBank (Thịnh Vượng)' },
  { id: 'TPB', name: 'TPBank (Tiên Phong)' },
  { id: 'STB', name: 'Sacombank' },
  { id: 'VIB', name: 'VIB (Quốc Tế)' },
  { id: 'HDB', name: 'HDBank' },
  { id: 'SHB', name: 'SHB' },
  { id: 'VBA', name: 'Agribank' },
  { id: 'LPB', name: 'LPBank' },
  { id: 'MSB', name: 'MSB (Hàng Hải)' },
  { id: 'OCB', name: 'OCB (Phương Đông)' },
  { id: 'SEAB', name: 'SeABank' },
];

export default function Settings({ reload, user }) {
  const toast = useToast();
  const [form, setForm] = useState(null);
  const [pw, setPw] = useState({ current: '', next: '', confirm: '' });
  const [err, setErr] = useState('');
  const [pwErr, setPwErr] = useState('');
  const [saving, setSaving] = useState(false);
  const [lan, setLan] = useState(null);        // { best, lan: [...], port, public }
  const [copied, setCopied] = useState('');    // '' | 'public' | 'lan'

  useEffect(() => { api.settings.get().then(setForm); }, []);
  useEffect(() => { api.lanInfo().then(setLan).catch(() => setLan(null)); }, []);

  /* Chép link vào bộ nhớ tạm. key để biết nút nào vừa bấm mà đổi chữ. */
  const copyText = async (text, key) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(''), 1800);
    } catch {
      toast('Không chép tự động được — bôi đen link rồi Ctrl+C');
    }
  };

  if (!form) return <div className="card" style={{ padding: 30, textAlign: 'center', color: 'var(--muted)' }}>Đang tải…</div>;

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const saveInfo = async () => {
    setErr('');
    if (!form.storeName || form.storeName.trim().length < 2) { setErr('Tên cửa hàng phải có ít nhất 2 ký tự'); return; }
    setSaving(true);
    try {
      await api.settings.update(form);
      toast('Đã lưu cài đặt cửa hàng');
      await reload();
    } catch (e) { setErr(e.message); } finally { setSaving(false); }
  };

  const changePassword = async () => {
    setPwErr('');
    if (!pw.current) { setPwErr('Nhập mật khẩu hiện tại'); return; }
    if (pw.next.length < 4) { setPwErr('Mật khẩu mới phải có ít nhất 4 ký tự'); return; }
    if (pw.next !== pw.confirm) { setPwErr('Xác nhận mật khẩu không khớp'); return; }
    try {
      await api.users.changeMyPassword(pw.current, pw.next);
      toast('Đã đổi mật khẩu');
      setPw({ current: '', next: '', confirm: '' });
    } catch (e) { setPwErr(e.message); }
  };

  const restoreFile = async e => {
    const file = e.target.files[0];
    if (!file) return;
    if (!window.confirm('Phục hồi sẽ ghi đè toàn bộ dữ liệu hiện tại. Tiếp tục?')) { e.target.value = ''; return; }
    try {
      const text = await file.text();
      await api.backup.restore(JSON.parse(text));
      toast('Đã phục hồi dữ liệu từ file sao lưu');
      await reload();
    } catch (ex) { toast('File không hợp lệ: ' + ex.message); }
    e.target.value = '';
  };

  const qrPreview = vietQrUrl(form, 100000, 'PMBANHANG');

  return (
    <div className="grid-2">
      {/* ===== Cột 1: thông tin cửa hàng + tài khoản nhận tiền ===== */}
      <div>
        <Card title="Thông tin cửa hàng" sub="Hiển thị trên hóa đơn in cho khách" className="mb14">
          <div className="mb12">
            <label className="lbl">Tên cửa hàng *</label>
            <input className="field" value={form.storeName || ''} onChange={e => set('storeName', e.target.value)} />
          </div>
          <div className="mb12">
            <label className="lbl">Địa chỉ</label>
            <input className="field" value={form.address || ''} onChange={e => set('address', e.target.value)} />
          </div>
          <div className="form-row mb12">
            <div>
              <label className="lbl">Điện thoại</label>
              <input className="field" value={form.phone || ''} onChange={e => set('phone', e.target.value)} />
            </div>
            <div>
              <label className="lbl">Ngưỡng cảnh báo tồn kho</label>
              <input className="field" type="number" min="0" value={form.lowStockThreshold ?? 5}
                onChange={e => set('lowStockThreshold', e.target.value)} />
            </div>
          </div>
          <div className="mb12">
            <label className="lbl">Ghi chú cuối hóa đơn</label>
            <input className="field" value={form.footerNote || ''} onChange={e => set('footerNote', e.target.value)} />
          </div>
          {err && <div className="err mb12">{err}</div>}
          <button className="btn" onClick={saveInfo} disabled={saving}>{saving ? 'Đang lưu…' : 'Lưu thông tin'}</button>
        </Card>

        <Card title="Tài khoản nhận chuyển khoản (VietQR)" sub="Dùng để in mã QR thanh toán lên hóa đơn">
          <div className="form-row mb12">
            <div>
              <label className="lbl">Ngân hàng</label>
              <select className="field" value={form.bankId || 'MB'} onChange={e => {
                const bank = BANKS.find(b => b.id === e.target.value);
                setForm(f => ({ ...f, bankId: e.target.value, bankName: bank ? bank.name : '' }));
              }}>
                {BANKS.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </div>
            <div>
              <label className="lbl">Số tài khoản</label>
              <input className="field" value={form.accountNo || ''} onChange={e => set('accountNo', e.target.value)} />
            </div>
          </div>
          <div className="mb12">
            <label className="lbl">Tên chủ tài khoản</label>
            <input className="field" value={form.accountName || ''} onChange={e => set('accountName', e.target.value)} />
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: '#5b6478' }} className="mb12">
            <input type="checkbox" checked={!!form.qrEnabled} onChange={e => set('qrEnabled', e.target.checked)} />
            Hiện mã QR khi in hóa đơn
          </label>

          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <button className="btn" onClick={saveInfo} disabled={saving}>Lưu tài khoản</button>
            {qrPreview && <QrImage src={qrPreview} size={92} />}
          </div>
        </Card>
      </div>

      {/* ===== Cột 2: mật khẩu + sao lưu ===== */}
      <div>
        <Card title="Đổi mật khẩu của tôi" sub={`Tài khoản: ${user?.username || ""} · ${user?.role === "admin" ? "Quản trị viên" : "Quản lý"}`} className="mb14">
          <div className="mb12">
            <label className="lbl">Mật khẩu hiện tại</label>
            <input className="field" type="password" value={pw.current}
              onChange={e => setPw(p => ({ ...p, current: e.target.value }))} />
          </div>
          <div className="form-row mb12">
            <div>
              <label className="lbl">Mật khẩu mới</label>
              <input className="field" type="password" value={pw.next}
                onChange={e => setPw(p => ({ ...p, next: e.target.value }))} />
            </div>
            <div>
              <label className="lbl">Nhập lại mật khẩu mới</label>
              <input className="field" type="password" value={pw.confirm}
                onChange={e => setPw(p => ({ ...p, confirm: e.target.value }))} />
            </div>
          </div>
          {pwErr && <div className="err mb12">{pwErr}</div>}
          <button className="btn" onClick={changePassword}>Đổi mật khẩu</button>
        </Card>

        <Card
          title="Bảo trì &amp; cập nhật hệ thống"
          sub="Thông báo và tạm khoá các tài khoản Quản lý trong lúc Admin cập nhật"
        >
          <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13.5, fontWeight: 600, marginBottom: 12, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={Boolean(form.maintenanceMode)}
              onChange={e => set('maintenanceMode', e.target.checked)}
            />
            <span>Bật chế độ bảo trì hệ thống</span>
          </label>
          <div className="mb12">
            <label className="lbl">Thông báo hiển thị cho các tài khoản khác</label>
            <input
              className="field"
              value={form.maintenanceMessage || ''}
              onChange={e => set('maintenanceMessage', e.target.value)}
              placeholder="VD: Hệ thống đang cập nhật dữ liệu, vui lòng quay lại sau 5 phút."
            />
          </div>
          <button
            className={`btn ${form.maintenanceMode ? 'red' : ''}`}
            onClick={async () => {
              try {
                await api.settings.update({
                  maintenanceMode: Boolean(form.maintenanceMode),
                  maintenanceMessage: form.maintenanceMessage || '',
                });
                toast(form.maintenanceMode ? 'Đã bật chế độ bảo trì hệ thống' : 'Đã tắt chế độ bảo trì');
                await reload();
              } catch (e) { toast(e.message); }
            }}
          >
            {form.maintenanceMode ? 'Lưu & Bật bảo trì' : 'Lưu trạng thái bảo trì'}
          </button>
          <div className="hint" style={{ marginTop: 10 }}>
            Khi bật, chỉ <b>Quản trị viên (Admin)</b> sử dụng bình thường; các tài khoản Quản lý sẽ thấy màn hình thông báo đang bảo trì.
          </div>
        </Card>

        <Card title="Sao lưu &amp; phục hồi dữ liệu" sub="Toàn bộ sản phẩm, hóa đơn, khách hàng trong 1 file JSON">
          <div style={{ display: 'flex', gap: 9, flexWrap: 'wrap' }}>
            <button className="btn ghost" onClick={async () => { await api.backup.download(); toast('Đã tải file sao lưu'); }}>
              ⬇ Tải bản sao lưu
            </button>
            <label className="btn ghost" style={{ cursor: 'pointer' }}>
              ⬆ Phục hồi từ file
              <input type="file" accept="application/json,.json" onChange={restoreFile} style={{ display: 'none' }} />
            </label>
          </div>
          <div className="hint" style={{ marginTop: 10 }}>
            Nên sao lưu định kỳ. File sao lưu dùng được để khôi phục khi đổi máy hoặc lỡ xoá dữ liệu.
          </div>
        </Card>

        {/* ===== Link đăng nhập cho điện thoại ===== */}
        <Card title="Mở trên điện thoại" sub="Link dùng được ở mọi nơi, không cần cùng WiFi">
          {!lan ? (
            <div className="hint">Không lấy được địa chỉ mạng. Xem dòng &quot;Dien thoai:&quot; trong cửa sổ đen của ứng dụng.</div>
          ) : (
            <>
              {/* ---- Link công khai (dùng ngoài WiFi) ---- */}
              <div className="lbl" style={{ marginBottom: 6 }}>Link ngoài internet — dùng ở bất kỳ đâu</div>
              {lan.public ? (
                <>
                  <div className="lan-link-box">
                    <span className="lan-link-url">{lan.public}</span>
                    <button className="btn sm" onClick={() => copyText(lan.public, 'public')}>
                      {copied === 'public' ? '✓ Đã chép' : 'Chép link'}
                    </button>
                  </div>
                  <div className="hint" style={{ marginTop: 8 }}>
                    Gửi link này cho quản lý — mở bằng 4G/5G hay WiFi khác đều được.
                    Link chỉ sống khi máy tính này còn bật và đang chạy <code>Mo-App-Cong-Khai.bat</code>.
                  </div>
                </>
              ) : (
                <div className="hint">
                  Chưa mở link công khai. Chạy file <code>Mo-App-Cong-Khai.bat</code> (ngay cạnh
                  <code> PMBANHANG.exe</code>) — link sẽ hiện ở đây và tự chép vào clipboard.
                </div>
              )}

              {/* ---- Link trong WiFi ---- */}
              <div className="lbl" style={{ marginTop: 16, marginBottom: 6 }}>Link trong WiFi nhà (nhanh hơn)</div>
              <div className="lan-link-box">
                <span className="lan-link-url">{lan.best}</span>
                <button className="btn sm" onClick={() => copyText(lan.best, 'lan')}>
                  {copied === 'lan' ? '✓ Đã chép' : 'Chép link'}
                </button>
              </div>
              {lan.lan.length > 1 && (
                <div className="hint" style={{ marginTop: 8 }}>
                  Máy có nhiều địa chỉ mạng, thử lần lượt: {lan.lan.join(' · ')}
                </div>
              )}

              <div className="hint" style={{ marginTop: 12, lineHeight: 1.7 }}>
                1. Mở link bằng trình duyệt trên điện thoại.<br />
                2. Đăng nhập bằng tài khoản của bạn — giao diện tự chuyển sang bản điện thoại.<br />
                3. Muốn dùng như app: <b>Thêm vào màn hình chính</b> (Chrome: ⋮ → Thêm vào M.H chính; Safari: Chia sẻ → Thêm vào M.H chính).
              </div>

              {lan.public && (
                <div className="hint" style={{ marginTop: 10, color: 'var(--amber, #b45309)' }}>
                  ⚠ Link công khai ai có cũng mở được trang đăng nhập. Nhớ đổi mật khẩu mặc định
                  <b> 123456</b> sang mật khẩu riêng (mục &quot;Đổi mật khẩu của tôi&quot; bên trên).
                </div>
              )}
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
