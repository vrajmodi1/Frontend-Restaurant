import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import StaffLayout from '../components/StaffLayout.jsx';
import { AttendanceStatusBadge } from '../components/attendance/StatusBadge.jsx';
import { EmptyState, Modal, SkeletonGrid, StatusBadge, useToast } from '../components/ui/index.js';
import { useAuth } from '../context/AuthContext.jsx';
import {
  fetchMyAttendance,
  fetchMyLeaves,
  selfCheckIn,
  selfCheckOut,
} from '../services/attendanceLeaveApi.js';
import { apiFetch, getAccessToken } from '../utils/api.js';
import {
  canCheckInRow,
  canCheckOutRow,
  formatIstTime,
  formatMinutes,
  getTodayIstDateString,
} from '../utils/attendanceConstants.js';
import { createStaffSocket } from '../utils/socket.js';

const ROLE_SUMMARIES = {
  OWNER: 'Oversee restaurant revenue, staff attendance, approvals, settings, and security.',
  RECEPTIONIST: 'Coordinate table occupancy, waiter assignments, guest check-ins, and billing.',
  CHEF: 'Prepare incoming kitchen orders oldest-first and manage live dish availability.',
  WAITER: 'Serve assigned tables, review pending orders, and respond to guest calls and bills.',
};

function formatInr(val) {
  const num = Number(val || 0);
  return `₹${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatElapsedMins(iso) {
  if (!iso) return '0m';
  const mins = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  return `${mins}m`;
}

export default function StaffHomePage() {
  const { user, securityNotice, clearSecurityNotice } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const todayIst = getTodayIstDateString();
  const role = user?.role;

  // Self-service attendance state (strictly own userId via /api/attendance/me)
  const [todayRecord, setTodayRecord] = useState(null);
  const [todayApprovedLeave, setTodayApprovedLeave] = useState(false);
  const [attendanceLoading, setAttendanceLoading] = useState(true);
  const [attendanceError, setAttendanceError] = useState('');
  const [attendanceBusy, setAttendanceBusy] = useState(false);
  const [checkoutModalOpen, setCheckoutModalOpen] = useState(false);
  const attendanceInFlightRef = useRef(false);

  // Role-specific operational snapshot state
  const [opsData, setOpsData] = useState(null);
  const [opsLoading, setOpsLoading] = useState(true);
  const [opsError, setOpsError] = useState('');

  const recommends2FA = role === 'OWNER' || role === 'RECEPTIONIST';
  const canUse2FA = ['OWNER', 'RECEPTIONIST', 'CHEF', 'WAITER'].includes(role);

  const loadSelfAttendance = useCallback(async () => {
    if (!user?.id) {
      setAttendanceLoading(false);
      return;
    }
    setAttendanceLoading(true);
    setAttendanceError('');
    try {
      const [attRes, leaveRes] = await Promise.all([
        fetchMyAttendance({ dateMode: 'date', date: todayIst, page: 1, limit: 1 }),
        fetchMyLeaves({ status: 'APPROVED', startDate: todayIst, endDate: todayIst, page: 1, limit: 1 }),
      ]);
      const rec = attRes?.records?.[0] || null;
      const onApprovedLeave = (leaveRes?.leaves || []).some(
        (l) => l.status === 'APPROVED' && l.startDate <= todayIst && l.endDate >= todayIst
      );
      setTodayRecord(rec);
      setTodayApprovedLeave(!rec && onApprovedLeave);
    } catch (err) {
      setAttendanceError(err?.message || "Unable to load today's attendance.");
    } finally {
      setAttendanceLoading(false);
    }
  }, [todayIst, user?.id]);

  const loadRolePriorities = useCallback(async () => {
    if (!role) {
      setOpsLoading(false);
      return;
    }
    setOpsLoading(true);
    setOpsError('');
    try {
      if (role === 'OWNER') {
        const [analyticsRes, recRes, attTodayRes, abandonedRes] = await Promise.all([
          apiFetch('/api/owner/analytics?period=1m'),
          apiFetch('/api/receptionist/dashboard'),
          apiFetch('/api/attendance/today'),
          apiFetch('/api/owner/abandoned-sessions'),
        ]);
        setOpsData({
          role: 'OWNER',
          analytics: analyticsRes,
          dashboard: recRes,
          attendanceToday: attTodayRes,
          abandonedCount: (abandonedRes?.sessions || []).length,
        });
      } else if (role === 'RECEPTIONIST') {
        const recRes = await apiFetch('/api/receptionist/dashboard');
        setOpsData({ role: 'RECEPTIONIST', dashboard: recRes });
      } else if (role === 'CHEF') {
        const [kitchenRes, soldOutRes] = await Promise.all([
          apiFetch('/api/orders/kitchen'),
          apiFetch('/api/menu/items?available=false&limit=50'),
        ]);
        setOpsData({
          role: 'CHEF',
          waiting: kitchenRes?.waiting || [],
          preparing: kitchenRes?.preparing || [],
          ready: kitchenRes?.ready || [],
          soldOutItems: soldOutRes?.items || [],
        });
      } else if (role === 'WAITER') {
        const [waiterRes, pendingRes] = await Promise.all([
          apiFetch('/api/orders/waiter'),
          apiFetch('/api/orders/pending'),
        ]);
        setOpsData({
          role: 'WAITER',
          tables: waiterRes?.tables || [],
          readyOrders: waiterRes?.readyOrders || [],
          recentAlerts: waiterRes?.recentAlerts || [],
          pendingOrders: pendingRes?.orders || [],
        });
      } else {
        setOpsData(null);
      }
    } catch (err) {
      setOpsError(err?.message || 'Unable to load operational overview.');
    } finally {
      setOpsLoading(false);
    }
  }, [role]);

  useEffect(() => {
    loadSelfAttendance();
    loadRolePriorities();
  }, [loadSelfAttendance, loadRolePriorities]);

  useEffect(() => {
    const token = getAccessToken();
    if (!token || !role) return undefined;

    const socket = createStaffSocket();
    let connectedOnce = false;

    const refreshAll = () => {
      loadRolePriorities();
    };

    socket.on('connect', () => {
      if (connectedOnce) {
        loadSelfAttendance();
        loadRolePriorities();
      }
      connectedOnce = true;
    });

    socket.on('attendance:updated', (evt) => {
      if (!evt?.userId || Number(evt.userId) === Number(user?.id)) {
        loadSelfAttendance();
      }
      if (role === 'OWNER' || role === 'RECEPTIONIST') {
        loadRolePriorities();
      }
    });

    socket.on('order:created', refreshAll);
    socket.on('order:approved', refreshAll);
    socket.on('order:ready', refreshAll);
    socket.on('order:status_changed', refreshAll);
    socket.on('order:cancelled', refreshAll);
    socket.on('bill:requested', refreshAll);
    socket.on('bill:paid', refreshAll);
    socket.on('session:created', refreshAll);
    socket.on('session:closed', refreshAll);

    return () => {
      socket.disconnect();
    };
  }, [role, user?.id, loadSelfAttendance, loadRolePriorities]);

  const todayRow = {
    status: todayRecord?.status ?? (todayApprovedLeave ? 'ON_LEAVE' : null),
    checkInAt: todayRecord?.checkInAt ?? null,
    checkOutAt: todayRecord?.checkOutAt ?? null,
    fromApprovedLeave: todayApprovedLeave,
  };

  async function handleSelfCheckIn() {
    if (attendanceInFlightRef.current) return;
    attendanceInFlightRef.current = true;
    setAttendanceBusy(true);
    setAttendanceError('');
    try {
      await selfCheckIn({});
      showToast({
        variant: 'success',
        title: 'Checked In',
        message: 'Your shift check-in has been recorded (IST).',
      });
      await Promise.all([loadSelfAttendance(), role === 'OWNER' || role === 'RECEPTIONIST' ? loadRolePriorities() : Promise.resolve()]);
    } catch (err) {
      const msg = err?.message || 'Unable to check in.';
      setAttendanceError(msg);
      showToast({ variant: 'error', title: 'Check-In Failed', message: msg });
    } finally {
      attendanceInFlightRef.current = false;
      setAttendanceBusy(false);
    }
  }

  async function handleSelfCheckOut() {
    if (attendanceInFlightRef.current) return;
    attendanceInFlightRef.current = true;
    setAttendanceBusy(true);
    setAttendanceError('');
    try {
      await selfCheckOut({});
      setCheckoutModalOpen(false);
      showToast({
        variant: 'success',
        title: 'Checked Out',
        message: 'Your shift check-out has been recorded (IST).',
      });
      await Promise.all([loadSelfAttendance(), role === 'OWNER' || role === 'RECEPTIONIST' ? loadRolePriorities() : Promise.resolve()]);
    } catch (err) {
      const msg = err?.message || 'Unable to check out.';
      setAttendanceError(msg);
      setCheckoutModalOpen(false);
      showToast({ variant: 'error', title: 'Check-Out Failed', message: msg });
    } finally {
      attendanceInFlightRef.current = false;
      setAttendanceBusy(false);
    }
  }

  function renderRolePriorities() {
    if (opsLoading) {
      return <SkeletonGrid variant="kpis" count={4} label="Loading operational priorities" />;
    }

    if (opsError) {
      return (
        <div
          role="alert"
          className="staff-card flex flex-wrap items-center justify-between gap-3 border-red-200 bg-red-50/70 px-5 py-4 text-sm text-red-900"
        >
          <span>{opsError}</span>
          <button
            type="button"
            onClick={loadRolePriorities}
            className="staff-btn staff-btn-secondary text-xs"
          >
            Retry
          </button>
        </div>
      );
    }

    if (!opsData) {
      return (
        <EmptyState
          title="No role priorities available"
          description="Use the navigation menu to open your assigned workspace."
        />
      );
    }

    if (opsData.role === 'OWNER') {
      const ov = opsData.dashboard?.overview || {};
      const attSum = opsData.attendanceToday?.summary || {};
      const revenue = opsData.analytics?.summary?.totalRevenue?.current || '0.00';
      const paidBills = opsData.analytics?.summary?.paidBillsCount?.current ?? 0;
      const alertCount =
        (ov.pendingWaiterAssignments || 0) +
        (attSum.missingCheckoutCount || 0) +
        (opsData.abandonedCount || 0);

      return (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Link to="/staff/tables" className="staff-card p-4 transition hover:border-amber-300">
              <p className="text-xs font-medium text-stone-500">Pending Approvals</p>
              <p className="mt-1 text-2xl font-bold text-amber-800">
                {ov.pendingApprovalOrders ?? 0}
              </p>
              <p className="mt-1 text-[11px] text-stone-500">
                {ov.occupiedTables ?? 0} occupied tables · Review queue →
              </p>
            </Link>

            <Link to="/staff/owner" className="staff-card p-4 transition hover:border-amber-300">
              <p className="text-xs font-medium text-stone-500">Staff Attendance Today</p>
              <p className="mt-1 text-2xl font-bold text-emerald-700">
                {(attSum.presentCount ?? 0) + (attSum.lateCount ?? 0) + (attSum.halfDayCount ?? 0)}{' '}
                <span className="text-sm font-semibold text-stone-500">
                  / {attSum.totalStaff ?? 0}
                </span>
              </p>
              <p className="mt-1 text-[11px] text-stone-500">
                {attSum.onLeaveCount ?? 0} on leave · {attSum.unmarkedCount ?? 0} unmarked
              </p>
            </Link>

            <Link to="/staff/owner" className="staff-card border-emerald-200 bg-emerald-50/50 p-4 transition hover:border-emerald-300">
              <p className="text-xs font-medium text-emerald-800">Paid Revenue (This Month)</p>
              <p className="mt-1 text-2xl font-bold text-emerald-950">{formatInr(revenue)}</p>
              <p className="mt-1 text-[11px] text-emerald-800">
                {paidBills} paid bill{paidBills === 1 ? '' : 's'} · View analytics →
              </p>
            </Link>

            <Link to="/staff/receptionist" className="staff-card p-4 transition hover:border-amber-300">
              <p className="text-xs font-medium text-stone-500">Operational Alerts</p>
              <p className={`mt-1 text-2xl font-bold ${alertCount > 0 ? 'text-red-700' : 'text-stone-900'}`}>
                {alertCount}
              </p>
              <p className="mt-1 text-[11px] text-stone-500">
                {ov.pendingWaiterAssignments ?? 0} unassigned · {attSum.missingCheckoutCount ?? 0} no check-out
              </p>
            </Link>
          </div>

          <div className="staff-card p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-stone-900">Owner Quick Actions</h2>
              <span className="text-xs text-stone-500">
                {opsData.abandonedCount > 0
                  ? `${opsData.abandonedCount} unpaid/abandoned session(s) logged for review`
                  : 'All active operations nominal'}
              </span>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Link to="/staff/owner" className="staff-btn staff-btn-primary text-xs">
                Open Owner Hub
              </Link>
              <Link to="/staff/receptionist" className="staff-btn staff-btn-secondary text-xs">
                Receptionist Console
              </Link>
              <Link to="/staff/tables" className="staff-btn staff-btn-secondary text-xs">
                Tables &amp; QR
              </Link>
              <Link to="/staff/billing" className="staff-btn staff-btn-secondary text-xs">
                Billing &amp; Receipts
              </Link>
              <Link to="/staff/inventory" className="staff-btn staff-btn-secondary text-xs">
                Inventory Master
              </Link>
            </div>
          </div>
        </div>
      );
    }

    if (opsData.role === 'RECEPTIONIST') {
      const ov = opsData.dashboard?.overview || {};
      const rev = opsData.dashboard?.revenue || {};
      return (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Link to="/staff/tables" className="staff-card p-4 transition hover:border-amber-300">
              <p className="text-xs font-medium text-stone-500">Occupied Tables</p>
              <p className="mt-1 text-2xl font-bold text-amber-700">{ov.occupiedTables ?? 0}</p>
              <p className="mt-1 text-[11px] text-stone-500">
                {ov.pendingWaiterAssignments ?? 0} awaiting waiter assignment
              </p>
            </Link>
            <Link to="/staff/tables" className="staff-card p-4 transition hover:border-amber-300">
              <p className="text-xs font-medium text-stone-500">Available Tables</p>
              <p className="mt-1 text-2xl font-bold text-emerald-700">{ov.availableTables ?? 0}</p>
              <p className="mt-1 text-[11px] text-stone-500">
                Out of {ov.totalTables ?? 0} total tables
              </p>
            </Link>
            <Link to="/staff/tables" className="staff-card p-4 transition hover:border-amber-300">
              <p className="text-xs font-medium text-stone-500">Pending Orders</p>
              <p className="mt-1 text-2xl font-bold text-red-700">
                {ov.pendingApprovalOrders ?? 0}
              </p>
              <p className="mt-1 text-[11px] text-stone-500">
                {ov.activeOrders ?? 0} total active · {ov.readyOrders ?? 0} ready
              </p>
            </Link>
            <Link to="/staff/billing" className="staff-card p-4 transition hover:border-amber-300">
              <p className="text-xs font-medium text-stone-500">Billing Tasks</p>
              <p className="mt-1 text-2xl font-bold text-purple-700">
                {(rev.pendingBillsCount ?? 0) + (ov.awaitingBillTables ?? 0)}
              </p>
              <p className="mt-1 text-[11px] text-stone-500">
                {rev.pendingBillsCount ?? 0} pending bills · {formatInr(rev.todayPaidRevenue)} paid today
              </p>
            </Link>
          </div>

          <div className="staff-card flex flex-wrap items-center justify-between gap-3 p-5">
            <div>
              <h2 className="text-sm font-bold text-stone-900">Floor &amp; Desk Shortcuts</h2>
              <p className="mt-0.5 text-xs text-stone-500">
                {ov.missingCheckoutStaffCount > 0
                  ? `${ov.missingCheckoutStaffCount} staff member(s) have pending check-outs today.`
                  : 'All active desk workflows are ready.'}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link to="/staff/receptionist" className="staff-btn staff-btn-primary text-xs">
                Open Receptionist Hub
              </Link>
              <Link to="/staff/tables" className="staff-btn staff-btn-secondary text-xs">
                Manage Tables &amp; QR
              </Link>
              <Link to="/staff/billing" className="staff-btn staff-btn-secondary text-xs">
                Billing &amp; Cash
              </Link>
            </div>
          </div>
        </div>
      );
    }

    if (opsData.role === 'CHEF') {
      const { waiting, preparing, ready, soldOutItems } = opsData;
      const priorityQueue = [...waiting, ...preparing].slice(0, 4);

      return (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Link to="/staff/kitchen" className="staff-card border-sky-200 bg-sky-50/50 p-4 transition hover:border-sky-300">
              <p className="text-xs font-medium text-sky-900">Waiting Queue</p>
              <p className="mt-1 text-2xl font-bold text-sky-950">{waiting.length}</p>
            </Link>
            <Link to="/staff/kitchen" className="staff-card border-orange-200 bg-orange-50/50 p-4 transition hover:border-orange-300">
              <p className="text-xs font-medium text-orange-900">Preparing</p>
              <p className="mt-1 text-2xl font-bold text-orange-950">{preparing.length}</p>
            </Link>
            <Link to="/staff/kitchen" className="staff-card border-emerald-200 bg-emerald-50/50 p-4 transition hover:border-emerald-300">
              <p className="text-xs font-medium text-emerald-900">Ready to Serve</p>
              <p className="mt-1 text-2xl font-bold text-emerald-950">{ready.length}</p>
            </Link>
            <Link to="/staff/menu" className="staff-card p-4 transition hover:border-amber-300">
              <p className="text-xs font-medium text-stone-500">Sold-Out Dishes</p>
              <p className={`mt-1 text-2xl font-bold ${soldOutItems.length > 0 ? 'text-red-700' : 'text-stone-900'}`}>
                {soldOutItems.length}
              </p>
            </Link>
          </div>

          {priorityQueue.length === 0 ? (
            <EmptyState
              title="Kitchen queue is clear"
              description="No waiting or preparing tickets right now."
              actionLabel="Open Kitchen KDS"
              onAction={() => navigate('/staff/kitchen')}
            />
          ) : (
            <div className="staff-card p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-stone-900">Preparation Priorities (Oldest First)</h2>
                <Link to="/staff/kitchen" className="staff-btn staff-btn-primary text-xs">
                  Open Kitchen KDS →
                </Link>
              </div>
              <ul className="divide-y divide-stone-100 text-sm">
                {priorityQueue.map((ord) => (
                  <li key={ord.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <div className="min-w-0">
                      <p className="font-semibold text-stone-900">
                        Table {ord.tableNumber} · <span className="font-mono text-xs">{ord.orderNumber}</span>
                      </p>
                      <p className="truncate text-xs text-stone-600">
                        {(ord.items || []).map((it) => `${it.quantity}× ${it.name}`).join(', ')}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-stone-600">
                        {formatElapsedMins(ord.createdAt)}
                      </span>
                      <StatusBadge status={ord.status} size="sm" />
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      );
    }

    if (opsData.role === 'WAITER') {
      const { tables, readyOrders, pendingOrders } = opsData;
      const billRequestedCount = tables.filter((t) => t.billRequested).length;

      return (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Link to="/staff/waiter" className="staff-card p-4 transition hover:border-amber-300">
              <p className="text-xs font-medium text-stone-500">Assigned Tables</p>
              <p className="mt-1 text-2xl font-bold text-stone-900">{tables.length}</p>
            </Link>
            <Link to="/staff/waiter" className="staff-card border-emerald-200 bg-emerald-50/50 p-4 transition hover:border-emerald-300">
              <p className="text-xs font-medium text-emerald-900">Ready to Serve</p>
              <p className="mt-1 text-2xl font-bold text-emerald-950">{readyOrders.length}</p>
            </Link>
            <Link to="/staff/waiter" className="staff-card border-amber-200 bg-amber-50/60 p-4 transition hover:border-amber-300">
              <p className="text-xs font-medium text-amber-900">Pending Approval</p>
              <p className="mt-1 text-2xl font-bold text-amber-950">{pendingOrders.length}</p>
            </Link>
            <Link to="/staff/billing" className="staff-card border-purple-200 bg-purple-50/50 p-4 transition hover:border-purple-300">
              <p className="text-xs font-medium text-purple-900">Bill Requests</p>
              <p className="mt-1 text-2xl font-bold text-purple-950">{billRequestedCount}</p>
            </Link>
          </div>

          {tables.length === 0 && readyOrders.length === 0 && pendingOrders.length === 0 ? (
            <EmptyState
              title="No active tables assigned"
              description="Guest tables assigned to you will appear here automatically."
            />
          ) : (
            <div className="staff-card p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-stone-900">Active Service Tasks</h2>
                <div className="flex flex-wrap gap-2">
                  <Link to="/staff/waiter" className="staff-btn staff-btn-primary text-xs">
                    Open Waiter Station →
                  </Link>
                  {billRequestedCount > 0 && (
                    <Link to="/staff/billing" className="staff-btn staff-btn-secondary text-xs">
                      Go to Billing
                    </Link>
                  )}
                </div>
              </div>
              <ul className="divide-y divide-stone-100 text-sm">
                {tables.map((t) => (
                  <li key={t.sessionId} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <div>
                      <p className="font-semibold text-stone-900">
                        Table {t.tableNumber} · {t.guestName}
                      </p>
                      <p className="text-xs text-stone-500">
                        {t.activeOrderCount} active order{t.activeOrderCount === 1 ? '' : 's'}
                      </p>
                    </div>
                    <StatusBadge
                      status={t.billRequested ? 'BILL_REQUESTED' : 'OCCUPIED'}
                      size="sm"
                      dot
                    />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      );
    }

    return null;
  }

  return (
    <StaffLayout>
      <div className="space-y-6">
        {securityNotice?.type === 'RECOVERY_CODE_USED' && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-red-300 bg-red-50 p-5"
          >
            <div>
              <h2 className="text-sm font-semibold text-red-900">
                Signed in with a Single-Use Recovery Code
              </h2>
              <p className="mt-1 text-sm text-red-800">
                That recovery code has been permanently consumed.
                {typeof securityNotice.remainingRecoveryCodes === 'number' &&
                  ` You have ${securityNotice.remainingRecoveryCodes} recovery code(s) remaining.`}{' '}
                If you lost your authenticator app, disable and re-enroll 2FA now, or regenerate new recovery codes.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Link to="/staff/security" className="staff-btn staff-btn-danger text-xs">
                Review 2FA Security
              </Link>
              <button
                type="button"
                onClick={clearSecurityNotice}
                className="staff-btn staff-btn-secondary text-xs"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {recommends2FA && !user?.twoFactorEnabled && (
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-amber-300 bg-amber-50 p-5">
            <div>
              <h2 className="text-sm font-semibold text-amber-900">
                Two-Factor Authentication Recommended
              </h2>
              <p className="mt-1 text-sm text-amber-800">
                As a {role?.toLowerCase()}, protect your account by enabling TOTP two-factor
                authentication with an authenticator app.
              </p>
            </div>
            <Link to="/staff/security" className="staff-btn staff-btn-primary text-xs">
              Set up 2FA
            </Link>
          </div>
        )}

        {/* Employee Header & Self-Service Shift Status */}
        <section className="grid gap-4 lg:grid-cols-3">
          <div className="staff-card p-6 lg:col-span-2">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold tracking-wide text-amber-700 uppercase">
                  Authenticated Staff Workspace
                </p>
                <h1 className="mt-1.5 text-2xl font-bold text-stone-900">
                  Welcome, {user?.name}
                </h1>
                <p className="mt-1.5 max-w-2xl text-sm text-stone-600">
                  {ROLE_SUMMARIES[role] || 'Staff access enabled.'}
                </p>
              </div>
              <StatusBadge status={role} dot />
            </div>

            <dl className="mt-5 grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
              <div className="staff-card-muted p-3.5">
                <dt className="text-xs text-stone-500">Assigned Shift</dt>
                <dd className="mt-1 font-semibold text-stone-900">
                  {user?.shift || 'Standard Duty'}
                </dd>
              </div>
              <div className="staff-card-muted p-3.5">
                <dt className="text-xs text-stone-500">Email</dt>
                <dd className="mt-1 truncate font-medium text-stone-800">{user?.email}</dd>
              </div>
              <div className="staff-card-muted p-3.5">
                <dt className="text-xs text-stone-500">Two-Factor Auth</dt>
                <dd className="mt-1">
                  {canUse2FA ? (
                    <StatusBadge
                      status={user?.twoFactorEnabled ? 'ACTIVE' : 'PENDING'}
                      label={user?.twoFactorEnabled ? 'Enabled' : 'Not enabled'}
                      size="sm"
                    />
                  ) : (
                    <span className="text-xs text-stone-500">Unavailable</span>
                  )}
                </dd>
              </div>
            </dl>
          </div>

          {/* Personal Shift Attendance Card (strictly own userId) */}
          <div className="staff-card flex flex-col justify-between p-6">
            <div>
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold tracking-wide text-stone-500 uppercase">
                  My Shift Today ({todayIst})
                </p>
                {!attendanceLoading && (
                  <AttendanceStatusBadge
                    status={todayRow.status}
                    fromApprovedLeave={todayRow.fromApprovedLeave}
                  />
                )}
              </div>

              {attendanceLoading ? (
                <div className="mt-4 space-y-2" role="status" aria-label="Loading today's shift status">
                  <div className="h-4 w-3/4 animate-pulse rounded bg-stone-200" />
                  <div className="h-4 w-1/2 animate-pulse rounded bg-stone-100" />
                </div>
              ) : attendanceError ? (
                <div className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                  <p>{attendanceError}</p>
                  <button
                    type="button"
                    onClick={loadSelfAttendance}
                    className="mt-1.5 font-semibold underline"
                  >
                    Retry
                  </button>
                </div>
              ) : (
                <dl className="mt-4 space-y-2 text-xs text-stone-600">
                  <div className="flex items-center justify-between">
                    <dt>Check-in</dt>
                    <dd className="font-semibold text-stone-900">
                      {formatIstTime(todayRecord?.checkInAt)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt>Check-out</dt>
                    <dd className="font-semibold text-stone-900">
                      {formatIstTime(todayRecord?.checkOutAt)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt>Worked</dt>
                    <dd className="font-semibold text-stone-900">
                      {formatMinutes(todayRecord?.workedMinutes)}
                    </dd>
                  </div>
                </dl>
              )}
            </div>

            <div className="mt-5 flex flex-wrap gap-2">
              {canCheckInRow(todayRow) && (
                <button
                  type="button"
                  disabled={attendanceBusy || attendanceLoading}
                  onClick={handleSelfCheckIn}
                  className="staff-btn staff-btn-success min-h-[44px] flex-1 text-xs"
                >
                  {attendanceBusy ? 'Checking in…' : 'Check In'}
                </button>
              )}
              {canCheckOutRow(todayRow) && (
                <button
                  type="button"
                  disabled={attendanceBusy || attendanceLoading}
                  onClick={() => setCheckoutModalOpen(true)}
                  className="staff-btn staff-btn-primary min-h-[44px] flex-1 text-xs"
                >
                  Check Out
                </button>
              )}
              <Link
                to="/staff/my-attendance"
                className="staff-btn staff-btn-secondary min-h-[44px] flex-1 text-xs"
              >
                Attendance &amp; Leave
              </Link>
            </div>
          </div>
        </section>

        {/* Role-Specific Operational Priorities */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-stone-900">Operational Priorities</h2>
            <button
              type="button"
              disabled={opsLoading}
              onClick={loadRolePriorities}
              className="staff-btn staff-btn-secondary min-h-[34px] px-3 py-1 text-xs"
            >
              {opsLoading ? 'Refreshing…' : 'Refresh'}
            </button>
          </div>
          {renderRolePriorities()}
        </section>
      </div>

      <Modal
        open={checkoutModalOpen}
        onClose={() => setCheckoutModalOpen(false)}
        title="Confirm Shift Check-Out"
        subtitle={`Record your personal check-out time now (IST) for ${todayIst}.`}
        size="sm"
        busy={attendanceBusy}
        footer={
          <>
            <button
              type="button"
              disabled={attendanceBusy}
              onClick={() => setCheckoutModalOpen(false)}
              className="staff-btn staff-btn-secondary"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={attendanceBusy}
              onClick={handleSelfCheckOut}
              className="staff-btn staff-btn-primary"
            >
              {attendanceBusy ? 'Saving…' : 'Confirm Check-Out'}
            </button>
          </>
        }
      >
        <p className="text-sm text-stone-600">
          Are you sure you want to clock out for today? Your check-in time (
          <strong>{formatIstTime(todayRecord?.checkInAt)}</strong>) and total worked duration will
          be saved.
        </p>
      </Modal>
    </StaffLayout>
  );
}
