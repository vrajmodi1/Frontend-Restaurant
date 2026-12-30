import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { BRAND_ASSETS } from '../constants/brandAssets.js';
import { DEV_MOCK_ROLES, isDevMockMode } from '../dev/mockConfig.js';
import { useAuth } from '../context/AuthContext.jsx';
import { apiFetch, getAccessToken } from '../utils/api.js';
import { createStaffSocket } from '../utils/socket.js';
import { playAlertChime } from '../utils/sound.js';
import BrandLogo from './customer/BrandLogo.jsx';
import StatusBadge from './ui/StatusBadge.jsx';
import { useToast } from './ui/ToastProvider.jsx';

const PAGE_TITLES = {
  '/staff': 'Staff Overview',
  '/staff/my-attendance': 'People & Shifts · My Attendance',
  '/staff/kitchen': 'Operations · Kitchen KDS',
  '/staff/waiter': 'Operations · Waiter Floor',
  '/staff/receptionist': 'Operations · Receptionist Console',
  '/staff/tables': 'Operations · Floor Tables & QR',
  '/staff/billing': 'Operations · Cash & Receipts',
  '/staff/menu': 'Catalog & Stock · Menu Catalog',
  '/staff/inventory': 'Catalog & Stock · Stock & Suppliers',
  '/staff/owner': 'Administration · Owner Console',
  '/staff/security': 'Administration · Account Security',
};

function NavIcon({ name }) {
  const common = 'h-4 w-4 shrink-0';
  switch (name) {
    case 'overview':
      return (
        <svg className={common} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <rect x="3" y="3" width="7" height="7" rx="1.5" />
          <rect x="14" y="3" width="7" height="7" rx="1.5" />
          <rect x="3" y="14" width="7" height="7" rx="1.5" />
          <rect x="14" y="14" width="7" height="7" rx="1.5" />
        </svg>
      );
    case 'kitchen':
      return (
        <svg className={common} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M4 12h16M6 12a6 6 0 0 1 12 0M5 17h14M12 3v3" strokeLinecap="round" />
        </svg>
      );
    case 'waiter':
      return (
        <svg className={common} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M3 17h18M5 17a7 7 0 0 1 14 0M12 7v3" strokeLinecap="round" />
        </svg>
      );
    case 'receptionist':
      return (
        <svg className={common} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M4 6h16v12H4zM8 10h8M8 14h5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'tables':
      return (
        <svg className={common} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <rect x="4" y="4" width="6" height="6" rx="1" />
          <rect x="14" y="4" width="6" height="6" rx="1" />
          <rect x="4" y="14" width="6" height="6" rx="1" />
          <path d="M14 14h6v6h-6z" />
        </svg>
      );
    case 'billing':
      return (
        <svg className={common} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3z" strokeLinejoin="round" />
          <path d="M9 8h6M9 12h6M9 16h3" strokeLinecap="round" />
        </svg>
      );
    case 'attendance':
      return (
        <svg className={common} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'menu':
      return (
        <svg className={common} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M5 4h14v16H5zM9 8h6M9 12h6M9 16h4" strokeLinecap="round" />
        </svg>
      );
    case 'inventory':
      return (
        <svg className={common} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M3 7l9-4 9 4-9 4-9-4zM3 7v10l9 4 9-4V7" strokeLinejoin="round" />
        </svg>
      );
    case 'owner':
      return (
        <svg className={common} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M4 19h16M6 16V9M12 16V5M18 16v-4" strokeLinecap="round" />
        </svg>
      );
    case 'security':
    default:
      return (
        <svg className={common} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M12 3l7 3v6c0 4.5-3 7.8-7 9-4-1.2-7-4.5-7-9V6l7-3z" strokeLinejoin="round" />
        </svg>
      );
  }
}

export default function StaffLayout({ children, pageTitle = '' }) {
  const { user, logout, isLoggingOut, isDevMock, switchMockRole } = useAuth();
  const { showToast } = useToast();
  const location = useLocation();
  const navigate = useNavigate();

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [liveToast, setLiveToast] = useState('');

  const hamburgerRef = useRef(null);
  const closeDrawerRef = useRef(null);
  const wasMobileOpenRef = useRef(false);
  const pathnameRef = useRef(location.pathname);
  pathnameRef.current = location.pathname;

  const canViewReceptionist = user?.role === 'OWNER' || user?.role === 'RECEPTIONIST';
  const canManage2FA = ['OWNER', 'RECEPTIONIST', 'CHEF', 'WAITER'].includes(user?.role);
  const mustEnrollTwoFactor = Boolean(user?.mustEnrollTwoFactor);
  const canViewTables =
    !mustEnrollTwoFactor &&
    (user?.role === 'OWNER' || user?.role === 'RECEPTIONIST' || user?.role === 'WAITER');
  const canViewInventory =
    !mustEnrollTwoFactor &&
    (user?.role === 'OWNER' || user?.role === 'RECEPTIONIST' || user?.role === 'CHEF');
  const isChef = user?.role === 'CHEF';
  const isWaiter = user?.role === 'WAITER';
  const receivesApprovals =
    !mustEnrollTwoFactor &&
    (user?.role === 'OWNER' || user?.role === 'RECEPTIONIST' || user?.role === 'WAITER');

  const navGroups = useMemo(() => {
    const groups = [
      {
        id: 'operations',
        label: 'Operations',
        items: [
          !mustEnrollTwoFactor && { to: '/staff', label: 'Overview', icon: 'overview' },
          !mustEnrollTwoFactor && isChef && { to: '/staff/kitchen', label: 'Kitchen KDS', icon: 'kitchen' },
          !mustEnrollTwoFactor && isWaiter && { to: '/staff/waiter', label: 'Waiter Station', icon: 'waiter' },
          !mustEnrollTwoFactor && canViewReceptionist && { to: '/staff/receptionist', label: 'Receptionist', icon: 'receptionist' },
          canViewTables && { to: '/staff/tables', label: 'Tables & QR', icon: 'tables', badge: pendingCount },
          canViewTables && { to: '/staff/billing', label: 'Billing', icon: 'billing' },
        ].filter(Boolean),
      },
      {
        id: 'people',
        label: 'People & Shifts',
        items: [
          !mustEnrollTwoFactor && { to: '/staff/my-attendance', label: 'My Attendance', icon: 'attendance' },
        ].filter(Boolean),
      },
      {
        id: 'catalog',
        label: 'Catalog & Stock',
        items: [
          !mustEnrollTwoFactor && { to: '/staff/menu', label: 'Menu', icon: 'menu' },
          canViewInventory && { to: '/staff/inventory', label: 'Inventory', icon: 'inventory' },
        ].filter(Boolean),
      },
      {
        id: 'admin',
        label: 'Administration',
        items: [
          !mustEnrollTwoFactor && user?.role === 'OWNER' && { to: '/staff/owner', label: 'Owner Hub', icon: 'owner' },
          canManage2FA && { to: '/staff/security', label: 'Security & 2FA', icon: 'security' },
        ].filter(Boolean),
      },
    ];
    return groups.filter((g) => g.items.length > 0);
  }, [
    mustEnrollTwoFactor,
    isChef,
    isWaiter,
    canViewReceptionist,
    canViewTables,
    canViewInventory,
    canManage2FA,
    user?.role,
    pendingCount,
  ]);

  const refreshPendingCount = useCallback(async () => {
    if (!receivesApprovals) return;
    try {
      const data = await apiFetch('/api/orders/pending');
      setPendingCount((data.orders || []).length);
    } catch {
      // ignore transient error
    }
  }, [receivesApprovals]);

  useEffect(() => {
    refreshPendingCount();
  }, [refreshPendingCount, location.pathname]);

  // Close mobile drawer automatically on route change
  useEffect(() => {
    setMobileDrawerOpen(false);
  }, [location.pathname]);

  // Escape key & focus restoration for mobile navigation drawer
  useEffect(() => {
    if (!mobileDrawerOpen) {
      if (wasMobileOpenRef.current) {
        wasMobileOpenRef.current = false;
        hamburgerRef.current?.focus();
      }
      return undefined;
    }

    wasMobileOpenRef.current = true;
    const timer = window.setTimeout(() => closeDrawerRef.current?.focus(), 0);
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setMobileDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileDrawerOpen]);

  // Global real-time approval badge & toast across ALL staff pages
  useEffect(() => {
    if (!receivesApprovals) return undefined;
    const token = getAccessToken();
    if (!token) return undefined;

    const socket = createStaffSocket();
    let hasConnectedOnce = false;

    socket.on('connect', () => {
      if (hasConnectedOnce) {
        refreshPendingCount();
      }
      hasConnectedOnce = true;
    });
    socket.on('order:created', (evt) => {
      const activeFloorView =
        pathnameRef.current === '/staff/waiter' || pathnameRef.current === '/staff/tables';
      if (evt.status === 'PENDING_APPROVAL' && !activeFloorView) {
        playAlertChime('urgent');
        const msg = `New order ${evt.orderNumber} from Table ${evt.tableNumber} needs approval!`;
        setLiveToast(msg);
        showToast({
          variant: 'warning',
          title: 'Order Approval Required',
          message: msg,
          actionLabel: isWaiter ? 'Open Waiter Station' : 'Review Orders',
          onAction: () => navigate(isWaiter ? '/staff/waiter' : '/staff/tables'),
        });
      }
      refreshPendingCount();
    });
    socket.on('order:approved', refreshPendingCount);
    socket.on('order:cancelled', refreshPendingCount);

    return () => {
      socket.disconnect();
    };
  }, [receivesApprovals, refreshPendingCount, showToast, isWaiter, navigate]);

  async function handleLogout() {
    setMobileDrawerOpen(false);
    await logout();
    navigate('/login', { replace: true });
  }

  const resolvedPageTitle = pageTitle || PAGE_TITLES[location.pathname] || 'Staff Portal';

  function renderNavList(collapsed = false, isMobile = false) {
    return (
      <nav aria-label={isMobile ? 'Mobile staff navigation' : 'Staff navigation'} className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
        {navGroups.map((group) => (
          <div key={group.id}>
            {!collapsed && (
              <p className="mb-1.5 px-3 text-[11px] font-semibold tracking-wider text-stone-400 uppercase">
                {group.label}
              </p>
            )}
            <ul className="space-y-1">
              {group.items.map((item) => {
                const active = location.pathname === item.to;
                return (
                  <li key={item.to}>
                    <Link
                      to={item.to}
                      title={collapsed ? item.label : undefined}
                      onClick={() => {
                        if (isMobile) setMobileDrawerOpen(false);
                      }}
                      className={`group flex items-center gap-3 rounded-xl px-3 transition ${
                        isMobile ? 'min-h-[44px]' : 'min-h-[40px]'
                      } ${collapsed ? 'justify-center px-2' : ''} text-sm font-medium ${
                        active
                          ? 'bg-amber-700 text-white shadow-sm'
                          : 'text-stone-700 hover:bg-amber-50 hover:text-amber-950'
                      }`}
                    >
                      <NavIcon name={item.icon} />
                      {!collapsed && <span className="flex-1 truncate">{item.label}</span>}
                      {!collapsed && item.badge > 0 && (
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                            active ? 'bg-white text-amber-800' : 'bg-red-600 text-white'
                          }`}
                        >
                          {item.badge}
                        </span>
                      )}
                      {collapsed && item.badge > 0 && (
                        <span
                          aria-label={`${item.badge} pending`}
                          className="h-2 w-2 rounded-full bg-red-600"
                        />
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
    );
  }

  return (
    <div className="staff-shell flex min-h-screen flex-col">
      {import.meta.env.DEV && isDevMock && isDevMockMode() && (
        <div className="border-b border-amber-300 bg-amber-50 px-4 py-2 text-xs text-amber-950">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
            <span className="font-semibold">
              LOCAL DEV MOCK MODE · Isolated UI preview (no Render / Supabase calls)
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-amber-800">Switch role:</span>
              {DEV_MOCK_ROLES.map((role) => (
                <button
                  key={role}
                  type="button"
                  onClick={() => {
                    navigate('/staff', { replace: true });
                    setTimeout(() => switchMockRole(role), 0);
                  }}
                  className={`rounded-md px-2 py-0.5 text-[11px] font-semibold transition ${
                    user?.role === role
                      ? 'bg-amber-700 text-white'
                      : 'border border-amber-300 bg-white text-amber-900 hover:bg-amber-100'
                  }`}
                >
                  {role}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-1">
        {/* Desktop Persistent Collapsible Sidebar */}
        <aside
          aria-label="Primary staff sidebar"
          className={`hidden shrink-0 flex-col border-r border-stone-200/90 bg-white transition-[width] duration-200 lg:flex ${
            sidebarCollapsed ? 'w-[76px]' : 'w-64'
          }`}
        >
          {/* Brand Header */}
          <div className="relative flex min-h-[76px] items-center justify-between gap-2 overflow-hidden border-b border-[#9F783C]/35 bg-[#141210] px-3.5 py-3">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_left,_rgba(212,175,99,0.14),_transparent_70%)]"
            />
            <Link
              to="/staff"
              aria-label="Spice Courtyard Staff Portal"
              className={`relative z-10 flex min-w-0 items-center gap-2.5 overflow-hidden ${
                sidebarCollapsed ? 'mx-auto justify-center' : ''
              }`}
            >
              {sidebarCollapsed ? (
                <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#9F783C]/45 bg-[#1C1814] p-1 shadow-inner">
                  <img
                    src={BRAND_ASSETS.officialLogo}
                    alt="Spice Courtyard"
                    width={3584}
                    height={1120}
                    draggable={false}
                    className="h-full w-full object-cover object-left select-none"
                  />
                </div>
              ) : (
                <div className="min-w-0">
                  <BrandLogo alt="Spice Courtyard" className="h-8 w-auto max-w-[176px]" />
                  <p className="mt-1.5 flex items-center gap-1.5 text-[9.5px] font-semibold tracking-[0.24em] text-[#D8BD86]/90 uppercase">
                    <span className="h-1 w-1 rounded-full bg-[#D4AF63]" aria-hidden="true" />
                    <span>Staff Portal</span>
                  </p>
                </div>
              )}
            </Link>
            {!sidebarCollapsed && (
              <button
                type="button"
                onClick={() => setSidebarCollapsed(true)}
                aria-label="Collapse sidebar"
                aria-expanded="true"
                className="relative z-10 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-transparent text-[#D8BD86]/80 transition hover:border-[#9F783C]/40 hover:bg-white/10 hover:text-[#FAF6EE]"
              >
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M15 18l-6-6 6-6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            )}
          </div>

          {sidebarCollapsed && (
            <div className="flex justify-center border-b border-stone-100 py-2">
              <button
                type="button"
                onClick={() => setSidebarCollapsed(false)}
                aria-label="Expand sidebar"
                aria-expanded="false"
                className="inline-flex h-7 w-10 items-center justify-center rounded-lg border border-stone-200 text-stone-500 transition hover:bg-stone-100 hover:text-stone-800"
              >
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M9 18l6-6-6-6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            </div>
          )}

          {renderNavList(sidebarCollapsed, false)}

          {/* Sidebar Footer */}
          <div className="border-t border-stone-200 p-3">
            <Link
              to="/"
              title={sidebarCollapsed ? 'Public Website' : undefined}
              className={`flex min-h-[38px] items-center gap-2 rounded-xl px-3 text-xs font-medium text-stone-500 transition hover:bg-stone-100 hover:text-stone-800 ${
                sidebarCollapsed ? 'justify-center px-2' : ''
              }`}
            >
              <span aria-hidden="true">↗</span>
              {!sidebarCollapsed && <span>Public Website</span>}
            </Link>
          </div>
        </aside>

        {/* Main Content Column */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Compact Top Navigation Bar */}
          <header className="sticky top-0 z-30 border-b border-stone-200/90 bg-white/95 backdrop-blur-sm">
            <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
              <div className="flex min-w-0 items-center gap-3">
                <button
                  ref={hamburgerRef}
                  type="button"
                  onClick={() => setMobileDrawerOpen(true)}
                  aria-label="Open navigation menu"
                  aria-expanded={mobileDrawerOpen}
                  aria-controls="staff-mobile-drawer"
                  className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-stone-200 bg-white text-stone-700 transition hover:bg-stone-100 lg:hidden"
                >
                  <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                    <path d="M4 6h16M4 12h16M4 18h16" strokeLinecap="round" />
                  </svg>
                </button>

                <Link
                  to="/staff"
                  aria-label="Spice Courtyard Staff Portal"
                  className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[#9F783C]/35 bg-[#141210] p-1 lg:hidden"
                >
                  <img
                    src={BRAND_ASSETS.officialLogo}
                    alt=""
                    aria-hidden="true"
                    width={3584}
                    height={1120}
                    draggable={false}
                    className="h-full w-full object-cover object-left select-none"
                  />
                </Link>

                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-stone-900 sm:text-base">
                    {resolvedPageTitle}
                  </p>
                  <p className="truncate text-[11px] text-stone-500 lg:hidden">Spice Courtyard Staff</p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2 sm:gap-3">
                {pendingCount > 0 && canViewTables && (
                  <Link
                    to={isWaiter ? '/staff/waiter' : '/staff/tables'}
                    className="hidden items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-800 hover:bg-red-100 sm:inline-flex"
                  >
                    <span className="h-2 w-2 rounded-full bg-red-600" aria-hidden="true" />
                    <span>{pendingCount} Pending</span>
                  </Link>
                )}

                {user && (
                  <div className="hidden items-center gap-2.5 text-right sm:flex">
                    <div>
                      <p className="max-w-[160px] truncate text-sm font-semibold text-stone-900">
                        {user.name}
                      </p>
                    </div>
                    <StatusBadge status={user.role} size="sm" />
                  </div>
                )}

                <button
                  type="button"
                  disabled={isLoggingOut}
                  onClick={handleLogout}
                  className="staff-btn staff-btn-secondary min-h-[38px] px-3 py-1.5 text-xs sm:text-sm hover:border-red-300 hover:bg-red-50 hover:text-red-700"
                >
                  {isLoggingOut ? 'Signing out…' : 'Sign out'}
                </button>
              </div>
            </div>

            {/* Global Pending Approval Notification Strip across all staff pages */}
            {liveToast && location.pathname !== '/staff/tables' && (
              <div className="border-t border-amber-300 bg-amber-100 px-4 py-2 text-center text-xs font-semibold text-amber-950">
                <span>{liveToast}</span>
                <Link
                  to={isWaiter ? '/staff/waiter' : '/staff/tables'}
                  onClick={() => setLiveToast('')}
                  className="ml-3 rounded bg-amber-800 px-2.5 py-1 text-white hover:bg-amber-900"
                >
                  Review &amp; Approve
                </Link>
                <button
                  type="button"
                  onClick={() => setLiveToast('')}
                  className="ml-2 underline"
                >
                  Dismiss
                </button>
              </div>
            )}
          </header>

          <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
            {children}
          </main>
        </div>
      </div>

      {/* Mobile / Tablet Slide-Over Navigation Drawer */}
      {mobileDrawerOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            aria-hidden="true"
            onClick={() => setMobileDrawerOpen(false)}
            className="fixed inset-0 bg-stone-950/50 backdrop-blur-[1px]"
          />
          <aside
            id="staff-mobile-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Staff navigation"
            className="relative z-10 flex h-full w-72 max-w-[85vw] flex-col border-r border-stone-200 bg-white shadow-2xl"
          >
            <div className="relative flex min-h-[76px] items-center justify-between overflow-hidden border-b border-[#9F783C]/35 bg-[#141210] px-4 py-3">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_left,_rgba(212,175,99,0.14),_transparent_70%)]"
              />
              <div className="relative z-10">
                <BrandLogo alt="Spice Courtyard" className="h-8 w-auto max-w-[180px]" />
                <p className="mt-1.5 flex items-center gap-1.5 text-[9.5px] font-semibold tracking-[0.24em] text-[#D8BD86]/90 uppercase">
                  <span className="h-1 w-1 rounded-full bg-[#D4AF63]" aria-hidden="true" />
                  <span>Staff Portal</span>
                </p>
              </div>
              <button
                ref={closeDrawerRef}
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                aria-label="Close navigation menu"
                className="relative z-10 inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#9F783C]/35 bg-[#1C1814] text-[#E6C27A] transition hover:border-[#E6C27A] hover:text-white"
              >
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M18 6L6 18M6 6l12 12" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            </div>

            {user && (
              <div className="flex items-center justify-between border-b border-stone-100 bg-stone-50 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-stone-900">{user.name}</p>
                  <p className="truncate text-xs text-stone-500">{user.email}</p>
                </div>
                <StatusBadge status={user.role} size="sm" />
              </div>
            )}

            {renderNavList(false, true)}

            <div className="space-y-2 border-t border-stone-200 p-3">
              <Link
                to="/"
                onClick={() => setMobileDrawerOpen(false)}
                className="flex min-h-[44px] items-center gap-2 rounded-xl px-3 text-sm font-medium text-stone-600 hover:bg-stone-100"
              >
                <span aria-hidden="true">↗</span>
                <span>Public Website</span>
              </Link>
              <button
                type="button"
                disabled={isLoggingOut}
                onClick={handleLogout}
                className="staff-btn staff-btn-secondary min-h-[44px] w-full hover:border-red-300 hover:bg-red-50 hover:text-red-700"
              >
                {isLoggingOut ? 'Signing out…' : 'Sign out'}
              </button>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
