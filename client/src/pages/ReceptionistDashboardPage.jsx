import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import StaffLayout from '../components/StaffLayout.jsx';
import { apiFetch, getAccessToken } from '../utils/api.js';
import { createStaffSocket } from '../utils/socket.js';
import { playAlertChime } from '../utils/sound.js';

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'tables', label: 'Tables & Move' },
  { id: 'attendance', label: 'Attendance' },
  { id: 'waiters', label: 'Waiters' },
  { id: 'orders', label: 'Orders' },
  { id: 'billing', label: 'Revenue & Feedback' },
];

const ORDER_STATUS_STYLES = {
  PENDING_APPROVAL: 'bg-amber-100 text-amber-900 border-amber-300',
  WAITING: 'bg-sky-100 text-sky-900 border-sky-300',
  PREPARING: 'bg-orange-100 text-orange-900 border-orange-300',
  READY: 'bg-emerald-100 text-emerald-900 border-emerald-300',
  SERVED: 'bg-stone-100 text-stone-700 border-stone-300',
  CANCELLED: 'bg-red-100 text-red-800 border-red-300',
};

const TABLE_STATUS_STYLES = {
  AVAILABLE: 'border-emerald-200 bg-emerald-50 text-emerald-900',
  OCCUPIED: 'border-amber-300 bg-amber-50 text-amber-950',
  INACTIVE: 'border-stone-200 bg-stone-100 text-stone-500',
};

function formatIstDateTime(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function formatIstTime(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function toIstTimeInput(iso) {
  if (!iso) return '';
  const dt = new Date(iso);
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(dt);
  return parts === '24:00' ? '00:00' : parts;
}

function formatMinutes(mins) {
  if (mins === null || mins === undefined) return '—';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function getCurrentIstMonth() {
  const ist = new Date(Date.now() + (5 * 60 + 30) * 60 * 1000);
  return `${ist.getUTCFullYear()}-${String(ist.getUTCMonth() + 1).padStart(2, '0')}`;
}

export default function ReceptionistDashboardPage() {
  const [activeTab, setActiveTab] = useState('overview');
  const [dashboard, setDashboard] = useState(null);
  const [attendance, setAttendance] = useState(null);
  const [historyRecords, setHistoryRecords] = useState([]);
  const [monthlySummary, setMonthlySummary] = useState(null);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Filters
  const [tableSearch, setTableSearch] = useState('');
  const [tableFilter, setTableFilter] = useState('ALL');
  const [orderStatusFilter, setOrderStatusFilter] = useState('ACTIVE');
  const [attRoleFilter, setAttRoleFilter] = useState('');
  const [attSearch, setAttSearch] = useState('');
  const [attMissingOnly, setAttMissingOnly] = useState(false);
  const [historyMonth, setHistoryMonth] = useState(getCurrentIstMonth());
  const [historyDate, setHistoryDate] = useState('');
  const [historyUserId, setHistoryUserId] = useState('');
  const [summaryMonth, setSummaryMonth] = useState(getCurrentIstMonth());

  // Modals
  const [assignModal, setAssignModal] = useState(null); // { table, selectedWaiterId }
  const [transferModal, setTransferModal] = useState(null); // { table, targetTableId, reason }
  const [cancelOrderModal, setCancelOrderModal] = useState(null); // { order, mode: 'cancel'|'reject', reason }
  const [correctModal, setCorrectModal] = useState(null); // { row, status, checkInAt, checkOutAt, reason }
  const [confirmDialog, setConfirmDialog] = useState(null); // { title, message, confirmLabel, tone, onConfirm }
  const [modalError, setModalError] = useState('');

  const showNotice = (msg) => {
    setNotice(msg);
    setError('');
  };

  const loadDashboard = useCallback(async () => {
    const data = await apiFetch('/api/receptionist/dashboard');
    setDashboard(data);
  }, []);

  const loadAttendanceToday = useCallback(async () => {
    const qs = new URLSearchParams();
    if (attRoleFilter) qs.set('role', attRoleFilter);
    if (attSearch.trim()) qs.set('search', attSearch.trim());
    if (attMissingOnly) qs.set('missingCheckoutOnly', 'true');
    const data = await apiFetch(`/api/attendance/today?${qs.toString()}`);
    setAttendance(data);
  }, [attRoleFilter, attSearch, attMissingOnly]);

  const loadAttendanceHistory = useCallback(async () => {
    const qs = new URLSearchParams();
    if (historyDate) qs.set('date', historyDate);
    else if (historyMonth) qs.set('month', historyMonth);
    if (historyUserId) qs.set('userId', historyUserId);
    const data = await apiFetch(`/api/attendance?${qs.toString()}`);
    setHistoryRecords(data.records || []);
  }, [historyDate, historyMonth, historyUserId]);

  const loadMonthlySummary = useCallback(async () => {
    const data = await apiFetch(`/api/attendance/summary?month=${encodeURIComponent(summaryMonth)}`);
    setMonthlySummary(data);
  }, [summaryMonth]);

  const refreshAll = useCallback(async () => {
    try {
      await Promise.all([loadDashboard(), loadAttendanceToday()]);
    } catch (err) {
      setError(err.message || 'Failed to load receptionist dashboard.');
    } finally {
      setLoading(false);
    }
  }, [loadDashboard, loadAttendanceToday]);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  useEffect(() => {
    if (activeTab === 'attendance') {
      loadAttendanceHistory().catch((e) => setError(e.message));
      loadMonthlySummary().catch((e) => setError(e.message));
    }
  }, [activeTab, loadAttendanceHistory, loadMonthlySummary]);

  // Real-time Socket.IO sync (resynchronizes completely on reconnect)
  useEffect(() => {
    const token = getAccessToken();
    if (!token) return undefined;

    const socket = createStaffSocket();

    const onSync = () => {
      loadDashboard().catch(() => {});
    };

    const onAttendance = () => {
      loadDashboard().catch(() => {});
      loadAttendanceToday().catch(() => {});
      if (activeTab === 'attendance') {
        loadAttendanceHistory().catch(() => {});
        loadMonthlySummary().catch(() => {});
      }
    };

    socket.on('connect', () => {
      onSync();
      loadAttendanceToday().catch(() => {});
    });
    socket.on('table:status', onSync);
    socket.on('session:created', onSync);
    socket.on('session:closed', onSync);
    socket.on('session:transferred', onSync);
    socket.on('waiter:assigned', onSync);
    socket.on('waiter:assignment_pending', () => {
      playAlertChime('urgent');
      onSync();
    });
    socket.on('order:created', (evt) => {
      if (evt.status === 'PENDING_APPROVAL') playAlertChime('urgent');
      onSync();
    });
    socket.on('order:approved', onSync);
    socket.on('order:status_changed', onSync);
    socket.on('order:ready', onSync);
    socket.on('order:cancelled', onSync);
    socket.on('bill:requested', () => {
      playAlertChime('info');
      onSync();
    });
    socket.on('bill:generated', onSync);
    socket.on('payment:received', onSync);
    socket.on('bill:paid', onSync);
    socket.on('feedback:submitted', onSync);
    socket.on('attendance:updated', onAttendance);

    return () => {
      socket.disconnect();
    };
  }, [activeTab, loadDashboard, loadAttendanceToday, loadAttendanceHistory, loadMonthlySummary]);

  const eligibleWaiters = useMemo(
    () => (dashboard?.waiters || []).filter((w) => w.availableForAssignment),
    [dashboard]
  );

  const availableTargetTables = useMemo(
    () => (dashboard?.tables || []).filter((t) => t.status === 'AVAILABLE'),
    [dashboard]
  );

  const filteredTables = useMemo(() => {
    const list = dashboard?.tables || [];
    return list.filter((t) => {
      if (tableFilter === 'AVAILABLE' && t.status !== 'AVAILABLE') return false;
      if (tableFilter === 'OCCUPIED' && t.status !== 'OCCUPIED') return false;
      if (tableFilter === 'AWAITING_BILL') {
        if (!t.currentSession) return false;
        if (t.currentSession.status !== 'BILL_REQUESTED' && t.currentSession.bill?.status !== 'PENDING') {
          return false;
        }
      }
      if (tableFilter === 'PENDING_APPROVAL') {
        if (!t.currentSession || t.currentSession.orderSummary.pendingApproval === 0) return false;
      }
      if (tableSearch.trim()) {
        const q = tableSearch.toLowerCase();
        const hit =
          `table ${t.number}`.includes(q) ||
          String(t.number).includes(q) ||
          (t.label && t.label.toLowerCase().includes(q)) ||
          (t.currentSession?.guestName && t.currentSession.guestName.toLowerCase().includes(q)) ||
          (t.currentSession?.waiterName && t.currentSession.waiterName.toLowerCase().includes(q));
        if (!hit) return false;
      }
      return true;
    });
  }, [dashboard, tableFilter, tableSearch]);

  const filteredOrders = useMemo(() => {
    const list = dashboard?.orders?.items || [];
    if (orderStatusFilter === 'ALL') return list;
    if (orderStatusFilter === 'ACTIVE') {
      return list.filter((o) =>
        ['PENDING_APPROVAL', 'WAITING', 'PREPARING', 'READY'].includes(o.status)
      );
    }
    return list.filter((o) => o.status === orderStatusFilter);
  }, [dashboard, orderStatusFilter]);

  const ratingChartData = useMemo(() => {
    const dist = dashboard?.feedback?.summary?.ratingDistribution || {};
    return [5, 4, 3, 2, 1].map((stars) => ({
      label: `${stars}★`,
      count: dist[stars] || 0,
    }));
  }, [dashboard]);

  // Actions
  async function handleApproveOrder(order) {
    setBusy(true);
    setError('');
    try {
      await apiFetch(`/api/orders/${order.id}/approve`, { method: 'POST' });
      showNotice(`Approved ${order.orderNumber} for Table ${order.tableNumber}.`);
      await loadDashboard();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmOrderCancel(e) {
    e.preventDefault();
    if (!cancelOrderModal) return;
    if (cancelOrderModal.reason.trim().length < 3) {
      setModalError('Please enter at least 3 characters for the reason.');
      return;
    }
    setBusy(true);
    setError('');
    setModalError('');
    try {
      const endpoint =
        cancelOrderModal.mode === 'reject'
          ? `/api/orders/${cancelOrderModal.order.id}/reject`
          : `/api/orders/${cancelOrderModal.order.id}/cancel`;
      await apiFetch(endpoint, {
        method: 'POST',
        body: JSON.stringify({ reason: cancelOrderModal.reason.trim() }),
      });
      showNotice(
        `${cancelOrderModal.mode === 'reject' ? 'Rejected' : 'Cancelled'} ${cancelOrderModal.order.orderNumber}.`
      );
      setCancelOrderModal(null);
      await loadDashboard();
    } catch (err) {
      setModalError(err.message || 'Action failed. Please try again.');
      setError(err.message || 'Action failed. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function handleAssignWaiterSubmit(e) {
    e.preventDefault();
    if (!assignModal?.selectedWaiterId) {
      setModalError('Please select an eligible waiter.');
      return;
    }
    setBusy(true);
    setError('');
    setModalError('');
    try {
      await apiFetch(`/api/sessions/${assignModal.table.currentSession.id}/assign-waiter`, {
        method: 'POST',
        body: JSON.stringify({ waiterId: Number(assignModal.selectedWaiterId) }),
      });
      showNotice(`Assigned waiter to Table ${assignModal.table.number}.`);
      setAssignModal(null);
      await loadDashboard();
    } catch (err) {
      setModalError(err.message || 'Unable to assign waiter.');
      setError(err.message || 'Unable to assign waiter.');
    } finally {
      setBusy(false);
    }
  }

  async function handleTransferSubmit(e) {
    e.preventDefault();
    if (!transferModal?.targetTableId) {
      setModalError('Please choose an available target table.');
      return;
    }
    setBusy(true);
    setError('');
    setModalError('');
    try {
      const res = await apiFetch(
        `/api/sessions/${transferModal.table.currentSession.id}/transfer`,
        {
          method: 'POST',
          body: JSON.stringify({
            targetTableId: Number(transferModal.targetTableId),
            ...(transferModal.reason.trim() ? { reason: transferModal.reason.trim() } : {}),
          }),
        }
      );
      showNotice(
        `Moved Table ${res.transfer.fromTableNumber} guests safely to Table ${res.transfer.toTableNumber}.`
      );
      setTransferModal(null);
      await loadDashboard();
    } catch (err) {
      setModalError(err.message || 'Unable to move table.');
      setError(err.message || 'Unable to move table.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCheckIn(member) {
    setBusy(true);
    setError('');
    try {
      await apiFetch('/api/attendance/check-in', {
        method: 'POST',
        body: JSON.stringify({ userId: member.userId }),
      });
      showNotice(`Checked in ${member.name} (PRESENT).`);
      await Promise.all([loadAttendanceToday(), loadDashboard(), loadMonthlySummary()]);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function handleCheckOut(member) {
    setModalError('');
    setConfirmDialog({
      title: 'Confirm Check-out',
      message: `Record check-out time now (IST) for ${member.name}?`,
      confirmLabel: 'Confirm Check-out',
      tone: 'primary',
      onConfirm: async () => {
        setBusy(true);
        setError('');
        setModalError('');
        try {
          await apiFetch('/api/attendance/check-out', {
            method: 'POST',
            body: JSON.stringify({ userId: member.userId }),
          });
          showNotice(`Checked out ${member.name}.`);
          setConfirmDialog(null);
          await Promise.all([loadAttendanceToday(), loadDashboard(), loadMonthlySummary()]);
        } catch (err) {
          setModalError(err.message || 'Unable to check out.');
          setError(err.message || 'Unable to check out.');
        } finally {
          setBusy(false);
        }
      },
    });
  }

  function handleMarkAbsent(member) {
    setModalError('');
    setConfirmDialog({
      title: 'Confirm Mark Absent',
      message: `Mark ${member.name} as ABSENT for today (IST)? You can change it later only using Correction with a reason.`,
      confirmLabel: 'Confirm Absent',
      tone: 'danger',
      onConfirm: async () => {
        setBusy(true);
        setError('');
        setModalError('');
        try {
          await apiFetch('/api/attendance', {
            method: 'POST',
            body: JSON.stringify({ userId: member.userId, status: 'ABSENT' }),
          });
          showNotice(`Marked ${member.name} as ABSENT today.`);
          setConfirmDialog(null);
          await Promise.all([loadAttendanceToday(), loadDashboard(), loadMonthlySummary()]);
        } catch (err) {
          setModalError(err.message || 'Unable to mark absent.');
          setError(err.message || 'Unable to mark absent.');
        } finally {
          setBusy(false);
        }
      },
    });
  }

  async function handleCorrectSubmit(e) {
    e.preventDefault();
    if (!correctModal) return;
    if (correctModal.reason.trim().length < 5) {
      setModalError('Please enter at least 5 characters for the correction reason.');
      return;
    }
    setBusy(true);
    setError('');
    setModalError('');
    try {
      const payload = {
        status: correctModal.status,
        reason: correctModal.reason.trim(),
        checkInAt: correctModal.status === 'ABSENT' ? null : correctModal.checkInAt || null,
        checkOutAt: correctModal.status === 'ABSENT' ? null : correctModal.checkOutAt || null,
      };
      await apiFetch(`/api/attendance/${correctModal.row.attendanceId}/correct`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      showNotice(`Corrected attendance for ${correctModal.row.name} (logged to audit trail).`);
      setCorrectModal(null);
      await Promise.all([
        loadAttendanceToday(),
        loadAttendanceHistory(),
        loadMonthlySummary(),
        loadDashboard(),
      ]);
    } catch (err) {
      setModalError(err.message || 'Unable to save correction.');
      setError(err.message || 'Unable to save correction.');
    } finally {
      setBusy(false);
    }
  }

  const ov = dashboard?.overview;
  const rev = dashboard?.revenue;
  const fb = dashboard?.feedback;

  return (
    <StaffLayout>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold tracking-wide text-amber-700 uppercase">
              Operations Console · {dashboard?.date || 'Today (IST)'}
            </p>
            <h1 className="text-2xl font-bold text-stone-900">Receptionist Dashboard</h1>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={refreshAll}
              disabled={busy}
              className="rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100"
            >
              Refresh Live Data
            </button>
            <Link
              to="/staff/billing"
              className="rounded-lg bg-amber-700 px-3 py-2 text-sm font-semibold text-white hover:bg-amber-800"
            >
              Open Billing
            </Link>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            {error}
          </div>
        )}
        {notice && (
          <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice('')} className="text-xs underline">
              Dismiss
            </button>
          </div>
        )}

        {/* Mobile-friendly scrollable tab bar */}
        <div className="flex gap-2 overflow-x-auto pb-1">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`shrink-0 rounded-xl px-4 py-2 text-sm font-semibold transition ${
                activeTab === t.id
                  ? 'bg-amber-700 text-white shadow-sm'
                  : 'border border-stone-200 bg-white text-stone-700 hover:bg-amber-50'
              }`}
            >
              {t.label}
              {t.id === 'orders' && ov?.pendingApprovalOrders > 0 && (
                <span className="ml-2 rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] text-white">
                  {ov.pendingApprovalOrders}
                </span>
              )}
              {t.id === 'attendance' && ov?.missingCheckoutStaffCount > 0 && (
                <span className="ml-2 rounded-full bg-orange-500 px-1.5 py-0.5 text-[10px] text-white">
                  {ov.missingCheckoutStaffCount}
                </span>
              )}
            </button>
          ))}
        </div>

        {loading ? (
          <div className="rounded-2xl border border-stone-200 bg-white p-10 text-center text-sm text-stone-500">
            Loading live restaurant operations…
          </div>
        ) : (
          <>
            {/* TAB: OVERVIEW */}
            {activeTab === 'overview' && ov && (
              <div className="space-y-6">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {[
                    { label: 'Total Tables', value: ov.totalTables, sub: `${ov.inactiveTables} inactive` },
                    { label: 'Available Tables', value: ov.availableTables, tone: 'text-emerald-700' },
                    { label: 'Occupied Tables', value: ov.occupiedTables, tone: 'text-amber-700' },
                    { label: 'Awaiting Bill', value: ov.awaitingBillTables, tone: 'text-purple-700' },
                    { label: 'Awaiting Approval', value: ov.awaitingApprovalTables, tone: 'text-red-700' },
                    { label: 'Active Sessions', value: ov.activeSessions },
                    { label: 'Active Orders', value: ov.activeOrders, tone: 'text-sky-700' },
                    { label: 'Ready Orders', value: ov.readyOrders, tone: 'text-emerald-700' },
                  ].map((card) => (
                    <div
                      key={card.label}
                      className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm"
                    >
                      <p className="text-xs font-medium text-stone-500">{card.label}</p>
                      <p className={`mt-1 text-2xl font-bold ${card.tone || 'text-stone-900'}`}>
                        {card.value}
                      </p>
                      {card.sub && <p className="mt-0.5 text-[11px] text-stone-400">{card.sub}</p>}
                    </div>
                  ))}
                </div>

                {/* Alerts row */}
                {(ov.pendingWaiterAssignments > 0 || ov.missingCheckoutStaffCount > 0) && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {ov.pendingWaiterAssignments > 0 && (
                      <div className="flex items-center justify-between rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
                        <span>
                          <strong>{ov.pendingWaiterAssignments}</strong> occupied table(s) need a waiter assigned.
                        </span>
                        <button
                          type="button"
                          onClick={() => setActiveTab('tables')}
                          className="rounded-lg bg-red-700 px-3 py-1.5 text-xs font-semibold text-white"
                        >
                          Assign
                        </button>
                      </div>
                    )}
                    {ov.missingCheckoutStaffCount > 0 && (
                      <div className="flex items-center justify-between rounded-xl border border-orange-200 bg-orange-50 p-4 text-sm text-orange-900">
                        <span>
                          <strong>{ov.missingCheckoutStaffCount}</strong> staff member(s) checked in without check-out.
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setAttMissingOnly(true);
                            setActiveTab('attendance');
                          }}
                          className="rounded-lg bg-orange-600 px-3 py-1.5 text-xs font-semibold text-white"
                        >
                          Review
                        </button>
                      </div>
                    )}
                  </div>
                )}

                <div className="grid gap-4 lg:grid-cols-2">
                  {/* Paid Revenue snapshot */}
                  <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-bold text-stone-900">Today&apos;s Revenue (PAID Only)</h2>
                      <button
                        type="button"
                        onClick={() => setActiveTab('billing')}
                        className="text-xs font-semibold text-amber-700 hover:underline"
                      >
                        Details →
                      </button>
                    </div>
                    <p className="mt-2 text-3xl font-bold text-emerald-700">
                      ₹{rev?.todayPaidRevenue || '0.00'}
                    </p>
                    <p className="mt-1 text-xs text-stone-500">
                      {rev?.todayPaidBillsCount || 0} paid bills · {rev?.pendingBillsCount || 0} pending bills · ₹{rev?.todayCashCollected || '0.00'} cash collected
                    </p>
                  </div>

                  {/* Feedback snapshot */}
                  <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-bold text-stone-900">Guest Feedback Summary</h2>
                      <button
                        type="button"
                        onClick={() => setActiveTab('billing')}
                        className="text-xs font-semibold text-amber-700 hover:underline"
                      >
                        View all →
                      </button>
                    </div>
                    <p className="mt-2 text-3xl font-bold text-amber-700">
                      {fb?.summary?.averageRating || '0.00'} / 5 ★
                    </p>
                    <p className="mt-1 text-xs text-stone-500">
                      {fb?.summary?.totalCount || 0} total submissions (read-only)
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* TAB: TABLES & TRANSFER */}
            {activeTab === 'tables' && (
              <div className="space-y-4">
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    placeholder="Search table, guest, waiter…"
                    value={tableSearch}
                    onChange={(e) => setTableSearch(e.target.value)}
                    className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm sm:w-64"
                  />
                  {['ALL', 'AVAILABLE', 'OCCUPIED', 'AWAITING_BILL', 'PENDING_APPROVAL'].map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setTableFilter(f)}
                      className={`rounded-lg px-3 py-2 text-xs font-semibold ${
                        tableFilter === f
                          ? 'bg-stone-900 text-white'
                          : 'border border-stone-300 bg-white text-stone-700'
                      }`}
                    >
                      {f.replace('_', ' ')}
                    </button>
                  ))}
                </div>

                {filteredTables.length === 0 ? (
                  <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">
                    No tables match the current filter.
                  </div>
                ) : (
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {filteredTables.map((t) => {
                      const s = t.currentSession;
                      return (
                        <div
                          key={t.id}
                          className={`rounded-2xl border p-4 shadow-sm ${TABLE_STATUS_STYLES[t.status]}`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <h3 className="text-lg font-bold">
                                Table {t.number}
                                {t.label ? ` · ${t.label}` : ''}
                              </h3>
                              <p className="text-xs opacity-80">{t.seats} seats</p>
                            </div>
                            <span className="rounded-full bg-white/80 px-2.5 py-1 text-[11px] font-bold">
                              {t.status}
                            </span>
                          </div>

                          {s ? (
                            <div className="mt-3 space-y-2 rounded-xl bg-white/85 p-3 text-xs text-stone-800">
                              <p>
                                <strong>Guest:</strong> {s.guestName}{' '}
                                <span className="text-stone-500">({s.status})</span>
                              </p>
                              <p>
                                <strong>Waiter:</strong>{' '}
                                {s.waiterName ? (
                                  s.waiterName
                                ) : (
                                  <span className="font-bold text-red-700">Unassigned</span>
                                )}
                              </p>
                              <p>
                                <strong>Orders:</strong> {s.orderSummary.total} total (
                                {s.orderSummary.pendingApproval} pending · {s.orderSummary.ready} ready · {s.orderSummary.served} served)
                              </p>
                              <p>
                                <strong>Bill:</strong>{' '}
                                {s.bill ? `${s.bill.billNumber} (${s.bill.status} · ₹${s.bill.total})` : 'Not generated'}
                              </p>
                              <div className="flex flex-wrap gap-2 pt-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setAssignModal({
                                      table: t,
                                      selectedWaiterId: s.waiterId || eligibleWaiters[0]?.id || '',
                                    })
                                  }
                                  className="rounded-lg bg-amber-700 px-2.5 py-1.5 font-semibold text-white hover:bg-amber-800"
                                >
                                  {s.waiterId ? 'Reassign Waiter' : 'Assign Waiter'}
                                </button>
                                <button
                                  type="button"
                                  disabled={availableTargetTables.length === 0}
                                  onClick={() =>
                                    setTransferModal({
                                      table: t,
                                      targetTableId: availableTargetTables[0]?.id || '',
                                      reason: '',
                                    })
                                  }
                                  className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 font-semibold text-stone-700 hover:bg-stone-100 disabled:opacity-50"
                                >
                                  Move Table
                                </button>
                              </div>
                            </div>
                          ) : (
                            <p className="mt-3 text-xs opacity-75">
                              {t.status === 'INACTIVE' ? 'Table is deactivated.' : 'Ready for next guests.'}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* TAB: ATTENDANCE */}
            {activeTab === 'attendance' && (
              <div className="space-y-6">
                {attendance?.summary && (
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                    {[
                      { label: 'Active Staff', value: attendance.summary.totalStaff },
                      { label: 'Present Today', value: attendance.summary.presentCount, tone: 'text-emerald-700' },
                      { label: 'Absent Today', value: attendance.summary.absentCount, tone: 'text-red-700' },
                      { label: 'Unmarked Yet', value: attendance.summary.unmarkedCount, tone: 'text-stone-600' },
                      { label: 'Missing Check-out', value: attendance.summary.missingCheckoutCount, tone: 'text-orange-600' },
                    ].map((c) => (
                      <div key={c.label} className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
                        <p className="text-xs text-stone-500">{c.label}</p>
                        <p className={`mt-1 text-2xl font-bold ${c.tone || 'text-stone-900'}`}>{c.value}</p>
                      </div>
                    ))}
                  </div>
                )}

                <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-base font-bold text-stone-900">
                      Today&apos;s Attendance ({attendance?.date || 'IST'})
                    </h2>
                    <div className="flex flex-wrap gap-2">
                      <input
                        type="text"
                        placeholder="Search staff…"
                        value={attSearch}
                        onChange={(e) => setAttSearch(e.target.value)}
                        className="rounded-lg border border-stone-300 px-3 py-1.5 text-sm"
                      />
                      <select
                        value={attRoleFilter}
                        onChange={(e) => setAttRoleFilter(e.target.value)}
                        className="rounded-lg border border-stone-300 px-3 py-1.5 text-sm"
                      >
                        <option value="">All roles</option>
                        <option value="WAITER">Waiter</option>
                        <option value="CHEF">Chef</option>
                        <option value="RECEPTIONIST">Receptionist</option>
                        <option value="OWNER">Owner</option>
                      </select>
                      <label className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-medium text-stone-700">
                        <input
                          type="checkbox"
                          checked={attMissingOnly}
                          onChange={(e) => setAttMissingOnly(e.target.checked)}
                        />
                        Missing check-out
                      </label>
                    </div>
                  </div>

                  <p className="mb-3 text-xs text-stone-500">
                    Unmarked staff are shown as <strong>Unmarked</strong> and are never automatically marked absent.
                  </p>

                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[640px] text-left text-sm">
                      <thead className="border-b border-stone-200 text-xs text-stone-500 uppercase">
                        <tr>
                          <th className="py-2 pr-3">Staff</th>
                          <th className="py-2 pr-3">Role</th>
                          <th className="py-2 pr-3">Status</th>
                          <th className="py-2 pr-3">Check-in</th>
                          <th className="py-2 pr-3">Check-out</th>
                          <th className="py-2 pr-3">Worked</th>
                          <th className="py-2 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {(attendance?.staff || []).map((m) => (
                          <tr key={m.userId}>
                            <td className="py-3 pr-3 font-medium text-stone-900">
                              {m.name}
                              {m.missingCheckout && (
                                <span className="ml-2 rounded bg-orange-100 px-1.5 py-0.5 text-[10px] font-bold text-orange-800">
                                  No check-out
                                </span>
                              )}
                            </td>
                            <td className="py-3 pr-3 text-xs text-stone-600">{m.role}</td>
                            <td className="py-3 pr-3">
                              {m.status === 'PRESENT' ? (
                                <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                                  PRESENT
                                </span>
                              ) : m.status === 'ABSENT' ? (
                                <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-semibold text-red-800">
                                  ABSENT
                                </span>
                              ) : (
                                <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-xs font-semibold text-stone-600">
                                  UNMARKED
                                </span>
                              )}
                            </td>
                            <td className="py-3 pr-3 text-xs">{formatIstTime(m.checkInAt)}</td>
                            <td className="py-3 pr-3 text-xs">{formatIstTime(m.checkOutAt)}</td>
                            <td className="py-3 pr-3 text-xs">{formatMinutes(m.workedMinutes)}</td>
                            <td className="py-3 text-right">
                              <div className="inline-flex flex-wrap justify-end gap-1.5">
                                {(!m.status || (m.status === 'PRESENT' && !m.checkInAt)) && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => handleCheckIn(m)}
                                    className="rounded-lg bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-800"
                                  >
                                    Check In
                                  </button>
                                )}
                                {!m.status && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => handleMarkAbsent(m)}
                                    className="rounded-lg border border-red-300 bg-white px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-50"
                                  >
                                    Mark Absent
                                  </button>
                                )}
                                {m.status === 'PRESENT' && m.checkInAt && !m.checkOutAt && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => handleCheckOut(m)}
                                    className="rounded-lg bg-sky-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-sky-800"
                                  >
                                    Check Out
                                  </button>
                                )}
                                {m.attendanceId && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() =>
                                      setCorrectModal({
                                        row: m,
                                        status: m.status,
                                        checkInAt: toIstTimeInput(m.checkInAt),
                                        checkOutAt: toIstTimeInput(m.checkOutAt),
                                        reason: '',
                                      })
                                    }
                                    className="rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-100"
                                  >
                                    Correct
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Monthly Summary */}
                <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-base font-bold text-stone-900">Monthly Attendance Summary</h2>
                    <input
                      type="month"
                      value={summaryMonth}
                      onChange={(e) => setSummaryMonth(e.target.value)}
                      className="rounded-lg border border-stone-300 px-3 py-1.5 text-sm"
                    />
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[540px] text-left text-sm">
                      <thead className="border-b border-stone-200 text-xs text-stone-500 uppercase">
                        <tr>
                          <th className="py-2 pr-3">Staff</th>
                          <th className="py-2 pr-3">Role</th>
                          <th className="py-2 pr-3">Present</th>
                          <th className="py-2 pr-3">Absent</th>
                          <th className="py-2 pr-3">Missing Check-out</th>
                          <th className="py-2">Worked</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {(monthlySummary?.summaries || []).map((s) => (
                          <tr key={s.userId}>
                            <td className="py-2.5 pr-3 font-medium">{s.name}</td>
                            <td className="py-2.5 pr-3 text-xs text-stone-600">{s.role}</td>
                            <td className="py-2.5 pr-3 text-emerald-700 font-semibold">{s.presentDays}</td>
                            <td className="py-2.5 pr-3 text-red-700 font-semibold">{s.absentDays}</td>
                            <td className="py-2.5 pr-3 text-orange-600">{s.missingCheckoutDays}</td>
                            <td className="py-2.5 text-xs">{formatMinutes(s.totalWorkedMinutes)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* History & Filter */}
                <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-base font-bold text-stone-900">Attendance History</h2>
                    <div className="flex flex-wrap gap-2">
                      <input
                        type="date"
                        value={historyDate}
                        onChange={(e) => setHistoryDate(e.target.value)}
                        className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="month"
                        value={historyMonth}
                        disabled={Boolean(historyDate)}
                        onChange={(e) => setHistoryMonth(e.target.value)}
                        className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs disabled:opacity-50"
                      />
                      <select
                        value={historyUserId}
                        onChange={(e) => setHistoryUserId(e.target.value)}
                        className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs"
                      >
                        <option value="">All staff</option>
                        {(attendance?.staff || []).map((m) => (
                          <option key={m.userId} value={m.userId}>
                            {m.name}
                          </option>
                        ))}
                      </select>
                      {historyDate && (
                        <button
                          type="button"
                          onClick={() => setHistoryDate('')}
                          className="text-xs font-semibold text-amber-700 underline"
                        >
                          Clear date
                        </button>
                      )}
                    </div>
                  </div>

                  {historyRecords.length === 0 ? (
                    <p className="py-6 text-center text-sm text-stone-500">No attendance records found.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[680px] text-left text-xs">
                        <thead className="border-b border-stone-200 text-stone-500 uppercase">
                          <tr>
                            <th className="py-2 pr-3">Date</th>
                            <th className="py-2 pr-3">Staff</th>
                            <th className="py-2 pr-3">Status</th>
                            <th className="py-2 pr-3">Check-in / Out</th>
                            <th className="py-2 pr-3">Marked By</th>
                            <th className="py-2">Correction Reason</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-100">
                          {historyRecords.map((r) => (
                            <tr key={r.id}>
                              <td className="py-2 pr-3 font-medium">{r.date}</td>
                              <td className="py-2 pr-3">{r.userName} ({r.userRole})</td>
                              <td className="py-2 pr-3 font-semibold">{r.status}</td>
                              <td className="py-2 pr-3">
                                {formatIstTime(r.checkInAt)} – {formatIstTime(r.checkOutAt)}
                              </td>
                              <td className="py-2 pr-3">
                                {r.markedByName}
                                {r.updatedByName ? ` (edited: ${r.updatedByName})` : ''}
                              </td>
                              <td className="py-2 text-stone-600">{r.correctionReason || '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB: WAITERS */}
            {activeTab === 'waiters' && (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {(dashboard?.waiters || []).map((w) => (
                  <div key={w.id} className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-base font-bold text-stone-900">{w.name}</h3>
                        <p className="text-xs text-stone-500">
                          Attendance: <strong>{w.attendanceStatus || 'UNMARKED'}</strong>
                        </p>
                      </div>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          w.availableForAssignment
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-stone-100 text-stone-600'
                        }`}
                      >
                        {w.availableForAssignment ? 'Available' : 'Unavailable'}
                      </span>
                    </div>
                    <dl className="mt-4 grid grid-cols-3 gap-2 text-center text-xs">
                      <div className="rounded-xl bg-stone-50 p-2">
                        <dt className="text-stone-500">Open Tables</dt>
                        <dd className="mt-0.5 text-lg font-bold text-stone-900">{w.openTablesCount}</dd>
                      </div>
                      <div className="rounded-xl bg-amber-50 p-2">
                        <dt className="text-amber-700">Pending</dt>
                        <dd className="mt-0.5 text-lg font-bold text-amber-800">{w.pendingApprovalCount}</dd>
                      </div>
                      <div className="rounded-xl bg-emerald-50 p-2">
                        <dt className="text-emerald-700">Ready</dt>
                        <dd className="mt-0.5 text-lg font-bold text-emerald-800">{w.readyOrdersCount}</dd>
                      </div>
                    </dl>
                    {w.missingCheckout && (
                      <p className="mt-3 text-xs font-semibold text-orange-700">
                        Checked in ({formatIstTime(w.checkInAt)}) — check-out pending.
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* TAB: ORDERS */}
            {activeTab === 'orders' && (
              <div className="space-y-4">
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                  {Object.entries(dashboard?.orders?.counts || {}).map(([st, count]) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setOrderStatusFilter(st)}
                      className={`rounded-xl border p-3 text-left transition ${
                        orderStatusFilter === st ? 'ring-2 ring-amber-600' : ''
                      } ${ORDER_STATUS_STYLES[st] || 'bg-white border-stone-200'}`}
                    >
                      <p className="text-[10px] font-bold uppercase">{st.replace('_', ' ')}</p>
                      <p className="text-xl font-bold">{count}</p>
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setOrderStatusFilter('ACTIVE')}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                      orderStatusFilter === 'ACTIVE'
                        ? 'bg-stone-900 text-white'
                        : 'border border-stone-300 bg-white'
                    }`}
                  >
                    Active Only
                  </button>
                  <button
                    type="button"
                    onClick={() => setOrderStatusFilter('ALL')}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                      orderStatusFilter === 'ALL'
                        ? 'bg-stone-900 text-white'
                        : 'border border-stone-300 bg-white'
                    }`}
                  >
                    All Today
                  </button>
                </div>

                {filteredOrders.length === 0 ? (
                  <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">
                    No orders in this status.
                  </div>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {filteredOrders.map((o) => (
                      <div key={o.id} className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-sm font-bold text-stone-900">
                              {o.orderNumber} · Table {o.tableNumber}
                            </p>
                            <p className="text-xs text-stone-500">
                              {o.guestName} · {formatIstDateTime(o.createdAt)}
                            </p>
                          </div>
                          <span
                            className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${
                              ORDER_STATUS_STYLES[o.status]
                            }`}
                          >
                            {o.statusLabel}
                          </span>
                        </div>
                        <ul className="mt-2 space-y-0.5 text-xs text-stone-700">
                          {o.items.map((it) => (
                            <li key={it.id}>
                              {it.quantity}× {it.name}
                            </li>
                          ))}
                        </ul>
                        {o.cancelReason && (
                          <p className="mt-2 text-xs text-red-700">Reason: {o.cancelReason}</p>
                        )}
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 pt-2">
                          <span className="text-xs font-semibold text-stone-700">
                            Subtotal: ₹{o.subtotal}
                          </span>
                          <div className="flex gap-2">
                            {o.status === 'PENDING_APPROVAL' && (
                              <>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleApproveOrder(o)}
                                  className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                                >
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    setCancelOrderModal({ order: o, mode: 'reject', reason: '' })
                                  }
                                  className="rounded-lg border border-red-300 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                                >
                                  Reject
                                </button>
                              </>
                            )}
                            {o.status === 'WAITING' && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  setCancelOrderModal({ order: o, mode: 'cancel', reason: '' })
                                }
                                className="rounded-lg border border-red-300 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                              >
                                Cancel
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TAB: REVENUE & FEEDBACK */}
            {activeTab === 'billing' && (
              <div className="space-y-6">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
                    <p className="text-xs font-medium text-emerald-800">Today&apos;s Paid Revenue</p>
                    <p className="mt-1 text-2xl font-bold text-emerald-900">
                      ₹{rev?.todayPaidRevenue || '0.00'}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-stone-200 bg-white p-4">
                    <p className="text-xs text-stone-500">Paid Bills Today</p>
                    <p className="mt-1 text-2xl font-bold">{rev?.todayPaidBillsCount || 0}</p>
                  </div>
                  <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
                    <p className="text-xs text-amber-800">Pending Bills</p>
                    <p className="mt-1 text-2xl font-bold text-amber-900">
                      {rev?.pendingBillsCount || 0}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-stone-200 bg-white p-4">
                    <p className="text-xs text-stone-500">Cash Collected Today</p>
                    <p className="mt-1 text-2xl font-bold">₹{rev?.todayCashCollected || '0.00'}</p>
                  </div>
                </div>

                <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
                  <h2 className="mb-3 text-base font-bold text-stone-900">Recent Payments</h2>
                  {(rev?.recentPayments || []).length === 0 ? (
                    <p className="text-sm text-stone-500">No payments recorded yet.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[600px] text-left text-xs">
                        <thead className="border-b border-stone-200 text-stone-500 uppercase">
                          <tr>
                            <th className="py-2 pr-3">Reference</th>
                            <th className="py-2 pr-3">Bill</th>
                            <th className="py-2 pr-3">Table</th>
                            <th className="py-2 pr-3">Method</th>
                            <th className="py-2 pr-3">Amount</th>
                            <th className="py-2 pr-3">Received By</th>
                            <th className="py-2">Time</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-100">
                          {rev.recentPayments.map((p) => (
                            <tr key={p.id}>
                              <td className="py-2 pr-3 font-mono">{p.referenceNumber || '—'}</td>
                              <td className="py-2 pr-3 font-medium">{p.billNumber}</td>
                              <td className="py-2 pr-3">T{p.tableNumber}</td>
                              <td className="py-2 pr-3">{p.method}</td>
                              <td className="py-2 pr-3 font-bold text-emerald-700">₹{p.amount}</td>
                              <td className="py-2 pr-3">{p.receivedByName}</td>
                              <td className="py-2">{formatIstDateTime(p.createdAt)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div className="grid gap-4 lg:grid-cols-2">
                  <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
                    <h2 className="text-base font-bold text-stone-900">
                      Rating Distribution ({fb?.summary?.averageRating || '0.00'} ★ avg · {fb?.summary?.totalCount || 0} total)
                    </h2>
                    <div className="mt-4 h-56 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={ratingChartData} layout="vertical" margin={{ left: 10, right: 20 }}>
                          <CartesianGrid strokeDasharray="3 3" />
                          <XAxis type="number" allowDecimals={false} />
                          <YAxis type="category" dataKey="label" width={36} />
                          <Tooltip />
                          <Bar dataKey="count" fill="#b45309" radius={[0, 6, 6, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
                    <h2 className="mb-3 text-base font-bold text-stone-900">
                      Recent Guest Feedback (Read-Only)
                    </h2>
                    <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
                      {(fb?.feedback || []).length === 0 ? (
                        <p className="text-sm text-stone-500">No feedback submitted yet.</p>
                      ) : (
                        fb.feedback.map((f) => (
                          <div key={f.id} className="rounded-xl border border-stone-100 bg-stone-50 p-3 text-xs">
                            <div className="flex justify-between font-semibold">
                              <span>
                                {f.guestName} · T{f.tableNumber}
                              </span>
                              <span className="text-amber-700">{'★'.repeat(f.rating)}</span>
                            </div>
                            {f.comment && <p className="mt-1 text-stone-700">{f.comment}</p>}
                            <p className="mt-1 text-[10px] text-stone-400">
                              {f.billNumber || ''} · {formatIstDateTime(f.createdAt)}
                            </p>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Modal: Assign / Reassign Waiter */}
      {assignModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <form
            onSubmit={handleAssignWaiterSubmit}
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
          >
            <h3 className="text-lg font-bold text-stone-900">
              Assign Waiter — Table {assignModal.table.number}
            </h3>
            {modalError && (
              <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
                {modalError}
              </div>
            )}
            {eligibleWaiters.length === 0 ? (
              <p className="mt-3 text-sm text-red-700">
                No waiters are marked PRESENT today. Check in a waiter under Attendance first.
              </p>
            ) : (
              <select
                required
                value={assignModal.selectedWaiterId}
                onChange={(e) =>
                  setAssignModal((prev) => ({ ...prev, selectedWaiterId: e.target.value }))
                }
                className="mt-4 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
              >
                {eligibleWaiters.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} ({w.openTablesCount} open tables)
                  </option>
                ))}
              </select>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAssignModal(null)}
                className="rounded-lg border border-stone-300 px-4 py-2 text-sm"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy || eligibleWaiters.length === 0}
                className="rounded-lg bg-amber-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {busy ? 'Saving…' : 'Save Assignment'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Transfer Table */}
      {transferModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <form
            onSubmit={handleTransferSubmit}
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
          >
            <h3 className="text-lg font-bold text-stone-900">
              Move Table {transferModal.table.number} Guests
            </h3>
            <p className="mt-1 text-xs text-stone-500">
              Orders, bills, and guest session tokens are preserved automatically.
            </p>
            {modalError && (
              <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
                {modalError}
              </div>
            )}
            <label className="mt-4 block text-xs font-semibold text-stone-700">Target Available Table</label>
            <select
              required
              value={transferModal.targetTableId}
              onChange={(e) =>
                setTransferModal((prev) => ({ ...prev, targetTableId: e.target.value }))
              }
              className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
            >
              {availableTargetTables.map((t) => (
                <option key={t.id} value={t.id}>
                  Table {t.number} ({t.seats} seats{t.label ? ` · ${t.label}` : ''})
                </option>
              ))}
            </select>
            <label className="mt-3 block text-xs font-semibold text-stone-700">Reason (optional)</label>
            <input
              type="text"
              maxLength={300}
              value={transferModal.reason}
              onChange={(e) => setTransferModal((prev) => ({ ...prev, reason: e.target.value }))}
              placeholder="e.g., Guest requested larger table"
              className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setTransferModal(null)}
                className="rounded-lg border border-stone-300 px-4 py-2 text-sm"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-amber-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {busy ? 'Moving…' : 'Confirm Move'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Reject / Cancel Order */}
      {cancelOrderModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <form
            onSubmit={handleConfirmOrderCancel}
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
          >
            <h3 className="text-lg font-bold text-stone-900">
              {cancelOrderModal.mode === 'reject' ? 'Reject' : 'Cancel'} {cancelOrderModal.order.orderNumber}
            </h3>
            <p className="mt-1 text-xs text-stone-500">
              Mandatory reason recorded permanently in audit logs.
            </p>
            {modalError && (
              <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
                {modalError}
              </div>
            )}
            <textarea
              required
              minLength={3}
              rows={3}
              value={cancelOrderModal.reason}
              onChange={(e) => {
                setModalError('');
                setCancelOrderModal((prev) => ({ ...prev, reason: e.target.value }));
              }}
              placeholder="Enter reason (at least 3 characters)…"
              className="mt-3 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
            <p className="mt-1 text-[11px] text-stone-500">
              {cancelOrderModal.reason.trim().length}/3 minimum characters
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setModalError('');
                  setCancelOrderModal(null);
                }}
                className="rounded-lg border border-stone-300 px-4 py-2 text-sm"
              >
                Back
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {busy ? 'Submitting…' : 'Confirm'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Correct Attendance */}
      {correctModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <form
            onSubmit={handleCorrectSubmit}
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
          >
            <h3 className="text-lg font-bold text-stone-900">
              Correct Attendance — {correctModal.row.name}
            </h3>
            <p className="mt-1 text-xs text-stone-500">
              Original and updated values are preserved in the audit log.
            </p>
            {modalError && (
              <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
                {modalError}
              </div>
            )}
            <label className="mt-4 block text-xs font-semibold text-stone-700">Status</label>
            <select
              value={correctModal.status}
              onChange={(e) => setCorrectModal((prev) => ({ ...prev, status: e.target.value }))}
              className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
            >
              <option value="PRESENT">PRESENT</option>
              <option value="ABSENT">ABSENT</option>
            </select>

            {correctModal.status === 'PRESENT' && (
              <div className="mt-3 grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-stone-700">Check-in (IST)</label>
                  <input
                    type="time"
                    value={correctModal.checkInAt}
                    onChange={(e) =>
                      setCorrectModal((prev) => ({ ...prev, checkInAt: e.target.value }))
                    }
                    className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700">Check-out (IST)</label>
                  <input
                    type="time"
                    value={correctModal.checkOutAt}
                    onChange={(e) =>
                      setCorrectModal((prev) => ({ ...prev, checkOutAt: e.target.value }))
                    }
                    className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>
            )}

            <label className="mt-3 block text-xs font-semibold text-stone-700">
              Mandatory Correction Reason
            </label>
            <textarea
              required
              minLength={5}
              rows={3}
              value={correctModal.reason}
              onChange={(e) => {
                setModalError('');
                setCorrectModal((prev) => ({ ...prev, reason: e.target.value }));
              }}
              placeholder="Explain why this record is being corrected (at least 5 characters)…"
              className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
            <p className="mt-1 text-[11px] text-stone-500">
              {correctModal.reason.trim().length}/5 minimum characters
            </p>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setModalError('');
                  setCorrectModal(null);
                }}
                className="rounded-lg border border-stone-300 px-4 py-2 text-sm"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-amber-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {busy ? 'Saving…' : 'Save Correction'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* In-app Confirmation Modal (reliable on Android Chrome) */}
      {confirmDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
            <h3 className="text-lg font-bold text-stone-900">{confirmDialog.title}</h3>
            <p className="mt-2 text-sm text-stone-600">{confirmDialog.message}</p>
            {modalError && (
              <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
                {modalError}
              </div>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setModalError('');
                  setConfirmDialog(null);
                }}
                className="rounded-lg border border-stone-300 px-4 py-2 text-sm text-stone-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={confirmDialog.onConfirm}
                className={`rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 ${
                  confirmDialog.tone === 'danger'
                    ? 'bg-red-700 hover:bg-red-800'
                    : 'bg-sky-700 hover:bg-sky-800'
                }`}
              >
                {busy ? 'Processing…' : confirmDialog.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </StaffLayout>
  );
}

