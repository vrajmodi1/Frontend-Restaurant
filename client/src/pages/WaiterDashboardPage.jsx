import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { formatInr } from '../components/DishCard.jsx';
import StaffLayout from '../components/StaffLayout.jsx';
import { EmptyState, Modal, SkeletonGrid, StatusBadge, useToast } from '../components/ui/index.js';
import { useAuth } from '../context/AuthContext.jsx';
import { apiFetch, getAccessToken } from '../utils/api.js';
import { createStaffSocket } from '../utils/socket.js';
import { playAlertChime } from '../utils/sound.js';

export default function WaiterDashboardPage() {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [data, setData] = useState({ tables: [], readyOrders: [], recentAlerts: [] });
  const [pendingOrders, setPendingOrders] = useState([]);
  const [liveAlerts, setLiveAlerts] = useState([]);
  const [dismissedRecentIds, setDismissedRecentIds] = useState(() => new Set());

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [liveConnected, setLiveConnected] = useState(false);
  const [busyId, setBusyId] = useState(null);

  // Reject pending order modal state
  const [rejectModal, setRejectModal] = useState({ open: false, order: null, reason: '', error: '' });

  // Prevent duplicate rapid clicks or duplicate socket alert insertions
  const inFlightActionsRef = useRef(new Set());
  const recentSocketEventsRef = useRef(new Map());

  const loadDashboard = useCallback(async () => {
    setLoadError('');
    try {
      const [dash, pending] = await Promise.all([
        apiFetch('/api/orders/waiter'),
        apiFetch('/api/orders/pending'),
      ]);
      setData({
        tables: dash?.tables || [],
        readyOrders: dash?.readyOrders || [],
        recentAlerts: dash?.recentAlerts || [],
      });
      setPendingOrders(pending?.orders || []);
    } catch (err) {
      setLoadError(err?.message || 'Unable to load waiter dashboard.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  // Live Socket.IO notifications (assigned waiter rooms only)
  useEffect(() => {
    const token = getAccessToken();
    if (!token) return undefined;

    const socket = createStaffSocket();

    const shouldHandleEvent = (key) => {
      const now = Date.now();
      const prev = recentSocketEventsRef.current.get(key);
      if (prev && now - prev < 500) return false;
      recentSocketEventsRef.current.set(key, now);
      return true;
    };

    const pushLiveAlert = (alert) => {
      setLiveAlerts((prev) => [alert, ...prev.slice(0, 7)]);
    };

    const onConnect = () => {
      setLiveConnected(true);
      loadDashboard();
    };
    const onDisconnect = () => setLiveConnected(false);

    const onOrderReady = (evt) => {
      if (!shouldHandleEvent(`ready-${evt.orderId}`)) return;
      playAlertChime('ready');
      const text = `Food READY for Table ${evt.tableNumber} (${evt.orderNumber})!`;
      pushLiveAlert({
        id: `ready-${evt.orderId}-${Date.now()}`,
        kind: 'READY',
        status: 'READY',
        text,
        at: new Date().toISOString(),
      });
      showToast({ variant: 'success', title: 'Ready to Serve', message: text });
      loadDashboard();
    };

    const onOrderApproved = (evt) => {
      if (!shouldHandleEvent(`approved-${evt.orderId}`)) return;
      playAlertChime('info');
      pushLiveAlert({
        id: `app-${evt.orderId}-${Date.now()}`,
        kind: 'ORDER',
        status: 'WAITING',
        text: `Order ${evt.orderNumber} for Table ${evt.tableNumber} sent to kitchen.`,
        at: new Date().toISOString(),
      });
      loadDashboard();
    };

    const onOrderCreated = (evt) => {
      if (!shouldHandleEvent(`created-${evt.orderId}`)) return;
      playAlertChime('urgent');
      const text =
        evt.status === 'PENDING_APPROVAL'
          ? `New order ${evt.orderNumber} at Table ${evt.tableNumber} needs approval!`
          : `New order ${evt.orderNumber} at Table ${evt.tableNumber} sent to kitchen.`;
      pushLiveAlert({
        id: `new-${evt.orderId}-${Date.now()}`,
        kind: 'ORDER',
        status: evt.status || 'PENDING_APPROVAL',
        text,
        at: new Date().toISOString(),
      });
      if (evt.status === 'PENDING_APPROVAL') {
        showToast({ variant: 'warning', title: 'Pending Approval', message: text });
      }
      loadDashboard();
    };

    const onWaiterCall = (evt) => {
      if (!shouldHandleEvent(`call-${evt.sessionId}-${evt.at || ''}`)) return;
      playAlertChime('urgent');
      const text = `Table ${evt.tableNumber} called for assistance${evt.note ? `: "${evt.note}"` : '!'}`;
      pushLiveAlert({
        id: `call-${evt.sessionId}-${Date.now()}`,
        kind: 'CALL',
        status: 'OCCUPIED',
        text,
        at: evt.at || new Date().toISOString(),
      });
      showToast({ variant: 'warning', title: 'Guest Call', message: text });
      loadDashboard();
    };

    const onBillRequested = (evt) => {
      if (!shouldHandleEvent(`bill-${evt.sessionId}-${evt.at || ''}`)) return;
      playAlertChime('urgent');
      const text = `Table ${evt.tableNumber} requested the bill!`;
      pushLiveAlert({
        id: `bill-${evt.sessionId}-${Date.now()}`,
        kind: 'BILL',
        status: 'BILL_REQUESTED',
        text,
        at: evt.at || new Date().toISOString(),
      });
      showToast({ variant: 'warning', title: 'Bill Requested', message: text });
      loadDashboard();
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('order:ready', onOrderReady);
    socket.on('order:approved', onOrderApproved);
    socket.on('order:created', onOrderCreated);
    socket.on('waiter:call', onWaiterCall);
    socket.on('bill:requested', onBillRequested);
    socket.on('order:status_changed', loadDashboard);
    socket.on('order:cancelled', loadDashboard);
    socket.on('waiter:assigned', loadDashboard);
    socket.on('session:closed', loadDashboard);

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('order:ready', onOrderReady);
      socket.off('order:approved', onOrderApproved);
      socket.off('order:created', onOrderCreated);
      socket.off('waiter:call', onWaiterCall);
      socket.off('bill:requested', onBillRequested);
      socket.off('order:status_changed', loadDashboard);
      socket.off('order:cancelled', loadDashboard);
      socket.off('waiter:assigned', loadDashboard);
      socket.off('session:closed', loadDashboard);
      socket.disconnect();
    };
  }, [loadDashboard, showToast]);

  async function handleMarkServed(order) {
    const key = `serve-${order.id}`;
    if (inFlightActionsRef.current.has(key)) return;
    inFlightActionsRef.current.add(key);
    setBusyId(key);
    try {
      await apiFetch(`/api/orders/${order.id}/mark-served`, { method: 'POST' });
      showToast({
        variant: 'success',
        title: 'Order Served',
        message: `Marked ${order.orderNumber} (Table ${order.tableNumber}) as SERVED.`,
      });
      await loadDashboard();
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Action Failed',
        message: err?.message || 'Unable to mark order served.',
      });
    } finally {
      inFlightActionsRef.current.delete(key);
      setBusyId(null);
    }
  }

  async function handleApproveOrder(order) {
    const key = `app-${order.id}`;
    if (inFlightActionsRef.current.has(key)) return;
    inFlightActionsRef.current.add(key);
    setBusyId(key);
    try {
      await apiFetch(`/api/orders/${order.id}/approve`, { method: 'POST' });
      showToast({
        variant: 'success',
        title: 'Order Approved',
        message: `Approved ${order.orderNumber} for Table ${order.tableNumber}.`,
      });
      await loadDashboard();
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Approval Failed',
        message: err?.message || 'Unable to approve order.',
      });
    } finally {
      inFlightActionsRef.current.delete(key);
      setBusyId(null);
    }
  }

  async function handleRejectOrderSubmit(e) {
    e.preventDefault();
    const order = rejectModal.order;
    if (!order) return;
    const trimmed = rejectModal.reason.trim();
    if (trimmed.length < 3 || trimmed.length > 300) {
      setRejectModal((m) => ({
        ...m,
        error: 'Rejection reason must be between 3 and 300 characters.',
      }));
      return;
    }

    const key = `rej-${order.id}`;
    if (inFlightActionsRef.current.has(key)) return;
    inFlightActionsRef.current.add(key);
    setBusyId(key);
    setRejectModal((m) => ({ ...m, error: '' }));

    try {
      await apiFetch(`/api/orders/${order.id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason: trimmed }),
      });
      setRejectModal({ open: false, order: null, reason: '', error: '' });
      showToast({
        variant: 'info',
        title: 'Order Rejected',
        message: `Rejected ${order.orderNumber} for Table ${order.tableNumber}.`,
      });
      await loadDashboard();
    } catch (err) {
      const msg = err?.message || 'Unable to reject order.';
      setRejectModal((m) => ({ ...m, error: msg }));
      showToast({ variant: 'error', title: 'Rejection Failed', message: msg });
    } finally {
      inFlightActionsRef.current.delete(key);
      setBusyId(null);
    }
  }

  const visibleRecentAlerts = useMemo(
    () => (data.recentAlerts || []).filter((a) => !dismissedRecentIds.has(a.id)),
    [data.recentAlerts, dismissedRecentIds]
  );

  const billRequestedTables = useMemo(
    () => (data.tables || []).filter((t) => t.billRequested),
    [data.tables]
  );

  return (
    <StaffLayout>
      <div className="space-y-6">
        {/* Header & Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold text-stone-900">Waiter Station</h1>
              <StatusBadge
                variant={liveConnected ? 'success' : 'neutral'}
                label={liveConnected ? 'Live' : 'Connecting'}
                size="sm"
                dot
              />
            </div>
            <p className="mt-0.5 text-sm text-stone-600">
              Assigned tables &amp; live alerts for {user?.name}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link to="/staff/billing" className="staff-btn staff-btn-secondary min-h-[42px] text-xs">
              Billing &amp; Cash
            </Link>
            <button
              type="button"
              onClick={loadDashboard}
              className="staff-btn staff-btn-secondary min-h-[42px] text-xs"
            >
              Refresh
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="staff-card p-4">
            <p className="text-xs font-medium text-stone-500">Assigned Tables</p>
            <p className="mt-1 text-2xl font-bold text-stone-900">{data.tables.length}</p>
          </div>
          <div className="staff-card border-emerald-200 bg-emerald-50/50 p-4">
            <p className="text-xs font-medium text-emerald-800">Ready to Serve</p>
            <p className="mt-1 text-2xl font-bold text-emerald-950">{data.readyOrders.length}</p>
          </div>
          <div className="staff-card border-amber-200 bg-amber-50/60 p-4">
            <p className="text-xs font-medium text-amber-900">Pending Approval</p>
            <p className="mt-1 text-2xl font-bold text-amber-950">{pendingOrders.length}</p>
          </div>
          <div className="staff-card border-purple-200 bg-purple-50/50 p-4">
            <p className="text-xs font-medium text-purple-900">Bill Requested</p>
            <p className="mt-1 text-2xl font-bold text-purple-950">{billRequestedTables.length}</p>
          </div>
        </div>

        {loadError && (
          <div
            role="alert"
            className="staff-card flex flex-wrap items-center justify-between gap-3 border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
          >
            <span>{loadError}</span>
            <button type="button" onClick={loadDashboard} className="staff-btn staff-btn-secondary text-xs">
              Retry
            </button>
          </div>
        )}

        {/* BILL REQUESTS PROMINENT BANNER */}
        {billRequestedTables.length > 0 && (
          <section
            aria-label="Bill requests"
            className="rounded-2xl border-2 border-purple-300 bg-purple-50/80 p-5 shadow-sm"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-purple-950">
                  Bill Requested ({billRequestedTables.length})
                </h2>
                <p className="mt-0.5 text-xs text-purple-900">
                  {billRequestedTables
                    .map((t) => `Table ${t.tableNumber} (${t.guestName})`)
                    .join(' · ')}
                </p>
              </div>
              <Link to="/staff/billing" className="staff-btn staff-btn-primary min-h-[44px] text-xs">
                Open Billing Workflow →
              </Link>
            </div>
          </section>
        )}

        {/* READY TO SERVE */}
        {data.readyOrders.length > 0 && (
          <section className="rounded-2xl border-2 border-emerald-400 bg-emerald-50 p-5 shadow-sm">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-emerald-950">
                Ready to Serve ({data.readyOrders.length})
              </h2>
              <StatusBadge status="READY" size="sm" dot />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {data.readyOrders.map((ord) => (
                <div key={ord.id} className="rounded-xl border border-emerald-200 bg-white p-4 shadow-sm">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-base font-bold text-stone-900">Table {ord.tableNumber}</p>
                      <p className="font-mono text-xs text-stone-500">
                        {ord.orderNumber} · {ord.guestName}
                      </p>
                    </div>
                    <StatusBadge status="READY" size="sm" />
                  </div>
                  <ul className="mt-2.5 space-y-1 text-xs text-stone-700">
                    {ord.items.map((it) => (
                      <li key={it.id}>
                        <strong>{it.quantity}×</strong> {it.name}
                      </li>
                    ))}
                  </ul>
                  <button
                    type="button"
                    disabled={busyId === `serve-${ord.id}`}
                    onClick={() => handleMarkServed(ord)}
                    className="staff-btn staff-btn-success mt-3 min-h-[44px] w-full text-sm font-bold"
                  >
                    {busyId === `serve-${ord.id}` ? 'Updating…' : 'Mark Served'}
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* PENDING APPROVALS FOR ASSIGNED TABLES */}
        {pendingOrders.length > 0 && (
          <section className="rounded-2xl border-2 border-amber-400 bg-amber-50 p-5 shadow-sm">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-amber-950">
                Pending Approval ({pendingOrders.length})
              </h2>
              <StatusBadge status="PENDING_APPROVAL" size="sm" dot />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {pendingOrders.map((ord) => {
                const approving = busyId === `app-${ord.id}`;
                const rejecting = busyId === `rej-${ord.id}`;
                return (
                  <div key={ord.id} className="flex flex-col justify-between rounded-xl border border-amber-200 bg-white p-4">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-bold text-stone-900">
                            Table {ord.tableNumber} · {ord.orderNumber}
                          </p>
                          <p className="text-xs text-stone-500">Guest: {ord.guestName}</p>
                        </div>
                        <span className="text-sm font-bold text-amber-800">
                          {formatInr(ord.totals?.grandTotal)}
                        </span>
                      </div>
                      <ul className="mt-2 space-y-1 text-xs text-stone-700">
                        {ord.items.map((it) => (
                          <li key={it.id}>
                            <strong>{it.quantity}×</strong> {it.name}
                          </li>
                        ))}
                      </ul>
                      {ord.notes && (
                        <p className="mt-2 rounded-lg bg-amber-50 px-2.5 py-1 text-[11px] text-amber-950 italic">
                          Note: {ord.notes}
                        </p>
                      )}
                    </div>

                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={approving || rejecting}
                        onClick={() => handleApproveOrder(ord)}
                        className="staff-btn staff-btn-primary min-h-[44px] flex-1 text-xs"
                      >
                        {approving ? 'Approving…' : 'Approve & Send to Kitchen'}
                      </button>
                      <button
                        type="button"
                        disabled={approving || rejecting}
                        onClick={() =>
                          setRejectModal({ open: true, order: ord, reason: '', error: '' })
                        }
                        className="staff-btn min-h-[44px] border border-red-200 bg-red-50 px-3 text-xs font-semibold text-red-700 hover:bg-red-100"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* LIVE & RECENT ALERTS (DISMISSIBLE) */}
        {(liveAlerts.length > 0 || visibleRecentAlerts.length > 0) && (
          <section className="staff-card p-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-stone-900">Alerts &amp; Guest Calls</h2>
              {liveAlerts.length > 0 && (
                <button
                  type="button"
                  onClick={() => setLiveAlerts([])}
                  className="text-xs font-semibold text-stone-500 hover:text-stone-900 hover:underline"
                >
                  Clear live alerts
                </button>
              )}
            </div>
            <ul className="space-y-1.5 text-xs text-stone-700">
              {liveAlerts.map((a) => (
                <li
                  key={a.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 font-medium text-amber-950"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <StatusBadge status={a.status || 'OCCUPIED'} label={a.kind} size="sm" />
                    <span className="truncate">{a.text}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="text-[10px] text-amber-800">
                      {new Date(a.at).toLocaleTimeString('en-IN', {
                        timeZone: 'Asia/Kolkata',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    <button
                      type="button"
                      aria-label="Dismiss live alert"
                      onClick={() => setLiveAlerts((prev) => prev.filter((item) => item.id !== a.id))}
                      className="inline-flex h-6 w-6 items-center justify-center rounded-md text-amber-900 hover:bg-amber-200/70"
                    >
                      <span aria-hidden="true">×</span>
                    </button>
                  </div>
                </li>
              ))}
              {visibleRecentAlerts.slice(0, 6).map((a) => (
                <li
                  key={a.id}
                  className="flex items-center justify-between gap-2 rounded-xl bg-stone-50 px-3 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <StatusBadge
                      status={a.type === 'BILL_REQUESTED' ? 'BILL_REQUESTED' : 'OCCUPIED'}
                      label={a.type === 'BILL_REQUESTED' ? 'BILL' : 'CALL'}
                      size="sm"
                    />
                    <span className="truncate">
                      {a.type === 'BILL_REQUESTED'
                        ? `Table ${a.tableNumber} requested the bill`
                        : `Table ${a.tableNumber} called for waiter${a.note ? `: "${a.note}"` : ''}`}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="text-[10px] text-stone-500">
                      {new Date(a.at).toLocaleTimeString('en-IN', {
                        timeZone: 'Asia/Kolkata',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    <button
                      type="button"
                      aria-label="Dismiss recent alert"
                      onClick={() =>
                        setDismissedRecentIds((prev) => new Set([...prev, a.id]))
                      }
                      className="inline-flex h-6 w-6 items-center justify-center rounded-md text-stone-500 hover:bg-stone-200 hover:text-stone-800"
                    >
                      <span aria-hidden="true">×</span>
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* ASSIGNED TABLES */}
        <section>
          <h2 className="mb-3 text-base font-bold text-stone-900">
            Assigned Tables ({data.tables.length})
          </h2>
          {loading ? (
            <SkeletonGrid variant="cards" count={4} columns={2} label="Loading assigned tables" />
          ) : data.tables.length === 0 ? (
            <EmptyState
              title="No active guest tables assigned"
              description="Guest tables assigned to your shift will appear here with live order updates."
              actionLabel="Refresh"
              onAction={loadDashboard}
            />
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {data.tables.map((t) => (
                <article
                  key={t.sessionId}
                  className={`staff-card p-5 ${
                    t.billRequested ? 'border-purple-300 ring-2 ring-purple-200/70' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-lg font-bold text-stone-900">
                        Table {t.tableNumber}
                        {t.tableLabel ? (
                          <span className="ml-1.5 text-xs font-medium text-stone-500">
                            · {t.tableLabel}
                          </span>
                        ) : null}
                      </h3>
                      <p className="text-xs text-stone-500">
                        Guest: {t.guestName} · {t.activeOrderCount} active order
                        {t.activeOrderCount === 1 ? '' : 's'}
                      </p>
                    </div>
                    <StatusBadge
                      status={t.billRequested ? 'BILL_REQUESTED' : 'OCCUPIED'}
                      label={t.billRequested ? 'Bill Requested' : 'OCCUPIED'}
                      dot
                    />
                  </div>

                  {t.billRequested && (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-purple-200 bg-purple-50 px-3 py-2 text-xs text-purple-950">
                      <span className="font-semibold">Guest requested the bill</span>
                      <Link
                        to="/staff/billing"
                        className="font-bold text-purple-800 underline underline-offset-2 hover:text-purple-950"
                      >
                        Go to Billing →
                      </Link>
                    </div>
                  )}

                  {t.orders.length > 0 ? (
                    <ul className="mt-3 space-y-2 border-t border-stone-100 pt-3 text-xs">
                      {t.orders.map((ord) => (
                        <li
                          key={ord.id}
                          className="flex items-center justify-between gap-2 rounded-xl bg-stone-50 px-3 py-2"
                        >
                          <div className="min-w-0">
                            <p className="font-mono font-semibold text-stone-900">
                              {ord.orderNumber}
                            </p>
                            <p className="truncate text-stone-600">
                              {ord.items.map((it) => `${it.quantity}× ${it.name}`).join(', ')}
                            </p>
                          </div>
                          <StatusBadge
                            status={ord.status}
                            label={ord.statusLabel || ord.status}
                            size="sm"
                          />
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-3 rounded-xl bg-stone-50 px-3 py-2 text-xs text-stone-500">
                      Guest checked in — no orders placed yet.
                    </p>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Reject Pending Order Modal */}
      <Modal
        open={rejectModal.open}
        onClose={() => {
          if (!busyId) setRejectModal({ open: false, order: null, reason: '', error: '' });
        }}
        title={rejectModal.order ? `Reject ${rejectModal.order.orderNumber}` : 'Reject Order'}
        subtitle={
          rejectModal.order
            ? `Provide a reason for rejecting Table ${rejectModal.order.tableNumber}'s pending order.`
            : ''
        }
        size="sm"
        busy={Boolean(busyId)}
        footer={
          <>
            <button
              type="button"
              disabled={Boolean(busyId)}
              onClick={() => setRejectModal({ open: false, order: null, reason: '', error: '' })}
              className="staff-btn staff-btn-secondary"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={Boolean(busyId)}
              onClick={handleRejectOrderSubmit}
              className="staff-btn staff-btn-danger"
            >
              {busyId ? 'Rejecting…' : 'Confirm Reject'}
            </button>
          </>
        }
      >
        <form id="waiter-reject-order-form" onSubmit={handleRejectOrderSubmit} className="space-y-3">
          {rejectModal.error && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800"
            >
              {rejectModal.error}
            </div>
          )}
          <div>
            <label
              htmlFor="waiter-reject-reason"
              className="mb-1 block text-xs font-semibold text-stone-700"
            >
              Reason (required, 3–300 characters) *
            </label>
            <textarea
              id="waiter-reject-reason"
              required
              minLength={3}
              maxLength={300}
              rows={3}
              value={rejectModal.reason}
              onChange={(e) =>
                setRejectModal((m) => ({ ...m, reason: e.target.value, error: '' }))
              }
              placeholder="e.g. Dish unavailable or duplicate guest request"
              className="staff-input"
            />
          </div>
        </form>
      </Modal>
    </StaffLayout>
  );
}
