import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import StaffLayout from '../components/StaffLayout.jsx';
import VegBadge from '../components/VegBadge.jsx';
import { EmptyState, Modal, SkeletonGrid, StatusBadge, useToast } from '../components/ui/index.js';
import { useAuth } from '../context/AuthContext.jsx';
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

const STATUS_TABS = [
  { id: 'ALL', label: 'All Active' },
  { id: 'WAITING', label: 'Waiting' },
  { id: 'PREPARING', label: 'Preparing' },
  { id: 'READY', label: 'Ready to Serve' },
];

export default function KitchenDashboardPage() {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [board, setBoard] = useState({ waiting: [], preparing: [], ready: [] });
  const [menuItems, setMenuItems] = useState([]);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [delayedOnly, setDelayedOnly] = useState(false);

  const [showSoldOutModal, setShowSoldOutModal] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [liveConnected, setLiveConnected] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [nowMs, setNowMs] = useState(Date.now());
  const [menuSearch, setMenuSearch] = useState('');

  // Prevent rapid double-click transitions & duplicate socket chimes
  const inFlightRef = useRef(new Set());
  const recentEventsRef = useRef(new Map());

  // Ticking elapsed timer every second
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const loadBoard = useCallback(async () => {
    setLoadError('');
    try {
      const data = await apiFetch('/api/orders/kitchen');
      setBoard({
        waiting: data?.waiting || [],
        preparing: data?.preparing || [],
        ready: data?.ready || [],
      });
    } catch (err) {
      setLoadError(err?.message || 'Unable to load kitchen orders.');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadMenuItems = useCallback(async () => {
    try {
      const data = await apiFetch('/api/menu/items?limit=100&sortBy=name&sortOrder=asc');
      setMenuItems(data?.items || []);
    } catch {
      // ignore secondary menu refresh error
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

    const shouldNotify = (key) => {
      const now = Date.now();
      const prev = recentEventsRef.current.get(key);
      if (prev && now - prev < 500) return false;
      recentEventsRef.current.set(key, now);
      return true;
    };

    const onConnect = () => {
      setLiveConnected(true);
      loadBoard();
    };
    const onDisconnect = () => setLiveConnected(false);

    const handleIncomingOrder = (evt) => {
      if (!shouldNotify(`in-${evt.orderId}`)) {
        loadBoard();
        return;
      }
      playAlertChime('urgent');
      showToast({
        variant: 'warning',
        title: 'New Kitchen Ticket',
        message: `${evt.orderNumber} for Table ${evt.tableNumber} is ready to prepare.`,
      });
      loadBoard();
    };

    const handleCancelled = (evt) => {
      if (shouldNotify(`cancel-${evt.orderId}`)) {
        showToast({
          variant: 'info',
          title: 'Order Cancelled',
          message: `Order ${evt.orderNumber} (Table ${evt.tableNumber}) was cancelled.`,
        });
      }
      loadBoard();
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('order:created', handleIncomingOrder);
    socket.on('order:approved', handleIncomingOrder);
    socket.on('order:status_changed', loadBoard);
    socket.on('order:cancelled', handleCancelled);
    socket.on('menu:availability', loadMenuItems);

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('order:created', handleIncomingOrder);
      socket.off('order:approved', handleIncomingOrder);
      socket.off('order:status_changed', loadBoard);
      socket.off('order:cancelled', handleCancelled);
      socket.off('menu:availability', loadMenuItems);
      socket.disconnect();
    };
  }, [loadBoard, loadMenuItems, showToast]);

  async function handleStartPreparing(order) {
    const key = `prep-${order.id}`;
    if (inFlightRef.current.has(key)) return;
    inFlightRef.current.add(key);
    setBusyId(key);
    try {
      await apiFetch(`/api/orders/${order.id}/start-preparing`, { method: 'POST' });
      showToast({
        variant: 'info',
        title: 'Preparation Started',
        message: `${order.orderNumber} (Table ${order.tableNumber}) moved to PREPARING.`,
      });
      await loadBoard();
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Unable to Start Preparing',
        message: err?.message || 'Unable to start preparing order.',
      });
    } finally {
      inFlightRef.current.delete(key);
      setBusyId(null);
    }
  }

  async function handleMarkReady(order) {
    const key = `ready-${order.id}`;
    if (inFlightRef.current.has(key)) return;
    inFlightRef.current.add(key);
    setBusyId(key);
    try {
      await apiFetch(`/api/orders/${order.id}/mark-ready`, { method: 'POST' });
      playAlertChime('ready');
      showToast({
        variant: 'success',
        title: 'Order Ready',
        message: `${order.orderNumber} marked READY! Waiter alerted for Table ${order.tableNumber}.`,
      });
      await loadBoard();
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Update Failed',
        message: err?.message || 'Unable to mark order ready.',
      });
    } finally {
      inFlightRef.current.delete(key);
      setBusyId(null);
    }
  }

  async function handleToggleSoldOut(item) {
    const key = `item-${item.id}`;
    if (inFlightRef.current.has(key)) return;
    inFlightRef.current.add(key);
    setBusyId(key);
    try {
      await apiFetch(`/api/menu/items/${item.id}/availability`, {
        method: 'PATCH',
        body: JSON.stringify({ available: !item.available }),
      });
      showToast({
        variant: 'success',
        title: 'Availability Updated',
        message: `"${item.name}" marked ${!item.available ? 'Available' : 'Sold Out'}.`,
      });
      await loadMenuItems();
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Update Failed',
        message: err?.message || 'Unable to update item availability.',
      });
    } finally {
      inFlightRef.current.delete(key);
      setBusyId(null);
    }
  }

  const soldOutItems = useMemo(() => menuItems.filter((m) => !m.available), [menuItems]);
  const soldOutItemIdSet = useMemo(
    () => new Set(soldOutItems.map((m) => m.id)),
    [soldOutItems]
  );
  const soldOutItemNameSet = useMemo(
    () => new Set(soldOutItems.map((m) => m.name.toLowerCase())),
    [soldOutItems]
  );

  const filterOrders = useCallback(
    (list) => {
      if (!delayedOnly) return list;
      return list.filter((o) => formatElapsed(o.createdAt, nowMs).mins >= 10);
    },
    [delayedOnly, nowMs]
  );

  const visibleColumns = useMemo(() => {
    const cols = [
      {
        id: 'WAITING',
        title: 'Waiting',
        orders: filterOrders(board.waiting),
        accent: 'border-sky-200 bg-sky-50 text-sky-950',
        actionType: 'start',
      },
      {
        id: 'PREPARING',
        title: 'Preparing',
        orders: filterOrders(board.preparing),
        accent: 'border-orange-200 bg-orange-50 text-orange-950',
        actionType: 'ready',
      },
      {
        id: 'READY',
        title: 'Ready to Serve',
        orders: filterOrders(board.ready),
        accent: 'border-emerald-200 bg-emerald-50 text-emerald-950',
        actionType: 'none',
      },
    ];
    if (statusFilter === 'ALL') return cols;
    return cols.filter((c) => c.id === statusFilter);
  }, [board.waiting, board.preparing, board.ready, statusFilter, filterOrders]);

  const totalActive = board.waiting.length + board.preparing.length + board.ready.length;

  function renderColumn(col) {
    return (
      <section
        key={col.id}
        aria-label={`${col.title} orders`}
        className="staff-card flex flex-col overflow-hidden"
      >
        <div className={`flex items-center justify-between border-b px-4 py-3 ${col.accent}`}>
          <h2 className="text-sm font-bold tracking-wide uppercase">{col.title}</h2>
          <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-bold text-stone-900 shadow-xs">
            {col.orders.length}
          </span>
        </div>

        <div className="flex-1 space-y-3 p-3.5">
          {loading ? (
            <SkeletonGrid variant="list" count={2} label={`Loading ${col.title} orders`} />
          ) : col.orders.length === 0 ? (
            <EmptyState
              title={`No ${col.title.toLowerCase()} orders`}
              description={
                delayedOnly
                  ? 'No tickets have crossed the 10-minute threshold.'
                  : 'New tickets will appear here automatically.'
              }
              className="border-dashed py-8 shadow-none"
            />
          ) : (
            col.orders.map((order) => {
              const elapsed = formatElapsed(order.createdAt, nowMs);
              const isCriticalDelay = elapsed.mins >= 20;
              const isDueSoon = !isCriticalDelay && elapsed.mins >= 10;

              const cardTone = isCriticalDelay
                ? 'border-red-400 bg-red-50/40 ring-2 ring-red-200/80'
                : isDueSoon
                  ? 'border-amber-400 bg-amber-50/35 ring-1 ring-amber-200'
                  : 'border-stone-200 bg-stone-50/60';

              const timerTone = isCriticalDelay
                ? 'bg-red-700 text-white'
                : isDueSoon
                  ? 'bg-amber-600 text-white'
                  : 'bg-stone-200 text-stone-800';

              return (
                <article key={order.id} className={`rounded-xl border p-4 shadow-xs transition ${cardTone}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-lg font-extrabold text-stone-900">
                          Table {order.tableNumber}
                        </p>
                        <StatusBadge status={order.status} size="sm" />
                      </div>
                      <p className="mt-0.5 truncate font-mono text-xs text-stone-600">
                        {order.orderNumber} · {order.guestName}
                        {order.waiterName ? ` · ${order.waiterName}` : ''}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <span
                        className={`inline-block rounded-lg px-2.5 py-1 font-mono text-sm font-extrabold ${timerTone}`}
                      >
                        {elapsed.label}
                      </span>
                      {isCriticalDelay && (
                        <p className="mt-1 text-[10px] font-extrabold tracking-wide text-red-700 uppercase">
                          Delayed 20m+
                        </p>
                      )}
                      {isDueSoon && (
                        <p className="mt-1 text-[10px] font-bold tracking-wide text-amber-800 uppercase">
                          Due Soon
                        </p>
                      )}
                      {!isCriticalDelay && !isDueSoon && (
                        <p className="mt-0.5 text-[10px] text-stone-500">
                          {new Date(order.createdAt).toLocaleTimeString('en-IN', {
                            timeZone: 'Asia/Kolkata',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </p>
                      )}
                    </div>
                  </div>

                  <ul className="mt-3 space-y-2 border-t border-stone-200/80 pt-3">
                    {(order.items || []).map((it) => {
                      const itemSoldOut =
                        (it.menuItemId && soldOutItemIdSet.has(it.menuItemId)) ||
                        soldOutItemNameSet.has(String(it.name || '').toLowerCase());
                      return (
                        <li key={it.id} className="text-base leading-snug">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="inline-flex min-w-[2rem] items-center justify-center rounded-md bg-amber-100 px-1.5 py-0.5 font-mono text-sm font-extrabold text-amber-950">
                              {it.quantity}×
                            </span>
                            <span className="font-semibold text-stone-900">{it.name}</span>
                            {itemSoldOut && (
                              <StatusBadge status="CANCELLED" label="Sold Out" size="sm" />
                            )}
                          </div>
                          {it.notes && (
                            <p className="mt-1 ml-10 rounded-md bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-800">
                              Prep note: {it.notes}
                            </p>
                          )}
                        </li>
                      );
                    })}
                  </ul>

                  {order.notes && (
                    <p className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-950">
                      Order note: {order.notes}
                    </p>
                  )}

                  {col.actionType === 'start' && (
                    <button
                      type="button"
                      disabled={busyId === `prep-${order.id}`}
                      onClick={() => handleStartPreparing(order)}
                      className="staff-btn staff-btn-primary mt-3.5 min-h-[44px] w-full text-sm font-bold"
                    >
                      {busyId === `prep-${order.id}` ? 'Updating…' : 'Start Preparing'}
                    </button>
                  )}

                  {col.actionType === 'ready' && (
                    <button
                      type="button"
                      disabled={busyId === `ready-${order.id}`}
                      onClick={() => handleMarkReady(order)}
                      className="staff-btn staff-btn-success mt-3.5 min-h-[44px] w-full text-sm font-bold"
                    >
                      {busyId === `ready-${order.id}` ? 'Alerting Waiter…' : 'Bell — Mark Ready'}
                    </button>
                  )}

                  {col.actionType === 'none' && (
                    <p className="mt-3.5 rounded-xl border border-emerald-200 bg-emerald-50 py-2.5 text-center text-xs font-semibold text-emerald-900">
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
        {/* Header & Primary Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold text-stone-900">Kitchen Display (KDS)</h1>
              <StatusBadge
                variant={liveConnected ? 'success' : 'neutral'}
                label={liveConnected ? 'Live' : 'Connecting'}
                size="sm"
                dot
              />
            </div>
            <p className="mt-0.5 text-sm text-stone-600">
              Oldest orders first · Chef: {user?.name}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={loadBoard}
              className="staff-btn staff-btn-secondary min-h-[44px] text-xs sm:text-sm"
            >
              Refresh
            </button>
            <button
              type="button"
              onClick={() => setShowSoldOutModal(true)}
              className="staff-btn min-h-[44px] bg-stone-900 text-xs text-white hover:bg-stone-800 sm:text-sm"
            >
              Sold-Out Controls ({soldOutItems.length})
            </button>
          </div>
        </div>

        {/* Sold-Out Awareness Banner */}
        {soldOutItems.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-950">
            <div className="min-w-0">
              <span className="font-bold">Sold Out ({soldOutItems.length}): </span>
              <span className="text-red-800">
                {soldOutItems
                  .slice(0, 5)
                  .map((i) => i.name)
                  .join(', ')}
                {soldOutItems.length > 5 ? ` +${soldOutItems.length - 5} more` : ''}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowSoldOutModal(true)}
              className="shrink-0 font-bold text-red-800 underline underline-offset-2 hover:text-red-950"
            >
              Manage Availability
            </button>
          </div>
        )}

        {/* Status Quick-Jump Tabs & Delayed Filter */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Kitchen order status filters">
            {STATUS_TABS.map((tab) => {
              const count =
                tab.id === 'ALL'
                  ? totalActive
                  : tab.id === 'WAITING'
                    ? board.waiting.length
                    : tab.id === 'PREPARING'
                      ? board.preparing.length
                      : board.ready.length;
              const active = statusFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setStatusFilter(tab.id)}
                  className={`staff-btn min-h-[40px] text-xs ${
                    active ? 'staff-btn-primary' : 'staff-btn-secondary'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                      active ? 'bg-white text-amber-800' : 'bg-stone-100 text-stone-700'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700">
            <input
              type="checkbox"
              checked={delayedOnly}
              onChange={(e) => setDelayedOnly(e.target.checked)}
              className="h-4 w-4 accent-amber-700"
            />
            Delayed / Due Soon (10m+)
          </label>
        </div>

        {loadError && (
          <div
            role="alert"
            className="staff-card flex flex-wrap items-center justify-between gap-3 border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
          >
            <span>{loadError}</span>
            <button type="button" onClick={loadBoard} className="staff-btn staff-btn-secondary text-xs">
              Retry
            </button>
          </div>
        )}

        <div
          className={`grid grid-cols-1 gap-4 ${
            statusFilter === 'ALL' ? 'lg:grid-cols-3' : 'max-w-3xl'
          }`}
        >
          {visibleColumns.map((col) => renderColumn(col))}
        </div>
      </div>

      {/* Sold-Out Quick Toggle Modal */}
      <Modal
        open={showSoldOutModal}
        onClose={() => setShowSoldOutModal(false)}
        title="Mark Items Sold Out / Available"
        subtitle="Toggle dish availability immediately across guest menus."
        size="lg"
      >
        <div className="space-y-3">
          <input
            type="search"
            aria-label="Search dish"
            value={menuSearch}
            onChange={(e) => setMenuSearch(e.target.value)}
            placeholder="Search dish…"
            className="staff-input"
          />
          {filteredMenu.length === 0 ? (
            <EmptyState
              title="No dishes match your search"
              actionLabel="Clear search"
              onAction={() => setMenuSearch('')}
            />
          ) : (
            <ul className="divide-y divide-stone-100">
              {filteredMenu.map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="flex min-w-0 items-center gap-2">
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
                    className={`min-h-[38px] shrink-0 rounded-full border px-3.5 py-1 text-xs font-semibold transition disabled:opacity-60 ${
                      item.available
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                        : 'border-red-200 bg-red-50 text-red-700 hover:bg-red-100'
                    }`}
                  >
                    {busyId === `item-${item.id}`
                      ? 'Updating…'
                      : item.available
                        ? 'Available'
                        : 'Sold out'}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Modal>
    </StaffLayout>
  );
}
