/* ==========================================================================
   App.jsx — Khung ứng dụng: đăng nhập, phân quyền, sidebar, topbar
   Thiết kế giao diện hiện đại, icon Lucide sắc nét, tối ưu trải nghiệm
   ========================================================================== */
import { useCallback, useEffect, useState } from 'react';
import {
  LayoutDashboard,
  ShoppingCart,
  Receipt,
  FolderTree,
  Package,
  Users as UsersIcon,
  BarChart3,
  ShieldCheck,
  Settings as SettingsIcon,
  Search,
  RefreshCw,
  Sun,
  Moon,
  LogOut,
  Store,
  Zap,
  ChevronRight,
  AlertCircle,
  PlusCircle,
  Menu,
  X,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Download,
  Truck,
} from 'lucide-react';
import { api, getToken, setToken, setUnauthorizedHandler } from './api';
import { ToastProvider } from './components/ui';
import Dashboard from './pages/Dashboard';
import POS from './pages/POS';
import Invoices from './pages/Invoices';
import Categories from './pages/Categories';
import Products from './pages/Products';
import ImportOrders from './pages/ImportOrders';
import Customers from './pages/Customers';
import Reports from './pages/Reports';
import Settings from './pages/Settings';
import Users from './pages/Users';
import Login from './pages/Login';

const THEME_KEY = 'pmbanhang_theme';
const USER_KEY = 'pmbanhang_user';
const SIDEBAR_KEY = 'pmbanhang_sidebar_collapsed';

const ROLE_LABEL = { admin: 'Quản trị viên', manager: 'Quản lý' };

/* Danh sách trang + nhóm menu + quyền truy cập + Lucide Icon */
const PAGES = [
  {
    key: 'dashboard',
    label: 'Tổng quan',
    icon: LayoutDashboard,
    group: 'Tổng quan',
    title: 'Tổng quan',
    crumb: 'Tổng quan hoạt động kinh doanh',
    roles: ['admin', 'manager'],
  },
  {
    key: 'pos',
    label: 'Bán hàng (POS)',
    icon: ShoppingCart,
    group: 'Bán hàng',
    title: 'Bán hàng (POS)',
    crumb: 'Tạo đơn hàng & tính tiền nhanh',
    roles: ['admin', 'manager'],
  },
  {
    key: 'invoices',
    label: 'Hóa đơn bán',
    icon: Receipt,
    group: 'Bán hàng',
    title: 'Hóa đơn bán',
    crumb: 'Quản lý lịch sử hóa đơn & in ấn VietQR',
    roles: ['admin', 'manager'],
  },
  {
    key: 'products',
    label: 'Quản lý sản phẩm',
    icon: Package,
    group: 'Danh mục & Kho',
    title: 'Quản lý sản phẩm',
    crumb: 'Kiểm soát giá vốn, giá sỉ, giá lẻ & tồn kho',
    roles: ['admin', 'manager'],
  },
  {
    key: 'import-orders',
    label: 'Nhập hàng (Đơn nhập)',
    icon: Truck,
    group: 'Danh mục & Kho',
    title: 'Nhập hàng (Đơn nhập)',
    crumb: 'Tạo đơn nhập nhiều sản phẩm từ Nhà phân phối',
    roles: ['admin', 'manager'],
  },
  {
    key: 'customers',
    label: 'Khách hàng',
    icon: UsersIcon,
    group: 'Khách & Báo cáo',
    title: 'Khách hàng',
    crumb: 'Hồ sơ khách mua lẻ / bán buôn & công nợ',
    roles: ['admin', 'manager'],
  },
  {
    key: 'reports',
    label: 'Báo cáo',
    icon: BarChart3,
    group: 'Khách & Báo cáo',
    title: 'Báo cáo doanh số',
    crumb: 'Biểu đồ doanh thu, chi phí & lợi nhuận',
    roles: ['admin'],
  },
  {
    key: 'users',
    label: 'Người dùng',
    icon: ShieldCheck,
    group: 'Hệ thống',
    title: 'Người dùng & phân quyền',
    crumb: 'Quản lý tài khoản đăng nhập & vai trò',
    roles: ['admin'],
  },
  {
    key: 'settings',
    label: 'Cài đặt cửa hàng',
    icon: SettingsIcon,
    group: 'Hệ thống',
    title: 'Cài đặt cửa hàng',
    crumb: 'Thông tin cửa hàng, tài khoản ngân hàng & QR',
    roles: ['admin'],
  },
];

function Shell() {
  const [user, setUser] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(USER_KEY) || 'null');
    } catch {
      return null;
    }
  });
  const [page, setPage] = useState(() => {
    try {
      const u = JSON.parse(localStorage.getItem(USER_KEY) || 'null');
      return u && u.role !== 'admin' ? 'pos' : 'dashboard';
    } catch {
      return 'dashboard';
    }
  });
  const [data, setData] = useState({ categories: [], products: [], customers: [], settings: {} });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [dark, setDark] = useState(() => localStorage.getItem(THEME_KEY) === 'dark');
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(SIDEBAR_KEY) === '1');
  const [menuOpen, setMenuOpen] = useState(false);   // drawer menu tren mobile
  const [notice, setNotice] = useState('');          // thong bao o man hinh dang nhap
  const [installPrompt, setInstallPrompt] = useState(null);
  const [maintenance, setMaintenance] = useState({ maintenanceMode: false, message: '' });
  const [iosHintDismissed, setIosHintDismissed] = useState(
    () => localStorage.getItem('pmbanhang_ios_pwa_dismissed') === '1'
  );

  const isStandalone =
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(display-mode: standalone)').matches || window.navigator?.standalone === true);
  const isIosSafari =
    typeof navigator !== 'undefined' &&
    /iPad|iPhone|iPod/.test(navigator.userAgent) &&
    !/CriOS|FxiOS/.test(navigator.userAgent);

  useEffect(() => {
    const onPrompt = e => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    return () => window.removeEventListener('beforeinstallprompt', onPrompt);
  }, []);

  const installPwa = async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    try { await installPrompt.userChoice; } catch { /* ignore */ }
    setInstallPrompt(null);
  };

  /* Phiên hết hạn (401) ở bất kỳ trang nào -> xoá token, quay về đăng nhập.
     Không để người dùng thấy màn hình "đã đăng nhập" nhưng dữ liệu báo lỗi. */
  useEffect(() => {
    setUnauthorizedHandler(() => {
      localStorage.removeItem(USER_KEY);
      setUser(null);
      setPage('dashboard');
      setLoading(false);
      setNotice('Phiên đăng nhập đã hết hạn (ứng dụng vừa được khởi động lại). Vui lòng đăng nhập lại.');
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  /* Nạp dữ liệu nền từ API */
  const checkMaintenance = useCallback(async () => {
    try {
      const m = await api.maintenance.status();
      setMaintenance(m);
      return m;
    } catch {
      return null;
    }
  }, []);

  const reload = useCallback(async () => {
    if (!getToken()) {
      setLoading(false);
      return;
    }
    setRefreshing(true);
    try {
      const m = await checkMaintenance();
      const d = await api.bootstrap();
      setData(d);
      setError('');
      if (m) setMaintenance(m);
    } catch (e) {
      await checkMaintenance();
      setError(e.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [checkMaintenance]);

  useEffect(() => {
    if (!user) return undefined;
    checkMaintenance();
    const timer = setInterval(checkMaintenance, 15000);
    return () => clearInterval(timer);
  }, [user, checkMaintenance]);

  /* Kiểm tra lại token khi mở app */
  useEffect(() => {
    if (!getToken()) {
      setLoading(false);
      return;
    }
    api.auth
      .me()
      .then(u => {
        setUser(u);
        localStorage.setItem(USER_KEY, JSON.stringify(u));
        reload();
      })
      .catch(() => {
        setToken('');
        setUser(null);
        setLoading(false);
      });
  }, [reload]);

  /* Bật/tắt giao diện tối */
  useEffect(() => {
    document.body.classList.toggle('dark', dark);
    localStorage.setItem(THEME_KEY, dark ? 'dark' : 'light');
  }, [dark]);

  useEffect(() => {
    localStorage.setItem(SIDEBAR_KEY, collapsed ? '1' : '0');
  }, [collapsed]);

  const login = u => {
    setUser(u);
    setNotice('');
    setPage(u.role === 'admin' ? 'dashboard' : 'pos');
    localStorage.setItem(USER_KEY, JSON.stringify(u));
    setLoading(true);
    reload();
  };

  const logout = async () => {
    try {
      await api.auth.logout();
    } catch {
      /* bỏ qua */
    }
    setToken('');
    localStorage.removeItem(USER_KEY);
    setUser(null);
    setPage('dashboard');
  };

  if (!user) return <Login onSuccess={login} notice={notice} />;

  const isAdmin = user.role === 'admin';
  const allowed = PAGES.filter(p => p.roles.includes(user.role));

  /* Nếu đang bật bảo trì và không phải Admin -> khóa màn hình, hiện thông báo bảo trì */
  if (maintenance.maintenanceMode && !isAdmin) {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'grid',
          placeItems: 'center',
          padding: 20,
          background: 'var(--bg)',
        }}
      >
        <div className="card" style={{ maxWidth: 440, width: '100%', padding: 28, textAlign: 'center' }}>
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: 16,
              margin: '0 auto 14px',
              display: 'grid',
              placeItems: 'center',
              background: 'var(--amber-soft)',
              color: 'var(--amber)',
              border: '1px solid var(--amber-border)',
            }}
          >
            <AlertCircle size={28} />
          </div>
          <h2 style={{ margin: '0 0 8px', fontSize: 19 }}>Hệ thống đang bảo trì</h2>
          <p style={{ margin: '0 0 18px', fontSize: 13.5, color: 'var(--muted)', lineHeight: 1.6 }}>
            {maintenance.message || 'Hệ thống đang cập nhật dữ liệu, vui lòng quay lại sau ít phút.'}
          </p>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
            <button
              className="btn"
              onClick={async () => {
                const m = await checkMaintenance();
                if (m && !m.maintenanceMode) reload();
              }}
            >
              <RefreshCw size={14} /> Kiểm tra lại
            </button>
            <button className="btn ghost" onClick={logout}>
              <LogOut size={14} /> Đăng xuất
            </button>
          </div>
          <div className="hint" style={{ marginTop: 14 }}>
            Trang sẽ tự động mở lại ngay khi Quản trị viên hoàn tất cập nhật.
          </div>
        </div>
      </div>
    );
  }
  const current = allowed.find(p => p.key === page) || allowed[0];
  const lowStock = data.products.filter(
    p => p.stock <= (data.settings.lowStockThreshold || 5)
  ).length;

  /* Nhóm menu theo group, chỉ lấy trang được phép */
  const groups = [];
  allowed.forEach(p => {
    let g = groups.find(x => x.name === p.group);
    if (!g) {
      g = { name: p.group, items: [] };
      groups.push(g);
    }
    g.items.push(p);
  });

  return (
    <div className="app">
      {/* ============ SIDEBAR ============ */}
      <aside className={`sidebar ${menuOpen ? 'open' : ''} ${collapsed ? 'collapsed' : ''}`}>
        <div className="logo">
          <div className="mark">
            <Zap size={20} fill="#fff" />
          </div>
          <div className="name">
            Điện Gia Dụng
            <small>Kho &amp; Bán hàng Điện Máy</small>
          </div>
          <button
            type="button"
            className="sidebar-collapse-btn"
            title={collapsed ? 'Mở rộng menu' : 'Thu gọn menu'}
            onClick={() => setCollapsed(c => !c)}
          >
            {collapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
          </button>
        </div>

        <nav className="nav">
          {groups.map(g => (
            <div key={g.name}>
              <div className="nav-label">{g.name}</div>
              {g.items.map(p => {
                const IconComponent = p.icon;
                const isActive = current.key === p.key;
                return (
                  <a
                    key={p.key}
                    className={isActive ? 'active' : ''}
                    onClick={() => {
                      setPage(p.key);
                      setSearch('');
                      setMenuOpen(false);
                    }}
                  >
                    <span className="ic">
                      <IconComponent size={17} strokeWidth={isActive ? 2.2 : 1.8} />
                    </span>
                    <span>{p.label}</span>
                    {p.key === 'products' && lowStock > 0 && (
                      <span
                        className="badge red"
                        style={{
                          marginLeft: 'auto',
                          padding: '2px 7px',
                          fontSize: 10.5,
                          fontWeight: 700,
                        }}
                      >
                        {lowStock}
                      </span>
                    )}
                  </a>
                );
              })}
            </div>
          ))}
        </nav>

        {/* User Card */}
        <div className="user">
          <div
            className="ava"
            style={
              isAdmin
                ? {
                    background: 'var(--primary-soft)',
                    color: 'var(--primary)',
                    borderColor: 'var(--primary-border)',
                  }
                : undefined
            }
          >
            {isAdmin ? 'AD' : 'QL'}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <b style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {user.name}
            </b>
            <span>{ROLE_LABEL[user.role] || user.role}</span>
          </div>
          <button
            className="icon-btn"
            style={{ width: 32, height: 32, borderRadius: 8 }}
            title="Đăng xuất khỏi hệ thống"
            onClick={logout}
          >
            <LogOut size={15} />
          </button>
        </div>
      </aside>

      {/* Lop phu khi mo menu tren mobile */}
      {menuOpen && <div className="sidebar-backdrop" onClick={() => setMenuOpen(false)} />}

      {/* ============ MAIN ============ */}
      <div className="main">
        <header className="topbar">
          <button className="icon-btn menu-btn" title="Mở menu" onClick={() => setMenuOpen(true)}>
            <Menu size={18} />
          </button>
          <div>
            <h1>{current.title}</h1>
            <span className="crumb">
              <span>Hệ thống</span>
              <ChevronRight size={13} style={{ opacity: 0.6 }} />
              <span>{current.group}</span>
              <ChevronRight size={13} style={{ opacity: 0.6 }} />
              <span style={{ color: 'var(--text)', fontWeight: 600 }}>{current.crumb}</span>
            </span>
          </div>

          <div className="topbar-right">
            {/* Global Search */}
            <div className="search-global">
              <Search size={15} style={{ color: 'var(--muted)', flexShrink: 0 }} />
              <input
                placeholder="Tìm sản phẩm theo mã, tên..."
                value={search}
                onChange={e => setSearch(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter' && search.trim()) setPage('products');
                }}
              />
              <span className="kbd">↵ Enter</span>
            </div>

            {/* Quick POS Action */}
            {current.key !== 'pos' && (
              <button
                className="btn sm"
                onClick={() => setPage('pos')}
                style={{ height: 34, gap: 5 }}
                title="Mở màn hình bán hàng nhanh"
              >
                <PlusCircle size={15} />
                <span>Bán hàng</span>
              </button>
            )}

            {/* PWA Install Button (Android / Chrome / Edge) */}
            {installPrompt && !isStandalone && (
              <button
                className="btn sm"
                onClick={installPwa}
                style={{ height: 34, gap: 5 }}
                title="Cài ứng dụng lên màn hình chính"
              >
                <Download size={14} />
                <span>Cài app</span>
              </button>
            )}

            {/* Role Badge */}
            <span
              className={`badge ${isAdmin ? 'blue' : 'gray'}`}
              style={{ whiteSpace: 'nowrap', padding: '5px 10px' }}
            >
              {ROLE_LABEL[user.role]}
            </span>

            {/* Reload Data Button with Animation */}
            <button
              className="icon-btn"
              title="Tải lại dữ liệu"
              onClick={reload}
              style={{ height: 34, width: 34 }}
            >
              <RefreshCw
                size={15}
                style={{
                  transition: 'transform 0.4s ease',
                  animation: refreshing ? 'spin 1s linear infinite' : 'none',
                }}
              />
            </button>

            {/* Dark / Light Mode Switch */}
            <button
              className="icon-btn"
              title={dark ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
              onClick={() => setDark(d => !d)}
              style={{ height: 34, width: 34 }}
            >
              {dark ? (
                <Sun size={16} style={{ color: '#fbbf24' }} />
              ) : (
                <Moon size={16} style={{ color: '#6366f1' }} />
              )}
            </button>

            {/* Logout button on mobile topbar */}
            <button
              className="icon-btn mobile-logout-btn"
              title="Đăng xuất"
              onClick={logout}
              style={{ height: 34, width: 34 }}
            >
              <LogOut size={15} />
            </button>
          </div>
        </header>

        <div className="content">
          {isAdmin && maintenance.maintenanceMode && (
            <div
              className="card mb14"
              style={{
                padding: '12px 16px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 10,
                background: 'var(--amber-soft)',
                borderColor: 'var(--amber-border)',
                fontSize: 13,
              }}
            >
              <span>
                <b>⚠ Đang bật chế độ bảo trì:</b> Các tài khoản Quản lý đang tạm khóa. ({maintenance.message})
              </span>
              <button
                className="btn sm"
                onClick={async () => {
                  await api.settings.update({ maintenanceMode: false });
                  await checkMaintenance();
                  await reload();
                }}
              >
                Tắt bảo trì ngay
              </button>
            </div>
          )}
          {isIosSafari && !isStandalone && !iosHintDismissed && (
            <div
              className="card mb14"
              style={{
                padding: '10px 14px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                background: 'var(--primary-soft)',
                borderColor: 'var(--primary-border)',
                fontSize: 12.5,
              }}
            >
              <span>
                <b>Cài app trên iPhone:</b> Bấm nút <b>Chia sẻ</b> ở Safari rồi chọn <b>Thêm vào MH chính</b> để mở toàn màn hình.
              </span>
              <button
                className="btn ghost sm"
                onClick={() => {
                  setIosHintDismissed(true);
                  localStorage.setItem('pmbanhang_ios_pwa_dismissed', '1');
                }}
              >
                Đã hiểu
              </button>
            </div>
          )}
          {error && (
            <div
              className="card mb14"
              style={{
                padding: '14px 18px',
                borderColor: 'var(--red-border)',
                background: 'var(--red-soft)',
                color: 'var(--red)',
                display: 'flex',
                alignItems: 'center',
                gap: 10,
              }}
            >
              <AlertCircle size={18} style={{ flexShrink: 0 }} />
              <div style={{ flex: 1, fontSize: 13, fontWeight: 500 }}>{error}</div>
            </div>
          )}

          {loading ? (
            <div
              className="card"
              style={{
                padding: 60,
                textAlign: 'center',
                color: 'var(--muted)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 12,
              }}
            >
              <RefreshCw
                size={28}
                style={{
                  animation: 'spin 1s linear infinite',
                  color: 'var(--primary)',
                }}
              />
              <span style={{ fontSize: 13.5, fontWeight: 550 }}>Đang nạp dữ liệu cửa hàng…</span>
            </div>
          ) : (
            <>
              {current.key === 'dashboard' && <Dashboard data={data} onNavigate={setPage} isAdmin={isAdmin} reload={reload} />}
              {current.key === 'pos' && <POS data={data} reload={reload} />}
              {current.key === 'invoices' && (
                <Invoices settings={data.settings} customers={data.customers} isAdmin={isAdmin} />
              )}
              {current.key === 'categories' && (
                <Categories data={data} reload={reload} isAdmin={isAdmin} />
              )}
              {current.key === 'products' && (
                <Products
                  data={data}
                  reload={reload}
                  isAdmin={isAdmin}
                  initialSearch={search}
                />
              )}
              {current.key === 'import-orders' && (
                <ImportOrders data={data} reload={reload} user={user} />
              )}
              {current.key === 'customers' && (
                <Customers data={data} reload={reload} isAdmin={isAdmin} />
              )}
              {current.key === 'reports' && <Reports data={data} />}
              {current.key === 'users' && <Users me={user} />}
              {current.key === 'settings' && <Settings reload={reload} user={user} />}
            </>
          )}
        </div>
      </div>

      {/* ============ BOTTOM NAV (chi hien tren mobile) ============ */}
      <nav
        className="bottom-nav"
        style={{ gridTemplateColumns: 'repeat(5, 1fr)' }}
      >
        {(isAdmin
          ? [
              { key: 'dashboard', label: 'Tổng quan', icon: LayoutDashboard },
              { key: 'pos', label: 'Bán hàng', icon: ShoppingCart },
              { key: 'invoices', label: 'Hóa đơn', icon: Receipt },
              { key: 'customers', label: 'Khách', icon: UsersIcon },
            ]
          : [
              { key: 'dashboard', label: 'Tổng quan', icon: LayoutDashboard },
              { key: 'pos', label: 'Bán hàng', icon: ShoppingCart },
              { key: 'invoices', label: 'Hóa đơn', icon: Receipt },
              { key: 'products', label: 'Sản phẩm', icon: Package },
              { key: 'customers', label: 'Khách', icon: UsersIcon },
            ]
        )
          .filter(t => allowed.some(p => p.key === t.key))
          .map(t => {
            const Icon = t.icon;
            const active = current.key === t.key;
            return (
              <button
                key={t.key}
                className={`bottom-nav-item ${active ? 'active' : ''}`}
                onClick={() => { setPage(t.key); setSearch(''); }}
              >
                <Icon size={19} strokeWidth={active ? 2.3 : 1.8} />
                <span>{t.label}</span>
              </button>
            );
          })}
        {isAdmin && (
          <button
            className={`bottom-nav-item ${['products', 'categories', 'reports', 'users', 'settings'].includes(current.key) ? 'active' : ''}`}
            onClick={() => setMenuOpen(true)}
          >
            <MoreHorizontal size={19} />
            <span>Thêm</span>
          </button>
        )}
      </nav>

      <style>{`
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <Shell />
    </ToastProvider>
  );
}
