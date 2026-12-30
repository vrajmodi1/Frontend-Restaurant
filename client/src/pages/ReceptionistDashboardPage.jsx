import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { EmptyState, Modal, SkeletonGrid, useToast } from '../components/ui/index.js';
import AttendanceHistoryPanel from '../components/attendance/AttendanceHistoryPanel.jsx';
import AttendanceOverviewPanel from '../components/attendance/AttendanceOverviewPanel.jsx';
import { AttendanceStatusBadge } from '../components/attendance/StatusBadge.jsx';
import LeaveRequestsTable from '../components/leaves/LeaveRequestsTable.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import {
  approveLeaveRequest,
  cancelLeaveRequest,
  checkInStaff,
  checkOutStaff,
  correctAttendance,
  fetchAttendanceHistory,
  fetchAttendanceSummary,
  fetchAttendanceToday,
  fetchLeaves,
  markAttendance,
  rejectLeaveRequest,
} from '../services/attendanceLeaveApi.js';
import { apiFetch, getAccessToken } from '../utils/api.js';
import {
  getCurrentIstMonth,
  getWaiterEligibilityLabel,
} from '../utils/attendanceConstants.js';
import { createStaffSocket } from '../utils/socket.js';
import { playAlertChime } from '../utils/sound.js';

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'tables', label: 'Tables & Move' },
  { id: 'attendance', label: 'Attendance' },
  { id: 'leaves', label: 'Leaves' },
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

export default function ReceptionistDashboardPage() {
  const { user } = useAuth();
  const toast = useToast();
  const [activeTab, setActiveTab] = useState('overview');
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const [dashboard, setDashboard] = useState(null);
  const [attendance, setAttendance] = useState(null);
  const [allStaffOptions, setAllStaffOptions] = useState([]);
  const [attLoading, setAttLoading] = useState(false);
  const [historyRecords, setHistoryRecords] = useState([]);
  const [historyPagination, setHistoryPagination] = useState(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [monthlySummary, setMonthlySummary] = useState(null);

  const [leaves, setLeaves] = useState([]);
  const [leavePagination, setLeavePagination] = useState(null);
  const [leaveLoading, setLeaveLoading] = useState(false);
  const [leaveError, setLeaveError] = useState('');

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
  const [debouncedAttSearch, setDebouncedAttSearch] = useState('');
  const [attMissingOnly, setAttMissingOnly] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedAttSearch(attSearch.trim()), 250);
    return () => clearTimeout(t);
  }, [attSearch]);
  const currentIstMonth = getCurrentIstMonth();
  const [historyFilters, setHistoryFilters] = useState({
    dateMode: 'month',
    month: currentIstMonth,
    date: '',
    startDate: '',
    endDate: '',
    role: '',
    userId: '',
    status: '',
    missingCheckoutOnly: false,
    sortBy: 'date',
    sortDir: 'desc',
    page: 1,
    limit: 50,
  });
  const [summaryMonth, setSummaryMonth] = useState(currentIstMonth);
  const [leaveFilters, setLeaveFilters] = useState({
    userId: '',
    role: '',
    status: '',
    type: '',
    startDate: '',
    endDate: '',
    sortBy: 'createdAt',
    sortDir: 'desc',
    page: 1,
    limit: 20,
  });

  // Modals
  const [assignModal, setAssignModal] = useState(null); // { table, selectedWaiterId }
  const [transferModal, setTransferModal] = useState(null); // { table, targetTableId, reason }
  const [cancelOrderModal, setCancelOrderModal] = useState(null); // { order, mode: 'cancel'|'reject', reason }
  const [modalError, setModalError] = useState('');

  const showNotice = (msg) => {
    setNotice(msg);
    setError('');
  };

  const loadDashboard = useCallback(async () => {
    const data = await apiFetch('/api/receptionist/dashboard');
    setDashboard(data);
  }, []);

  const attTodayReqIdRef = useRef(0);
  const attHistReqIdRef = useRef(0);
  const leaveReqIdRef = useRef(0);

  const loadAttendanceToday = useCallback(async () => {
    const reqId = ++attTodayReqIdRef.current;
    setAttLoading(true);
    try {
      const data = await fetchAttendanceToday({
        role: attRoleFilter,
        search: debouncedAttSearch,
        missingCheckoutOnly: attMissingOnly,
      });
      if (reqId !== attTodayReqIdRef.current) return;
      setAttendance(data);
      if (!attRoleFilter && !debouncedAttSearch && !attMissingOnly && Array.isArray(data?.staff)) {
        setAllStaffOptions(data.staff);
      }
    } finally {
      if (reqId === attTodayReqIdRef.current) {
        setAttLoading(false);
      }
    }
  }, [attRoleFilter, debouncedAttSearch, attMissingOnly]);

  const loadAttendanceHistory = useCallback(async () => {
    if (
      historyFilters.dateMode === 'range' &&
      historyFilters.startDate &&
      historyFilters.endDate &&
      historyFilters.startDate > historyFilters.endDate
    ) {
      return;
    }
    const reqId = ++attHistReqIdRef.current;
    setHistoryLoading(true);
    setHistoryError('');
    try {
      const data = await fetchAttendanceHistory(historyFilters);
      if (reqId !== attHistReqIdRef.current) return;
      setHistoryRecords(data.records || []);
      setHistoryPagination(data.pagination || null);
    } catch (err) {
      if (reqId !== attHistReqIdRef.current) return;
      setHistoryError(err.message || 'Unable to load attendance history.');
    } finally {
      if (reqId === attHistReqIdRef.current) {
        setHistoryLoading(false);
      }
    }
  }, [historyFilters]);

  const loadMonthlySummary = useCallback(async () => {
    const data = await fetchAttendanceSummary(summaryMonth);
    setMonthlySummary(data);
  }, [summaryMonth]);

  const loadLeaves = useCallback(async () => {
    if (leaveFilters.startDate && leaveFilters.endDate && leaveFilters.startDate > leaveFilters.endDate) {
      return;
    }
    const reqId = ++leaveReqIdRef.current;
    setLeaveLoading(true);
    setLeaveError('');
    try {
      const data = await fetchLeaves(leaveFilters);
      if (reqId !== leaveReqIdRef.current) return;
      setLeaves(data.leaves || []);
      setLeavePagination(data.pagination || null);
    } catch (err) {
      if (reqId !== leaveReqIdRef.current) return;
      setLeaveError(err.message || 'Unable to load leave requests.');
    } finally {
      if (reqId === leaveReqIdRef.current) {
        setLeaveLoading(false);
      }
    }
  }, [leaveFilters]);

  const refreshAll = useCallback(async () => {
    try {
      if (activeTabRef.current === 'attendance' || activeTabRef.current === 'leaves') {
        await Promise.all([loadDashboard(), loadAttendanceToday()]);
      } else {
        await loadDashboard();
      }
    } catch (err) {
      setError(err.message || 'Failed to load receptionist dashboard.');
    } finally {
      setLoading(false);
    }
  }, [loadDashboard, loadAttendanceToday]);

  useEffect(() => {
    loadDashboard()
      .catch((err) => setError(err.message || 'Failed to load receptionist dashboard.'))
      .finally(() => setLoading(false));
  }, [loadDashboard]);

  useEffect(() => {
    if (activeTab === 'attendance') {
      loadAttendanceToday().catch((e) => setError(e.message));
      loadAttendanceHistory();
      loadMonthlySummary().catch((e) => setError(e.message));
    }
  }, [activeTab, loadAttendanceToday, loadAttendanceHistory, loadMonthlySummary]);

  useEffect(() => {
    if (activeTab === 'leaves') {
      if (!attendance) {
        loadAttendanceToday().catch(() => {});
      }
      loadLeaves();
    }
  }, [activeTab, attendance, loadAttendanceToday, loadLeaves]);

  // Keep latest callbacks in refs so switching tabs never disconnects Socket.IO
  const loadDashboardRef = useRef(loadDashboard);
  loadDashboardRef.current = loadDashboard;
  const loadAttendanceTodayRef = useRef(loadAttendanceToday);
  loadAttendanceTodayRef.current = loadAttendanceToday;
  const loadAttendanceHistoryRef = useRef(loadAttendanceHistory);
  loadAttendanceHistoryRef.current = loadAttendanceHistory;
  const loadMonthlySummaryRef = useRef(loadMonthlySummary);
  loadMonthlySummaryRef.current = loadMonthlySummary;
  const loadLeavesRef = useRef(loadLeaves);
  loadLeavesRef.current = loadLeaves;

  // Real-time Socket.IO sync (resynchronizes completely on reconnect; never reconnects on tab switch)
  useEffect(() => {
    const token = getAccessToken();
    if (!token) return undefined;

    const socket = createStaffSocket();

    const onSync = () => {
      loadDashboardRef.current().catch(() => {});
    };

    const onAttendance = () => {
      loadDashboardRef.current().catch(() => {});
      loadAttendanceTodayRef.current().catch(() => {});
      if (activeTabRef.current === 'attendance') {
        loadAttendanceHistoryRef.current().catch(() => {});
        loadMonthlySummaryRef.current().catch(() => {});
      } else if (activeTabRef.current === 'leaves') {
        loadLeavesRef.current().catch(() => {});
      }
    };

    let hasConnectedOnce = false;
    socket.on('connect', () => {
      // Avoid duplicate fetches right after initial mount; resync completely on reconnect.
      if (hasConnectedOnce) {
        onSync();
        if (activeTabRef.current === 'attendance') {
          loadAttendanceTodayRef.current().catch(() => {});
          loadAttendanceHistoryRef.current().catch(() => {});
          loadMonthlySummaryRef.current().catch(() => {});
        } else if (activeTabRef.current === 'leaves') {
          loadAttendanceTodayRef.current().catch(() => {});
          loadLeavesRef.current().catch(() => {});
        }
      }
      hasConnectedOnce = true;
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
  }, []);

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
      await checkInStaff({ userId: member.userId });
      showNotice(`Checked in ${member.name} (PRESENT).`);
      await Promise.all([loadAttendanceToday(), loadDashboard(), loadMonthlySummary(), loadAttendanceHistory()]);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleCheckOut(member) {
    setBusy(true);
    setError('');
    try {
      await checkOutStaff({ userId: member.userId });
      showNotice(`Checked out ${member.name}.`);
      await Promise.all([loadAttendanceToday(), loadDashboard(), loadMonthlySummary(), loadAttendanceHistory()]);
    } catch (err) {
      setError(err.message || 'Unable to check out.');
      throw err;
    } finally {
      setBusy(false);
    }
  }

  async function handleMarkAttendance(payload) {
    setBusy(true);
    setError('');
    try {
      await markAttendance(payload);
      showNotice(`Attendance marked as ${payload.status}.`);
      await Promise.all([loadAttendanceToday(), loadDashboard(), loadMonthlySummary(), loadAttendanceHistory()]);
    } catch (err) {
      setError(err.message || 'Unable to mark attendance.');
      throw err;
    } finally {
      setBusy(false);
    }
  }

  async function handleCorrectAttendance(attendanceId, payload, row) {
    setBusy(true);
    setError('');
    try {
      await correctAttendance(attendanceId, payload);
      showNotice(`Corrected attendance for ${row?.name || row?.userName || 'staff member'} (logged to audit trail).`);
      await Promise.all([
        loadAttendanceToday(),
        loadAttendanceHistory(),
        loadMonthlySummary(),
        loadDashboard(),
      ]);
    } catch (err) {
      setError(err.message || 'Unable to save correction.');
      throw err;
    } finally {
      setBusy(false);
    }
  }

  async function handleApproveLeave(leave) {
    setBusy(true);
    setError('');
    try {
      await approveLeaveRequest(leave.id);
      showNotice(`Approved leave for ${leave.userName} (${leave.startDate} to ${leave.endDate}).`);
      await Promise.all([loadLeaves(), loadAttendanceToday(), loadDashboard(), loadMonthlySummary()]);
    } catch (err) {
      setError(err.message || 'Unable to approve leave request.');
      throw err;
    } finally {
      setBusy(false);
    }
  }

  async function handleRejectLeave(leave, reason) {
    setBusy(true);
    setError('');
    try {
      await rejectLeaveRequest(leave.id, reason);
      showNotice(`Rejected leave request for ${leave.userName}.`);
      await loadLeaves();
    } catch (err) {
      setError(err.message || 'Unable to reject leave request.');
      throw err;
    } finally {
      setBusy(false);
    }
  }

  async function handleCancelLeave(leave) {
    setBusy(true);
    setError('');
    try {
      await cancelLeaveRequest(leave.id);
      showNotice(`Cancelled leave request #${leave.id}.`);
      await loadLeaves();
    } catch (err) {
      setError(err.message || 'Unable to cancel leave request.');
      throw err;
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
          <SkeletonGrid count={6} columns="grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3" itemHeight="h-36" />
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
                  <EmptyState
                    title="No tables match the current filter"
                    description="Try clearing the search query or selecting All tables."
                  />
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
                                <Link
                                  to="/staff/tables"
                                  className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 font-semibold text-stone-700 hover:bg-stone-100"
                                >
                                  QR &amp; Close →
                                </Link>
                                <Link
                                  to="/staff/billing"
                                  className="rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 font-semibold text-emerald-800 hover:bg-emerald-100"
                                >
                                  Billing →
                                </Link>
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
                <AttendanceOverviewPanel
                  attendance={attendance}
                  loading={attLoading}
                  busy={busy}
                  roleFilter={attRoleFilter}
                  search={attSearch}
                  missingCheckoutOnly={attMissingOnly}
                  onRoleFilterChange={setAttRoleFilter}
                  onSearchChange={setAttSearch}
                  onMissingCheckoutChange={setAttMissingOnly}
                  onCheckIn={handleCheckIn}
                  onCheckOut={handleCheckOut}
                  onMarkAttendance={handleMarkAttendance}
                  onCorrectAttendance={handleCorrectAttendance}
                />

                <AttendanceHistoryPanel
                  mode="staff"
                  records={historyRecords}
                  pagination={historyPagination}
                  loading={historyLoading}
                  error={historyError}
                  filters={historyFilters}
                  onFiltersChange={setHistoryFilters}
                  staffOptions={allStaffOptions.length > 0 ? allStaffOptions : attendance?.staff || []}
                  monthlySummary={monthlySummary}
                  summaryMonth={summaryMonth}
                  onSummaryMonthChange={(m) => {
                    setSummaryMonth(m);
                    setHistoryFilters((f) =>
                      f.dateMode === 'month' ? { ...f, month: m, page: 1 } : f
                    );
                  }}
                  busy={busy}
                  onCorrectAttendance={handleCorrectAttendance}
                />
              </div>
            )}

            {/* TAB: LEAVES */}
            {activeTab === 'leaves' && (
              <LeaveRequestsTable
                mode="staff"
                actor={user}
                leaves={leaves}
                pagination={leavePagination}
                loading={leaveLoading}
                busy={busy}
                error={leaveError}
                filters={leaveFilters}
                onFiltersChange={setLeaveFilters}
                employeeOptions={allStaffOptions.length > 0 ? allStaffOptions : attendance?.staff || []}
                onApprove={handleApproveLeave}
                onReject={handleRejectLeave}
                onCancel={handleCancelLeave}
                title="Employee Leave Requests"
                emptyMessage="No leave requests match the selected filters."
              />
            )}

            {/* TAB: WAITERS */}
            {activeTab === 'waiters' && (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {(dashboard?.waiters || []).map((w) => (
                  <div key={w.id} className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-base font-bold text-stone-900">{w.name}</h3>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-stone-500">
                          <AttendanceStatusBadge
                            status={w.attendanceStatus}
                            fromApprovedLeave={Boolean(w.onApprovedLeave && w.attendanceStatus !== 'ON_LEAVE')}
                          />
                        </div>
                      </div>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold whitespace-nowrap ${
                          w.availableForAssignment
                            ? 'bg-emerald-100 text-emerald-800'
                            : w.onApprovedLeave || w.attendanceStatus === 'ON_LEAVE'
                              ? 'bg-purple-100 text-purple-800'
                              : 'bg-stone-100 text-stone-600'
                        }`}
                      >
                        {getWaiterEligibilityLabel(w)}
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
                    {w.onApprovedLeave && (
                      <p className="mt-3 text-xs font-medium text-purple-800">
                        Excluded from new table assignments while on approved leave.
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
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-base font-bold text-stone-900">Recent Payments</h2>
                    <Link
                      to="/staff/billing"
                      className="rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-800"
                    >
                      Manage Bills &amp; Cash →
                    </Link>
                  </div>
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
      <Modal
        open={Boolean(assignModal)}
        onClose={() => setAssignModal(null)}
        title={assignModal ? `Assign Waiter — Table ${assignModal.table.number}` : 'Assign Waiter'}
        maxWidth="max-w-md"
        busy={busy}
      >
        {assignModal && (
          <form onSubmit={handleAssignWaiterSubmit}>
            {modalError && (
              <div className="mb-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
                {modalError}
              </div>
            )}
            {eligibleWaiters.length === 0 ? (
              <p className="text-sm text-red-700">
                No waiters are eligible today (must be PRESENT, LATE, or HALF_DAY and not on approved leave). Check in a waiter under Attendance first.
              </p>
            ) : (
              <select
                required
                aria-label="Select eligible waiter"
                value={assignModal.selectedWaiterId}
                onChange={(e) =>
                  setAssignModal((prev) => ({ ...prev, selectedWaiterId: e.target.value }))
                }
                className="staff-select"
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
                className="staff-btn-secondary"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy || eligibleWaiters.length === 0}
                className="staff-btn-primary"
              >
                {busy ? 'Saving…' : 'Save Assignment'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Modal: Transfer Table */}
      <Modal
        open={Boolean(transferModal)}
        onClose={() => setTransferModal(null)}
        title={transferModal ? `Move Table ${transferModal.table.number} Guests` : 'Move Table'}
        subtitle="Orders, bills, and guest session tokens are preserved automatically."
        maxWidth="max-w-md"
        busy={busy}
      >
        {transferModal && (
          <form onSubmit={handleTransferSubmit} className="space-y-3">
            {modalError && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
                {modalError}
              </div>
            )}
            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-700">Target Available Table</label>
              <select
                required
                aria-label="Target available table"
                value={transferModal.targetTableId}
                onChange={(e) =>
                  setTransferModal((prev) => ({ ...prev, targetTableId: e.target.value }))
                }
                className="staff-select"
              >
                {availableTargetTables.map((t) => (
                  <option key={t.id} value={t.id}>
                    Table {t.number} ({t.seats} seats{t.label ? ` · ${t.label}` : ''})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-700">Reason (optional)</label>
              <input
                type="text"
                maxLength={300}
                value={transferModal.reason}
                onChange={(e) => setTransferModal((prev) => ({ ...prev, reason: e.target.value }))}
                placeholder="e.g., Guest requested larger table"
                className="staff-input"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setTransferModal(null)}
                className="staff-btn-secondary"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="staff-btn-primary"
              >
                {busy ? 'Moving…' : 'Confirm Move'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Modal: Reject / Cancel Order */}
      <Modal
        open={Boolean(cancelOrderModal)}
        onClose={() => {
          setModalError('');
          setCancelOrderModal(null);
        }}
        title={
          cancelOrderModal
            ? `${cancelOrderModal.mode === 'reject' ? 'Reject' : 'Cancel'} ${cancelOrderModal.order.orderNumber}`
            : 'Cancel Order'
        }
        subtitle="Mandatory reason recorded permanently in audit logs."
        maxWidth="max-w-md"
        busy={busy}
      >
        {cancelOrderModal && (
          <form onSubmit={handleConfirmOrderCancel}>
            {modalError && (
              <div className="mb-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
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
              className="staff-input"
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
                className="staff-btn-secondary"
              >
                Back
              </button>
              <button
                type="submit"
                disabled={busy}
                className="staff-btn-danger"
              >
                {busy ? 'Submitting…' : 'Confirm'}
              </button>
            </div>
          </form>
        )}
      </Modal>

    </StaffLayout>
  );
}

