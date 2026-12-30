import { useCallback, useEffect, useRef, useState } from 'react';
import StaffLayout from '../components/StaffLayout.jsx';
import AttendanceHistoryPanel from '../components/attendance/AttendanceHistoryPanel.jsx';
import { AttendanceStatusBadge } from '../components/attendance/StatusBadge.jsx';
import LeaveFormModal from '../components/leaves/LeaveFormModal.jsx';
import LeaveRequestsTable from '../components/leaves/LeaveRequestsTable.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import {
  cancelLeaveRequest,
  fetchMyAttendance,
  fetchMyLeaves,
  selfCheckIn,
  selfCheckOut,
  submitLeaveRequest,
} from '../services/attendanceLeaveApi.js';
import { getAccessToken } from '../utils/api.js';
import {
  canCheckInRow,
  canCheckOutRow,
  formatIstTime,
  formatMinutes,
  getCurrentIstMonth,
  getTodayIstDateString,
} from '../utils/attendanceConstants.js';
import { createStaffSocket } from '../utils/socket.js';

const TABS = [
  { id: 'attendance', label: 'My Attendance' },
  { id: 'leaves', label: 'My Leave Requests' },
];

export default function EmployeeDashboardPage() {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState('attendance');
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;

  const todayIst = getTodayIstDateString();
  const currentMonth = getCurrentIstMonth();

  const [todayRecord, setTodayRecord] = useState(null);
  const [todayApprovedLeave, setTodayApprovedLeave] = useState(false);
  const [todayLoading, setTodayLoading] = useState(true);

  const [attFilters, setAttFilters] = useState({
    dateMode: 'month',
    month: currentMonth,
    date: '',
    startDate: '',
    endDate: '',
    status: '',
    sortBy: 'date',
    sortDir: 'desc',
    page: 1,
    limit: 31,
  });
  const [attRecords, setAttRecords] = useState([]);
  const [attPagination, setAttPagination] = useState(null);
  const [attSummary, setAttSummary] = useState(null);
  const [attLoading, setAttLoading] = useState(true);
  const [attError, setAttError] = useState('');

  const [leaveFilters, setLeaveFilters] = useState({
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
  const [leavesLoadedOnce, setLeavesLoadedOnce] = useState(false);

  const [applyModalOpen, setApplyModalOpen] = useState(false);
  const [checkoutConfirmOpen, setCheckoutConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const attReqIdRef = useRef(0);
  const leaveReqIdRef = useRef(0);
  const todayLoadKeyRef = useRef('');

  const loadTodayApprovedLeave = useCallback(async () => {
    try {
      const approvedLeaveRes = await fetchMyLeaves({
        status: 'APPROVED',
        startDate: todayIst,
        endDate: todayIst,
        page: 1,
        limit: 1,
      });
      const onApprovedLeave = (approvedLeaveRes.leaves || []).some(
        (l) => l.status === 'APPROVED' && l.startDate <= todayIst && l.endDate >= todayIst
      );
      setTodayApprovedLeave(onApprovedLeave);
    } catch {
      // Keep previous approved-leave flag on transient failure
    } finally {
      setTodayLoading(false);
    }
  }, [todayIst]);

  const loadTodayStatus = useCallback(async () => {
    setTodayLoading(true);
    try {
      const [attRes, approvedLeaveRes] = await Promise.all([
        fetchMyAttendance({ dateMode: 'date', date: todayIst, page: 1, limit: 1 }),
        fetchMyLeaves({ status: 'APPROVED', startDate: todayIst, endDate: todayIst, page: 1, limit: 1 }),
      ]);
      const rec = attRes.records?.[0] || null;
      const onApprovedLeave = (approvedLeaveRes.leaves || []).some(
        (l) => l.status === 'APPROVED' && l.startDate <= todayIst && l.endDate >= todayIst
      );
      setTodayRecord(rec);
      setTodayApprovedLeave(!rec && onApprovedLeave);
    } catch (err) {
      setError(err.message || "Unable to load today's attendance status.");
    } finally {
      setTodayLoading(false);
    }
  }, [todayIst]);

  const loadMyAttendance = useCallback(async () => {
    if (
      attFilters.dateMode === 'range' &&
      attFilters.startDate &&
      attFilters.endDate &&
      attFilters.startDate > attFilters.endDate
    ) {
      return;
    }
    const reqId = ++attReqIdRef.current;
    setAttLoading(true);
    setAttError('');
    try {
      const res = await fetchMyAttendance(attFilters);
      if (reqId !== attReqIdRef.current) return;
      const recs = res.records || [];
      setAttRecords(recs);
      setAttPagination(res.pagination || null);
      setAttSummary(res.summary || null);

      // Avoid a duplicate GET /api/attendance/me?date=today on initial mount
      // when the default unfiltered current-month view already covers today.
      const coversToday =
        !attFilters.status &&
        ((attFilters.dateMode === 'month' && attFilters.month === currentMonth) ||
          (attFilters.dateMode === 'date' && attFilters.date === todayIst));
      if (coversToday) {
        const recToday = recs.find((r) => r.date === todayIst) || null;
        setTodayRecord(recToday);
        if (todayLoadKeyRef.current !== todayIst) {
          todayLoadKeyRef.current = todayIst;
          if (recToday) {
            setTodayApprovedLeave(false);
            setTodayLoading(false);
          } else {
            loadTodayApprovedLeave();
          }
        } else {
          setTodayLoading(false);
        }
      }
    } catch (err) {
      if (reqId !== attReqIdRef.current) return;
      setAttError(err.message || 'Unable to load attendance history.');
    } finally {
      if (reqId === attReqIdRef.current) {
        setAttLoading(false);
      }
    }
  }, [attFilters, currentMonth, todayIst, loadTodayApprovedLeave]);

  const loadMyLeaves = useCallback(async () => {
    if (leaveFilters.startDate && leaveFilters.endDate && leaveFilters.startDate > leaveFilters.endDate) {
      return;
    }
    const reqId = ++leaveReqIdRef.current;
    setLeaveLoading(true);
    setLeaveError('');
    try {
      const res = await fetchMyLeaves(leaveFilters);
      if (reqId !== leaveReqIdRef.current) return;
      setLeaves(res.leaves || []);
      setLeavePagination(res.pagination || null);
      setLeavesLoadedOnce(true);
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
    loadMyAttendance();
  }, [loadMyAttendance]);

  useEffect(() => {
    if (activeTab === 'leaves' || leavesLoadedOnce) {
      loadMyLeaves();
    }
  }, [activeTab, loadMyLeaves, leavesLoadedOnce]);

  // Real-time attendance updates scoped to this employee (no reconnect on tab switch)
  useEffect(() => {
    const token = getAccessToken();
    if (!token || !user?.id) return undefined;

    const socket = createStaffSocket();
    let hasConnectedOnce = false;

    socket.on('connect', () => {
      if (hasConnectedOnce) {
        loadTodayStatus();
        loadMyAttendance();
      }
      hasConnectedOnce = true;
    });

    socket.on('attendance:updated', (evt) => {
      if (evt?.userId && Number(evt.userId) !== Number(user.id)) return;
      loadTodayStatus();
      loadMyAttendance();
      if (activeTabRef.current === 'leaves') {
        loadMyLeaves();
      }
    });

    return () => {
      socket.disconnect();
    };
  }, [user?.id, loadTodayStatus, loadMyAttendance, loadMyLeaves]);

  const todayRow = {
    status: todayRecord?.status ?? (todayApprovedLeave ? 'ON_LEAVE' : null),
    checkInAt: todayRecord?.checkInAt ?? null,
    checkOutAt: todayRecord?.checkOutAt ?? null,
    fromApprovedLeave: todayApprovedLeave,
  };

  async function handleSelfCheckIn() {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await selfCheckIn({});
      setNotice('Checked in successfully for today (IST).');
      await Promise.all([loadTodayStatus(), loadMyAttendance()]);
    } catch (err) {
      setError(err.message || 'Unable to check in.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSelfCheckOut() {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await selfCheckOut({});
      setCheckoutConfirmOpen(false);
      setNotice('Checked out successfully for today (IST).');
      await Promise.all([loadTodayStatus(), loadMyAttendance()]);
    } catch (err) {
      setError(err.message || 'Unable to check out.');
      setCheckoutConfirmOpen(false);
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmitLeave(payload) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await submitLeaveRequest(payload);
      setApplyModalOpen(false);
      setNotice('Leave request submitted and pending review.');
      await loadMyLeaves();
    } finally {
      setBusy(false);
    }
  }

  async function handleCancelLeave(leave) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await cancelLeaveRequest(leave.id);
      setNotice(`Cancelled leave request #${leave.id}.`);
      await loadMyLeaves();
    } catch (err) {
      setError(err.message || 'Unable to cancel leave request.');
      throw err;
    } finally {
      setBusy(false);
    }
  }

  return (
    <StaffLayout>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold tracking-wide text-amber-700 uppercase">
              Employee Self-Service · {todayIst} (IST)
            </p>
            <h1 className="text-2xl font-bold text-stone-900">My Attendance &amp; Leave</h1>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => setApplyModalOpen(true)}
              className="rounded-xl bg-amber-700 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
            >
              Apply for Leave
            </button>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          >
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

        {/* Today's Personal Attendance Card */}
        <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-stone-500 uppercase">Today&apos;s Status</p>
              {todayLoading ? (
                <p className="text-sm text-stone-500">Checking today&apos;s attendance…</p>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <AttendanceStatusBadge
                    status={todayRow.status}
                    fromApprovedLeave={todayRow.fromApprovedLeave}
                  />
                  {todayRecord?.missingCheckout && (
                    <span className="rounded-full border border-orange-200 bg-orange-50 px-2 py-0.5 text-[11px] font-semibold text-orange-800">
                      Check-out pending
                    </span>
                  )}
                </div>
              )}
              <p className="text-xs text-stone-600">
                Check-in: <strong>{formatIstTime(todayRecord?.checkInAt)}</strong> · Check-out:{' '}
                <strong>{formatIstTime(todayRecord?.checkOutAt)}</strong> · Worked:{' '}
                <strong>{formatMinutes(todayRecord?.workedMinutes)}</strong>
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              {canCheckInRow(todayRow) && (
                <button
                  type="button"
                  disabled={busy || todayLoading}
                  onClick={handleSelfCheckIn}
                  className="rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                >
                  {busy ? 'Checking in…' : 'Check In'}
                </button>
              )}
              {canCheckOutRow(todayRow) && (
                <button
                  type="button"
                  disabled={busy || todayLoading}
                  onClick={() => setCheckoutConfirmOpen(true)}
                  className="rounded-xl bg-sky-700 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
                >
                  Check Out
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Tabs */}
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

        {activeTab === 'attendance' && (
          <div className="space-y-6">
            {attSummary && (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
                {[
                  { label: 'Present', value: attSummary.presentDays ?? 0, tone: 'text-emerald-700' },
                  { label: 'Late', value: attSummary.lateDays ?? 0, tone: 'text-amber-700' },
                  { label: 'Half Day', value: attSummary.halfDayDays ?? 0, tone: 'text-sky-700' },
                  { label: 'Absent', value: attSummary.absentDays ?? 0, tone: 'text-red-700' },
                  { label: 'On Leave', value: attSummary.onLeaveDays ?? 0, tone: 'text-purple-700' },
                  { label: 'No Check-out', value: attSummary.missingCheckoutDays ?? 0, tone: 'text-orange-600' },
                  { label: 'Worked', value: formatMinutes(attSummary.totalWorkedMinutes), tone: 'text-stone-900' },
                ].map((c) => (
                  <div
                    key={c.label}
                    className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm"
                  >
                    <p className="text-xs font-medium text-stone-500">{c.label}</p>
                    <p className={`mt-1 text-xl font-bold ${c.tone}`}>{c.value}</p>
                  </div>
                ))}
              </div>
            )}

            <AttendanceHistoryPanel
              mode="self"
              records={attRecords}
              pagination={attPagination}
              loading={attLoading}
              error={attError}
              filters={attFilters}
              onFiltersChange={setAttFilters}
              summaryMonth={currentMonth}
            />
          </div>
        )}

        {activeTab === 'leaves' && (
          <LeaveRequestsTable
            mode="self"
            actor={user}
            leaves={leaves}
            pagination={leavePagination}
            loading={leaveLoading}
            busy={busy}
            error={leaveError}
            filters={leaveFilters}
            onFiltersChange={setLeaveFilters}
            onCancel={handleCancelLeave}
            emptyMessage="You have not submitted any leave requests matching these filters."
            headerAction={
              <button
                type="button"
                disabled={busy}
                onClick={() => setApplyModalOpen(true)}
                className="rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
              >
                + Apply for Leave
              </button>
            }
          />
        )}
      </div>

      <LeaveFormModal
        open={applyModalOpen}
        busy={busy}
        onClose={() => setApplyModalOpen(false)}
        onSubmit={handleSubmitLeave}
      />

      {checkoutConfirmOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
            <h3 className="text-lg font-bold text-stone-900">Confirm Check-out</h3>
            <p className="mt-2 text-sm text-stone-600">
              Record your check-out time now (IST) for {todayIst}?
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setCheckoutConfirmOpen(false)}
                className="rounded-lg border border-stone-300 px-4 py-2 text-sm text-stone-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleSelfCheckOut}
                className="rounded-lg bg-sky-700 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
              >
                {busy ? 'Saving…' : 'Confirm Check-out'}
              </button>
            </div>
          </div>
        </div>
      )}
    </StaffLayout>
  );
}
