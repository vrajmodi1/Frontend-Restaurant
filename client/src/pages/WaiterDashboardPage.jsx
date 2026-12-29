import { useCallback, useEffect, useState } from 'react';
import { formatInr } from '../components/DishCard.jsx';
import StaffLayout from '../components/StaffLayout.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { apiFetch, getAccessToken } from '../utils/api.js';
import { createStaffSocket } from '../utils/socket.js';
import { playAlertChime } from '../utils/sound.js';

const ORDER_STATUS_STYLE = {
  PENDING_APPROVAL: 'bg-amber-100 text-amber-900 border-amber-300',
  WAITING: 'bg-sky-100 text-sky-900 border-sky-300',
  PREPARING: 'bg-orange-100 text-orange-900 border-orange-300',
  READY: 'bg-emerald-100 text-emerald-900 border-emerald-300',
  SERVED: 'bg-stone-200 text-stone-700 border-stone-300',
};

export default function WaiterDashboardPage() {
  const { user } = useAuth();
  const [data, setData] = useState({ tables: [], readyOrders: [], recentAlerts: [] });
  const [pendingOrders, setPendingOrders] = useState([]);
  const [liveAlerts, setLiveAlerts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [liveConnected, setLiveConnected] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [notice, setNotice] = useState({ type: '', text: '' });

  const loadDashboard = useCallback(async () => {
    try {
      const [dash, pending] = await Promise.all([
        apiFetch('/api/orders/waiter'),
        apiFetch('/api/orders/pending'),
      ]);
      setData({
        tables: dash.tables || [],
        readyOrders: dash.readyOrders || [],
        recentAlerts: dash.recentAlerts || [],
      });
      setPendingOrders(pending.orders || []);
    } catch (err) {
      setNotice({ type: 'error', text: err.message || 'Unable to load waiter dashboard.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  // Live Socket.IO notifications (assigned waiter rooms only!)
  useEffect(() => {
    const token = getAccessToken();
    if (!token) return undefined;

    const socket = createStaffSocket();

    socket.on('connect', () => {
      setLiveConnected(true);
      loadDashboard();
    });
    socket.on('disconnect', () => setLiveConnected(false));

    socket.on('order:ready', (evt) => {
      playAlertChime('ready');
      setLiveAlerts((prev) => [
        { id: `ready-${evt.orderId}-${Date.now()}`, kind: 'READY', text: `Food READY for Table ${evt.tableNumber} (${evt.orderNumber})!`, at: new Date().toISOString() },
        ...prev.slice(0, 8),
      ]);
      setNotice({ type: 'success', text: `READY TO SERVE: Table ${evt.tableNumber} — ${evt.orderNumber}` });
      loadDashboard();
    });

    socket.on('order:approved', (evt) => {
      playAlertChime('info');
      setLiveAlerts((prev) => [
        { id: `app-${evt.orderId}-${Date.now()}`, kind: 'ORDER', text: `Order ${evt.orderNumber} for Table ${evt.tableNumber} approved & waiting in kitchen.`, at: new Date().toISOString() },
        ...prev.slice(0, 8),
      ]);
      loadDashboard();
    });

    socket.on('order:created', (evt) => {
      playAlertChime('urgent');
      setLiveAlerts((prev) => [
        {
          id: `new-${evt.orderId}-${Date.now()}`,
          kind: 'ORDER',
          text:
            evt.status === 'PENDING_APPROVAL'
              ? `New order ${evt.orderNumber} at Table ${evt.tableNumber} needs approval!`
              : `New order ${evt.orderNumber} at Table ${evt.tableNumber} sent to kitchen.`,
          at: new Date().toISOString(),
        },
        ...prev.slice(0, 8),
      ]);
      loadDashboard();
    });

    socket.on('waiter:call', (evt) => {
      playAlertChime('urgent');
      setLiveAlerts((prev) => [
        {
          id: `call-${evt.sessionId}-${Date.now()}`,
          kind: 'CALL',
          text: `Table ${evt.tableNumber} called for assistance${evt.note ? `: "${evt.note}"` : '!'}`,
          at: evt.at || new Date().toISOString(),
        },
        ...prev.slice(0, 8),
      ]);
      setNotice({ type: 'warning', text: `Guest at Table ${evt.tableNumber} is calling you!` });
      loadDashboard();
    });

    socket.on('bill:requested', (evt) => {
      playAlertChime('urgent');
      setLiveAlerts((prev) => [
        {
          id: `bill-${evt.sessionId}-${Date.now()}`,
          kind: 'BILL',
          text: `Table ${evt.tableNumber} requested the bill!`,
          at: evt.at || new Date().toISOString(),
        },
        ...prev.slice(0, 8),
      ]);
      setNotice({ type: 'warning', text: `Table ${evt.tableNumber} requested the bill!` });
      loadDashboard();
    });

    socket.on('order:status_changed', loadDashboard);
    socket.on('order:cancelled', loadDashboard);
    socket.on('waiter:assigned', loadDashboard);
    socket.on('session:closed', loadDashboard);

    return () => {
      socket.disconnect();
    };
  }, [loadDashboard]);

  async function handleMarkServed(order) {
    setBusyId(`serve-${order.id}`);
    try {
      await apiFetch(`/api/orders/${order.id}/mark-served`, { method: 'POST' });
      setNotice({
        type: 'success',
        text: `Marked ${order.orderNumber} (Table ${order.tableNumber}) as SERVED.`,
      });
      await loadDashboard();
    } catch (err) {
      setNotice({ type: 'error', text: err.message || 'Unable to mark order served.' });
    } finally {
      setBusyId(null);
    }
  }

  async function handleApproveOrder(order) {
    setBusyId(`app-${order.id}`);
    try {
      await apiFetch(`/api/orders/${order.id}/approve`, { method: 'POST' });
      setNotice({ type: 'success', text: `Approved ${order.orderNumber} for Table ${order.tableNumber}.` });
      await loadDashboard();
    } catch (err) {
      setNotice({ type: 'error', text: err.message || 'Unable to approve order.' });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <StaffLayout>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold text-stone-900">Waiter Station</h1>
              <span
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                  liveConnected
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : 'border-stone-200 bg-stone-100 text-stone-500'
                }`}
              >
                {liveConnected ? 'Live' : 'Connecting'}
              </span>
            </div>
            <p className="mt-0.5 text-sm text-stone-600">
              Assigned tables &amp; live alerts for {user?.name}
            </p>
          </div>
          <button
            type="button"
            onClick={loadDashboard}
            className="rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100"
          >
            Refresh
          </button>
        </div>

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
              className="ml-3 text-xs font-semibold underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* READY TO SERVE */}
        {data.readyOrders.length > 0 && (
          <section className="rounded-2xl border-2 border-emerald-400 bg-emerald-50 p-5 shadow-sm">
            <h2 className="mb-3 text-base font-bold text-emerald-950">
              Ready to Serve ({data.readyOrders.length})
            </h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {data.readyOrders.map((ord) => (
                <div key={ord.id} className="rounded-xl border border-emerald-200 bg-white p-4 shadow-sm">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-base font-bold text-stone-900">
                        Table {ord.tableNumber}
                      </p>
                      <p className="font-mono text-xs text-stone-500">
                        {ord.orderNumber} · {ord.guestName}
                      </p>
                    </div>
                    <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800">
                      READY
                    </span>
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
                    className="mt-3 w-full rounded-xl bg-emerald-700 py-2.5 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-60"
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
            <h2 className="mb-3 text-base font-bold text-amber-950">
              Pending Approval ({pendingOrders.length})
            </h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {pendingOrders.map((ord) => (
                <div key={ord.id} className="rounded-xl border border-amber-200 bg-white p-4">
                  <div className="flex items-start justify-between">
                    <p className="text-sm font-bold text-stone-900">
                      Table {ord.tableNumber} · {ord.orderNumber}
                    </p>
                    <span className="text-sm font-bold text-amber-800">
                      {formatInr(ord.totals.grandTotal)}
                    </span>
                  </div>
                  <ul className="mt-2 space-y-1 text-xs text-stone-700">
                    {ord.items.map((it) => (
                      <li key={it.id}>
                        <strong>{it.quantity}×</strong> {it.name}
                      </li>
                    ))}
                  </ul>
                  <button
                    type="button"
                    disabled={busyId === `app-${ord.id}`}
                    onClick={() => handleApproveOrder(ord)}
                    className="mt-3 w-full rounded-xl bg-amber-700 py-2 text-xs font-bold text-white hover:bg-amber-800"
                  >
                    Approve &amp; Send to Kitchen
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* LIVE & RECENT ALERTS */}
        {(liveAlerts.length > 0 || data.recentAlerts.length > 0) && (
          <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
            <h2 className="mb-2 text-sm font-bold text-stone-900">Recent Alerts</h2>
            <ul className="space-y-1.5 text-xs text-stone-700">
              {liveAlerts.map((a) => (
                <li
                  key={a.id}
                  className="flex items-center justify-between rounded-lg bg-amber-50 px-3 py-2 font-medium text-amber-950"
                >
                  <span>{a.text}</span>
                  <span className="text-[10px] text-amber-700">
                    {new Date(a.at).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' })}
                  </span>
                </li>
              ))}
              {data.recentAlerts.slice(0, 6).map((a) => (
                <li key={a.id} className="flex items-center justify-between rounded-lg bg-stone-50 px-3 py-2">
                  <span>
                    {a.type === 'BILL_REQUESTED'
                      ? `Table ${a.tableNumber} requested the bill`
                      : `Table ${a.tableNumber} called for waiter${a.note ? `: "${a.note}"` : ''}`}
                  </span>
                  <span className="text-[10px] text-stone-500">
                    {new Date(a.at).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' })}
                  </span>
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
            <div className="h-32 animate-pulse rounded-2xl bg-white" />
          ) : data.tables.length === 0 ? (
            <div className="rounded-2xl border border-stone-200 bg-white p-10 text-center text-sm text-stone-500">
              No active guest tables are currently assigned to you.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {data.tables.map((t) => (
                <article
                  key={t.sessionId}
                  className={`rounded-2xl border bg-white p-5 shadow-sm ${
                    t.billRequested ? 'border-red-300 ring-1 ring-red-200' : 'border-stone-200'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-lg font-bold text-stone-900">Table {t.tableNumber}</h3>
                      <p className="text-xs text-stone-500">
                        Guest: {t.guestName} · {t.activeOrderCount} active order
                        {t.activeOrderCount === 1 ? '' : 's'}
                      </p>
                    </div>
                    {t.billRequested ? (
                      <span className="rounded-full border border-red-300 bg-red-50 px-2.5 py-0.5 text-[11px] font-bold text-red-700">
                        Bill Requested
                      </span>
                    ) : (
                      <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                        OCCUPIED
                      </span>
                    )}
                  </div>

                  {t.orders.length > 0 && (
                    <ul className="mt-3 space-y-2 border-t border-stone-100 pt-3 text-xs">
                      {t.orders.map((ord) => (
                        <li
                          key={ord.id}
                          className="flex items-center justify-between gap-2 rounded-lg bg-stone-50 px-3 py-2"
                        >
                          <div>
                            <p className="font-mono font-semibold text-stone-900">
                              {ord.orderNumber}
                            </p>
                            <p className="text-stone-500">
                              {ord.items.map((it) => `${it.quantity}× ${it.name}`).join(', ')}
                            </p>
                          </div>
                          <span
                            className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                              ORDER_STATUS_STYLE[ord.status] || 'bg-stone-100 text-stone-700'
                            }`}
                          >
                            {ord.statusLabel}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </StaffLayout>
  );
}

