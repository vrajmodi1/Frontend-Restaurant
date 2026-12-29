import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { apiFetch, getAccessToken } from '../utils/api.js';
import { createStaffSocket } from '../utils/socket.js';
import { playAlertChime } from '../utils/sound.js';

const ROLE_BADGE_STYLES = {
  OWNER: 'bg-purple-100 text-purple-800 border-purple-200',
  RECEPTIONIST: 'bg-blue-100 text-blue-800 border-blue-200',
  CHEF: 'bg-orange-100 text-orange-800 border-orange-200',
  WAITER: 'bg-emerald-100 text-emerald-800 border-emerald-200',
};

export default function StaffLayout({ children }) {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const canManage2FA = user?.role === 'OWNER' || user?.role === 'RECEPTIONIST';
  const canViewTables =
    user?.role === 'OWNER' || user?.role === 'RECEPTIONIST' || user?.role === 'WAITER';
  const isChef = user?.role === 'CHEF';
  const isWaiter = user?.role === 'WAITER';
  const receivesApprovals =
    user?.role === 'OWNER' || user?.role === 'RECEPTIONIST' || user?.role === 'WAITER';

  const [pendingCount, setPendingCount] = useState(0);
  const [liveToast, setLiveToast] = useState('');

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

  // Global real-time approval badge & toast across ALL staff pages
  useEffect(() => {
    if (!receivesApprovals) return undefined;
    const token = getAccessToken();
    if (!token) return undefined;

    const socket = createStaffSocket();

    socket.on('connect', refreshPendingCount);
    socket.on('order:created', (evt) => {
      if (evt.status === 'PENDING_APPROVAL') {
        playAlertChime('urgent');
        setLiveToast(`New order ${evt.orderNumber} from Table ${evt.tableNumber} needs approval!`);
      }
      refreshPendingCount();
    });
    socket.on('order:approved', refreshPendingCount);
    socket.on('order:cancelled', refreshPendingCount);

    return () => {
      socket.disconnect();
    };
  }, [receivesApprovals, refreshPendingCount]);

  async function handleLogout() {
    await logout();
    navigate('/login', { replace: true });
  }

  const navLinkClass = (path) =>
    `rounded-lg px-3 py-2 text-sm font-medium transition ${
      location.pathname === path
        ? 'bg-amber-700 text-white'
        : 'text-stone-700 hover:bg-amber-100 hover:text-amber-900'
    }`;

  return (
    <div className="min-h-screen bg-stone-50">
      <header className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-700 text-sm font-bold text-white shadow-sm">
              SC
            </div>
            <div>
              <Link to="/staff" className="text-lg font-bold text-stone-900">
                Spice Courtyard
              </Link>
              <p className="text-xs text-stone-500">Staff Portal</p>
            </div>
          </div>

          <nav className="flex flex-wrap items-center gap-2">
            <Link to="/staff" className={navLinkClass('/staff')}>
              Overview
            </Link>
            {isChef && (
              <Link to="/staff/kitchen" className={navLinkClass('/staff/kitchen')}>
                Kitchen KDS
              </Link>
            )}
            {isWaiter && (
              <Link to="/staff/waiter" className={navLinkClass('/staff/waiter')}>
                Waiter Station
              </Link>
            )}
            <Link to="/staff/menu" className={navLinkClass('/staff/menu')}>
              Menu
            </Link>
            {user?.role === 'OWNER' && (
              <Link to="/staff/owner" className={navLinkClass('/staff/owner')}>
                Owner Hub
              </Link>
            )}
            {canManage2FA && (
              <Link to="/staff/receptionist" className={navLinkClass('/staff/receptionist')}>
                Receptionist
              </Link>
            )}
            {canViewTables && (
              <Link to="/staff/tables" className={`${navLinkClass('/staff/tables')} relative inline-flex items-center gap-1.5`}>
                <span>Tables &amp; QR</span>
                {pendingCount > 0 && (
                  <span className="rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
                    {pendingCount}
                  </span>
                )}
              </Link>
            )}
            {canViewTables && (
              <Link to="/staff/billing" className={navLinkClass('/staff/billing')}>
                Billing
              </Link>
            )}
            {canManage2FA && (
              <Link to="/staff/security" className={navLinkClass('/staff/security')}>
                Security &amp; 2FA
              </Link>
            )}
            <Link to="/" className={navLinkClass('/')}>
              Home
            </Link>
          </nav>

          <div className="flex items-center gap-3">
            {user && (
              <div className="text-right">
                <p className="text-sm font-semibold text-stone-900">{user.name}</p>
                <span
                  className={`inline-block rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                    ROLE_BADGE_STYLES[user.role] || 'bg-stone-100 text-stone-700'
                  }`}
                >
                  {user.role}
                </span>
              </div>
            )}
            <button
              type="button"
              onClick={handleLogout}
              className="rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm font-medium text-stone-700 transition hover:border-red-300 hover:bg-red-50 hover:text-red-700"
            >
              Sign out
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

      <main className="mx-auto max-w-6xl px-4 py-8">{children}</main>
    </div>
  );
}
