import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  cancelPurchaseOrder,
  createPurchaseOrder,
  fetchAllIngredients,
  fetchAllSuppliers,
  fetchGoodsReceipts,
  fetchPurchaseOrderById,
  fetchPurchaseOrders,
  fetchPurchaseOrderSummary,
  receivePurchaseOrder,
  submitPurchaseOrder,
  updatePurchaseOrder,
} from '../../services/inventoryApi.js';
import { getTodayIstDateString, isPositiveDecimal } from '../../utils/decimal.js';
import SearchableSelect from './SearchableSelect.jsx';

const STATUS_BADGE = {
  DRAFT: 'bg-stone-200 text-stone-800',
  SUBMITTED: 'bg-blue-100 text-blue-800',
  PARTIALLY_RECEIVED: 'bg-amber-100 text-amber-900',
  RECEIVED: 'bg-emerald-100 text-emerald-800',
  CANCELLED: 'bg-red-100 text-red-800',
};

const STATUS_LABELS = {
  DRAFT: 'Draft',
  SUBMITTED: 'Submitted',
  PARTIALLY_RECEIVED: 'Partially Received',
  RECEIVED: 'Received',
  CANCELLED: 'Cancelled',
};

function makeIdempotencyKey(prefix = 'grn') {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function formatMoney(val) {
  if (val === undefined || val === null || val === '') return '—';
  return `₹${val}`;
}

export default function PurchaseOrdersPanel({
  isOwner = false,
  refreshKey = 0,
  onStockChanged,
  refIngredients = null,
  refSuppliers = null,
  refsLoading = false,
  refsError = '',
}) {
  const [subView, setSubView] = useState('orders'); // 'orders' | 'receipts'
  const [summary, setSummary] = useState(null);
  const [orders, setOrders] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0, totalPages: 1 });
  const [filters, setFilters] = useState({ q: '', supplierId: '', status: '', startDate: '', endDate: '', page: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const submittingPoIdsRef = useRef(new Set());
  const [submittingPoIds, setSubmittingPoIds] = useState(() => new Set());
  const savingPoRef = useRef(false);
  const receivingRef = useRef(false);

  // Fallback local reference lists when rendered standalone (e.g. unit tests)
  const [localSuppliers, setLocalSuppliers] = useState([]);
  const [localIngredients, setLocalIngredients] = useState([]);
  const [localRefsLoading, setLocalRefsLoading] = useState(false);
  const [localRefsError, setLocalRefsError] = useState('');

  const suppliers = refSuppliers !== null ? refSuppliers : localSuppliers;
  const ingredients = refIngredients !== null ? refIngredients : localIngredients;
  const effectiveRefsLoading = refSuppliers !== null && refIngredients !== null ? refsLoading : localRefsLoading;
  const effectiveRefsError = refSuppliers !== null && refIngredients !== null ? refsError : localRefsError;

  const activeSuppliers = useMemo(() => suppliers.filter((s) => s.active !== false), [suppliers]);
  const activeIngredients = useMemo(() => ingredients.filter((i) => i.active !== false), [ingredients]);
  const supplierOptions = useMemo(
    () => activeSuppliers.map((s) => ({ value: String(s.id), label: s.name, searchText: s.gstin || '' })),
    [activeSuppliers]
  );
  const allSupplierOptions = useMemo(
    () => suppliers.map((s) => ({ value: String(s.id), label: `${s.name}${s.active === false ? ' (Inactive)' : ''}`, searchText: s.gstin || '' })),
    [suppliers]
  );
  const ingredientOptions = useMemo(
    () => activeIngredients.map((i) => ({ value: String(i.id), label: `${i.name} (${i.unit})`, searchText: `${i.sku || ''} ${i.category || ''}` })),
    [activeIngredients]
  );

  // Global GRN receipts history
  const [receipts, setReceipts] = useState([]);
  const [receiptPagination, setReceiptPagination] = useState({ page: 1, limit: 25, total: 0, totalPages: 1 });
  const [receiptFilters, setReceiptFilters] = useState({ q: '', supplierId: '', startDate: '', endDate: '', page: 1 });
  const [receiptsLoading, setReceiptsLoading] = useState(false);
  const [receiptsError, setReceiptsError] = useState('');

  // Create / Edit PO modal
  const [poModal, setPoModal] = useState({
    open: false,
    mode: 'create',
    targetId: null,
    supplierId: '',
    expectedDate: '',
    notes: '',
    items: [{ ingredientId: '', orderedQty: '', expectedUnitCost: '', notes: '' }],
    saving: false,
    error: '',
  });

  // Detail modal
  const [detailModal, setDetailModal] = useState({ open: false, loading: false, data: null, error: '' });

  // Receive Goods (GRN) modal
  const grnIdemRef = useRef('');
  const [receiveModal, setReceiveModal] = useState({
    open: false,
    po: null,
    receivedOn: '',
    invoiceNumber: '',
    notes: '',
    lines: [],
    saving: false,
    error: '',
  });

  // Cancel PO modal
  const [cancelModal, setCancelModal] = useState({ open: false, po: null, reason: '', saving: false, error: '' });

  const loadRefs = useCallback(async () => {
    if (refSuppliers !== null && refIngredients !== null) return;
    setLocalRefsLoading(true);
    setLocalRefsError('');
    try {
      const [allSups, allIngs] = await Promise.all([
        fetchAllSuppliers({ active: true }),
        fetchAllIngredients({ active: true }),
      ]);
      setLocalSuppliers(allSups);
      setLocalIngredients(allIngs);
    } catch (err) {
      setLocalRefsError(err.message || 'Unable to load complete supplier/ingredient lists.');
    } finally {
      setLocalRefsLoading(false);
    }
  }, [refSuppliers, refIngredients]);

  const loadSummary = useCallback(async () => {
    try {
      const res = await fetchPurchaseOrderSummary();
      setSummary(res.summary || null);
    } catch {
      // non-fatal
    }
  }, []);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetchPurchaseOrders({
        q: filters.q,
        supplierId: filters.supplierId,
        status: filters.status,
        startDate: filters.startDate,
        endDate: filters.endDate,
        page: filters.page,
        limit: 20,
      });
      setOrders(res.purchaseOrders || []);
      setPagination(res.pagination || { page: 1, limit: 20, total: 0, totalPages: 1 });
    } catch (err) {
      setError(err.message || 'Failed to load purchase orders.');
    } finally {
      setLoading(false);
    }
  }, [filters]);

  const loadReceipts = useCallback(async () => {
    setReceiptsLoading(true);
    setReceiptsError('');
    try {
      const res = await fetchGoodsReceipts({
        q: receiptFilters.q,
        supplierId: receiptFilters.supplierId,
        startDate: receiptFilters.startDate,
        endDate: receiptFilters.endDate,
        page: receiptFilters.page,
        limit: 25,
      });
      setReceipts(res.receipts || []);
      setReceiptPagination(res.pagination || { page: 1, limit: 25, total: 0, totalPages: 1 });
    } catch (err) {
      setReceiptsError(err.message || 'Failed to load receiving history.');
    } finally {
      setReceiptsLoading(false);
    }
  }, [receiptFilters]);

  useEffect(() => {
    loadRefs();
  }, [loadRefs, refreshKey]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary, refreshKey]);

  useEffect(() => {
    if (subView === 'orders') loadOrders();
  }, [subView, loadOrders, refreshKey]);

  useEffect(() => {
    if (subView === 'receipts') loadReceipts();
  }, [subView, loadReceipts, refreshKey]);

  function openCreatePo() {
    setNotice('');
    setPoModal({
      open: true,
      mode: 'create',
      targetId: null,
      supplierId: '',
      expectedDate: '',
      notes: '',
      items: [{ ingredientId: '', orderedQty: '', expectedUnitCost: '', notes: '' }],
      saving: false,
      error: '',
    });
  }

  async function openEditPo(poSummary) {
    setNotice('');
    try {
      const res = await fetchPurchaseOrderById(poSummary.id);
      const po = res.purchaseOrder;
      setPoModal({
        open: true,
        mode: 'edit',
        targetId: po.id,
        supplierId: String(po.supplierId),
        expectedDate: po.expectedDate || '',
        notes: po.notes || '',
        items: (po.items || []).map((it) => ({
          ingredientId: String(it.ingredientId),
          orderedQty: it.orderedQty || '',
          expectedUnitCost: it.expectedUnitCost || '',
          notes: it.notes || '',
        })),
        saving: false,
        error: '',
      });
    } catch (err) {
      setError(err.message || 'Unable to load purchase order for editing.');
    }
  }

  async function openDetail(poId) {
    setDetailModal({ open: true, loading: true, data: null, error: '' });
    try {
      const res = await fetchPurchaseOrderById(poId);
      setDetailModal({ open: true, loading: false, data: res.purchaseOrder, error: '' });
    } catch (err) {
      setDetailModal({ open: true, loading: false, data: null, error: err.message || 'Unable to load PO details.' });
    }
  }

  async function openReceiveModal(poOrId) {
    setNotice('');
    try {
      const poId = typeof poOrId === 'object' ? poOrId.id : poOrId;
      const res = await fetchPurchaseOrderById(poId);
      const po = res.purchaseOrder;
      grnIdemRef.current = makeIdempotencyKey(`grn-${po.id}`);
      const outstandingLines = (po.items || [])
        .filter((it) => isPositiveDecimal(it.outstandingQty, 3))
        .map((it) => ({
          purchaseOrderItemId: it.id,
          ingredientName: it.ingredientName,
          unit: it.unit,
          orderedQty: it.orderedQty,
          alreadyReceivedQty: it.receivedQty,
          outstandingQty: it.outstandingQty,
          receivedQty: '',
          totalCost: '',
          batchNumber: '',
          expiryDate: '',
          notes: '',
        }));
      setReceiveModal({
        open: true,
        po,
        receivedOn: '',
        invoiceNumber: '',
        notes: '',
        lines: outstandingLines,
        saving: false,
        error: '',
      });
    } catch (err) {
      setError(err.message || 'Unable to load purchase order for receiving.');
    }
  }

  async function handleSavePo(e) {
    e.preventDefault();
    if (savingPoRef.current) return;
    savingPoRef.current = true;
    setPoModal((p) => ({ ...p, saving: true, error: '' }));
    try {
      const items = poModal.items.map((it) => ({
        ingredientId: Number(it.ingredientId),
        orderedQty: it.orderedQty.trim(),
        ...(isOwner && it.expectedUnitCost.trim() !== '' ? { expectedUnitCost: it.expectedUnitCost.trim() } : {}),
        notes: it.notes.trim() || null,
      }));
      const payload = {
        supplierId: Number(poModal.supplierId),
        expectedDate: poModal.expectedDate || null,
        notes: poModal.notes.trim() || null,
        items,
      };
      if (poModal.mode === 'create') {
        const res = await createPurchaseOrder(payload);
        setNotice(`Created draft purchase order ${res.purchaseOrder.poNumber}.`);
      } else {
        const res = await updatePurchaseOrder(poModal.targetId, payload);
        setNotice(`Updated draft purchase order ${res.purchaseOrder.poNumber}.`);
      }
      setPoModal((p) => ({ ...p, open: false, saving: false }));
      await Promise.all([loadOrders(), loadSummary()]);
    } catch (err) {
      setPoModal((p) => ({ ...p, saving: false, error: err.message || 'Could not save purchase order.' }));
    } finally {
      savingPoRef.current = false;
    }
  }

  async function handleSubmitPo(po) {
    if (submittingPoIdsRef.current.has(po.id)) return;
    submittingPoIdsRef.current.add(po.id);
    setSubmittingPoIds((prev) => {
      const next = new Set(prev);
      next.add(po.id);
      return next;
    });
    setError('');
    setNotice('');
    try {
      const res = await submitPurchaseOrder(po.id);
      setNotice(`Purchase order ${res.purchaseOrder.poNumber} submitted for receiving.`);
      if (detailModal.open && detailModal.data?.id === po.id) {
        openDetail(po.id);
      }
      await Promise.all([loadOrders(), loadSummary()]);
    } catch (err) {
      setError(err.message || 'Could not submit purchase order.');
    } finally {
      submittingPoIdsRef.current.delete(po.id);
      setSubmittingPoIds((prev) => {
        const next = new Set(prev);
        next.delete(po.id);
        return next;
      });
    }
  }

  async function handleCancelPoSubmit(e) {
    e.preventDefault();
    if (!cancelModal.po) return;
    setCancelModal((p) => ({ ...p, saving: true, error: '' }));
    try {
      const res = await cancelPurchaseOrder(cancelModal.po.id, cancelModal.reason.trim());
      setNotice(`Purchase order ${res.purchaseOrder.poNumber} cancelled.`);
      const cancelledId = cancelModal.po.id;
      setCancelModal({ open: false, po: null, reason: '', saving: false, error: '' });
      if (detailModal.open && detailModal.data?.id === cancelledId) {
        openDetail(cancelledId);
      }
      await Promise.all([loadOrders(), loadSummary()]);
    } catch (err) {
      setCancelModal((p) => ({ ...p, saving: false, error: err.message || 'Could not cancel purchase order.' }));
    }
  }

  async function handleReceiveSubmit(e) {
    e.preventDefault();
    if (!receiveModal.po || receivingRef.current) return;
    const filledLines = receiveModal.lines.filter((l) => l.receivedQty.trim() !== '');
    if (filledLines.length === 0) {
      setReceiveModal((p) => ({ ...p, error: 'Enter a received quantity for at least one line item.' }));
      return;
    }
    if (isOwner && filledLines.some((l) => l.totalCost.trim() === '')) {
      setReceiveModal((p) => ({ ...p, error: 'Enter total cost for every received line item.' }));
      return;
    }
    const effectiveReceivedOn = receiveModal.receivedOn || getTodayIstDateString();
    if (filledLines.some((l) => l.expiryDate && l.expiryDate < effectiveReceivedOn)) {
      setReceiveModal((p) => ({
        ...p,
        error: 'Expiry date must be on or after the received date.',
      }));
      return;
    }

    receivingRef.current = true;
    setReceiveModal((p) => ({ ...p, saving: true, error: '' }));
    try {
      const payload = {
        receivedOn: receiveModal.receivedOn || null,
        invoiceNumber: receiveModal.invoiceNumber.trim() || null,
        notes: receiveModal.notes.trim() || null,
        idempotencyKey: grnIdemRef.current,
        items: filledLines.map((l) => ({
          purchaseOrderItemId: l.purchaseOrderItemId,
          receivedQty: l.receivedQty.trim(),
          ...(isOwner ? { totalCost: l.totalCost.trim() } : {}),
          batchNumber: l.batchNumber.trim() || null,
          expiryDate: l.expiryDate || null,
          notes: l.notes.trim() || null,
        })),
      };
      const res = await receivePurchaseOrder(receiveModal.po.id, payload);
      const poNumber = res.purchaseOrder.poNumber;
      setNotice(
        res.replayed
          ? `Duplicate GRN request safely ignored for ${poNumber}.`
          : `Goods received for ${poNumber} — status is now ${STATUS_LABELS[res.purchaseOrder.status] || res.purchaseOrder.status}.`
      );
      const targetPoId = receiveModal.po.id;
      setReceiveModal({ open: false, po: null, receivedOn: '', invoiceNumber: '', notes: '', lines: [], saving: false, error: '' });
      if (detailModal.open && detailModal.data?.id === targetPoId) {
        openDetail(targetPoId);
      }
      await Promise.all([loadOrders(), loadSummary()]);
      if (subView === 'receipts') loadReceipts();
      onStockChanged?.();
    } catch (err) {
      setReceiveModal((p) => ({ ...p, saving: false, error: err.message || 'Could not record goods received.' }));
    } finally {
      receivingRef.current = false;
    }
  }

  return (
    <section className="space-y-4">
      {/* Sub-navigation & Create Button */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setSubView('orders')}
            className={`rounded-lg px-3.5 py-1.5 text-sm font-medium transition ${
              subView === 'orders'
                ? 'bg-stone-900 text-white'
                : 'border border-stone-200 bg-white text-stone-700 hover:bg-stone-100'
            }`}
          >
            Purchase Orders
          </button>
          <button
            type="button"
            onClick={() => setSubView('receipts')}
            className={`rounded-lg px-3.5 py-1.5 text-sm font-medium transition ${
              subView === 'receipts'
                ? 'bg-stone-900 text-white'
                : 'border border-stone-200 bg-white text-stone-700 hover:bg-stone-100'
            }`}
          >
            GRN Receiving History
          </button>
        </div>
        <button
          type="button"
          onClick={openCreatePo}
          className="rounded-lg bg-amber-700 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-amber-800"
        >
          + Create Purchase Order
        </button>
      </div>

      {/* PO Summary KPI Cards */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-xl border border-stone-200 bg-white p-3.5 shadow-sm">
          <p className="text-[11px] font-medium uppercase tracking-wide text-stone-500">Drafts</p>
          <p className="mt-1 text-xl font-bold text-stone-900">{summary?.draftCount ?? 0}</p>
        </div>
        <div className="rounded-xl border border-blue-200 bg-blue-50 p-3.5 shadow-sm">
          <p className="text-[11px] font-medium uppercase tracking-wide text-blue-800">Submitted</p>
          <p className="mt-1 text-xl font-bold text-blue-900">{summary?.submittedCount ?? 0}</p>
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 shadow-sm">
          <p className="text-[11px] font-medium uppercase tracking-wide text-amber-800">Partially Received</p>
          <p className="mt-1 text-xl font-bold text-amber-900">{summary?.partiallyReceivedCount ?? 0}</p>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 shadow-sm">
          <p className="text-[11px] font-medium uppercase tracking-wide text-emerald-800">Received</p>
          <p className="mt-1 text-xl font-bold text-emerald-900">{summary?.receivedCount ?? 0}</p>
        </div>
        {isOwner && summary?.expectedOpenValue !== undefined && (
          <div className="rounded-xl border border-purple-200 bg-purple-50 p-3.5 shadow-sm">
            <p className="text-[11px] font-medium uppercase tracking-wide text-purple-800">Open PO Value</p>
            <p className="mt-1 text-xl font-bold text-purple-900">{formatMoney(summary.expectedOpenValue)}</p>
          </div>
        )}
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-800">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* PURCHASE ORDERS LIST */}
      {subView === 'orders' && (
        <div className="space-y-4 rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <input
              type="text"
              placeholder="Search PO # or supplier…"
              value={filters.q}
              onChange={(e) => setFilters((p) => ({ ...p, q: e.target.value, page: 1 }))}
              className="rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-amber-600 focus:outline-none"
            />
            <SearchableSelect
              ariaLabel="Filter POs by supplier"
              placeholder="All Suppliers"
              searchPlaceholder="Search suppliers…"
              options={allSupplierOptions}
              value={filters.supplierId}
              loading={effectiveRefsLoading}
              error={effectiveRefsError}
              onChange={(val) => setFilters((p) => ({ ...p, supplierId: val, page: 1 }))}
            />
            <select
              value={filters.status}
              onChange={(e) => setFilters((p) => ({ ...p, status: e.target.value, page: 1 }))}
              className="rounded-lg border border-stone-300 px-3 py-2 text-sm"
            >
              <option value="">All Statuses</option>
              <option value="DRAFT">Draft</option>
              <option value="SUBMITTED">Submitted</option>
              <option value="PARTIALLY_RECEIVED">Partially Received</option>
              <option value="RECEIVED">Received</option>
              <option value="CANCELLED">Cancelled</option>
            </select>
            <input
              type="date"
              aria-label="Start date"
              value={filters.startDate}
              onChange={(e) => setFilters((p) => ({ ...p, startDate: e.target.value, page: 1 }))}
              className="rounded-lg border border-stone-300 px-3 py-2 text-sm"
            />
            <input
              type="date"
              aria-label="End date"
              value={filters.endDate}
              onChange={(e) => setFilters((p) => ({ ...p, endDate: e.target.value, page: 1 }))}
              className="rounded-lg border border-stone-300 px-3 py-2 text-sm"
            />
          </div>

          {loading ? (
            <p className="py-8 text-center text-sm text-stone-500">Loading purchase orders…</p>
          ) : orders.length === 0 ? (
            <p className="py-8 text-center text-sm text-stone-500">No purchase orders found.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-stone-200 text-xs uppercase text-stone-500">
                    <th className="px-3 py-2">PO #</th>
                    <th className="px-3 py-2">Supplier</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2">Expected</th>
                    <th className="px-3 py-2">Progress</th>
                    {isOwner && <th className="px-3 py-2 text-right">Expected Total</th>}
                    <th className="px-3 py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.map((po) => (
                    <tr key={po.id} className="border-b border-stone-100 hover:bg-stone-50">
                      <td className="px-3 py-2.5 font-mono text-xs font-semibold text-stone-900">
                        {po.poNumber}
                      </td>
                      <td className="px-3 py-2.5 text-stone-800">
                        <div>{po.supplierName}</div>
                        <div className="text-[11px] text-stone-500">{po.itemCount} line item(s)</div>
                      </td>
                      <td className="px-3 py-2.5">
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATUS_BADGE[po.status] || 'bg-stone-100 text-stone-700'}`}>
                          {STATUS_LABELS[po.status] || po.status}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-xs text-stone-600">{po.expectedDate || '—'}</td>
                      <td className="px-3 py-2.5">
                        <div className="w-28">
                          <div className="h-1.5 w-full rounded-full bg-stone-200">
                            <div
                              className="h-1.5 rounded-full bg-emerald-600"
                              style={{ width: `${po.progressPct}%` }}
                            />
                          </div>
                          <span className="text-[11px] font-mono text-stone-600">
                            {po.totalReceivedQty} / {po.totalOrderedQty}
                          </span>
                        </div>
                      </td>
                      {isOwner && (
                        <td className="px-3 py-2.5 text-right font-mono font-medium text-purple-900">
                          {formatMoney(po.expectedTotal)}
                        </td>
                      )}
                      <td className="px-3 py-2.5 text-right whitespace-nowrap space-x-2 text-xs font-medium">
                        <button type="button" onClick={() => openDetail(po.id)} className="text-stone-700 hover:underline">
                          View
                        </button>
                        {po.status === 'DRAFT' && (
                          <>
                            <button type="button" onClick={() => openEditPo(po)} className="text-amber-800 hover:underline">
                              Edit
                            </button>
                            <button
                              type="button"
                              disabled={submittingPoIds.has(po.id)}
                              onClick={() => handleSubmitPo(po)}
                              className="text-blue-700 hover:underline disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              {submittingPoIds.has(po.id) ? 'Submitting…' : 'Submit'}
                            </button>
                          </>
                        )}
                        {(po.status === 'SUBMITTED' || po.status === 'PARTIALLY_RECEIVED') && (
                          <button type="button" onClick={() => openReceiveModal(po)} className="text-emerald-700 hover:underline">
                            Receive
                          </button>
                        )}
                        {(po.status === 'DRAFT' || po.status === 'SUBMITTED') && (
                          <button
                            type="button"
                            onClick={() => setCancelModal({ open: true, po, reason: '', saving: false, error: '' })}
                            className="text-red-700 hover:underline"
                          >
                            Cancel
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {pagination.totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-stone-100 pt-3 text-xs text-stone-600">
              <span>
                Page {pagination.page} of {pagination.totalPages} ({pagination.total} POs)
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={pagination.page <= 1}
                  onClick={() => setFilters((p) => ({ ...p, page: p.page - 1 }))}
                  className="rounded border border-stone-300 px-3 py-1 disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() => setFilters((p) => ({ ...p, page: p.page + 1 }))}
                  className="rounded border border-stone-300 px-3 py-1 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* GLOBAL GRN RECEIVING HISTORY */}
      {subView === 'receipts' && (
        <div className="space-y-4 rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <input
              type="text"
              placeholder="Search PO #, batch, invoice, ingredient…"
              value={receiptFilters.q}
              onChange={(e) => setReceiptFilters((p) => ({ ...p, q: e.target.value, page: 1 }))}
              className="rounded-lg border border-stone-300 px-3 py-2 text-sm"
            />
            <SearchableSelect
              ariaLabel="Filter receipts by supplier"
              placeholder="All Suppliers"
              searchPlaceholder="Search suppliers…"
              options={allSupplierOptions}
              value={receiptFilters.supplierId}
              loading={effectiveRefsLoading}
              error={effectiveRefsError}
              onChange={(val) => setReceiptFilters((p) => ({ ...p, supplierId: val, page: 1 }))}
            />
            <input
              type="date"
              aria-label="Receipt start date"
              value={receiptFilters.startDate}
              onChange={(e) => setReceiptFilters((p) => ({ ...p, startDate: e.target.value, page: 1 }))}
              className="rounded-lg border border-stone-300 px-3 py-2 text-sm"
            />
            <input
              type="date"
              aria-label="Receipt end date"
              value={receiptFilters.endDate}
              onChange={(e) => setReceiptFilters((p) => ({ ...p, endDate: e.target.value, page: 1 }))}
              className="rounded-lg border border-stone-300 px-3 py-2 text-sm"
            />
          </div>

          {receiptsError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {receiptsError}
            </div>
          )}

          {receiptsLoading ? (
            <p className="py-8 text-center text-sm text-stone-500">Loading GRN receiving history…</p>
          ) : receipts.length === 0 ? (
            <p className="py-8 text-center text-sm text-stone-500">No goods receipts recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-stone-200 text-xs uppercase text-stone-500">
                    <th className="px-3 py-2">Received On</th>
                    <th className="px-3 py-2">PO #</th>
                    <th className="px-3 py-2">Supplier</th>
                    <th className="px-3 py-2">Ingredient</th>
                    <th className="px-3 py-2 text-right">Received Qty</th>
                    {isOwner && <th className="px-3 py-2 text-right">Total Cost</th>}
                    <th className="px-3 py-2">Batch / Invoice / Expiry</th>
                    <th className="px-3 py-2">Received By</th>
                  </tr>
                </thead>
                <tbody>
                  {receipts.map((r) => (
                    <tr key={r.id} className="border-b border-stone-100 hover:bg-stone-50">
                      <td className="px-3 py-2.5 text-xs text-stone-600">{r.receivedOn}</td>
                      <td className="px-3 py-2.5 font-mono text-xs font-semibold text-stone-900">{r.poNumber || '—'}</td>
                      <td className="px-3 py-2.5 text-stone-800">{r.supplierName}</td>
                      <td className="px-3 py-2.5 font-medium text-stone-900">{r.ingredientName}</td>
                      <td className="px-3 py-2.5 text-right font-mono font-semibold text-emerald-700">
                        +{r.receivedQty} {r.unit}
                      </td>
                      {isOwner && (
                        <td className="px-3 py-2.5 text-right font-mono text-purple-900">
                          {formatMoney(r.totalCost)}
                        </td>
                      )}
                      <td className="px-3 py-2.5 text-xs text-stone-600">
                        {r.batchNumber && <div>Batch: {r.batchNumber}</div>}
                        {r.invoiceNumber && <div>Inv: {r.invoiceNumber}</div>}
                        {r.expiryDate && <div>Exp: {r.expiryDate}</div>}
                        {!r.batchNumber && !r.invoiceNumber && !r.expiryDate && '—'}
                      </td>
                      <td className="px-3 py-2.5 text-xs text-stone-600">{r.receivedByName || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {receiptPagination.totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-stone-100 pt-3 text-xs text-stone-600">
              <span>
                Page {receiptPagination.page} of {receiptPagination.totalPages} ({receiptPagination.total} receipts)
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={receiptPagination.page <= 1}
                  onClick={() => setReceiptFilters((p) => ({ ...p, page: p.page - 1 }))}
                  className="rounded border border-stone-300 px-3 py-1 disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={receiptPagination.page >= receiptPagination.totalPages}
                  onClick={() => setReceiptFilters((p) => ({ ...p, page: p.page + 1 }))}
                  className="rounded border border-stone-300 px-3 py-1 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* CREATE / EDIT PO MODAL */}
      {poModal.open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <form
            onSubmit={handleSavePo}
            className="max-h-[90vh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-xl bg-white p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-2">
              <h2 className="text-lg font-bold text-stone-900">
                {poModal.mode === 'create' ? 'Create Purchase Order' : 'Edit Draft Purchase Order'}
              </h2>
              <button
                type="button"
                onClick={() => setPoModal((p) => ({ ...p, open: false }))}
                className="rounded px-2 py-1 text-xs font-medium text-stone-500 hover:bg-stone-100"
              >
                Close
              </button>
            </div>

            {poModal.error && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {poModal.error}
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="block text-sm">
                <span className="font-medium text-stone-700">Supplier *</span>
                <SearchableSelect
                  ariaLabel="Purchase order supplier"
                  required
                  placeholder="Select supplier…"
                  searchPlaceholder="Search active suppliers…"
                  options={supplierOptions}
                  value={poModal.supplierId}
                  loading={effectiveRefsLoading}
                  error={effectiveRefsError}
                  onChange={(val) => setPoModal((p) => ({ ...p, supplierId: val }))}
                  className="mt-1"
                />
              </div>
              <label className="block text-sm">
                <span className="font-medium text-stone-700">Expected Delivery Date</span>
                <input
                  type="date"
                  value={poModal.expectedDate}
                  onChange={(e) => setPoModal((p) => ({ ...p, expectedDate: e.target.value }))}
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                />
              </label>
              <label className="block text-sm sm:col-span-2">
                <span className="font-medium text-stone-700">Notes</span>
                <textarea
                  rows={2}
                  value={poModal.notes}
                  onChange={(e) => setPoModal((p) => ({ ...p, notes: e.target.value }))}
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                />
              </label>
            </div>

            <div className="space-y-2 border-t border-stone-200 pt-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-stone-900">Order Line Items *</span>
                <button
                  type="button"
                  onClick={() =>
                    setPoModal((p) => ({
                      ...p,
                      items: [...p.items, { ingredientId: '', orderedQty: '', expectedUnitCost: '', notes: '' }],
                    }))
                  }
                  className="rounded border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                >
                  + Add Row
                </button>
              </div>
              {poModal.items.map((row, idx) => (
                <div key={idx} className="grid gap-2 rounded-lg border border-stone-200 bg-stone-50 p-3 sm:grid-cols-12">
                  <SearchableSelect
                    ariaLabel={`PO line ${idx + 1} ingredient`}
                    required
                    placeholder="Select ingredient…"
                    searchPlaceholder="Search active ingredients…"
                    options={ingredientOptions}
                    value={row.ingredientId}
                    loading={effectiveRefsLoading}
                    error={effectiveRefsError}
                    onChange={(val) =>
                      setPoModal((p) => {
                        const next = [...p.items];
                        next[idx] = { ...next[idx], ingredientId: val };
                        return { ...p, items: next };
                      })
                    }
                    className="sm:col-span-5"
                  />
                  <input
                    required
                    inputMode="decimal"
                    placeholder="Qty"
                    value={row.orderedQty}
                    onChange={(e) =>
                      setPoModal((p) => {
                        const next = [...p.items];
                        next[idx] = { ...next[idx], orderedQty: e.target.value };
                        return { ...p, items: next };
                      })
                    }
                    className="rounded-lg border border-stone-300 bg-white px-2.5 py-2 font-mono text-xs sm:col-span-3"
                  />
                  {isOwner && (
                    <input
                      inputMode="decimal"
                      placeholder="Est. unit ₹"
                      value={row.expectedUnitCost}
                      onChange={(e) =>
                        setPoModal((p) => {
                          const next = [...p.items];
                          next[idx] = { ...next[idx], expectedUnitCost: e.target.value };
                          return { ...p, items: next };
                        })
                      }
                      className="rounded-lg border border-stone-300 bg-white px-2.5 py-2 font-mono text-xs sm:col-span-3"
                    />
                  )}
                  <button
                    type="button"
                    disabled={poModal.items.length <= 1}
                    onClick={() =>
                      setPoModal((p) => ({
                        ...p,
                        items: p.items.filter((_, i) => i !== idx),
                      }))
                    }
                    className="rounded px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-30 sm:col-span-1"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPoModal((p) => ({ ...p, open: false }))}
                className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={poModal.saving}
                className="rounded-lg bg-amber-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {poModal.saving ? 'Saving…' : poModal.mode === 'create' ? 'Save Draft PO' : 'Update Draft PO'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* PO DETAIL MODAL */}
      {detailModal.open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="max-h-[90vh] w-full max-w-3xl space-y-4 overflow-y-auto rounded-xl bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-stone-900">
                  {detailModal.data ? `Purchase Order ${detailModal.data.poNumber}` : 'Purchase Order Details'}
                </h2>
                {detailModal.data && (
                  <p className="mt-0.5 text-xs text-stone-600">
                    Supplier: <strong>{detailModal.data.supplierName}</strong>
                    {detailModal.data.expectedDate ? ` · Expected: ${detailModal.data.expectedDate}` : ''}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setDetailModal({ open: false, loading: false, data: null, error: '' })}
                className="rounded px-2 py-1 text-xs font-medium text-stone-500 hover:bg-stone-100"
              >
                Close
              </button>
            </div>

            {detailModal.loading ? (
              <p className="py-8 text-center text-sm text-stone-500">Loading details…</p>
            ) : detailModal.error ? (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {detailModal.error}
              </div>
            ) : detailModal.data ? (
              <>
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <span className={`rounded-full px-2.5 py-0.5 font-semibold ${STATUS_BADGE[detailModal.data.status]}`}>
                    {STATUS_LABELS[detailModal.data.status] || detailModal.data.status}
                  </span>
                  <span className="text-stone-600">
                    Progress: <strong>{detailModal.data.progressPct}%</strong> ({detailModal.data.totalReceivedQty} / {detailModal.data.totalOrderedQty})
                  </span>
                  {isOwner && detailModal.data.expectedTotal && (
                    <span className="font-mono font-semibold text-purple-900">
                      Expected: {formatMoney(detailModal.data.expectedTotal)}
                    </span>
                  )}
                  {isOwner && detailModal.data.receivedSpend && (
                    <span className="font-mono font-semibold text-emerald-800">
                      Received Spend: {formatMoney(detailModal.data.receivedSpend)}
                    </span>
                  )}
                </div>

                {detailModal.data.cancelReason && (
                  <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                    <strong>Cancelled reason:</strong> {detailModal.data.cancelReason}
                  </div>
                )}

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[540px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-stone-200 uppercase text-stone-500">
                        <th className="py-2 pr-2">Ingredient</th>
                        <th className="py-2 pr-2 text-right">Ordered</th>
                        <th className="py-2 pr-2 text-right">Received</th>
                        <th className="py-2 pr-2 text-right">Outstanding</th>
                        {isOwner && <th className="py-2 text-right">Est. Unit Cost</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {(detailModal.data.items || []).map((it) => (
                        <tr key={it.id} className="border-b border-stone-100">
                          <td className="py-2 pr-2 font-medium text-stone-900">
                            {it.ingredientName} ({it.unit})
                          </td>
                          <td className="py-2 pr-2 text-right font-mono">{it.orderedQty}</td>
                          <td className="py-2 pr-2 text-right font-mono text-emerald-700">{it.receivedQty}</td>
                          <td className="py-2 pr-2 text-right font-mono text-amber-800">{it.outstandingQty}</td>
                          {isOwner && (
                            <td className="py-2 text-right font-mono text-purple-900">
                              {formatMoney(it.expectedUnitCost)}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="space-y-2 border-t border-stone-200 pt-3">
                  <h3 className="text-sm font-semibold text-stone-900">
                    Goods Receiving History ({(detailModal.data.receipts || []).length})
                  </h3>
                  {(detailModal.data.receipts || []).length === 0 ? (
                    <p className="text-xs text-stone-500">No deliveries received against this PO yet.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {detailModal.data.receipts.map((r) => (
                        <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 text-xs">
                          <div>
                            <strong className="text-stone-900">{r.ingredientName}</strong>{' '}
                            <span className="font-mono text-emerald-700">+{r.receivedQty} {r.unit}</span>
                            {r.batchNumber && <span className="ml-2 text-stone-600">Batch: {r.batchNumber}</span>}
                            {r.invoiceNumber && <span className="ml-2 text-stone-600">Inv: {r.invoiceNumber}</span>}
                            {r.expiryDate && <span className="ml-2 text-stone-600">Exp: {r.expiryDate}</span>}
                          </div>
                          <div className="text-right text-stone-600">
                            {isOwner && <span className="mr-2 font-mono font-semibold text-purple-900">{formatMoney(r.totalCost)}</span>}
                            <span>{r.receivedOn} · {r.receivedByName}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap justify-end gap-2 pt-2">
                  {detailModal.data.status === 'DRAFT' && (
                    <button
                      type="button"
                      disabled={submittingPoIds.has(detailModal.data.id)}
                      onClick={() => handleSubmitPo(detailModal.data)}
                      className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {submittingPoIds.has(detailModal.data.id) ? 'Submitting…' : 'Submit PO'}
                    </button>
                  )}
                  {(detailModal.data.status === 'SUBMITTED' || detailModal.data.status === 'PARTIALLY_RECEIVED') && (
                    <button
                      type="button"
                      onClick={() => openReceiveModal(detailModal.data)}
                      className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                    >
                      Receive Goods (GRN)
                    </button>
                  )}
                </div>
              </>
            ) : null}
          </div>
        </div>
      )}

      {/* RECEIVE GOODS (GRN) MODAL */}
      {receiveModal.open && receiveModal.po && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <form
            onSubmit={handleReceiveSubmit}
            className="max-h-[90vh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-xl bg-white p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-stone-900">
                  Receive Goods — {receiveModal.po.poNumber}
                </h2>
                <p className="text-xs text-stone-600">
                  Leave a line&apos;s Received Qty blank to skip it for partial delivery. Over-receiving is strictly blocked.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReceiveModal((p) => ({ ...p, open: false }))}
                className="rounded px-2 py-1 text-xs font-medium text-stone-500 hover:bg-stone-100"
              >
                Close
              </button>
            </div>

            {receiveModal.error && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {receiveModal.error}
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm">
                <span className="font-medium text-stone-700">Received Date</span>
                <input
                  type="date"
                  value={receiveModal.receivedOn}
                  onChange={(e) => setReceiveModal((p) => ({ ...p, receivedOn: e.target.value }))}
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                />
              </label>
              <label className="block text-sm">
                <span className="font-medium text-stone-700">Invoice Number</span>
                <input
                  value={receiveModal.invoiceNumber}
                  onChange={(e) => setReceiveModal((p) => ({ ...p, invoiceNumber: e.target.value }))}
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                />
              </label>
            </div>

            <div className="space-y-3">
              {receiveModal.lines.map((line, idx) => (
                <div key={line.purchaseOrderItemId} className="space-y-2 rounded-lg border border-stone-200 bg-stone-50 p-3">
                  <div className="flex flex-wrap justify-between gap-1 text-xs">
                    <strong className="text-stone-900">{line.ingredientName} ({line.unit})</strong>
                    <span className="font-mono text-stone-600">
                      Outstanding: <strong className="text-amber-800">{line.outstandingQty}</strong> / {line.orderedQty}
                    </span>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                    <input
                      inputMode="decimal"
                      placeholder={`Qty (max ${line.outstandingQty})`}
                      value={line.receivedQty}
                      onChange={(e) =>
                        setReceiveModal((p) => {
                          const next = [...p.lines];
                          next[idx] = { ...next[idx], receivedQty: e.target.value };
                          return { ...p, lines: next };
                        })
                      }
                      className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                    />
                    {isOwner && (
                      <input
                        inputMode="decimal"
                        placeholder="Total cost (₹) *"
                        value={line.totalCost}
                        onChange={(e) =>
                          setReceiveModal((p) => {
                            const next = [...p.lines];
                            next[idx] = { ...next[idx], totalCost: e.target.value };
                            return { ...p, lines: next };
                          })
                        }
                        className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                      />
                    )}
                    <input
                      placeholder="Batch #"
                      value={line.batchNumber}
                      onChange={(e) =>
                        setReceiveModal((p) => {
                          const next = [...p.lines];
                          next[idx] = { ...next[idx], batchNumber: e.target.value };
                          return { ...p, lines: next };
                        })
                      }
                      className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                    <input
                      type="date"
                      aria-label={`${line.ingredientName} expiry date`}
                      value={line.expiryDate}
                      onChange={(e) =>
                        setReceiveModal((p) => {
                          const next = [...p.lines];
                          next[idx] = { ...next[idx], expiryDate: e.target.value };
                          return { ...p, lines: next };
                        })
                      }
                      className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setReceiveModal((p) => ({ ...p, open: false }))}
                className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={receiveModal.saving}
                className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {receiveModal.saving ? 'Recording GRN…' : 'Confirm Receipt'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* CANCEL PO MODAL */}
      {cancelModal.open && cancelModal.po && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <form onSubmit={handleCancelPoSubmit} className="w-full max-w-md space-y-4 rounded-xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-bold text-stone-900">Cancel {cancelModal.po.poNumber}?</h2>
            <p className="text-xs text-stone-600">
              Cancelled purchase orders remain in history for auditability and cannot receive goods.
            </p>
            {cancelModal.error && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {cancelModal.error}
              </div>
            )}
            <label className="block text-sm">
              <span className="font-medium text-stone-700">Cancellation Reason (min 5 chars) *</span>
              <textarea
                required
                minLength={5}
                rows={3}
                value={cancelModal.reason}
                onChange={(e) => setCancelModal((p) => ({ ...p, reason: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCancelModal({ open: false, po: null, reason: '', saving: false, error: '' })}
                className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700"
              >
                Keep PO
              </button>
              <button
                type="submit"
                disabled={cancelModal.saving || cancelModal.reason.trim().length < 5}
                className="rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {cancelModal.saving ? 'Cancelling…' : 'Cancel PO'}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
