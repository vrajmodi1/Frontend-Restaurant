import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import VegBadge from '../components/VegBadge.jsx';
import AmbientBackdrop from '../components/customer/AmbientBackdrop.jsx';
import GuestBillSection from '../components/customer/GuestBillSection.jsx';
import GuestModal from '../components/customer/GuestModal.jsx';
import GuestOrderCard from '../components/customer/GuestOrderCard.jsx';
import { BRAND_ASSETS } from '../constants/brandAssets.js';
import { guestFetch } from '../utils/api.js';
import { formatInr } from '../utils/formatters.js';
import { createGuestSocket } from '../utils/socket.js';

const cartKeyForQr = (qrToken) => `sc_guest_cart_${(qrToken || '').slice(0, 12)}`;

const CATEGORY_THUMBS = {
  Starters: '/images/dish-tandoor.jpg',
  'Main Course': '/images/dish-curry.jpg',
  'Breads & Rice': '/images/dish-biryani.jpg',
  Desserts: '/images/dish-dessert.jpg',
  Beverages: '/images/dish-dessert.jpg',
};

function generateIdempotencyKey() {
  if (crypto?.randomUUID) return `ord-${crypto.randomUUID()}`;
  return `ord-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

// Client-side preview estimator using integer paise (authoritative totals always come from server)
function estimateCartTotals(cartItems, gstRateStr) {
  const toPaise = (v) => Math.round(Number(v) * 100);
  const fromPaise = (p) => (p / 100).toFixed(2);
  const subtotalPaise = cartItems.reduce((sum, it) => sum + toPaise(it.price) * it.quantity, 0);
  const gstBps = Math.round(Number(gstRateStr || '5.00') * 100);
  const halfBps = Math.floor(gstBps / 2);
  const cgstPaise = Math.floor((subtotalPaise * halfBps + 5000) / 10000);
  const sgstPaise = Math.floor((subtotalPaise * (gstBps - halfBps) + 5000) / 10000);
  return {
    subtotal: fromPaise(subtotalPaise),
    cgst: fromPaise(cgstPaise),
    sgst: fromPaise(sgstPaise),
    total: fromPaise(subtotalPaise + cgstPaise + sgstPaise),
  };
}

export default function GuestOrderingPage() {
  const { qrToken } = useParams();

  const [activeTab, setActiveTab] = useState('menu'); // 'menu' | 'orders' | 'bill'
  const [cartOpen, setCartOpen] = useState(false);
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);

  // Bootstrap state
  const [restaurant, setRestaurant] = useState({ name: 'Spice Courtyard', gstRate: '5.00' });
  const [session, setSession] = useState(null);
  const [categories, setCategories] = useState([]);
  const [featured, setFeatured] = useState([]);
  const [bootstrapLoading, setBootstrapLoading] = useState(true);
  const [sessionError, setSessionError] = useState('');

  // Menu filter state
  const [items, setItems] = useState([]);
  const [menuLoading, setMenuLoading] = useState(true);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [dietFilter, setDietFilter] = useState('all'); // all | veg | nonveg
  const [availableOnly, setAvailableOnly] = useState(true);
  const [maxPrice, setMaxPrice] = useState('');
  const [sortOption, setSortOption] = useState('name-asc');

  // Cart state (persisted per tab via sessionStorage)
  const [cart, setCart] = useState(() => {
    try {
      const saved = sessionStorage.getItem(cartKeyForQr(qrToken));
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [orderNotes, setOrderNotes] = useState('');
  const [placingOrder, setPlacingOrder] = useState(false);
  const [cartError, setCartError] = useState('');
  const idempotencyKeyRef = useRef(generateIdempotencyKey());

  // Order tracking state
  const [orders, setOrders] = useState([]);
  const [ordersSummary, setOrdersSummary] = useState(null);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [cancelModal, setCancelModal] = useState({ open: false, order: null, reason: '' });
  const [cancelBusy, setCancelBusy] = useState(false);

  // Bill, receipt & feedback state
  const [billData, setBillData] = useState({ bill: null, serviceChargeRate: '0.00' });
  const [billLoading, setBillLoading] = useState(false);
  const [actionBusy, setActionBusy] = useState(null); // 'call-waiter' | 'request-bill' | 'service-charge' | 'receipt'
  const [feedbackRating, setFeedbackRating] = useState(5);
  const [feedbackComment, setFeedbackComment] = useState('');
  const [feedbackBusy, setFeedbackBusy] = useState(false);
  const [feedbackError, setFeedbackError] = useState('');

  // Feedback banner
  const [notice, setNotice] = useState({ type: '', text: '' });
  const [liveConnected, setLiveConnected] = useState(false);

  useEffect(() => {
    document.title = session?.tableNumber
      ? `Table ${session.tableNumber} Menu — ${restaurant.name}`
      : `Guest Ordering — ${restaurant.name}`;
  }, [restaurant.name, session?.tableNumber]);

  // Persist cart
  useEffect(() => {
    try {
      sessionStorage.setItem(cartKeyForQr(qrToken), JSON.stringify(cart));
    } catch {
      // ignore storage errors
    }
  }, [cart, qrToken]);

  // Debounce search
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchInput.trim()), 250);
    return () => clearTimeout(t);
  }, [searchInput]);

  const handleUnauthorized = useCallback((message) => {
    guestFetch('/api/sessions/clear-cookie', { method: 'POST' }).catch(() => {});
    setSessionError(message || 'Your session is no longer active.');
  }, []);

  const loadBootstrap = useCallback(async () => {
    try {
      const res = await guestFetch('/api/orders/guest/menu');
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 401) {
          handleUnauthorized(data?.error?.message);
          return;
        }
        setNotice({ type: 'error', text: data?.error?.message || 'Unable to load menu.' });
      } else {
        setRestaurant(data.restaurant);
        setSession(data.session);
        setCategories(data.categories || []);
        setFeatured(data.featured || []);
      }
    } catch {
      setNotice({ type: 'error', text: 'Network error loading menu.' });
    } finally {
      setBootstrapLoading(false);
    }
  }, [handleUnauthorized]);

  const loadMenuItems = useCallback(async () => {
    try {
      const [sortBy, sortOrder] = sortOption.split('-');
      const params = new URLSearchParams();
      params.set('limit', '60');
      params.set('sortBy', sortBy);
      params.set('sortOrder', sortOrder);
      if (debouncedSearch) params.set('search', debouncedSearch);
      if (categoryFilter) params.set('categoryId', categoryFilter);
      if (dietFilter === 'veg') params.set('isVeg', 'true');
      if (dietFilter === 'nonveg') params.set('isVeg', 'false');
      if (availableOnly) params.set('available', 'true');
      if (maxPrice && /^\d+(\.\d{1,2})?$/.test(maxPrice.trim())) {
        params.set('maxPrice', maxPrice.trim());
      }

      const res = await guestFetch(`/api/orders/guest/menu/items?${params.toString()}`);
      const data = await res.json();
      if (res.ok) setItems(data.items || []);
    } catch {
      setNotice({ type: 'error', text: 'Unable to load dishes.' });
    } finally {
      setMenuLoading(false);
    }
  }, [sortOption, debouncedSearch, categoryFilter, dietFilter, availableOnly, maxPrice]);

  const loadOrders = useCallback(async () => {
    try {
      const res = await guestFetch('/api/orders/guest');
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 401) {
          handleUnauthorized(data?.error?.message);
          return;
        }
      } else {
        setOrders(data.orders || []);
        setOrdersSummary(data.summary || null);
      }
    } catch {
      // ignore transient poll failure
    } finally {
      setOrdersLoading(false);
    }
  }, [handleUnauthorized]);

  const loadBill = useCallback(async () => {
    try {
      const res = await guestFetch('/api/bills/guest');
      const data = await res.json();
      if (res.ok) {
        setBillData({
          bill: data.bill || null,
          serviceChargeRate: String(data.serviceChargeRate || '0.00'),
        });
      }
    } catch {
      // ignore
    } finally {
      setBillLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBootstrap();
  }, [loadBootstrap]);

  useEffect(() => {
    if (!sessionError) loadMenuItems();
  }, [sessionError, loadMenuItems]);

  useEffect(() => {
    if (!sessionError) loadOrders();
  }, [sessionError, loadOrders]);

  useEffect(() => {
    if (!sessionError) loadBill();
  }, [sessionError, loadBill]);

  // Live Socket.IO updates via single-use ticket + reconnect resync
  useEffect(() => {
    if (sessionError) return undefined;
    const socket = createGuestSocket();

    socket.on('connect', () => {
      setLiveConnected(true);
      loadOrders();
      loadMenuItems();
      loadBill();
    });
    socket.on('disconnect', () => setLiveConnected(false));

    socket.on('order:created', () => loadOrders());
    socket.on('order:approved', (evt) => {
      setNotice({
        type: 'success',
        text: `Order ${evt.orderNumber} approved and sent to the kitchen!`,
      });
      loadOrders();
    });
    socket.on('order:status_changed', () => loadOrders());
    socket.on('order:cancelled', () => loadOrders());
    socket.on('bill:generated', (evt) => {
      setNotice({ type: 'success', text: `Your bill ${evt.billNumber} is ready!` });
      loadBill();
      setActiveTab('bill');
    });
    socket.on('bill:paid', (evt) => {
      setNotice({
        type: 'success',
        text: `Payment confirmed for ${evt.billNumber}! You can now download your receipt and leave feedback.`,
      });
      loadBill();
    });
    socket.on('payment:received', () => loadBill());
    socket.on('menu:availability', () => {
      loadMenuItems();
      loadBootstrap();
    });
    socket.on('waiter:assigned', (evt) => {
      setSession((prev) => (prev ? { ...prev, waiterName: evt.waiterName } : prev));
    });
    socket.on('session:closed', () => {
      guestFetch('/api/sessions/clear-cookie', { method: 'POST' }).catch(() => {});
      loadBill();
      setNotice({
        type: 'success',
        text: 'Your table session has ended. Thank you for dining with us!',
      });
      setActiveTab('bill');
    });

    return () => {
      socket.disconnect();
    };
  }, [sessionError, loadOrders, loadMenuItems, loadBootstrap, loadBill]);

  // ---------------- Cart Actions ----------------

  function addToCart(dish) {
    if (!dish.available) return;
    idempotencyKeyRef.current = generateIdempotencyKey();
    setCart((prev) => {
      const idx = prev.findIndex((it) => it.menuItemId === dish.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: Math.min(50, next[idx].quantity + 1) };
        return next;
      }
      return [
        ...prev,
        {
          menuItemId: dish.id,
          name: dish.name,
          price: String(dish.price),
          isVeg: dish.isVeg,
          quantity: 1,
          notes: '',
        },
      ];
    });
    setNotice({ type: 'success', text: `Added "${dish.name}" to your cart.` });
  }

  function updateQty(menuItemId, delta) {
    idempotencyKeyRef.current = generateIdempotencyKey();
    setCart((prev) =>
      prev
        .map((it) => (it.menuItemId === menuItemId ? { ...it, quantity: it.quantity + delta } : it))
        .filter((it) => it.quantity > 0)
    );
  }

  function updateItemNotes(menuItemId, notes) {
    idempotencyKeyRef.current = generateIdempotencyKey();
    setCart((prev) =>
      prev.map((it) => (it.menuItemId === menuItemId ? { ...it, notes: notes.slice(0, 250) } : it))
    );
  }

  function removeFromCart(menuItemId) {
    idempotencyKeyRef.current = generateIdempotencyKey();
    setCart((prev) => prev.filter((it) => it.menuItemId !== menuItemId));
  }

  function confirmClearCart() {
    setCart([]);
    setOrderNotes('');
    setCartError('');
    idempotencyKeyRef.current = generateIdempotencyKey();
    setClearConfirmOpen(false);
    setNotice({ type: 'success', text: 'Cart cleared.' });
  }

  async function handlePlaceOrder() {
    if (cart.length === 0 || placingOrder) return;
    setPlacingOrder(true);
    setCartError('');
    setNotice({ type: '', text: '' });
    let shouldRefreshMenu = false;
    try {
      const payload = {
        items: cart.map((it) => ({
          menuItemId: it.menuItemId,
          quantity: it.quantity,
          notes: it.notes.trim() || null,
        })),
        notes: orderNotes.trim() || null,
        idempotencyKey: idempotencyKeyRef.current,
      };
      const res = await guestFetch('/api/orders/guest', {
        method: 'POST',
        headers: { 'Idempotency-Key': idempotencyKeyRef.current },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        const msg = data?.error?.message || 'Unable to place order. Please try again.';
        if (res.status === 401) {
          handleUnauthorized(msg);
          setCartOpen(false);
        } else {
          // Keep idempotencyKeyRef unchanged so retrying the exact same cart never duplicates.
          setCartError(msg);
          shouldRefreshMenu = res.status === 409 && data?.error?.code === 'MENU_ITEM_UNAVAILABLE';
        }
        return;
      }

      setCart([]);
      setOrderNotes('');
      setCartError('');
      setCartOpen(false);
      idempotencyKeyRef.current = generateIdempotencyKey();
      setActiveTab('orders');
      setNotice({
        type: 'success',
        text:
          data.order.status === 'PENDING_APPROVAL'
            ? `Order ${data.order.orderNumber} placed! Waiting for staff approval.`
            : `Order ${data.order.orderNumber} sent straight to the kitchen!`,
      });
      loadOrders();
    } catch (err) {
      const msg = err?.isTimeout
        ? 'Order request timed out. Please check "My Orders" before retrying — retrying is safe and will not create a duplicate order.'
        : 'Network error placing order. Please check your connection and try again — retrying will not create a duplicate order.';
      setCartError(msg);
    } finally {
      setPlacingOrder(false);
      if (shouldRefreshMenu) {
        loadMenuItems();
      }
    }
  }

  async function handleConfirmCancelOrder(e) {
    e.preventDefault();
    if (!cancelModal.order || cancelModal.reason.trim().length < 3) return;
    setCancelBusy(true);
    try {
      const res = await guestFetch(`/api/orders/guest/${cancelModal.order.id}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: cancelModal.reason.trim() }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setNotice({ type: 'error', text: data?.error?.message || 'Unable to cancel order.' });
      } else {
        setNotice({ type: 'success', text: `Order ${data.order.orderNumber} cancelled.` });
      }
      setCancelModal({ open: false, order: null, reason: '' });
      await loadOrders();
    } catch {
      setNotice({ type: 'error', text: 'Network error cancelling order.' });
    } finally {
      setCancelBusy(false);
    }
  }

  async function handleCallWaiter() {
    if (actionBusy) return;
    setActionBusy('call-waiter');
    try {
      const res = await guestFetch('/api/sessions/current/call-waiter', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setNotice({ type: 'error', text: data?.error?.message || 'Unable to call waiter.' });
      } else {
        setNotice({
          type: 'success',
          text: data.waiterName
            ? `${data.waiterName} has been alerted and will be right with you!`
            : 'Our staff has been alerted and will assist you shortly!',
        });
      }
    } catch (err) {
      setNotice({
        type: 'error',
        text: err?.isTimeout ? err.message : 'Network error calling waiter.',
      });
    } finally {
      setActionBusy(null);
    }
  }

  async function handleRequestBill() {
    if (actionBusy) return;
    setActionBusy('request-bill');
    try {
      const res = await guestFetch('/api/sessions/current/request-bill', { method: 'POST' });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setNotice({ type: 'error', text: data?.error?.message || 'Unable to request bill.' });
      } else {
        setSession((prev) => (prev ? { ...prev, status: 'BILL_REQUESTED' } : prev));
        setNotice({ type: 'success', text: 'Bill requested! Your waiter has been notified.' });
        loadBill();
      }
    } catch (err) {
      setNotice({
        type: 'error',
        text: err?.isTimeout ? err.message : 'Network error requesting bill.',
      });
    } finally {
      setActionBusy(null);
    }
  }

  async function handleServiceChargeConsent(accepted) {
    if (actionBusy) return;
    setActionBusy('service-charge');
    try {
      const res = await guestFetch('/api/bills/guest/service-charge', {
        method: 'POST',
        body: JSON.stringify({ accepted }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setNotice({
          type: 'error',
          text: data?.error?.message || 'Unable to update service charge preference.',
        });
      } else {
        setBillData((prev) => ({ ...prev, bill: data.bill }));
        setNotice({
          type: 'success',
          text: accepted ? 'Service charge added with your consent.' : 'Service charge removed.',
        });
      }
    } catch (err) {
      setNotice({
        type: 'error',
        text: err?.isTimeout ? err.message : 'Network error updating preference.',
      });
    } finally {
      setActionBusy(null);
    }
  }

  async function handleDownloadGuestReceipt() {
    if (actionBusy) return;
    setActionBusy('receipt');
    try {
      const res = await guestFetch('/api/bills/guest/receipt');
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        setNotice({ type: 'error', text: err?.error?.message || 'Receipt is not available yet.' });
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${billData.bill?.billNumber || 'receipt'}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setNotice({
        type: 'error',
        text: err?.isTimeout ? err.message : 'Failed to download receipt PDF.',
      });
    } finally {
      setActionBusy(null);
    }
  }

  async function handleSubmitFeedback(e) {
    e.preventDefault();
    setFeedbackBusy(true);
    setFeedbackError('');
    try {
      const res = await guestFetch('/api/feedback/guest', {
        method: 'POST',
        body: JSON.stringify({
          rating: feedbackRating,
          comment: feedbackComment.trim() || null,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        const msg = data?.error?.message || 'Unable to submit feedback.';
        setFeedbackError(msg);
        setNotice({ type: 'error', text: msg });
      } else {
        setBillData((prev) => ({
          ...prev,
          bill: prev.bill ? { ...prev.bill, feedbackSubmitted: true } : prev.bill,
        }));
        setNotice({ type: 'success', text: 'Thank you for your feedback!' });
      }
    } catch {
      const msg = 'Network error submitting feedback. Please try again.';
      setFeedbackError(msg);
      setNotice({ type: 'error', text: msg });
    } finally {
      setFeedbackBusy(false);
    }
  }

  const cartCount = cart.reduce((s, it) => s + it.quantity, 0);
  const cartQtyMap = useMemo(() => {
    const m = new Map();
    for (const it of cart) m.set(it.menuItemId, it.quantity);
    return m;
  }, [cart]);
  const cartEstimate = estimateCartTotals(cart, restaurant.gstRate);

  if (sessionError) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#090908] px-4 text-[#F5EFE6]">
        <div className="max-w-md rounded-3xl border border-[#9F783C]/40 bg-[#141210] p-8 text-center shadow-2xl">
          <h1 className="font-serif text-3xl font-semibold text-[#F5EFE6]">Session Ended</h1>
          <p className="mt-2.5 text-sm text-[#CFC6B8]">{sessionError}</p>
          <Link
            to={`/t/${encodeURIComponent(qrToken || '')}`}
            className="mt-6 inline-flex min-h-11 items-center rounded-full bg-[#D4AF63] px-7 py-2.5 text-xs font-semibold tracking-[0.16em] text-[#090908] uppercase transition hover:bg-[#E6C27A]"
          >
            Scan / Check In Again
          </Link>
        </div>
      </main>
    );
  }

  return (
    <div className="relative min-h-screen bg-[#090908] pb-28 text-[#E8DFD0]">
      <AmbientBackdrop />
      {/* Subtle atmospheric restaurant backdrop across guest ordering views */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
        <img
          src={BRAND_ASSETS.heroSlider3}
          alt=""
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover opacity-[0.24] brightness-[1.15]"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#090908]/95 via-[#090908]/88 to-[#090908]" />
      </div>

      {/* Sticky Dark Luxury Guest Header */}
      <header className="sticky top-0 z-30 border-b border-[#9F783C]/25 bg-[#090908]/95 backdrop-blur-xl">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-3.5">
          <div className="min-w-0">
            <p className="truncate font-serif text-2xl font-semibold text-[#F5EFE6]">
              {restaurant.name}
            </p>
            <p className="flex items-center gap-2 text-xs text-[#CFC6B8]">
              <span className="font-semibold text-[#E6C27A]">
                Table {session?.tableNumber ?? '…'}
              </span>
              {session?.waiterName && <span>· {session.waiterName}</span>}
              <span
                className={`h-2 w-2 rounded-full ${liveConnected ? 'bg-emerald-400' : 'bg-[#78716C]'}`}
                title={liveConnected ? 'Live updates connected' : 'Connecting…'}
              />
            </p>
          </div>

          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="sc-btn-primary min-h-11 px-4 py-2"
          >
            <span>Cart</span>
            <span className="rounded-full bg-[#090908]/15 px-2 py-0.5 font-mono text-xs font-bold">
              {cartCount}
            </span>
          </button>
        </div>

        {/* Navigation Tabs & Quick Assistance */}
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-[#12110F] px-4">
          <nav aria-label="Guest ordering sections" className="flex gap-1">
            {[
              { id: 'menu', label: 'Browse Menu' },
              { id: 'orders', label: `My Orders (${orders.length})` },
              { id: 'bill', label: 'Bill & Receipt' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                aria-current={activeTab === tab.id ? 'page' : undefined}
                onClick={() => {
                  setActiveTab(tab.id);
                  if (tab.id === 'orders') {
                    setOrdersLoading(true);
                    void loadOrders();
                  } else if (tab.id === 'bill') {
                    setBillLoading(true);
                    void loadBill();
                  }
                }}
                className={`min-h-11 border-b-2 px-3 py-2.5 text-xs font-semibold tracking-wide transition sm:text-sm ${
                  activeTab === tab.id
                    ? 'border-[#E6C27A] text-[#E6C27A]'
                    : 'border-transparent text-[#CFC6B8] hover:text-[#F5EFE6]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>

          <div className="flex gap-2 py-1.5">
            <button
              type="button"
              disabled={actionBusy === 'call-waiter'}
              onClick={handleCallWaiter}
              className="sc-btn-secondary min-h-9 px-3.5 py-1.5 text-[11px] disabled:opacity-60"
            >
              {actionBusy === 'call-waiter' ? 'Alerting…' : 'Call Waiter'}
            </button>
            <button
              type="button"
              disabled={session?.status === 'BILL_REQUESTED' || actionBusy === 'request-bill'}
              onClick={handleRequestBill}
              className="sc-btn-secondary min-h-9 px-3.5 py-1.5 text-[11px] disabled:opacity-60"
            >
              {actionBusy === 'request-bill'
                ? 'Requesting…'
                : session?.status === 'BILL_REQUESTED'
                  ? 'Bill Requested'
                  : 'Request Bill'}
            </button>
          </div>
        </div>
      </header>

      <main className="relative z-10 mx-auto max-w-4xl space-y-6 px-4 py-6">
        {notice.text && (
          <div
            role={notice.type === 'error' ? 'alert' : 'status'}
            className={`flex items-center justify-between rounded-2xl border px-4 py-3 text-sm font-medium ${
              notice.type === 'success'
                ? 'border-emerald-400/45 bg-emerald-950/75 text-emerald-100'
                : 'border-red-400/45 bg-red-950/75 text-red-100'
            }`}
          >
            <span>{notice.text}</span>
            <button
              type="button"
              onClick={() => setNotice({ type: '', text: '' })}
              className="ml-3 rounded-lg px-2 py-1 text-xs font-semibold underline"
            >
              Close
            </button>
          </div>
        )}

        {/* MENU TAB */}
        {activeTab === 'menu' && (
          <div className="space-y-6">
            {!bootstrapLoading &&
              featured.filter((f) => f.available).length > 0 &&
              !debouncedSearch &&
              !categoryFilter && (
                <section>
                  <h2 className="mb-3 text-xs font-semibold tracking-[0.24em] text-[#E6C27A] uppercase">
                    Signature Selections at {restaurant.name}
                  </h2>
                  <div className="flex gap-4 overflow-x-auto pb-2">
                    {featured
                      .filter((f) => f.available)
                      .slice(0, 4)
                      .map((dish) => (
                        <div
                          key={dish.id}
                          className="flex w-60 shrink-0 flex-col justify-between overflow-hidden rounded-2xl border border-[#9F783C]/30 bg-[#141210] shadow-lg"
                        >
                          <div className="relative aspect-[16/9] w-full overflow-hidden bg-[#090908]">
                            <img
                              src={
                                dish.imageUrl ||
                                CATEGORY_THUMBS[dish.categoryName] ||
                                '/images/dish-curry.jpg'
                              }
                              alt=""
                              loading="lazy"
                              decoding="async"
                              className="h-full w-full object-cover"
                            />
                            <div
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#141210] via-transparent to-transparent"
                            />
                          </div>
                          <div className="flex flex-1 flex-col justify-between p-4">
                            <div>
                              <div className="flex items-center gap-2">
                                <VegBadge isVeg={dish.isVeg} tone="dark" />
                                <p className="truncate font-serif text-lg font-semibold text-[#F5EFE6]">
                                  {dish.name}
                                </p>
                              </div>
                              <p className="mt-1 font-mono text-sm font-semibold text-[#E6C27A] tabular-nums">
                                {formatInr(dish.price)}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => addToCart(dish)}
                              className="sc-btn-primary mt-3 min-h-10 w-full py-2"
                            >
                              + Add
                            </button>
                          </div>
                        </div>
                      ))}
                  </div>
                </section>
              )}

            {/* Category Pills */}
            <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Categories">
              <button
                type="button"
                aria-pressed={categoryFilter === ''}
                onClick={() => setCategoryFilter('')}
                className={`min-h-10 shrink-0 rounded-full px-4 py-1.5 text-xs font-semibold tracking-wider uppercase transition ${
                  categoryFilter === ''
                    ? 'bg-[#D4AF63] text-[#090908]'
                    : 'border border-[#9F783C]/35 bg-[#141210] text-[#CFC6B8]'
                }`}
              >
                All
              </button>
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  aria-pressed={categoryFilter === String(cat.id)}
                  onClick={() => setCategoryFilter(String(cat.id))}
                  className={`min-h-10 shrink-0 rounded-full px-4 py-1.5 text-xs font-semibold tracking-wider uppercase transition ${
                    categoryFilter === String(cat.id)
                      ? 'bg-[#D4AF63] text-[#090908]'
                      : 'border border-[#9F783C]/35 bg-[#141210] text-[#CFC6B8]'
                  }`}
                >
                  {cat.name}
                </button>
              ))}
            </div>

            {/* Search & Filters */}
            <div className="grid grid-cols-1 gap-2.5 rounded-2xl border border-[#9F783C]/25 bg-[#141210] p-3.5 shadow-lg sm:grid-cols-12">
              <div className="sm:col-span-4">
                <label htmlFor="guest-menu-search" className="sr-only">
                  Search dishes
                </label>
                <input
                  id="guest-menu-search"
                  type="search"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search dishes…"
                  className="min-h-10 w-full rounded-xl border border-[#9F783C]/35 bg-[#090908] px-3 py-2 text-sm text-[#F5EFE6] placeholder-[#ABA090] outline-none focus:border-[#E6C27A]"
                />
              </div>

              <select
                aria-label="Dietary filter"
                value={dietFilter}
                onChange={(e) => setDietFilter(e.target.value)}
                className="min-h-10 rounded-xl border border-[#9F783C]/35 bg-[#090908] px-2.5 py-2 text-xs text-[#F5EFE6] sm:col-span-2"
              >
                <option value="all">Veg &amp; Non-Veg</option>
                <option value="veg">Veg only</option>
                <option value="nonveg">Non-Veg only</option>
              </select>

              <div className="sm:col-span-2">
                <label htmlFor="guest-max-price" className="sr-only">
                  Maximum price in INR
                </label>
                <input
                  id="guest-max-price"
                  type="number"
                  min={0}
                  value={maxPrice}
                  onChange={(e) => setMaxPrice(e.target.value)}
                  placeholder="Max ₹"
                  className="min-h-10 w-full rounded-xl border border-[#9F783C]/35 bg-[#090908] px-2.5 py-2 text-xs text-[#F5EFE6] placeholder-[#ABA090] outline-none focus:border-[#E6C27A]"
                />
              </div>

              <select
                aria-label="Sort dishes"
                value={sortOption}
                onChange={(e) => setSortOption(e.target.value)}
                className="min-h-10 rounded-xl border border-[#9F783C]/35 bg-[#090908] px-2.5 py-2 text-xs text-[#F5EFE6] sm:col-span-2"
              >
                <option value="name-asc">Name A–Z</option>
                <option value="price-asc">Price Low–High</option>
                <option value="price-desc">Price High–Low</option>
                <option value="popular-desc">Most Popular</option>
              </select>

              <label
                htmlFor="guest-available-only"
                className="flex min-h-10 cursor-pointer items-center gap-2 px-1 text-xs font-medium text-[#CFC6B8] sm:col-span-2"
              >
                <input
                  id="guest-available-only"
                  type="checkbox"
                  checked={availableOnly}
                  onChange={(e) => setAvailableOnly(e.target.checked)}
                  className="h-4 w-4 accent-[#D4AF63]"
                />
                Available
              </label>
            </div>

            {/* Dish List */}
            {menuLoading ? (
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                {[1, 2, 3, 4].map((n) => (
                  <div
                    key={n}
                    className="h-36 animate-pulse rounded-2xl border border-[#9F783C]/20 bg-[#141210]"
                  />
                ))}
              </div>
            ) : items.length === 0 ? (
              <div className="rounded-2xl border border-[#9F783C]/25 bg-[#141210] p-10 text-center text-sm text-[#CFC6B8]">
                No dishes match your search or filters.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {items.map((dish) => {
                  const qty = cartQtyMap.get(dish.id) || 0;
                  return (
                    <article
                      key={dish.id}
                      className={`group flex flex-col justify-between overflow-hidden rounded-2xl border bg-[#141210] transition hover:border-[#D4AF63]/50 ${
                        dish.available ? 'border-[#9F783C]/25' : 'border-white/10 opacity-70'
                      }`}
                    >
                      <div className="flex gap-3.5 p-4">
                        <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-[#9F783C]/25 bg-[#090908]">
                          <img
                            src={
                              dish.imageUrl ||
                              CATEGORY_THUMBS[dish.categoryName] ||
                              '/images/dish-curry.jpg'
                            }
                            alt=""
                            loading="lazy"
                            decoding="async"
                            className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2">
                              <VegBadge isVeg={dish.isVeg} tone="dark" />
                              <h3 className="truncate font-serif text-xl font-semibold text-[#F5EFE6]">
                                {dish.name}
                              </h3>
                            </div>
                            <span className="shrink-0 font-mono text-sm font-bold text-[#E6C27A] tabular-nums">
                              {formatInr(dish.price)}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[10px] font-medium tracking-[0.16em] text-[#ABA090] uppercase">
                            {dish.categoryName}
                          </p>
                          {dish.description && (
                            <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-[#CFC6B8]">
                              {dish.description}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center justify-between border-t border-[#9F783C]/15 bg-[#100E0D] px-4 py-3">
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold tracking-wider uppercase ${
                            dish.available
                              ? 'border-emerald-400/35 bg-emerald-950/80 text-emerald-200'
                              : 'border-red-400/35 bg-red-950/80 text-red-200'
                          }`}
                        >
                          {dish.available ? 'Available' : 'Sold out'}
                        </span>

                        {dish.available ? (
                          qty > 0 ? (
                            <div className="inline-flex items-center gap-2 rounded-full border border-[#D4AF63]/55 bg-[#1C1813] px-2 py-1">
                              <button
                                type="button"
                                aria-label={`Decrease quantity of ${dish.name}`}
                                onClick={() => updateQty(dish.id, -1)}
                                className="flex h-8 w-8 items-center justify-center rounded-full bg-[#090908] text-sm font-bold text-[#F5EFE6]"
                              >
                                −
                              </button>
                              <span className="min-w-[18px] text-center font-mono text-xs font-bold text-[#E6C27A]">
                                {qty}
                              </span>
                              <button
                                type="button"
                                aria-label={`Increase quantity of ${dish.name}`}
                                onClick={() => updateQty(dish.id, 1)}
                                className="flex h-8 w-8 items-center justify-center rounded-full bg-[#D4AF63] text-sm font-bold text-[#090908]"
                              >
                                +
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => addToCart(dish)}
                              className="sc-btn-primary min-h-10 px-4 py-2"
                            >
                              Add to Cart
                            </button>
                          )
                        ) : (
                          <button
                            type="button"
                            disabled
                            className="sc-btn-secondary min-h-10 px-4 py-2"
                          >
                            Unavailable
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ORDERS TRACKING TAB */}
        {activeTab === 'orders' && (
          <div className="space-y-4">
            {ordersSummary && ordersSummary.activeOrderCount > 0 && (
              <section className="rounded-3xl border border-[#D4AF63]/40 bg-[#141210] p-5 text-sm shadow-lg">
                <h2 className="font-serif text-2xl font-semibold text-[#E6C27A]">
                  Running Table Total (Est. with GST)
                </h2>
                <div className="mt-3 grid grid-cols-2 gap-3 text-xs text-[#CFC6B8] sm:grid-cols-4">
                  <div>
                    <span className="text-[#ABA090]">Subtotal</span>
                    <p className="mt-0.5 font-mono font-semibold text-[#F5EFE6] tabular-nums">
                      {formatInr(ordersSummary.subtotal)}
                    </p>
                  </div>
                  <div>
                    <span className="text-[#ABA090]">
                      CGST ({Number(ordersSummary.gstRate) / 2}%)
                    </span>
                    <p className="mt-0.5 font-mono font-semibold text-[#F5EFE6] tabular-nums">
                      {formatInr(ordersSummary.cgst)}
                    </p>
                  </div>
                  <div>
                    <span className="text-[#ABA090]">
                      SGST ({Number(ordersSummary.gstRate) / 2}%)
                    </span>
                    <p className="mt-0.5 font-mono font-semibold text-[#F5EFE6] tabular-nums">
                      {formatInr(ordersSummary.sgst)}
                    </p>
                  </div>
                  <div>
                    <span className="text-[#ABA090]">Grand Total</span>
                    <p className="mt-0.5 font-mono text-sm font-bold text-[#E6C27A] tabular-nums">
                      {formatInr(ordersSummary.grandTotal)}
                    </p>
                  </div>
                </div>
              </section>
            )}

            {ordersLoading ? (
              <div className="space-y-3">
                {[1, 2].map((n) => (
                  <div
                    key={n}
                    className="h-40 animate-pulse rounded-3xl border border-[#9F783C]/20 bg-[#141210]"
                  />
                ))}
              </div>
            ) : orders.length === 0 ? (
              <div className="rounded-3xl border border-[#9F783C]/25 bg-[#141210] p-10 text-center">
                <p className="font-serif text-2xl font-semibold text-[#F5EFE6]">
                  No orders placed yet
                </p>
                <p className="mt-1.5 text-xs text-[#CFC6B8]">
                  Browse the menu and add dishes to place your first order.
                </p>
                <button
                  type="button"
                  onClick={() => setActiveTab('menu')}
                  className="mt-5 inline-flex min-h-10 items-center rounded-full bg-[#D4AF63] px-6 py-2 text-xs font-semibold tracking-wider text-[#090908] uppercase"
                >
                  Browse Menu
                </button>
              </div>
            ) : (
              orders.map((order) => (
                <GuestOrderCard
                  key={order.id}
                  order={order}
                  onRequestCancel={(selectedOrder) =>
                    setCancelModal({ open: true, order: selectedOrder, reason: '' })
                  }
                />
              ))
            )}
          </div>
        )}

        {/* BILL, RECEIPT & FEEDBACK TAB */}
        {activeTab === 'bill' && (
          <GuestBillSection
            restaurant={restaurant}
            session={session}
            billData={billData}
            billLoading={billLoading}
            onRequestBill={handleRequestBill}
            onServiceChargeConsent={handleServiceChargeConsent}
            onDownloadReceipt={handleDownloadGuestReceipt}
            feedbackRating={feedbackRating}
            onFeedbackRatingChange={setFeedbackRating}
            feedbackComment={feedbackComment}
            onFeedbackCommentChange={setFeedbackComment}
            feedbackBusy={feedbackBusy}
            feedbackError={feedbackError}
            onSubmitFeedback={handleSubmitFeedback}
          />
        )}
      </main>

      {/* Sticky Bottom Cart Bar */}
      {cartCount > 0 && !cartOpen && (
        <div className="fixed right-0 bottom-0 left-0 z-20 border-t border-[#D4AF63]/40 bg-[#090908]/95 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] text-[#F5EFE6] shadow-2xl backdrop-blur-xl">
          <div className="mx-auto flex max-w-4xl items-center justify-between gap-3">
            <div>
              <p className="text-xs text-[#CFC6B8]">
                {cartCount} item{cartCount === 1 ? '' : 's'} in cart
              </p>
              <p className="font-mono text-sm font-bold text-[#E6C27A] tabular-nums">
                Est. {formatInr(cartEstimate.total)} (incl. GST)
              </p>
            </div>
            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="min-h-11 rounded-full bg-[#D4AF63] px-6 py-2.5 text-xs font-semibold tracking-[0.14em] text-[#090908] uppercase transition hover:bg-[#E6C27A]"
            >
              View Cart &amp; Order →
            </button>
          </div>
        </div>
      )}

      {/* Cart Drawer Modal */}
      <GuestModal
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        titleId="guest-cart-title"
        align="sheet"
        maxWidthClass="max-w-lg"
      >
        <div className="flex items-center justify-between border-b border-[#9F783C]/25 px-5 py-4">
          <h2 id="guest-cart-title" className="font-serif text-2xl font-semibold text-[#F5EFE6]">
            Your Cart ({cartCount})
          </h2>
          <div className="flex items-center gap-3">
            {cart.length > 0 && (
              <button
                type="button"
                onClick={() => setClearConfirmOpen(true)}
                className="text-xs font-semibold text-red-300 hover:underline"
              >
                Clear Cart
              </button>
            )}
            <button
              type="button"
              onClick={() => setCartOpen(false)}
              className="sc-btn-secondary min-h-9 px-3.5 py-1"
            >
              Close
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {cart.length === 0 ? (
            <p className="py-10 text-center text-sm text-[#CFC6B8]">Your cart is empty.</p>
          ) : (
            <>
              {cart.map((it) => (
                <div
                  key={it.menuItemId}
                  className="rounded-2xl border border-[#9F783C]/25 bg-[#090908] p-3.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <VegBadge isVeg={it.isVeg} tone="dark" />
                      <div>
                        <p className="text-sm font-semibold text-[#F5EFE6]">{it.name}</p>
                        <p className="font-mono text-xs text-[#ABA090]">
                          {formatInr(it.price)} each
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeFromCart(it.menuItemId)}
                      className="text-xs font-semibold text-red-300 hover:underline"
                    >
                      Remove
                    </button>
                  </div>

                  <div className="mt-3 flex items-center justify-between">
                    <div className="inline-flex items-center gap-2 rounded-full border border-[#9F783C]/40 bg-[#141210] px-2 py-1">
                      <button
                        type="button"
                        aria-label={`Decrease quantity of ${it.name}`}
                        onClick={() => updateQty(it.menuItemId, -1)}
                        className="flex h-8 w-8 items-center justify-center rounded-full bg-[#090908] font-bold text-[#F5EFE6]"
                      >
                        −
                      </button>
                      <span className="min-w-[18px] text-center font-mono text-xs font-bold text-[#E6C27A]">
                        {it.quantity}
                      </span>
                      <button
                        type="button"
                        aria-label={`Increase quantity of ${it.name}`}
                        onClick={() => updateQty(it.menuItemId, 1)}
                        className="flex h-8 w-8 items-center justify-center rounded-full bg-[#D4AF63] font-bold text-[#090908]"
                      >
                        +
                      </button>
                    </div>
                    <span className="font-mono text-sm font-bold text-[#E6C27A] tabular-nums">
                      {formatInr(Number(it.price) * it.quantity)}
                    </span>
                  </div>

                  <label htmlFor={`item-note-${it.menuItemId}`} className="sr-only">
                    Cooking note for {it.name}
                  </label>
                  <input
                    id={`item-note-${it.menuItemId}`}
                    type="text"
                    maxLength={250}
                    value={it.notes}
                    onChange={(e) => updateItemNotes(it.menuItemId, e.target.value)}
                    placeholder="Cooking note (e.g. less spicy, no onion)"
                    className="mt-2.5 min-h-10 w-full rounded-xl border border-[#9F783C]/30 bg-[#141210] px-3 py-1.5 text-xs text-[#F5EFE6] placeholder-[#ABA090] outline-none focus:border-[#E6C27A]"
                  />
                </div>
              ))}

              <div>
                <label
                  htmlFor="guest-order-notes"
                  className="mb-1.5 block text-xs font-semibold tracking-wider text-[#CFC6B8] uppercase"
                >
                  Order Notes (optional)
                </label>
                <textarea
                  id="guest-order-notes"
                  rows={2}
                  maxLength={300}
                  value={orderNotes}
                  onChange={(e) => setOrderNotes(e.target.value)}
                  placeholder="Any special request for the kitchen?"
                  className="w-full rounded-xl border border-[#9F783C]/30 bg-[#090908] px-3 py-2 text-xs text-[#F5EFE6] placeholder-[#ABA090] outline-none focus:border-[#E6C27A]"
                />
              </div>
            </>
          )}
        </div>

        {cart.length > 0 && (
          <div className="border-t border-[#9F783C]/25 bg-[#0D0C0B] px-5 py-4">
            <div className="space-y-1 text-xs text-[#CFC6B8]">
              <div className="flex justify-between">
                <span>Item Subtotal</span>
                <span className="font-mono tabular-nums">{formatInr(cartEstimate.subtotal)}</span>
              </div>
              <div className="flex justify-between">
                <span>CGST ({Number(restaurant.gstRate) / 2}%)</span>
                <span className="font-mono tabular-nums">{formatInr(cartEstimate.cgst)}</span>
              </div>
              <div className="flex justify-between">
                <span>SGST ({Number(restaurant.gstRate) / 2}%)</span>
                <span className="font-mono tabular-nums">{formatInr(cartEstimate.sgst)}</span>
              </div>
              <div className="flex justify-between pt-1.5 text-sm font-bold text-[#F5EFE6]">
                <span>Estimated Grand Total</span>
                <span className="font-mono text-[#E6C27A] tabular-nums">
                  {formatInr(cartEstimate.total)}
                </span>
              </div>
              <p className="pt-1 text-[11px] text-[#ABA090]">
                Final prices and GST are calculated securely on the server. No service charge is
                added.
              </p>
            </div>

            {cartError && (
              <div
                role="alert"
                className="mt-3 rounded-xl border border-red-400/45 bg-red-950/75 px-3 py-2 text-xs font-medium text-red-100"
              >
                {cartError}
              </div>
            )}

            <button
              type="button"
              disabled={placingOrder}
              onClick={handlePlaceOrder}
              className="sc-btn-primary mt-3 min-h-12 w-full py-3 disabled:opacity-60"
            >
              {placingOrder ? 'Placing Order…' : 'Place Order'}
            </button>
          </div>
        )}
      </GuestModal>

      {/* In-App Clear Cart Confirmation Modal */}
      <GuestModal
        open={clearConfirmOpen}
        onClose={() => setClearConfirmOpen(false)}
        titleId="clear-cart-title"
        maxWidthClass="max-w-sm"
      >
        <div className="p-6">
          <h2 id="clear-cart-title" className="font-serif text-2xl font-semibold text-[#F5EFE6]">
            Clear your cart?
          </h2>
          <p className="mt-2 text-sm text-[#CFC6B8]">
            This will remove all {cartCount} item{cartCount === 1 ? '' : 's'} and notes from your
            current cart.
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setClearConfirmOpen(false)}
              className="min-h-10 rounded-full border border-[#9F783C]/40 px-4 py-2 text-xs font-semibold text-[#F5EFE6]"
            >
              Keep Items
            </button>
            <button
              type="button"
              onClick={confirmClearCart}
              className="min-h-10 rounded-full bg-red-700 px-4 py-2 text-xs font-semibold text-white hover:bg-red-600"
            >
              Clear Cart
            </button>
          </div>
        </div>
      </GuestModal>

      {/* Cancel Order Modal */}
      <GuestModal
        open={cancelModal.open && Boolean(cancelModal.order)}
        onClose={() => setCancelModal({ open: false, order: null, reason: '' })}
        titleId="cancel-order-title"
        maxWidthClass="max-w-sm"
      >
        {cancelModal.order && (
          <form onSubmit={handleConfirmCancelOrder} className="p-6">
            <h2
              id="cancel-order-title"
              className="font-serif text-2xl font-semibold text-[#F5EFE6]"
            >
              Cancel {cancelModal.order.orderNumber}?
            </h2>
            <p className="mt-1 text-xs text-[#CFC6B8]">
              Orders can only be cancelled before the kitchen starts preparing them.
            </p>
            <label htmlFor="cancel-order-reason" className="sr-only">
              Reason for cancellation
            </label>
            <textarea
              id="cancel-order-reason"
              required
              minLength={3}
              maxLength={300}
              rows={3}
              value={cancelModal.reason}
              onChange={(e) => setCancelModal((m) => ({ ...m, reason: e.target.value }))}
              placeholder="Reason for cancellation (required)"
              className="mt-3 w-full rounded-xl border border-[#9F783C]/35 bg-[#090908] px-3 py-2 text-sm text-[#F5EFE6] placeholder-[#ABA090] outline-none focus:border-[#E6C27A]"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCancelModal({ open: false, order: null, reason: '' })}
                className="min-h-10 rounded-full border border-[#9F783C]/40 px-4 py-2 text-xs font-semibold text-[#F5EFE6]"
              >
                Keep Order
              </button>
              <button
                type="submit"
                disabled={cancelBusy}
                className="min-h-10 rounded-full bg-red-700 px-4 py-2 text-xs font-semibold text-white hover:bg-red-600 disabled:opacity-60"
              >
                {cancelBusy ? 'Cancelling…' : 'Confirm Cancel'}
              </button>
            </div>
          </form>
        )}
      </GuestModal>
    </div>
  );
}
