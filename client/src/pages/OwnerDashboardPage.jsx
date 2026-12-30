import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import StaffLayout from '../components/StaffLayout.jsx';
import EmployeeManagementPanel from '../components/employees/EmployeeManagementPanel.jsx';
import StaffTwoFactorPanel from '../components/security/StaffTwoFactorPanel.jsx';
import AttendanceHistoryPanel from '../components/attendance/AttendanceHistoryPanel.jsx';
import AttendanceOverviewPanel from '../components/attendance/AttendanceOverviewPanel.jsx';
import LeaveRequestsTable from '../components/leaves/LeaveRequestsTable.jsx';
import { EmptyState, Modal, SkeletonGrid, useToast } from '../components/ui/index.js';
import { useAuth } from '../context/AuthContext.jsx';
import {
  approveLeaveRequest,
  checkInStaff,
  checkOutStaff,
  correctAttendance,
  fetchAttendanceHistory,
  fetchAttendanceSummary,
  fetchAttendanceToday,
  fetchLeaves,
  fetchOwnerEmployees,
  markAttendance,
  rejectLeaveRequest,
  cancelLeaveRequest,
} from '../services/attendanceLeaveApi.js';
import { apiDownloadBlob, apiFetch, getAccessToken } from '../utils/api.js';
import { getCurrentIstMonth } from '../utils/attendanceConstants.js';
import { createStaffSocket } from '../utils/socket.js';

const TABS = [
  { id: 'analytics', label: 'Analytics' },
  { id: 'employees', label: 'Employees' },
  { id: 'attendance', label: 'Attendance' },
  { id: 'leaves', label: 'Leaves' },
  { id: 'reports', label: 'PDF Reports' },
  { id: 'settings', label: 'Settings' },
  { id: 'abandoned', label: 'Unpaid / Abandoned' },
  { id: 'security', label: 'Staff 2FA' },
  { id: 'audit', label: 'Audit Logs' },
];

const PERIODS = [
  { value: '1m', label: 'Last 1 month' },
  { value: '3m', label: 'Last 3 months' },
  { value: '6m', label: 'Last 6 months' },
  { value: '12m', label: 'Last 12 months' },
];

const REPORT_CARDS = [
  { type: 'revenue', title: 'Revenue Report', desc: 'Paid revenue, previous-period comparison, CGST/SGST split, and monthly breakdown.' },
  { type: 'monthly-sales', title: 'Monthly Sales Report', desc: 'Month-by-month paid bills, average bill value, discounts, taxes, and revenue.' },
  { type: 'dishes', title: 'Best & Worst Dishes', desc: 'Top-selling and lowest-selling items using historical order snapshots.' },
  { type: 'busy-hours', title: 'Busy Hours Report', desc: 'Hourly (IST) and day-of-week order volume and paid revenue.' },
  { type: 'waiter-performance', title: 'Waiter Performance', desc: 'Sessions, served orders, paid revenue, and reliable average service time.' },
  { type: 'feedback', title: 'Customer Feedback', desc: 'Average rating, 1–5 star distribution, and guest review comments.' },
];

function formatInr(val) {
  const num = Number(val || 0);
  return `₹${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatIstDateTime(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function DeltaBadge({ delta, isMoney = false }) {
  if (!delta) return null;
  const pct = delta.percentChange;
  const diffNum = Number(delta.delta || 0);
  const positive = diffNum > 0;
  const negative = diffNum < 0;
  const cls = positive
    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
    : negative
      ? 'bg-red-50 text-red-700 border-red-200'
      : 'bg-stone-100 text-stone-600 border-stone-200';
  const diffText = isMoney
    ? `${positive ? '+' : ''}${formatInr(delta.delta)}`
    : `${positive ? '+' : ''}${delta.delta}`;
  return (
    <span className={`mt-1 inline-flex flex-wrap items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${cls}`}>
      <span>{diffText}</span>
      <span>·</span>
      <span>{pct === null ? 'New (no prev baseline)' : `${positive ? '+' : ''}${pct}%`}</span>
    </span>
  );
}

export default function OwnerDashboardPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const urlTab = searchParams.get('tab');
  const initialTab = TABS.some((t) => t.id === urlTab) ? urlTab : 'analytics';
  const [activeTab, setActiveTabState] = useState(initialTab);
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;

  const setActiveTab = useCallback((nextTab) => {
    setActiveTabState(nextTab);
    setSearchParams((prev) => {
      const copy = new URLSearchParams(prev);
      copy.set('tab', nextTab);
      return copy;
    }, { replace: true });
  }, [setSearchParams]);

  useEffect(() => {
    if (urlTab && TABS.some((t) => t.id === urlTab) && urlTab !== activeTab) {
      setActiveTabState(urlTab);
    }
  }, [urlTab, activeTab]);

  const [period, setPeriod] = useState('12m');
  const [analytics, setAnalytics] = useState(null);
  const [inventorySummary, setInventorySummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Attendance state (shared panels)
  const currentMonth = getCurrentIstMonth();
  const [attendanceToday, setAttendanceToday] = useState(null);
  const [attTodayLoading, setAttTodayLoading] = useState(false);
  const [attRoleFilter, setAttRoleFilter] = useState('');
  const [attSearch, setAttSearch] = useState('');
  const [debouncedAttSearch, setDebouncedAttSearch] = useState('');
  const [attMissingOnly, setAttMissingOnly] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedAttSearch(attSearch.trim()), 250);
    return () => clearTimeout(t);
  }, [attSearch]);
  const [attBusy, setAttBusy] = useState(false);
  const [summaryMonth, setSummaryMonth] = useState(currentMonth);
  const [monthlySummary, setMonthlySummary] = useState(null);
  const [attHistoryFilters, setAttHistoryFilters] = useState({
    dateMode: 'month',
    month: currentMonth,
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
  const [attHistoryRecords, setAttHistoryRecords] = useState([]);
  const [attHistoryPagination, setAttHistoryPagination] = useState(null);
  const [attHistoryLoading, setAttHistoryLoading] = useState(false);
  const [attHistoryError, setAttHistoryError] = useState('');

  // Leave state (shared table)
  const [employees, setEmployees] = useState([]);
  const [employeesLoaded, setEmployeesLoaded] = useState(false);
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
  const [leaves, setLeaves] = useState([]);
  const [leavePagination, setLeavePagination] = useState(null);
  const [leaveLoading, setLeaveLoading] = useState(false);
  const [leaveError, setLeaveError] = useState('');

  // PDF Reports
  const [downloadingType, setDownloadingType] = useState(null);

  // Settings
  const [settingsForm, setSettingsForm] = useState(null);
  const [settingsConfirmOpen, setSettingsConfirmOpen] = useState(false);
  const [settingsBusy, setSettingsBusy] = useState(false);
  const [settingsError, setSettingsError] = useState('');

  // Audit Logs
  const [auditData, setAuditData] = useState(null);
  const [abandonedSessions, setAbandonedSessions] = useState([]);
  const [abandonedLoading, setAbandonedLoading] = useState(false);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditFilters, setAuditFilters] = useState({
    startDate: '',
    endDate: '',
    userId: '',
    action: '',
    entity: '',
    page: 1,
  });
  const [expandedAuditId, setExpandedAuditId] = useState(null);

  const loadAnalytics = useCallback(async (selectedPeriod = period) => {
    setLoading(true);
    setError('');
    try {
      const [analyticsRes, invRes] = await Promise.allSettled([
        apiFetch(`/api/owner/analytics?period=${encodeURIComponent(selectedPeriod)}`),
        apiFetch('/api/inventory/summary'),
      ]);
      if (analyticsRes.status === 'rejected') {
        throw analyticsRes.reason;
      }
      setAnalytics(analyticsRes.value);
      if (invRes.status === 'fulfilled' && invRes.value?.summary) {
        setInventorySummary(invRes.value.summary);
      }
    } catch (err) {
      setError(err.message || 'Unable to load owner analytics.');
    } finally {
      setLoading(false);
    }
  }, [period]);

  const loadSettings = useCallback(async () => {
    setSettingsError('');
    try {
      const data = await apiFetch('/api/owner/settings');
      const s = data.settings;
      setSettingsForm({
        restaurantName: s.restaurantName || '',
        address: s.address || '',
        contactPhone: s.contactPhone || '',
        contactEmail: s.contactEmail || '',
        gstin: s.gstin || '',
        fssaiNumber: s.fssaiNumber || '',
        timings: s.timings || '',
        gstRate: String(s.gstRate ?? '5.00'),
        serviceChargeRate: String(s.serviceChargeRate ?? '0.00'),
        policies: s.policies || '',
      });
    } catch (err) {
      setSettingsError(err.message || 'Unable to load restaurant settings.');
    }
  }, []);

  const loadAbandonedSessions = useCallback(async () => {
    setAbandonedLoading(true);
    setError('');
    try {
      const data = await apiFetch('/api/owner/abandoned-sessions');
      setAbandonedSessions(data.sessions || []);
    } catch (err) {
      setError(err.message || 'Unable to load abandoned sessions.');
    } finally {
      setAbandonedLoading(false);
    }
  }, []);

  const loadAuditLogs = useCallback(async (filters = auditFilters) => {
    setAuditLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (filters.startDate) qs.set('startDate', filters.startDate);
      if (filters.endDate) qs.set('endDate', filters.endDate);
      if (filters.userId) qs.set('userId', filters.userId);
      if (filters.action) qs.set('action', filters.action);
      if (filters.entity) qs.set('entity', filters.entity);
      qs.set('page', String(filters.page || 1));
      qs.set('limit', '25');
      const data = await apiFetch(`/api/owner/audit-logs?${qs.toString()}`);
      setAuditData(data);
    } catch (err) {
      setError(err.message || 'Unable to load audit logs.');
    } finally {
      setAuditLoading(false);
    }
  }, [auditFilters]);

  const loadEmployees = useCallback(async () => {
    if (employeesLoaded) return;
    try {
      const res = await fetchOwnerEmployees({ limit: 100 });
      setEmployees(res.employees || res.users || []);
      setEmployeesLoaded(true);
    } catch {
      // Fallback to staff list from attendance overview if employee directory fails
    }
  }, [employeesLoaded]);

  const attTodayReqIdRef = useRef(0);
  const attHistReqIdRef = useRef(0);
  const leaveReqIdRef = useRef(0);

  const loadAttendanceToday = useCallback(async () => {
    const reqId = ++attTodayReqIdRef.current;
    setAttTodayLoading(true);
    try {
      const data = await fetchAttendanceToday({
        role: attRoleFilter,
        search: debouncedAttSearch,
        missingCheckoutOnly: attMissingOnly,
      });
      if (reqId !== attTodayReqIdRef.current) return;
      setAttendanceToday(data);
    } catch (err) {
      if (reqId !== attTodayReqIdRef.current) return;
      setError(err.message || "Unable to load today's attendance.");
    } finally {
      if (reqId === attTodayReqIdRef.current) {
        setAttTodayLoading(false);
      }
    }
  }, [attRoleFilter, debouncedAttSearch, attMissingOnly]);

  const loadMonthlySummary = useCallback(async () => {
    try {
      const data = await fetchAttendanceSummary(summaryMonth);
      setMonthlySummary(data);
    } catch (err) {
      setError(err.message || 'Unable to load monthly attendance summary.');
    }
  }, [summaryMonth]);

  const loadAttendanceHistory = useCallback(async () => {
    if (
      attHistoryFilters.dateMode === 'range' &&
      attHistoryFilters.startDate &&
      attHistoryFilters.endDate &&
      attHistoryFilters.startDate > attHistoryFilters.endDate
    ) {
      return;
    }
    const reqId = ++attHistReqIdRef.current;
    setAttHistoryLoading(true);
    setAttHistoryError('');
    try {
      const data = await fetchAttendanceHistory(attHistoryFilters);
      if (reqId !== attHistReqIdRef.current) return;
      setAttHistoryRecords(data.records || []);
      setAttHistoryPagination(data.pagination || null);
    } catch (err) {
      if (reqId !== attHistReqIdRef.current) return;
      setAttHistoryError(err.message || 'Unable to load attendance history.');
    } finally {
      if (reqId === attHistReqIdRef.current) {
        setAttHistoryLoading(false);
      }
    }
  }, [attHistoryFilters]);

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

  useEffect(() => {
    loadAnalytics(period);
  }, [period, loadAnalytics]);

  useEffect(() => {
    if (activeTab === 'settings' && !settingsForm) loadSettings();
    if (activeTab === 'audit') loadAuditLogs(auditFilters);
    if (activeTab === 'abandoned') loadAbandonedSessions();
  }, [activeTab, settingsForm, loadSettings, loadAuditLogs, auditFilters, loadAbandonedSessions]);

  useEffect(() => {
    if (activeTab === 'attendance') {
      loadAttendanceToday();
      loadMonthlySummary();
      loadAttendanceHistory();
      loadEmployees();
    }
  }, [activeTab, loadAttendanceToday, loadMonthlySummary, loadAttendanceHistory, loadEmployees]);

  useEffect(() => {
    if (activeTab === 'leaves') {
      loadLeaves();
      loadEmployees();
    }
  }, [activeTab, loadLeaves, loadEmployees]);

  // Single Socket.IO connection for live attendance updates (never reconnects on tab switches)
  const attendanceTodayRef = useRef(loadAttendanceToday);
  attendanceTodayRef.current = loadAttendanceToday;
  const monthlySummaryRef = useRef(loadMonthlySummary);
  monthlySummaryRef.current = loadMonthlySummary;
  const attendanceHistoryRef = useRef(loadAttendanceHistory);
  attendanceHistoryRef.current = loadAttendanceHistory;
  const leavesRef = useRef(loadLeaves);
  leavesRef.current = loadLeaves;

  useEffect(() => {
    const token = getAccessToken();
    if (!token) return undefined;

    const socket = createStaffSocket();
    socket.on('attendance:updated', () => {
      if (activeTabRef.current === 'attendance') {
        attendanceTodayRef.current();
        monthlySummaryRef.current();
        attendanceHistoryRef.current();
      } else if (activeTabRef.current === 'leaves') {
        leavesRef.current();
      }
    });

    return () => {
      socket.disconnect();
    };
  }, []);

  async function handleOwnerCheckIn(member) {
    setAttBusy(true);
    setError('');
    setNotice('');
    try {
      await checkInStaff({ userId: member.userId });
      setNotice(`Checked in ${member.name}.`);
      await Promise.all([loadAttendanceToday(), loadMonthlySummary(), loadAttendanceHistory()]);
    } catch (err) {
      setError(err.message || 'Unable to check in staff member.');
    } finally {
      setAttBusy(false);
    }
  }

  async function handleOwnerCheckOut(member) {
    setAttBusy(true);
    setError('');
    setNotice('');
    try {
      await checkOutStaff({ userId: member.userId });
      setNotice(`Checked out ${member.name}.`);
      await Promise.all([loadAttendanceToday(), loadMonthlySummary(), loadAttendanceHistory()]);
    } catch (err) {
      setError(err.message || 'Unable to check out staff member.');
      throw err;
    } finally {
      setAttBusy(false);
    }
  }

  async function handleOwnerMarkAttendance(payload) {
    setAttBusy(true);
    setError('');
    setNotice('');
    try {
      await markAttendance(payload);
      setNotice(`Attendance marked as ${payload.status}.`);
      await Promise.all([loadAttendanceToday(), loadMonthlySummary(), loadAttendanceHistory()]);
    } catch (err) {
      setError(err.message || 'Unable to mark attendance.');
      throw err;
    } finally {
      setAttBusy(false);
    }
  }

  async function handleOwnerCorrectAttendance(attendanceId, payload, row) {
    setAttBusy(true);
    setError('');
    setNotice('');
    try {
      await correctAttendance(attendanceId, payload);
      setNotice(`Corrected attendance for ${row?.name || row?.userName || 'staff member'}.`);
      await Promise.all([loadAttendanceToday(), loadMonthlySummary(), loadAttendanceHistory()]);
    } catch (err) {
      setError(err.message || 'Unable to correct attendance.');
      throw err;
    } finally {
      setAttBusy(false);
    }
  }

  async function handleOwnerApproveLeave(leave) {
    setAttBusy(true);
    setError('');
    setNotice('');
    try {
      await approveLeaveRequest(leave.id);
      setNotice(`Approved leave for ${leave.userName} (${leave.startDate} to ${leave.endDate}).`);
      await Promise.all([loadLeaves(), loadAttendanceToday(), loadMonthlySummary()]);
    } catch (err) {
      setError(err.message || 'Unable to approve leave request.');
      throw err;
    } finally {
      setAttBusy(false);
    }
  }

  async function handleOwnerRejectLeave(leave, reason) {
    setAttBusy(true);
    setError('');
    setNotice('');
    try {
      await rejectLeaveRequest(leave.id, reason);
      setNotice(`Rejected leave request for ${leave.userName}.`);
      await loadLeaves();
    } catch (err) {
      setError(err.message || 'Unable to reject leave request.');
      throw err;
    } finally {
      setAttBusy(false);
    }
  }

  async function handleOwnerCancelLeave(leave) {
    setAttBusy(true);
    setError('');
    setNotice('');
    try {
      await cancelLeaveRequest(leave.id);
      setNotice(`Cancelled leave request #${leave.id}.`);
      await loadLeaves();
    } catch (err) {
      setError(err.message || 'Unable to cancel leave request.');
      throw err;
    } finally {
      setAttBusy(false);
    }
  }

  async function handleDownloadReport(type) {
    setDownloadingType(type);
    setError('');
    setNotice('');
    try {
      await apiDownloadBlob(
        `/api/owner/reports/${type}?period=${encodeURIComponent(period)}`,
        `spice-courtyard-${type}-${period}.pdf`
      );
      const msg = `Downloaded ${type} PDF report for ${analytics?.range?.label || period}.`;
      setNotice(msg);
      showToast({ variant: 'success', message: msg });
    } catch (err) {
      const msg = err.message || 'Unable to download PDF report.';
      setError(msg);
      showToast({ variant: 'error', message: msg });
    } finally {
      setDownloadingType(null);
    }
  }

  async function confirmSaveSettings() {
    if (!settingsForm) return;
    setSettingsBusy(true);
    setSettingsError('');
    setNotice('');
    try {
      const payload = {
        restaurantName: settingsForm.restaurantName.trim(),
        address: settingsForm.address.trim(),
        contactPhone: settingsForm.contactPhone.trim(),
        contactEmail: settingsForm.contactEmail.trim(),
        gstin: settingsForm.gstin.trim().toUpperCase(),
        fssaiNumber: settingsForm.fssaiNumber.trim(),
        timings: settingsForm.timings.trim(),
        gstRate: settingsForm.gstRate.trim(),
        serviceChargeRate: settingsForm.serviceChargeRate.trim(),
        policies: settingsForm.policies.trim(),
      };
      const res = await apiFetch('/api/owner/settings', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      setSettingsForm({
        ...payload,
        gstRate: String(res.settings.gstRate),
        serviceChargeRate: String(res.settings.serviceChargeRate),
      });
      setSettingsConfirmOpen(false);
      const msg = 'Restaurant settings updated and recorded in audit logs. Historical bills are unchanged.';
      setNotice(msg);
      showToast({ variant: 'success', message: msg });
    } catch (err) {
      setSettingsError(err.message || 'Unable to save settings.');
    } finally {
      setSettingsBusy(false);
    }
  }

  const s = analytics?.summary;

  return (
    <StaffLayout>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold tracking-wide text-purple-700 uppercase">
              Owner Exclusive Console · Asia/Kolkata · INR
            </p>
            <h1 className="text-2xl font-bold text-stone-900">Owner Dashboard &amp; Analytics</h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(activeTab === 'analytics' || activeTab === 'reports') && (
              <select
                aria-label="Reporting period"
                value={period}
                onChange={(e) => setPeriod(e.target.value)}
                className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-medium text-stone-800"
              >
                {PERIODS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            )}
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

        {/* Navigation tabs */}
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
            </button>
          ))}
        </div>

        {/* TAB 1: ANALYTICS */}
        {activeTab === 'analytics' && (
          loading ? (
            <SkeletonGrid count={4} columns="grid-cols-2 gap-3 sm:grid-cols-4" itemHeight="h-28" />
          ) : s ? (
            <div className="space-y-6">
              <p className="text-xs text-stone-500">
                Showing <strong>{analytics.range.startDate}</strong> to <strong>{analytics.range.endDate}</strong> ({analytics.range.label}) vs immediately preceding equal period. Revenue counts <strong>PAID bills only</strong>.
              </p>

              {/* Inventory & Low-Stock Alerts Banner */}
              {inventorySummary && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-sm">
                  <div className="flex flex-wrap items-center gap-3 text-stone-800">
                    <span className="font-semibold text-amber-950">Inventory Snapshot:</span>
                    <span>{inventorySummary.activeIngredients ?? 0} active items</span>
                    <span>·</span>
                    <span className={inventorySummary.lowStockCount > 0 ? 'font-bold text-red-700' : 'text-emerald-700'}>
                      {inventorySummary.lowStockCount ?? 0} low-stock alert(s)
                    </span>
                    {inventorySummary.totalValuation !== undefined && (
                      <>
                        <span>·</span>
                        <span>Valuation {formatInr(inventorySummary.totalValuation)}</span>
                      </>
                    )}
                  </div>
                  <Link
                    to="/staff/inventory"
                    className="rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-800"
                  >
                    Open Inventory →
                  </Link>
                </div>
              )}

              {/* Summary KPI cards */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
                  <p className="text-xs font-medium text-emerald-800">Paid Revenue</p>
                  <p className="mt-1 text-xl font-bold text-emerald-950">{formatInr(s.totalRevenue.current)}</p>
                  <DeltaBadge delta={s.totalRevenue} isMoney />
                </div>
                <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
                  <p className="text-xs font-medium text-stone-500">Paid Bills</p>
                  <p className="mt-1 text-xl font-bold text-stone-900">{s.paidBillsCount.current}</p>
                  <DeltaBadge delta={s.paidBillsCount} />
                </div>
                <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
                  <p className="text-xs font-medium text-stone-500">Total Orders (excl. cancelled)</p>
                  <p className="mt-1 text-xl font-bold text-stone-900">{s.totalOrders.current}</p>
                  <DeltaBadge delta={s.totalOrders} />
                </div>
                <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
                  <p className="text-xs font-medium text-stone-500">Average Bill Value</p>
                  <p className="mt-1 text-xl font-bold text-stone-900">{formatInr(s.avgBillValue.current)}</p>
                  <DeltaBadge delta={s.avgBillValue} isMoney />
                </div>
                <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
                  <p className="text-xs font-medium text-stone-500">Feedback Submissions</p>
                  <p className="mt-1 text-xl font-bold text-stone-900">{s.feedbackCount.current}</p>
                  <DeltaBadge delta={s.feedbackCount} />
                </div>
                <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
                  <p className="text-xs font-medium text-amber-800">Average Rating</p>
                  <p className="mt-1 text-xl font-bold text-amber-950">{Number(s.avgRating.current).toFixed(2)} ★</p>
                  <DeltaBadge delta={s.avgRating} />
                </div>
                <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
                  <p className="text-xs font-medium text-stone-500">Occupied Tables (Live)</p>
                  <p className="mt-1 text-xl font-bold text-amber-700">{s.occupiedTables}</p>
                </div>
                <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
                  <p className="text-xs font-medium text-stone-500">Active Staff</p>
                  <p className="mt-1 text-xl font-bold text-stone-900">{s.activeStaff}</p>
                </div>
              </div>

              {/* Revenue Charts */}
              <div className="grid gap-4 lg:grid-cols-2">
                <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
                  <h2 className="text-sm font-bold text-stone-900">Revenue vs Previous Period (INR)</h2>
                  <div className="mt-3 h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={analytics.monthly}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip formatter={(v) => formatInr(v)} />
                        <Legend />
                        <Bar dataKey="revenueNum" name="Current Period" fill="#b45309" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="prevRevenueNum" name="Previous Period" fill="#d6d3d1" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
                  <h2 className="text-sm font-bold text-stone-900">Paid Bills &amp; Average Bill Value</h2>
                  <div className="mt-3 h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={analytics.monthly}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                        <YAxis yAxisId="left" tick={{ fontSize: 11 }} />
                        <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Legend />
                        <Line yAxisId="left" type="monotone" dataKey="paidBills" name="Paid Bills" stroke="#047857" strokeWidth={2} />
                        <Line yAxisId="right" type="monotone" dataKey="avgBillNum" name="Avg Bill (₹)" stroke="#7c3aed" strokeWidth={2} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              {/* Busy Hours & Days */}
              <div className="grid gap-4 lg:grid-cols-2">
                <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-bold text-stone-900">Busy Hours (IST)</h2>
                    <span className="text-xs font-semibold text-amber-700">
                      Peak: {analytics.busiestHour ? `${analytics.busiestHour.label} (${analytics.busiestHour.orders} orders)` : 'No data'}
                    </span>
                  </div>
                  <div className="mt-3 h-56 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={analytics.busyHours}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="label" tick={{ fontSize: 10 }} interval={2} />
                        <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                        <Tooltip />
                        <Bar dataKey="orders" name="Orders" fill="#0369a1" radius={[3, 3, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-bold text-stone-900">Day of Week Orders</h2>
                    <span className="text-xs font-semibold text-amber-700">
                      Peak: {analytics.busiestDay ? `${analytics.busiestDay.day} (${analytics.busiestDay.orders} orders)` : 'No data'}
                    </span>
                  </div>
                  <div className="mt-3 h-56 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={analytics.busiestDays}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="day" tick={{ fontSize: 10 }} tickFormatter={(d) => d.slice(0, 3)} />
                        <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                        <Tooltip />
                        <Bar dataKey="orders" name="Orders" fill="#b45309" radius={[3, 3, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              {/* Best & Worst Performing Dishes */}
              <div className="grid gap-4 lg:grid-cols-2">
                <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
                  <h2 className="mb-3 text-sm font-bold text-stone-900">Best-Selling Dishes</h2>
                  {analytics.bestDishes.length === 0 ? (
                    <p className="text-sm text-stone-500">No non-cancelled order items in this period.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-stone-200 text-stone-500 uppercase">
                          <tr>
                            <th className="py-2 pr-2">Dish</th>
                            <th className="py-2 pr-2 text-right">Orders</th>
                            <th className="py-2 pr-2 text-right">Qty</th>
                            <th className="py-2 text-right">Revenue</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-100">
                          {analytics.bestDishes.map((d) => (
                            <tr key={d.menuItemId}>
                              <td className="py-2 pr-2 font-medium text-stone-900">{d.name}</td>
                              <td className="py-2 pr-2 text-right">{d.orderCount}</td>
                              <td className="py-2 pr-2 text-right font-semibold text-emerald-700">{d.quantitySold}</td>
                              <td className="py-2 text-right font-semibold">{formatInr(d.revenue)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
                  <h2 className="mb-3 text-sm font-bold text-stone-900">Lowest-Selling Dishes</h2>
                  {analytics.worstDishes.length === 0 ? (
                    <p className="text-sm text-stone-500">No non-cancelled order items in this period.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-stone-200 text-stone-500 uppercase">
                          <tr>
                            <th className="py-2 pr-2">Dish</th>
                            <th className="py-2 pr-2 text-right">Qty</th>
                            <th className="py-2 text-right">Revenue</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-100">
                          {analytics.worstDishes.map((d) => (
                            <tr key={d.menuItemId}>
                              <td className="py-2 pr-2 font-medium text-stone-900">{d.name}</td>
                              <td className="py-2 pr-2 text-right font-semibold text-amber-700">{d.quantitySold}</td>
                              <td className="py-2 text-right">{formatInr(d.revenue)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>

              {/* Waiter Performance */}
              <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
                <h2 className="text-sm font-bold text-stone-900">Waiter Performance</h2>
                <p className="mt-1 text-xs text-stone-500">
                  Average service time uses only orders with recorded <code>ready_at</code> and <code>served_at</code> timestamps; older records without them show <strong>N/A</strong>.
                </p>
                {analytics.waiterPerformance.length === 0 ? (
                  <p className="mt-3 text-sm text-stone-500">No waiter data available.</p>
                ) : (
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full min-w-[540px] text-left text-xs">
                      <thead className="border-b border-stone-200 text-stone-500 uppercase">
                        <tr>
                          <th className="py-2 pr-3">Waiter</th>
                          <th className="py-2 pr-3 text-right">Sessions</th>
                          <th className="py-2 pr-3 text-right">Served Orders</th>
                          <th className="py-2 pr-3 text-right">Avg Service Time</th>
                          <th className="py-2 text-right">Paid Revenue</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {analytics.waiterPerformance.map((w) => (
                          <tr key={w.waiterId}>
                            <td className="py-2.5 pr-3 font-medium text-stone-900">
                              {w.name}
                              {!w.active && <span className="ml-1.5 text-[10px] text-stone-400">(inactive)</span>}
                            </td>
                            <td className="py-2.5 pr-3 text-right">{w.sessionsCount}</td>
                            <td className="py-2.5 pr-3 text-right">{w.servedOrders}</td>
                            <td className="py-2.5 pr-3 text-right">
                              {w.avgServiceMinutes !== null
                                ? `${w.avgServiceMinutes} min (${w.timedOrdersCount} timed)`
                                : 'N/A'}
                            </td>
                            <td className="py-2.5 text-right font-semibold text-emerald-700">
                              {formatInr(w.paidRevenue)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">
              No analytics data available.
            </div>
          )
        )}

        {/* TAB: ATTENDANCE */}
        {activeTab === 'attendance' && (
          <div className="space-y-6">
            <AttendanceOverviewPanel
              attendance={attendanceToday}
              loading={attTodayLoading}
              busy={attBusy}
              roleFilter={attRoleFilter}
              search={attSearch}
              missingCheckoutOnly={attMissingOnly}
              onRoleFilterChange={setAttRoleFilter}
              onSearchChange={setAttSearch}
              onMissingCheckoutChange={setAttMissingOnly}
              onCheckIn={handleOwnerCheckIn}
              onCheckOut={handleOwnerCheckOut}
              onMarkAttendance={handleOwnerMarkAttendance}
              onCorrectAttendance={handleOwnerCorrectAttendance}
              onFilterByEmployee={(m) => {
                setLeaveFilters((f) => ({ ...f, userId: String(m.userId), page: 1 }));
                setActiveTab('leaves');
              }}
            />

            <AttendanceHistoryPanel
              mode="staff"
              records={attHistoryRecords}
              pagination={attHistoryPagination}
              loading={attHistoryLoading}
              error={attHistoryError}
              filters={attHistoryFilters}
              onFiltersChange={setAttHistoryFilters}
              staffOptions={employees.length > 0 ? employees : attendanceToday?.staff || []}
              monthlySummary={monthlySummary}
              summaryMonth={summaryMonth}
              onSummaryMonthChange={(m) => {
                setSummaryMonth(m);
                setAttHistoryFilters((f) =>
                  f.dateMode === 'month' ? { ...f, month: m, page: 1 } : f
                );
              }}
              busy={attBusy}
              onCorrectAttendance={handleOwnerCorrectAttendance}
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
            busy={attBusy}
            error={leaveError}
            filters={leaveFilters}
            onFiltersChange={setLeaveFilters}
            employeeOptions={employees.length > 0 ? employees : attendanceToday?.staff || []}
            onApprove={handleOwnerApproveLeave}
            onReject={handleOwnerRejectLeave}
            onCancel={handleOwnerCancelLeave}
            title="Staff Leave Requests & History"
            emptyMessage="No leave requests match the selected filters."
          />
        )}

        {/* TAB 2: PDF REPORTS */}
        {activeTab === 'reports' && (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {REPORT_CARDS.map((r) => (
              <div key={r.type} className="flex flex-col justify-between rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
                <div>
                  <h2 className="text-base font-bold text-stone-900">{r.title}</h2>
                  <p className="mt-1.5 text-xs text-stone-600">{r.desc}</p>
                  <p className="mt-2 text-[11px] font-medium text-amber-800">
                    Period: {PERIODS.find((p) => p.value === period)?.label}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={downloadingType !== null}
                  onClick={() => handleDownloadReport(r.type)}
                  className="mt-4 w-full rounded-xl bg-amber-700 py-2.5 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
                >
                  {downloadingType === r.type ? 'Generating PDF…' : 'Download PDF'}
                </button>
              </div>
            ))}
          </div>
        )}

        {/* TAB 3: RESTAURANT SETTINGS */}
        {activeTab === 'settings' && (
          <div className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-bold text-stone-900">Restaurant Settings</h2>
            <p className="mt-1 text-xs text-stone-500">
              Tax and service charge updates apply only to <strong>new</strong> bills — historical bills and order snapshots are never altered.
            </p>
            {settingsError && (
              <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-800">
                {settingsError}
              </div>
            )}
            {!settingsForm ? (
              <p className="mt-4 text-sm text-stone-500">Loading settings…</p>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setSettingsError('');
                  setSettingsConfirmOpen(true);
                }}
                className="mt-5 grid gap-4 sm:grid-cols-2"
              >
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-stone-700">Restaurant Name</label>
                  <input
                    type="text"
                    required
                    value={settingsForm.restaurantName}
                    onChange={(e) => setSettingsForm((f) => ({ ...f, restaurantName: e.target.value }))}
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-stone-700">Address</label>
                  <textarea
                    rows={2}
                    required
                    value={settingsForm.address}
                    onChange={(e) => setSettingsForm((f) => ({ ...f, address: e.target.value }))}
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">Contact Phone</label>
                  <input
                    type="text"
                    value={settingsForm.contactPhone}
                    onChange={(e) => setSettingsForm((f) => ({ ...f, contactPhone: e.target.value }))}
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">Contact Email</label>
                  <input
                    type="email"
                    value={settingsForm.contactEmail}
                    onChange={(e) => setSettingsForm((f) => ({ ...f, contactEmail: e.target.value }))}
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">GSTIN (15 chars)</label>
                  <input
                    type="text"
                    required
                    maxLength={15}
                    value={settingsForm.gstin}
                    onChange={(e) => setSettingsForm((f) => ({ ...f, gstin: e.target.value.toUpperCase() }))}
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 font-mono text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">FSSAI Number (14 digits)</label>
                  <input
                    type="text"
                    required
                    maxLength={14}
                    value={settingsForm.fssaiNumber}
                    onChange={(e) => setSettingsForm((f) => ({ ...f, fssaiNumber: e.target.value }))}
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 font-mono text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    GST Rate (%) — default 5%, supports 18%
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    value={settingsForm.gstRate}
                    onChange={(e) => setSettingsForm((f) => ({ ...f, gstRate: e.target.value }))}
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
                  />
                  <p className="mt-1 text-[11px] text-stone-500">
                    Split equally: CGST {(Number(settingsForm.gstRate || 0) / 2).toFixed(2)}% + SGST {(Number(settingsForm.gstRate || 0) / 2).toFixed(2)}%
                  </p>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    Optional Service Charge (%) — 0% disabled by default
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    value={settingsForm.serviceChargeRate}
                    onChange={(e) => setSettingsForm((f) => ({ ...f, serviceChargeRate: e.target.value }))}
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
                  />
                  <p className="mt-1 text-[11px] text-stone-500">
                    Applied only with explicit guest consent; GST applies to service charge.
                  </p>
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-stone-700">Operating Hours</label>
                  <input
                    type="text"
                    value={settingsForm.timings}
                    onChange={(e) => setSettingsForm((f) => ({ ...f, timings: e.target.value }))}
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    Restaurant Policies (Cancellation, Service Charge, Terms)
                  </label>
                  <textarea
                    rows={5}
                    required
                    value={settingsForm.policies}
                    onChange={(e) => setSettingsForm((f) => ({ ...f, policies: e.target.value }))}
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="flex justify-end sm:col-span-2">
                  <button
                    type="submit"
                    className="rounded-xl bg-amber-700 px-6 py-2.5 text-sm font-semibold text-white hover:bg-amber-800"
                  >
                    Save Settings
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        {/* TAB 4: AUDIT LOGS (READ-ONLY) */}
        {activeTab === 'abandoned' && (
          <div className="space-y-4 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
            <div>
              <h2 className="text-lg font-bold text-stone-900">Unpaid / Abandoned Closed Sessions</h2>
              <p className="text-xs text-stone-500">
                Closed sessions with preserved unpaid orders or PENDING bills. These records are
                excluded from revenue analytics and removed from active kitchen/waiter queues.
              </p>
            </div>
            {abandonedLoading ? (
              <p className="py-8 text-center text-sm text-stone-500">Loading abandoned sessions…</p>
            ) : abandonedSessions.length === 0 ? (
              <p className="py-8 text-center text-sm text-emerald-700">
                No unpaid abandoned sessions found.
              </p>
            ) : (
              <div className="space-y-3">
                {abandonedSessions.map((s) => (
                  <div
                    key={s.id}
                    className="rounded-xl border border-amber-200 bg-amber-50/50 p-4 text-sm"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-bold text-stone-900">
                          Table {s.tableNumber} — {s.guestName} (Session #{s.id})
                        </p>
                        <p className="text-xs text-stone-600">
                          Closed {formatIstDateTime(s.closedAt)}
                          {s.closedBy ? ` by ${s.closedBy.name} (${s.closedBy.role})` : ''}
                        </p>
                        {s.reason && (
                          <p className="mt-1 text-xs font-medium text-amber-950">
                            Reason: {s.reason}
                          </p>
                        )}
                      </div>
                      <div className="text-right">
                        <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-semibold text-red-800">
                          UNPAID
                        </span>
                        <p className="mt-1 font-mono text-sm font-bold text-stone-900">
                          {formatInr(s.unpaidEstimate)}
                        </p>
                        {s.bill && (
                          <p className="text-[11px] text-stone-600">
                            Bill {s.bill.billNumber} ({s.bill.status})
                          </p>
                        )}
                      </div>
                    </div>
                    <ul className="mt-2 space-y-1 border-t border-amber-200/70 pt-2 text-xs text-stone-700">
                      {s.orders.map((o) => (
                        <li key={o.id} className="flex justify-between gap-2">
                          <span>
                            Order #{o.id} ({o.status}) —{' '}
                            {o.items.map((it) => `${it.quantity}× ${it.name}`).join(', ')}
                          </span>
                          <span className="font-mono">{formatInr(o.subtotal)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'employees' && (
          <EmployeeManagementPanel
            onEmployeesChanged={() => {
              setEmployeesLoaded(false);
            }}
          />
        )}

        {activeTab === 'security' && <StaffTwoFactorPanel />}

        {activeTab === 'audit' && (
          <div className="space-y-4 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
            <div>
              <h2 className="text-lg font-bold text-stone-900">Audit Logs (Read-Only)</h2>
              <p className="text-xs text-stone-500">
                Sensitive fields (passwords, hashes, JWTs, refresh tokens, 2FA secrets) are automatically redacted. Logs cannot be edited or deleted.
              </p>
            </div>

            <div className="grid gap-2 sm:grid-cols-5">
              <input
                type="date"
                value={auditFilters.startDate}
                onChange={(e) => setAuditFilters((f) => ({ ...f, startDate: e.target.value, page: 1 }))}
                className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs"
              />
              <input
                type="date"
                value={auditFilters.endDate}
                onChange={(e) => setAuditFilters((f) => ({ ...f, endDate: e.target.value, page: 1 }))}
                className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs"
              />
              <select
                value={auditFilters.userId}
                onChange={(e) => setAuditFilters((f) => ({ ...f, userId: e.target.value, page: 1 }))}
                className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs"
              >
                <option value="">All staff</option>
                {(auditData?.filterOptions?.staff || []).map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.role})
                  </option>
                ))}
              </select>
              <select
                value={auditFilters.action}
                onChange={(e) => setAuditFilters((f) => ({ ...f, action: e.target.value, page: 1 }))}
                className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs"
              >
                <option value="">All actions</option>
                {(auditData?.filterOptions?.actions || []).map((a) => (
                  <option key={a} value={a}>{a}</option>
                ))}
              </select>
              <select
                value={auditFilters.entity}
                onChange={(e) => setAuditFilters((f) => ({ ...f, entity: e.target.value, page: 1 }))}
                className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs"
              >
                <option value="">All entities</option>
                {(auditData?.filterOptions?.entities || []).map((en) => (
                  <option key={en} value={en}>{en}</option>
                ))}
              </select>
            </div>

            {auditLoading ? (
              <p className="py-6 text-center text-sm text-stone-500">Loading audit logs…</p>
            ) : (auditData?.logs || []).length === 0 ? (
              <EmptyState
                title="No audit entries match these filters"
                description="Try adjusting the date range, staff member, or action filter."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-left text-xs">
                  <thead className="border-b border-stone-200 text-stone-500 uppercase">
                    <tr>
                      <th className="py-2 pr-3">Timestamp (IST)</th>
                      <th className="py-2 pr-3">User</th>
                      <th className="py-2 pr-3">Action</th>
                      <th className="py-2 pr-3">Entity</th>
                      <th className="py-2 pr-3">IP</th>
                      <th className="py-2 text-right">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {auditData.logs.map((log) => (
                      <Fragment key={log.id}>
                        <tr className="align-top">
                          <td className="py-2.5 pr-3 whitespace-nowrap">{formatIstDateTime(log.createdAt)}</td>
                          <td className="py-2.5 pr-3">
                            <span className="font-medium text-stone-900">{log.userName}</span>
                            {log.userRole && <span className="ml-1 text-[10px] text-stone-500">({log.userRole})</span>}
                          </td>
                          <td className="py-2.5 pr-3 font-mono text-[11px] font-semibold text-amber-900">{log.action}</td>
                          <td className="py-2.5 pr-3">
                            {log.entity}
                            {log.entityId ? ` #${log.entityId}` : ''}
                          </td>
                          <td className="py-2.5 pr-3 font-mono text-[10px] text-stone-500">{log.ipAddress || '—'}</td>
                          <td className="py-2.5 text-right">
                            {(log.oldValue || log.newValue) && (
                              <button
                                type="button"
                                onClick={() => setExpandedAuditId((cur) => (cur === log.id ? null : log.id))}
                                className="font-semibold text-amber-700 underline"
                              >
                                {expandedAuditId === log.id ? 'Hide' : 'View'}
                              </button>
                            )}
                          </td>
                        </tr>
                        {expandedAuditId === log.id && (
                          <tr className="bg-stone-50/70">
                            <td colSpan={6} className="p-3">
                              <div className="grid gap-3 text-left sm:grid-cols-2">
                                {log.oldValue && (
                                  <div>
                                    <p className="mb-1 text-[10px] font-semibold uppercase text-red-700">Previous Value</p>
                                    <pre className="max-h-40 overflow-auto rounded-lg border border-red-200 bg-red-50 p-2 text-[10px] text-red-900">
                                      {JSON.stringify(log.oldValue, null, 2)}
                                    </pre>
                                  </div>
                                )}
                                {log.newValue && (
                                  <div>
                                    <p className="mb-1 text-[10px] font-semibold uppercase text-emerald-700">New Value</p>
                                    <pre className="max-h-40 overflow-auto rounded-lg border border-emerald-200 bg-emerald-50 p-2 text-[10px] text-emerald-900">
                                      {JSON.stringify(log.newValue, null, 2)}
                                    </pre>
                                  </div>
                                )}
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {auditData?.pagination && (
              <div className="flex items-center justify-between border-t border-stone-100 pt-3 text-xs text-stone-600">
                <span>
                  Page {auditData.pagination.page} of {auditData.pagination.totalPages} ({auditData.pagination.total} entries)
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={auditData.pagination.page <= 1}
                    onClick={() => setAuditFilters((f) => ({ ...f, page: f.page - 1 }))}
                    className="rounded-lg border border-stone-300 px-3 py-1 disabled:opacity-40"
                  >
                    Prev
                  </button>
                  <button
                    type="button"
                    disabled={auditData.pagination.page >= auditData.pagination.totalPages}
                    onClick={() => setAuditFilters((f) => ({ ...f, page: f.page + 1 }))}
                    className="rounded-lg border border-stone-300 px-3 py-1 disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Confirmation modal for Restaurant Settings updates */}
      <Modal
        open={settingsConfirmOpen && Boolean(settingsForm)}
        onClose={() => setSettingsConfirmOpen(false)}
        title="Confirm Settings Update"
        maxWidth="max-w-md"
        busy={settingsBusy}
      >
        {settingsForm && (
          <>
            <p className="text-sm text-stone-600">
              Apply changes to <strong>{settingsForm.restaurantName}</strong> (GST: <strong>{settingsForm.gstRate}%</strong>, Service Charge: <strong>{settingsForm.serviceChargeRate}%</strong>)? Historical bills remain completely unchanged, and this update will be logged in Audit Logs.
            </p>
            {settingsError && (
              <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
                {settingsError}
              </div>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={settingsBusy}
                onClick={() => setSettingsConfirmOpen(false)}
                className="staff-btn-secondary"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={settingsBusy}
                onClick={confirmSaveSettings}
                className="staff-btn-primary"
              >
                {settingsBusy ? 'Saving…' : 'Confirm Save'}
              </button>
            </div>
          </>
        )}
      </Modal>
    </StaffLayout>
  );
}

