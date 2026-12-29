import { useCallback, useEffect, useState } from 'react';
import { formatInr } from '../components/DishCard.jsx';
import StaffLayout from '../components/StaffLayout.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { apiDownloadBlob, apiFetch, getAccessToken } from '../utils/api.js';
import { createStaffSocket } from '../utils/socket.js';

const STATUS_BADGE = {
  AVAILABLE: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  OCCUPIED: 'bg-amber-50 text-amber-800 border-amber-300',
  INACTIVE: 'bg-stone-200 text-stone-700 border-stone-300',
};

const EMPTY_TABLE_FORM = { number: '', label: '', seats: '4' };

export default function TablesManagementPage() {
  const { user } = useAuth();
  const canManage = user?.role === 'OWNER' || user?.role === 'RECEPTIONIST';

  const [tables, setTables] = useState([]);
  const [waiters, setWaiters] = useState([]);
  const [pendingOrders, setPendingOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [liveConnected, setLiveConnected] = useState(false);

  // Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [pendingOnly, setPendingOnly] = useState(false);

  // Notices
  const [notice, setNotice] = useState({ type: '', text: '' });
  const [busyKey, setBusyKey] = useState(null);

  // Modals
  const [tableModal, setTableModal] = useState({ open: false, mode: 'create', id: null });
  const [tableForm, setTableForm] = useState(EMPTY_TABLE_FORM);
  const [tableFormError, setTableFormError] = useState('');

  const [qrModal, setQrModal] = useState({ open: false, data: null, loading: false });
  const [assignModal, setAssignModal] = useState({ open: false, table: null, waiterId: '' });
  const [closeModal, setCloseModal] = useState({ open: false, table: null, rotateQr: false });
  const [rejectModal, setRejectModal] = useState({ open: false, order: null, reason: '' });
  const [statusConfirm, setStatusConfirm] = useState(null); // { table, nextActive }

  const showNotice = useCallback((type, text) => {
    setNotice({ type, text });
  }, []);

  const loadData = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (canManage) params.set('includeInactive', 'true');
      const [tablesRes, waitersRes, pendingRes] = await Promise.all([
        apiFetch(`/api/tables?${params.toString()}`),
        canManage ? apiFetch('/api/tables/waiters/eligible') : Promise.resolve({ waiters: [] }),
        apiFetch('/api/orders/pending'),
      ]);
      setTables(tablesRes.tables || []);
      setWaiters(waitersRes.waiters || []);
      setPendingOrders(pendingRes.orders || []);
    } catch (err) {
      showNotice('error', err.message || 'Unable to load dining tables.');
    } finally {
      setLoading(false);
    }
  }, [canManage, showNotice]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Live Socket.IO updates (authenticated with in-memory JWT token)
  useEffect(() => {
    const token = getAccessToken();
    if (!token) return undefined;

    const socket = createStaffSocket();

    socket.on('connect', () => {
      setLiveConnected(true);
      loadData();
    });
    socket.on('disconnect', () => setLiveConnected(false));

    const refreshOnEvent = () => loadData();
    socket.on('table:status', refreshOnEvent);
    socket.on('session:created', (evt) => {
      showNotice(
        evt.pendingWaiterAssignment ? 'warning' : 'success',
        evt.pendingWaiterAssignment
          ? `New session at Table ${evt.tableNumber} needs manual waiter assignment!`
          : `New guest checked in at Table ${evt.tableNumber} (assigned to ${evt.waiterName}).`
      );
      loadData();
    });
    socket.on('waiter:assignment_pending', (evt) => {
      showNotice(
        'warning',
        `Alert: Table ${evt.tableNumber} is occupied with no eligible waiter assigned.`
      );
      loadData();
    });
    socket.on('waiter:assigned', refreshOnEvent);
    socket.on('session:transferred', refreshOnEvent);
    socket.on('session:closed', refreshOnEvent);
    socket.on('order:created', (evt) => {
      if (evt.status === 'PENDING_APPROVAL') {
        showNotice(
          'warning',
          `New order ${evt.orderNumber} from Table ${evt.tableNumber} is waiting for your approval!`
        );
      }
      loadData();
    });
    socket.on('order:approved', refreshOnEvent);
    socket.on('order:cancelled', refreshOnEvent);
    socket.on('order:status_changed', refreshOnEvent);

    return () => {
      socket.disconnect();
    };
  }, [loadData, showNotice]);

  // Filtered view
  const filteredTables = tables.filter((t) => {
    if (statusFilter !== 'all' && t.status !== statusFilter) return false;
    if (pendingOnly && !t.currentSession?.pendingWaiterAssignment) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      const match =
        `table ${t.number}`.includes(q) ||
        String(t.number).includes(q) ||
        (t.label && t.label.toLowerCase().includes(q)) ||
        (t.currentSession?.waiterName && t.currentSession.waiterName.toLowerCase().includes(q));
      if (!match) return false;
    }
    return true;
  });

  const activeCount = tables.filter((t) => t.active).length;
  const availableCount = tables.filter((t) => t.status === 'AVAILABLE').length;
  const occupiedCount = tables.filter((t) => t.status === 'OCCUPIED').length;
  const pendingCount = tables.filter((t) => t.currentSession?.pendingWaiterAssignment).length;

  // ---------------- Handlers ----------------

  function openCreateTable() {
    const nextNumber =
      tables.length > 0 ? Math.max(...tables.map((t) => t.number)) + 1 : 1;
    setTableFormError('');
    setTableForm({ number: String(nextNumber), label: '', seats: '4' });
    setTableModal({ open: true, mode: 'create', id: null });
  }

  function openEditTable(table) {
    setTableFormError('');
    setTableForm({
      number: String(table.number),
      label: table.label || '',
      seats: String(table.seats),
    });
    setTableModal({ open: true, mode: 'edit', id: table.id });
  }

  async function handleSaveTable(e) {
    e.preventDefault();
    setTableFormError('');
    const num = Number(tableForm.number);
    const seats = Number(tableForm.seats);
    if (!Number.isInteger(num) || num < 1) {
      setTableFormError('Enter a valid table number (1 or higher).');
      return;
    }
    if (!Number.isInteger(seats) || seats < 1 || seats > 30) {
      setTableFormError('Capacity must be between 1 and 30 seats.');
      return;
    }

    setBusyKey('save-table');
    try {
      const payload = {
        number: num,
        label: tableForm.label.trim() || null,
        seats,
      };
      if (tableModal.mode === 'create') {
        await apiFetch('/api/tables', { method: 'POST', body: JSON.stringify(payload) });
        showNotice('success', `Table ${num} created with a secure QR code.`);
      } else {
        await apiFetch(`/api/tables/${tableModal.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        showNotice('success', `Table ${num} updated.`);
      }
      setTableModal({ open: false, mode: 'create', id: null });
      await loadData();
    } catch (err) {
      setTableFormError(err.message || 'Unable to save table.');
    } finally {
      setBusyKey(null);
    }
  }

  async function handleConfirmStatus() {
    if (!statusConfirm) return;
    const { table, nextActive } = statusConfirm;
    setBusyKey(`status-${table.id}`);
    try {
      await apiFetch(`/api/tables/${table.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ active: nextActive }),
      });
      showNotice(
        'success',
        `Table ${table.number} ${nextActive ? 'activated' : 'deactivated'}. Historical records preserved.`
      );
      setStatusConfirm(null);
      await loadData();
    } catch (err) {
      showNotice('error', err.message || 'Unable to update table status.');
      setStatusConfirm(null);
    } finally {
      setBusyKey(null);
    }
  }

  async function handleOpenQr(table) {
    setQrModal({ open: true, data: null, loading: true });
    try {
      const res = await apiFetch(`/api/tables/${table.id}/qr`);
      setQrModal({ open: true, data: res.qr, loading: false });
    } catch (err) {
      setQrModal({ open: false, data: null, loading: false });
      showNotice('error', err.message || 'Unable to load QR code.');
    }
  }

  async function handleDownloadSingleQr(tableId, tableNumber) {
    try {
      await apiDownloadBlob(
        `/api/tables/${tableId}/qr/download`,
        `spice-courtyard-table-${String(tableNumber).padStart(2, '0')}-qr.svg`
      );
      showNotice('success', `Downloaded printable QR code for Table ${tableNumber}.`);
    } catch (err) {
      showNotice('error', err.message || 'Failed to download QR code.');
    }
  }

  async function handleDownloadAllQr() {
    setBusyKey('download-all');
    try {
      await apiDownloadBlob(
        '/api/tables/qr/download-all',
        'spice-courtyard-all-table-qr-codes.zip'
      );
      showNotice('success', 'Downloaded ZIP bundle with all active table QR codes & print sheet.');
    } catch (err) {
      showNotice('error', err.message || 'Failed to download all QR codes.');
    } finally {
      setBusyKey(null);
    }
  }

  async function handleRegenerateQr(tableId) {
    if (
      !window.confirm(
        'Regenerate QR code? The previously printed QR sticker for this table will immediately stop working.'
      )
    ) {
      return;
    }
    setBusyKey(`regen-${tableId}`);
    try {
      const res = await apiFetch(`/api/tables/${tableId}/qr/regenerate`, { method: 'POST' });
      setQrModal({ open: true, data: res.qr, loading: false });
      showNotice('success', `QR code regenerated (v${res.qr.qrVersion}). Previous QR revoked.`);
      await loadData();
    } catch (err) {
      showNotice('error', err.message || 'Failed to regenerate QR code.');
    } finally {
      setBusyKey(null);
    }
  }

  async function handleAssignWaiterSubmit(e) {
    e.preventDefault();
    if (!assignModal.table?.currentSession || !assignModal.waiterId) return;
    setBusyKey('assign-waiter');
    try {
      await apiFetch(`/api/sessions/${assignModal.table.currentSession.id}/assign-waiter`, {
        method: 'POST',
        body: JSON.stringify({ waiterId: Number(assignModal.waiterId) }),
      });
      showNotice('success', `Waiter assigned to Table ${assignModal.table.number}.`);
      setAssignModal({ open: false, table: null, waiterId: '' });
      await loadData();
    } catch (err) {
      showNotice('error', err.message || 'Unable to assign waiter.');
    } finally {
      setBusyKey(null);
    }
  }

  async function handleCloseSessionConfirm() {
    if (!closeModal.table?.currentSession) return;
    setBusyKey('close-session');
    try {
      await apiFetch(`/api/sessions/${closeModal.table.currentSession.id}/close`, {
        method: 'POST',
        body: JSON.stringify({ rotateQr: closeModal.rotateQr }),
      });
      showNotice(
        'success',
        `Session closed for Table ${closeModal.table.number}. Table is now AVAILABLE.`
      );
      setCloseModal({ open: false, table: null, rotateQr: false });
      await loadData();
    } catch (err) {
      showNotice('error', err.message || 'Unable to close session.');
    } finally {
      setBusyKey(null);
    }
  }

  async function handleApproveOrder(order) {
    setBusyKey(`approve-${order.id}`);
    try {
      await apiFetch(`/api/orders/${order.id}/approve`, { method: 'POST' });
      showNotice(
        'success',
        `Order ${order.orderNumber} (Table ${order.tableNumber}) approved and sent to the kitchen!`
      );
      await loadData();
    } catch (err) {
      showNotice('error', err.message || 'Unable to approve order.');
    } finally {
      setBusyKey(null);
    }
  }

  async function handleRejectOrderSubmit(e) {
    e.preventDefault();
    if (!rejectModal.order || rejectModal.reason.trim().length < 3) return;
    setBusyKey(`reject-${rejectModal.order.id}`);
    try {
      await apiFetch(`/api/orders/${rejectModal.order.id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason: rejectModal.reason.trim() }),
      });
      showNotice('success', `Order ${rejectModal.order.orderNumber} rejected.`);
      setRejectModal({ open: false, order: null, reason: '' });
      await loadData();
    } catch (err) {
      showNotice('error', err.message || 'Unable to reject order.');
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <StaffLayout>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold text-stone-900">
                {canManage ? 'Tables & QR Codes' : 'My Assigned Tables'}
              </h1>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                  liveConnected
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-stone-100 text-stone-500 border border-stone-200'
                }`}
              >
                {liveConnected ? 'Live' : 'Connecting'}
              </span>
            </div>
            <p className="mt-1 text-sm text-stone-600">
              {canManage
                ? 'Manage dining tables, print secure QR codes, monitor occupancy, and assign present waiters.'
                : 'Active tables currently assigned to you.'}
            </p>
          </div>
          {canManage && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busyKey === 'download-all'}
                onClick={handleDownloadAllQr}
                className="rounded-xl border border-amber-300 bg-white px-4 py-2 text-sm font-semibold text-amber-800 transition hover:bg-amber-50 disabled:opacity-60"
              >
                {busyKey === 'download-all' ? 'Preparing ZIP…' : 'Download All QR (ZIP)'}
              </button>
              <button
                type="button"
                onClick={openCreateTable}
                className="rounded-xl bg-amber-700 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-amber-800"
              >
                + Add Table
              </button>
            </div>
          )}
        </div>

        {/* Summary Stats */}
        {canManage && (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-medium text-stone-500">Active Tables</p>
              <p className="mt-1 text-2xl font-bold text-stone-900">{activeCount}</p>
            </div>
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4">
              <p className="text-xs font-medium text-emerald-800">Available</p>
              <p className="mt-1 text-2xl font-bold text-emerald-900">{availableCount}</p>
            </div>
            <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
              <p className="text-xs font-medium text-amber-800">Occupied</p>
              <p className="mt-1 text-2xl font-bold text-amber-900">{occupiedCount}</p>
            </div>
            <div
              className={`rounded-2xl border p-4 ${
                pendingCount > 0
                  ? 'border-red-300 bg-red-50'
                  : 'border-stone-200 bg-white'
              }`}
            >
              <p className={`text-xs font-medium ${pendingCount > 0 ? 'text-red-800' : 'text-stone-500'}`}>
                Pending Waiter
              </p>
              <p className={`mt-1 text-2xl font-bold ${pendingCount > 0 ? 'text-red-900' : 'text-stone-900'}`}>
                {pendingCount}
              </p>
            </div>
          </div>
        )}

        {/* Pending Order Approvals Queue */}
        {pendingOrders.length > 0 && (
          <section className="rounded-2xl border-2 border-amber-400 bg-amber-50 p-5 shadow-sm">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-amber-950">
                Pending Order Approvals ({pendingOrders.length})
              </h2>
              <span className="rounded-full bg-amber-200 px-2.5 py-0.5 text-[11px] font-semibold text-amber-950">
                Action Required
              </span>
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {pendingOrders.map((ord) => (
                <div
                  key={ord.id}
                  className="flex flex-col justify-between rounded-xl border border-amber-200 bg-white p-4 shadow-sm"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-stone-900">
                          Table {ord.tableNumber} · {ord.orderNumber}
                        </p>
                        <p className="text-xs text-stone-500">
                          Guest: {ord.guestName} ·{' '}
                          {new Date(ord.createdAt).toLocaleTimeString('en-IN', {
                            timeZone: 'Asia/Kolkata',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </p>
                      </div>
                      <span className="text-sm font-bold text-amber-800">
                        {formatInr(ord.totals.grandTotal)}
                      </span>
                    </div>

                    <ul className="mt-3 space-y-1 border-t border-stone-100 pt-2 text-xs text-stone-700">
                      {ord.items.map((it) => (
                        <li key={it.id} className="flex justify-between gap-2">
                          <span>
                            <strong>{it.quantity}×</strong> {it.name}
                            {it.notes ? <em className="ml-1 text-stone-500">({it.notes})</em> : null}
                          </span>
                          <span className="shrink-0 font-medium">{formatInr(it.lineTotal)}</span>
                        </li>
                      ))}
                    </ul>
                    {ord.notes && (
                      <p className="mt-2 rounded bg-stone-50 px-2 py-1 text-[11px] text-stone-600 italic">
                        Order note: {ord.notes}
                      </p>
                    )}
                  </div>

                  <div className="mt-4 flex gap-2">
                    <button
                      type="button"
                      disabled={busyKey === `approve-${ord.id}`}
                      onClick={() => handleApproveOrder(ord)}
                      className="flex-1 rounded-xl bg-emerald-700 px-3 py-2 text-xs font-semibold text-white transition hover:bg-emerald-800 disabled:opacity-60"
                    >
                      {busyKey === `approve-${ord.id}`
                        ? 'Approving…'
                        : 'Approve & Send to Kitchen'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setRejectModal({ open: true, order: ord, reason: '' })}
                      className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Pending Waiter Assignment Alert */}
        {canManage && pendingCount > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-300 bg-red-50 px-5 py-4 text-sm text-red-900">
            <div>
              <strong className="font-semibold">
                {pendingCount} occupied table{pendingCount > 1 ? 's require' : ' requires'} a waiter!
              </strong>{' '}
              No eligible present waiter was available during check-in. Assign manually below.
            </div>
            <button
              type="button"
              onClick={() => setPendingOnly((v) => !v)}
              className="rounded-lg bg-red-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-800"
            >
              {pendingOnly ? 'Show All Tables' : 'Filter Pending Only'}
            </button>
          </div>
        )}

        {/* Feedback Banner */}
        {notice.text && (
          <div
            role="status"
            className={`flex items-center justify-between rounded-xl border px-4 py-3 text-sm ${
              notice.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : notice.type === 'warning'
                  ? 'border-amber-300 bg-amber-50 text-amber-900'
                  : 'border-red-200 bg-red-50 text-red-800'
            }`}
          >
            <span>{notice.text}</span>
            <button
              type="button"
              onClick={() => setNotice({ type: '', text: '' })}
              className="ml-4 text-xs font-semibold underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Filter Bar */}
        {canManage && (
          <div className="grid grid-cols-1 gap-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm sm:grid-cols-3">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search table #, label, or waiter…"
              className="rounded-xl border border-stone-300 px-3.5 py-2 text-sm outline-none focus:border-amber-600"
            />
            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-amber-600"
            >
              <option value="all">All Statuses</option>
              <option value="AVAILABLE">Available</option>
              <option value="OCCUPIED">Occupied</option>
              <option value="INACTIVE">Inactive</option>
            </select>
            <label className="flex cursor-pointer items-center gap-2 px-1 text-sm text-stone-700">
              <input
                type="checkbox"
                checked={pendingOnly}
                onChange={(e) => setPendingOnly(e.target.checked)}
                className="h-4 w-4 accent-amber-700"
              />
              Pending waiter assignment only
            </label>
          </div>
        )}

        {/* Table Cards Grid */}
        {loading ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <div key={n} className="h-48 animate-pulse rounded-2xl border border-stone-200 bg-white" />
            ))}
          </div>
        ) : filteredTables.length === 0 ? (
          <div className="rounded-2xl border border-stone-200 bg-white p-10 text-center text-sm text-stone-500">
            {canManage
              ? 'No tables match your current filters.'
              : 'No guest tables are currently assigned to you.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filteredTables.map((table) => {
              const s = table.currentSession;
              return (
                <article
                  key={table.id}
                  className={`flex flex-col rounded-2xl border bg-white p-5 shadow-sm transition ${
                    s?.pendingWaiterAssignment
                      ? 'border-red-300 ring-1 ring-red-200'
                      : table.active
                        ? 'border-stone-200'
                        : 'border-stone-200 bg-stone-50/75 opacity-80'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h2 className="text-lg font-bold text-stone-900">
                        Table {table.number}
                      </h2>
                      <p className="text-xs text-stone-500">
                        {table.label ? `${table.label} · ` : ''}
                        {table.seats} seats · QR v{table.qrVersion}
                      </p>
                    </div>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                        STATUS_BADGE[table.status] || 'bg-stone-100 text-stone-700'
                      }`}
                    >
                      {table.status}
                    </span>
                  </div>

                  {/* Active Session Details */}
                  {s ? (
                    <div className="mt-4 space-y-1.5 rounded-xl bg-amber-50/70 p-3 text-xs text-stone-700">
                      <p>
                        <span className="font-semibold text-stone-900">Guest:</span> {s.guestName}
                        {s.guestPhone ? ` (${s.guestPhone})` : ''}
                      </p>
                      <p>
                        <span className="font-semibold text-stone-900">Waiter:</span>{' '}
                        {s.waiterName ? (
                          s.waiterName
                        ) : (
                          <span className="font-semibold text-red-700">
                            Pending assignment!
                          </span>
                        )}
                      </p>
                      <p className="text-stone-500">
                        Since{' '}
                        {new Date(s.openedAt).toLocaleTimeString('en-IN', {
                          timeZone: 'Asia/Kolkata',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </p>
                    </div>
                  ) : (
                    <div className="mt-4 rounded-xl bg-stone-50 p-3 text-xs text-stone-500">
                      {table.active ? 'Ready for next guest check-in.' : 'Table is deactivated.'}
                    </div>
                  )}

                  {/* Actions */}
                  <div className="mt-auto flex flex-wrap gap-2 pt-4">
                    {canManage && table.active && (
                      <button
                        type="button"
                        onClick={() => handleOpenQr(table)}
                        className="rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-800"
                      >
                        QR Code
                      </button>
                    )}

                    {canManage && s && (
                      <button
                        type="button"
                        onClick={() =>
                          setAssignModal({
                            open: true,
                            table,
                            waiterId: s.waiterId ? String(s.waiterId) : '',
                          })
                        }
                        className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                      >
                        {s.waiterId ? 'Reassign' : 'Assign Waiter'}
                      </button>
                    )}

                    {s && (
                      <button
                        type="button"
                        onClick={() =>
                          setCloseModal({ open: true, table, rotateQr: false })
                        }
                        className="rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100"
                      >
                        Close Session
                      </button>
                    )}

                    {canManage && (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditTable(table)}
                          className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-100"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setStatusConfirm({ table, nextActive: !table.active })
                          }
                          className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
                            table.active
                              ? 'border-red-200 text-red-700 hover:bg-red-50'
                              : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                          }`}
                        >
                          {table.active ? 'Deactivate' : 'Activate'}
                        </button>
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Add/Edit Table Modal */}
      {tableModal.open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-bold text-stone-900">
              {tableModal.mode === 'create' ? 'Add Dining Table' : 'Edit Dining Table'}
            </h2>
            {tableFormError && (
              <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {tableFormError}
              </div>
            )}
            <form onSubmit={handleSaveTable} className="mt-4 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    Table Number *
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={999}
                    required
                    value={tableForm.number}
                    onChange={(e) => setTableForm((f) => ({ ...f, number: e.target.value }))}
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    Capacity (Seats) *
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    required
                    value={tableForm.seats}
                    onChange={(e) => setTableForm((f) => ({ ...f, seats: e.target.value }))}
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  Label / Area (optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Window Corner, Courtyard"
                  value={tableForm.label}
                  onChange={(e) => setTableForm((f) => ({ ...f, label: e.target.value }))}
                  className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setTableModal({ open: false, mode: 'create', id: null })}
                  className="rounded-xl border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyKey === 'save-table'}
                  className="rounded-xl bg-amber-700 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-800 disabled:opacity-60"
                >
                  {busyKey === 'save-table' ? 'Saving…' : 'Save Table'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* QR Code Preview Modal */}
      {qrModal.open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-xl">
            {qrModal.loading || !qrModal.data ? (
              <p className="py-10 text-sm text-stone-500">Generating QR preview…</p>
            ) : (
              <>
                <p className="text-xs font-semibold tracking-wider text-amber-700 uppercase">
                  {qrModal.data.restaurantName}
                </p>
                <h2 className="mt-1 text-xl font-bold text-stone-900">
                  Table {qrModal.data.tableNumber}
                </h2>
                <p className="text-xs text-stone-500">
                  {qrModal.data.label ? `${qrModal.data.label} · ` : ''}
                  {qrModal.data.seats} seats · Version {qrModal.data.qrVersion}
                </p>

                <img
                  src={qrModal.data.qrDataUrl}
                  alt={`QR Code for Table ${qrModal.data.tableNumber}`}
                  className="mx-auto mt-4 h-56 w-56 rounded-xl border border-stone-200 p-2"
                />

                <p className="mt-3 text-[11px] text-stone-500">
                  Scan to open guest check-in page. Keep old QR stickers revoked after regeneration.
                </p>

                <div className="mt-5 flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      handleDownloadSingleQr(qrModal.data.tableId, qrModal.data.tableNumber)
                    }
                    className="w-full rounded-xl bg-amber-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-amber-800"
                  >
                    Download Printable QR (SVG)
                  </button>
                  <button
                    type="button"
                    disabled={busyKey === `regen-${qrModal.data.tableId}`}
                    onClick={() => handleRegenerateQr(qrModal.data.tableId)}
                    className="w-full rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-xs font-semibold text-red-700 hover:bg-red-100"
                  >
                    Regenerate &amp; Revoke Previous QR
                  </button>
                  <button
                    type="button"
                    onClick={() => setQrModal({ open: false, data: null, loading: false })}
                    className="w-full rounded-xl border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700"
                  >
                    Close
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Manual Waiter Assignment Modal */}
      {assignModal.open && assignModal.table && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-bold text-stone-900">
              Assign Waiter — Table {assignModal.table.number}
            </h2>
            <p className="mt-1 text-xs text-stone-500">
              Only active waiters marked PRESENT today (IST) can be assigned.
            </p>
            {waiters.length === 0 ? (
              <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                No waiters are currently marked PRESENT today. Mark waiter attendance before
                assigning.
              </div>
            ) : (
              <form onSubmit={handleAssignWaiterSubmit} className="mt-4 space-y-4">
                <select
                  required
                  value={assignModal.waiterId}
                  onChange={(e) => setAssignModal((m) => ({ ...m, waiterId: e.target.value }))}
                  className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-amber-600"
                >
                  <option value="">Select eligible waiter…</option>
                  {waiters.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name} ({w.openTablesCount} open table{w.openTablesCount === 1 ? '' : 's'})
                    </option>
                  ))}
                </select>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setAssignModal({ open: false, table: null, waiterId: '' })}
                    className="rounded-xl border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={busyKey === 'assign-waiter'}
                    className="rounded-xl bg-amber-700 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-800"
                  >
                    Save Assignment
                  </button>
                </div>
              </form>
            )}
            {waiters.length === 0 && (
              <div className="mt-4 flex justify-end">
                <button
                  type="button"
                  onClick={() => setAssignModal({ open: false, table: null, waiterId: '' })}
                  className="rounded-xl border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700"
                >
                  Close
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Close Session Modal */}
      {closeModal.open && closeModal.table && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-bold text-stone-900">
              Close Session — Table {closeModal.table.number}?
            </h2>
            <p className="mt-2 text-sm text-stone-600">
              The guest&apos;s session token will expire immediately and Table{' '}
              {closeModal.table.number} will become AVAILABLE. Historical records are preserved.
            </p>
            {canManage && (
              <label className="mt-4 flex cursor-pointer items-center gap-2 text-xs text-stone-700">
                <input
                  type="checkbox"
                  checked={closeModal.rotateQr}
                  onChange={(e) => setCloseModal((m) => ({ ...m, rotateQr: e.target.checked }))}
                  className="h-4 w-4 accent-amber-700"
                />
                Also rotate/revoke table QR code after closing
              </label>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCloseModal({ open: false, table: null, rotateQr: false })}
                className="rounded-xl border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyKey === 'close-session'}
                onClick={handleCloseSessionConfirm}
                className="rounded-xl bg-amber-700 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-800"
              >
                Close Session
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reject Pending Order Modal */}
      {rejectModal.open && rejectModal.order && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <form
            onSubmit={handleRejectOrderSubmit}
            className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl"
          >
            <h2 className="text-lg font-bold text-stone-900">
              Reject {rejectModal.order.orderNumber}?
            </h2>
            <p className="mt-1 text-xs text-stone-500">
              Provide a reason for rejecting Table {rejectModal.order.tableNumber}&apos;s pending order.
            </p>
            <textarea
              required
              minLength={3}
              maxLength={300}
              rows={3}
              value={rejectModal.reason}
              onChange={(e) => setRejectModal((m) => ({ ...m, reason: e.target.value }))}
              placeholder="Reason (required)"
              className="mt-3 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectModal({ open: false, order: null, reason: '' })}
                className="rounded-xl border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyKey === `reject-${rejectModal.order.id}`}
                className="rounded-xl bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-60"
              >
                Confirm Reject
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Activate / Deactivate Table Modal */}
      {statusConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-bold text-stone-900">
              {statusConfirm.nextActive ? 'Activate' : 'Deactivate'} Table{' '}
              {statusConfirm.table.number}?
            </h2>
            <p className="mt-2 text-sm text-stone-600">
              {statusConfirm.nextActive
                ? 'This table and its QR code will become active for guests again.'
                : 'Occupied tables cannot be deactivated. Deactivating preserves all historical sessions and bills.'}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setStatusConfirm(null)}
                className="rounded-xl border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(busyKey)}
                onClick={handleConfirmStatus}
                className={`rounded-xl px-4 py-2 text-sm font-semibold text-white ${
                  statusConfirm.nextActive
                    ? 'bg-emerald-700 hover:bg-emerald-800'
                    : 'bg-red-700 hover:bg-red-800'
                }`}
              >
                {statusConfirm.nextActive ? 'Confirm Activate' : 'Confirm Deactivate'}
              </button>
            </div>
          </div>
        </div>
      )}
    </StaffLayout>
  );
}

