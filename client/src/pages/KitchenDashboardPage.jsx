import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import StaffLayout from '../components/StaffLayout.jsx';
import VegBadge from '../components/VegBadge.jsx';
import { apiFetch, getAccessToken } from '../utils/api.js';
import { createStaffSocket } from '../utils/socket.js';
import { playAlertChime } from '../utils/sound.js';

function formatElapsed(createdAt, nowMs) {
  const sec = Math.max(0, Math.floor((nowMs - new Date(createdAt).getTime()) / 1000));
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return {
    mins,
    label: `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`,
  };
}

export default function KitchenDashboardPage() {
  const { user } = useAuth();
  const [board, setBoard] = useState({ waiting: [], preparing: [], ready: [] });
  const [menuItems, setMenuItems] = useState([]);
  const [showSoldOutDrawer, setShowSoldOutDrawer] = useState(false);
  const [loading, setLoading] = useState(true);
  const [liveConnected, setLiveConnected] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [notice, setNotice] = useState({ type: '', text: '' });
  const [nowMs, setNowMs] = useState(Date.now());
  const [menuSearch, setMenuSearch] = useState('');

  // Ticking elapsed timer every second
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const loadBoard = useCallback(async () => {
    try {
      const data = await apiFetch('/api/orders/kitchen');
      setBoard({
        waiting: data.waiting || [],
        preparing: data.preparing || [],
        ready: data.ready || [],
      });
    } catch (err) {
      setNotice({ type: 'error', text: err.message || 'Unable to load kitchen orders.' });
    } finally {
      setLoading(false);
    }
  }, []);

  const loadMenuItems = useCallback(async () => {
    try {
      const data = await apiFetch('/api/menu/items?limit=100&sortBy=name&sortOrder=asc');
      setMenuItems(data.items || []);
    } catch {
      // ignore secondary error
    }
  }, []);

  useEffect(() => {
    loadBoard();
    loadMenuItems();
  }, [loadBoard, loadMenuItems]);

  // Live Socket.IO updates + reconnect resync
  useEffect(() => {
    const token = getAccessToken();
    if (!token) return undefined;

    const socket = createStaffSocket();

    socket.on('connect', () => {
      setLiveConnected(true);
      loadBoard();
    });
    socket.on('disconnect', () => setLiveConnected(false));

    const handleIncomingOrder = (evt) => {
      playAlertChime('urgent');
      setNotice({
        type: 'success',
        text: `New kitchen order: ${evt.orderNumber} (Table ${evt.tableNumber})!`,
      });
      loadBoard();
    };

    socket.on('order:created', handleIncomingOrder);
    socket.on('order:approved', handleIncomingOrder);
    socket.on('order:status_changed', loadBoard);
    socket.on('order:cancelled', (evt) => {
      setNotice({
        type: 'warning',
        text: `Order ${evt.orderNumber} (Table ${evt.tableNumber}) was cancelled.`,
      });
      loadBoard();
    });
    socket.on('menu:availability', loadMenuItems);

    return () => {
      socket.disconnect();
    };
  }, [loadBoard, loadMenuItems]);

  async function handleStartPreparing(order) {
    setBusyId(`prep-${order.id}`);
    try {
      await apiFetch(`/api/orders/${order.id}/start-preparing`, { method: 'POST' });
      setNotice({ type: 'success', text: `${order.orderNumber} moved to PREPARING.` });
      await loadBoard();
    } catch (err) {
      setNotice({ type: 'error', text: err.message || 'Unable to start preparing order.' });
    } finally {
      setBusyId(null);
    }
  }

  async function handleMarkReady(order) {
    setBusyId(`ready-${order.id}`);
    try {
      await apiFetch(`/api/orders/${order.id}/mark-ready`, { method: 'POST' });
      playAlertChime('ready');
      setNotice({
        type: 'success',
        text: `${order.orderNumber} marked READY! Waiter alerted for Table ${order.tableNumber}.`,
      });
      await loadBoard();
    } catch (err) {
      setNotice({ type: 'error', text: err.message || 'Unable to mark order ready.' });
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleSoldOut(item) {
    setBusyId(`item-${item.id}`);
    try {
      await apiFetch(`/api/menu/items/${item.id}/availability`, {
        method: 'PATCH',
        body: JSON.stringify({ available: !item.available }),
      });
      setNotice({
        type: 'success',
        text: `"${item.name}" marked ${!item.available ? 'Available' : 'Sold Out'}.`,
      });
      await loadMenuItems();
    } catch (err) {
      setNotice({ type: 'error', text: err.message || 'Unable to update item availability.' });
    } finally {
      setBusyId(null);
    }
  }

  function renderColumn(title, orders, accent, actionType) {
    return (
      <section className="flex flex-col rounded-2xl border border-stone-200 bg-white shadow-sm">
        <div className={`flex items-center justify-between rounded-t-2xl border-b px-4 py-3 ${accent}`}>
          <h2 className="text-sm font-bold tracking-wide uppercase">{title}</h2>
          <span className="rounded-full bg-white/80 px-2.5 py-0.5 text-xs font-bold text-stone-900">
            {orders.length}
          </span>
        </div>

        <div className="flex-1 space-y-3 p-3">
          {loading ? (
            <div className="h-28 animate-pulse rounded-xl bg-stone-100" />
          ) : orders.length === 0 ? (
            <p className="py-8 text-center text-xs text-stone-400">No orders in {title.toLowerCase()}.</p>
          ) : (
            orders.map((order) => {
              const elapsed = formatElapsed(order.createdAt, nowMs);
              const timerTone =
                elapsed.mins >= 20
                  ? 'bg-red-100 text-red-800'
                  : elapsed.mins >= 10
                    ? 'bg-amber-100 text-amber-900'
                    : 'bg-stone-100 text-stone-700';

              return (
                <article
                  key={order.id}
                  className="rounded-xl border border-stone-200 bg-stone-50/60 p-4 shadow-sm"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-base font-bold text-stone-900">
                        Table {order.tableNumber}
                      </p>
                      <p className="font-mono text-xs text-stone-500">
                        {order.orderNumber} · {order.guestName}
                      </p>
                    </div>
                    <div className="text-right">
                      <span className={`inline-block rounded-lg px-2 py-0.5 font-mono text-xs font-bold ${timerTone}`}>
                        {elapsed.label}
                      </span>
                      <p className="mt-0.5 text-[10px] text-stone-400">
                        {new Date(order.createdAt).toLocaleTimeString('en-IN', {
                          timeZone: 'Asia/Kolkata',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </p>
                    </div>
                  </div>

                  <ul className="mt-3 space-y-1.5 border-t border-stone-200 pt-2.5 text-sm">
                    {order.items.map((it) => (
                      <li key={it.id}>
                        <span className="font-bold text-amber-900">{it.quantity}×</span>{' '}
                        <span className="font-medium text-stone-900">{it.name}</span>
                        {it.notes && (
                          <p className="ml-5 text-xs font-medium text-red-700 italic">
                            Note: {it.notes}
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>

                  {order.notes && (
                    <p className="mt-2.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-950">
                      <strong>Order note:</strong> {order.notes}
                    </p>
                  )}

                  {actionType === 'start' && (
                    <button
                      type="button"
                      disabled={busyId === `prep-${order.id}`}
                      onClick={() => handleStartPreparing(order)}
                      className="mt-3 w-full rounded-xl bg-amber-700 py-3 text-sm font-bold text-white transition hover:bg-amber-800 disabled:opacity-60"
                    >
                      {busyId === `prep-${order.id}` ? 'Updating…' : 'Start Preparing'}
                    </button>
                  )}

                  {actionType === 'ready' && (
                    <button
                      type="button"
                      disabled={busyId === `ready-${order.id}`}
                      onClick={() => handleMarkReady(order)}
                      className="mt-3 w-full rounded-xl bg-emerald-700 py-3 text-sm font-bold text-white transition hover:bg-emerald-800 disabled:opacity-60"
                    >
                      {busyId === `ready-${order.id}` ? 'Alerting Waiter…' : 'Bell — Mark Ready'}
                    </button>
                  )}

                  {actionType === 'none' && (
                    <p className="mt-3 rounded-lg bg-emerald-50 py-2 text-center text-xs font-semibold text-emerald-800">
                      Waiting for {order.waiterName || 'waiter'} to serve
                    </p>
                  )}
                </article>
              );
            })
          )}
        </div>
      </section>
    );
  }

  const filteredMenu = menuItems.filter((m) =>
    !menuSearch.trim() ? true : m.name.toLowerCase().includes(menuSearch.trim().toLowerCase())
  );

  return (
    <StaffLayout>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold text-stone-900">Kitchen Display (KDS)</h1>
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
              Oldest orders first · Chef: {user?.name}
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={loadBoard}
              className="rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100"
            >
              Refresh
            </button>
            <button
              type="button"
              onClick={() => setShowSoldOutDrawer(true)}
              className="rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-white hover:bg-stone-800"
            >
              Sold-Out Controls ({menuItems.filter((m) => !m.available).length})
            </button>
          </div>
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

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {renderColumn(
            'Waiting',
            board.waiting,
            'border-sky-200 bg-sky-50 text-sky-900',
            'start'
          )}
          {renderColumn(
            'Preparing',
            board.preparing,
            'border-orange-200 bg-orange-50 text-orange-900',
            'ready'
          )}
          {renderColumn(
            'Ready to Serve',
            board.ready,
            'border-emerald-200 bg-emerald-50 text-emerald-900',
            'none'
          )}
        </div>
      </div>

      {/* Sold-Out Quick Toggle Drawer */}
      {showSoldOutDrawer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="flex max-h-[85vh] w-full max-w-lg flex-col rounded-2xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-stone-200 px-5 py-4">
              <h2 className="text-lg font-bold text-stone-900">Mark Items Sold Out / Available</h2>
              <button
                type="button"
                onClick={() => setShowSoldOutDrawer(false)}
                className="rounded-lg border border-stone-300 px-2.5 py-1 text-xs font-semibold"
              >
                Close
              </button>
            </div>
            <div className="border-b border-stone-100 px-5 py-3">
              <input
                type="search"
                value={menuSearch}
                onChange={(e) => setMenuSearch(e.target.value)}
                placeholder="Search dish…"
                className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
              />
            </div>
            <ul className="flex-1 divide-y divide-stone-100 overflow-y-auto px-5 py-2">
              {filteredMenu.map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <VegBadge isVeg={item.isVeg} />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-stone-900">{item.name}</p>
                      <p className="text-xs text-stone-500">{item.categoryName}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busyId === `item-${item.id}`}
                    onClick={() => handleToggleSoldOut(item)}
                    className={`shrink-0 rounded-full border px-3 py-1 text-xs font-semibold ${
                      item.available
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                        : 'border-red-200 bg-red-50 text-red-700 hover:bg-red-100'
                    }`}
                  >
                    {item.available ? 'Available' : 'Sold out'}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </StaffLayout>
  );
}

