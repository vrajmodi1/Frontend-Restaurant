import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import DeactivateConfirmModal from '../components/inventory/DeactivateConfirmModal.jsx';
import PurchaseLotsPanel from '../components/inventory/PurchaseLotsPanel.jsx';
import PurchaseOrdersPanel from '../components/inventory/PurchaseOrdersPanel.jsx';
import ReconciliationPanel from '../components/inventory/ReconciliationPanel.jsx';
import StockMovementsPanel from '../components/inventory/StockMovementsPanel.jsx';
import StockOperationModal from '../components/inventory/StockOperationModal.jsx';
import StaffLayout from '../components/StaffLayout.jsx';
import { Modal } from '../components/ui/index.js';

const InventoryAnalyticsPanel = lazy(() => import('../components/inventory/InventoryAnalyticsPanel.jsx'));
const RecipesPanel = lazy(() => import('../components/inventory/RecipesPanel.jsx'));
import { useAuth } from '../context/AuthContext.jsx';
import {
  createIngredient,
  createSupplier,
  fetchAllIngredients,
  fetchAllSuppliers,
  fetchIngredientById,
  fetchIngredients,
  fetchInventorySummary,
  fetchLowStockAlerts,
  fetchSuppliers,
  updateIngredient,
  updateIngredientStatus,
  updateSupplier,
  updateSupplierStatus,
} from '../services/inventoryApi.js';
import { getAccessToken } from '../utils/api.js';
import { createStaffSocket } from '../utils/socket.js';

const EMPTY_INGREDIENT_FORM = {
  name: '',
  sku: '',
  category: '',
  storageLocation: '',
  unit: 'g',
  minQty: '0.000',
};

const EMPTY_SUPPLIER_FORM = {
  name: '',
  contactName: '',
  phone: '',
  email: '',
  gstin: '',
  address: '',
  notes: '',
};

function formatCurrency(val) {
  if (val === undefined || val === null) return '—';
  return `₹${val}`;
}

export default function InventoryMasterPage() {
  const { user } = useAuth();
  const isOwner = user?.role === 'OWNER';
  const canManage = user?.role === 'OWNER' || user?.role === 'RECEPTIONIST';

  const [activeTab, setActiveTab] = useState('ingredients');
  const [summary, setSummary] = useState(null);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [summaryError, setSummaryError] = useState('');

  // Ingredients state
  const [ingredients, setIngredients] = useState([]);
  const [ingPagination, setIngPagination] = useState({ page: 1, limit: 20, total: 0, totalPages: 1 });
  const [ingFilters, setIngFilters] = useState({ q: '', category: '', unit: '', active: 'true', lowStock: false, page: 1 });
  const [ingLoading, setIngLoading] = useState(true);
  const [ingError, setIngError] = useState('');

  // Low-stock alerts state
  const [alerts, setAlerts] = useState([]);
  const [alertPagination, setAlertPagination] = useState({ page: 1, limit: 20, total: 0, totalPages: 1 });
  const [alertPage, setAlertPage] = useState(1);
  const [alertLoading, setAlertLoading] = useState(false);
  const [alertError, setAlertError] = useState('');

  // Suppliers state
  const [suppliers, setSuppliers] = useState([]);
  const [supPagination, setSupPagination] = useState({ page: 1, limit: 20, total: 0, totalPages: 1 });
  const [supFilters, setSupFilters] = useState({ q: '', active: 'true', page: 1 });
  const [supLoading, setSupLoading] = useState(false);
  const [supError, setSupError] = useState('');

  // Modals
  const [ingModal, setIngModal] = useState({ open: false, mode: 'create', target: null, form: EMPTY_INGREDIENT_FORM, saving: false, error: '', unitLocked: false, checkingDetail: false, detailError: false });
  const [supModal, setSupModal] = useState({ open: false, mode: 'create', target: null, form: EMPTY_SUPPLIER_FORM, saving: false, error: '' });
  const [deactivateModal, setDeactivateModal] = useState({ open: false, entityType: 'ingredient', target: null });
  const [stockModal, setStockModal] = useState({ open: false, mode: 'stock-in', ingredient: null });
  const [movementRefreshKey, setMovementRefreshKey] = useState(0);
  const [poRefreshKey, setPoRefreshKey] = useState(0);
  const [analyticsFilterIngredients, setAnalyticsFilterIngredients] = useState([]);
  const [analyticsFilterSuppliers, setAnalyticsFilterSuppliers] = useState([]);
  const [refsLoading, setRefsLoading] = useState(false);
  const [refsError, setRefsError] = useState('');
  const [feedback, setFeedback] = useState('');

  const loadSummary = useCallback(async () => {
    setSummaryLoading(true);
    setSummaryError('');
    try {
      const data = await fetchInventorySummary();
      setSummary(data.summary || null);
    } catch (err) {
      setSummaryError(err.message || 'Failed to load inventory summary.');
    } finally {
      setSummaryLoading(false);
    }
  }, []);

  const loadIngredients = useCallback(async () => {
    setIngLoading(true);
    setIngError('');
    try {
      const data = await fetchIngredients({
        q: ingFilters.q,
        category: ingFilters.category,
        unit: ingFilters.unit,
        active: ingFilters.active === '' ? undefined : ingFilters.active,
        lowStock: ingFilters.lowStock,
        page: ingFilters.page,
        limit: 20,
      });
      setIngredients(data.ingredients || []);
      setIngPagination(data.pagination || { page: 1, limit: 20, total: 0, totalPages: 1 });
    } catch (err) {
      setIngError(err.message || 'Failed to load ingredients.');
    } finally {
      setIngLoading(false);
    }
  }, [ingFilters]);

  const loadAlerts = useCallback(async () => {
    setAlertLoading(true);
    setAlertError('');
    try {
      const data = await fetchLowStockAlerts({ page: alertPage, limit: 20 });
      setAlerts(data.alerts || []);
      setAlertPagination(data.pagination || { page: 1, limit: 20, total: 0, totalPages: 1 });
    } catch (err) {
      setAlertError(err.message || 'Failed to load low-stock alerts.');
    } finally {
      setAlertLoading(false);
    }
  }, [alertPage]);

  const loadSuppliers = useCallback(async () => {
    if (!canManage) return;
    setSupLoading(true);
    setSupError('');
    try {
      const data = await fetchSuppliers({
        q: supFilters.q,
        active: supFilters.active === '' ? undefined : supFilters.active,
        page: supFilters.page,
        limit: 20,
      });
      setSuppliers(data.suppliers || []);
      setSupPagination(data.pagination || { page: 1, limit: 20, total: 0, totalPages: 1 });
    } catch (err) {
      setSupError(err.message || 'Failed to load suppliers.');
    } finally {
      setSupLoading(false);
    }
  }, [canManage, supFilters]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  useEffect(() => {
    if (activeTab === 'ingredients') loadIngredients();
  }, [activeTab, loadIngredients]);

  useEffect(() => {
    if (activeTab === 'alerts') loadAlerts();
  }, [activeTab, loadAlerts]);

  useEffect(() => {
    if (activeTab === 'suppliers' && canManage) loadSuppliers();
  }, [activeTab, canManage, loadSuppliers]);

  const loadAnalyticsFilterOptions = useCallback(async () => {
    setRefsLoading(true);
    setRefsError('');
    const errors = [];
    try {
      const allIngs = await fetchAllIngredients();
      setAnalyticsFilterIngredients(allIngs);
    } catch (err) {
      errors.push(err.message || 'Could not load complete ingredient list.');
    }

    if (canManage) {
      try {
        const allSups = await fetchAllSuppliers();
        setAnalyticsFilterSuppliers(allSups);
      } catch (err) {
        errors.push(err.message || 'Could not load complete supplier list.');
      }
    }
    if (errors.length > 0) setRefsError(errors.join(' '));
    setRefsLoading(false);
  }, [canManage]);

  useEffect(() => {
    loadAnalyticsFilterOptions();
  }, [loadAnalyticsFilterOptions, movementRefreshKey, poRefreshKey]);

  // Live stock updates via Socket.IO (operational payloads only, zero financial info)
  useEffect(() => {
    const token = getAccessToken?.();
    if (!token) return undefined;
    const socket = createStaffSocket();
    const handleStockEvent = () => {
      loadSummary();
      if (activeTab === 'ingredients') loadIngredients();
      if (activeTab === 'alerts') loadAlerts();
      if (activeTab === 'movements' || activeTab === 'lots' || activeTab === 'reconciliation') {
        setMovementRefreshKey((k) => k + 1);
      }
    };
    const handlePoEvent = () => {
      setPoRefreshKey((k) => k + 1);
    };
    socket.on('inventory:stock_updated', handleStockEvent);
    socket.on('inventory:low_stock', handleStockEvent);
    socket.on('purchase_order:updated', handlePoEvent);
    return () => {
      socket.disconnect();
    };
  }, [activeTab, loadSummary, loadIngredients, loadAlerts]);

  function openStockOperation(mode, targetIngredient = null) {
    setStockModal({ open: true, mode, ingredient: targetIngredient });
  }

  async function handleStockOperationSuccess(result) {
    if (result?.replayed) {
      setFeedback('Duplicate request safely ignored (already recorded).');
    } else if (result?.adjusted === false) {
      setFeedback('Count matches current balance — no adjustment needed.');
    } else {
      setFeedback('Stock operation recorded and ledger updated.');
    }
    setMovementRefreshKey((k) => k + 1);
    await Promise.all([
      loadSummary(),
      loadIngredients(),
      ...(activeTab === 'alerts' ? [loadAlerts()] : []),
    ]);
  }

  function openCreateIngredient() {
    setIngModal({ open: true, mode: 'create', target: null, form: { ...EMPTY_INGREDIENT_FORM }, saving: false, error: '', unitLocked: false, checkingDetail: false, detailError: false });
  }

  async function openEditIngredient(item) {
    setIngModal({
      open: true,
      mode: 'edit',
      target: item,
      form: {
        name: item.name || '',
        sku: item.sku || '',
        category: item.category || '',
        storageLocation: item.storageLocation || '',
        unit: item.unit || 'g',
        minQty: item.minQty || '0.000',
      },
      saving: false,
      error: '',
      unitLocked: true, // fail-safe until detail endpoint confirms unit is unlocked
      checkingDetail: true,
      detailError: false,
    });
    try {
      const detail = await fetchIngredientById(item.id);
      const locked = Boolean(detail?.ingredient?.unitLocked);
      setIngModal((prev) =>
        prev.open && prev.target?.id === item.id
          ? { ...prev, unitLocked: locked, checkingDetail: false, detailError: false }
          : prev
      );
    } catch {
      setIngModal((prev) =>
        prev.open && prev.target?.id === item.id
          ? { ...prev, unitLocked: true, checkingDetail: false, detailError: true }
          : prev
      );
    }
  }

  async function handleSaveIngredient(e) {
    e.preventDefault();
    setIngModal((prev) => ({ ...prev, saving: true, error: '' }));
    setFeedback('');
    try {
      const payload = {
        name: ingModal.form.name,
        sku: ingModal.form.sku || null,
        category: ingModal.form.category || null,
        storageLocation: ingModal.form.storageLocation || null,
        ...(!ingModal.unitLocked || ingModal.mode === 'create' ? { unit: ingModal.form.unit } : {}),
        minQty: ingModal.form.minQty || '0.000',
      };
      if (ingModal.mode === 'create') {
        await createIngredient(payload);
        setFeedback('Ingredient created.');
      } else {
        await updateIngredient(ingModal.target.id, payload);
        setFeedback('Ingredient updated.');
      }
      setIngModal({ open: false, mode: 'create', target: null, form: EMPTY_INGREDIENT_FORM, saving: false, error: '', unitLocked: false, checkingDetail: false, detailError: false });
      setPoRefreshKey((k) => k + 1);
      await Promise.all([loadIngredients(), loadSummary(), loadAnalyticsFilterOptions()]);
    } catch (err) {
      setIngModal((prev) => ({ ...prev, saving: false, error: err.message || 'Could not save ingredient.' }));
    }
  }

  async function handleToggleIngredientStatus(item) {
    if (item.active) {
      setDeactivateModal({ open: true, entityType: 'ingredient', target: item });
      return;
    }
    setFeedback('');
    try {
      await updateIngredientStatus(item.id, true);
      setFeedback('Ingredient reactivated.');
      setPoRefreshKey((k) => k + 1);
      await Promise.all([loadIngredients(), loadSummary(), loadAnalyticsFilterOptions()]);
    } catch (err) {
      setIngError(err.message || 'Could not update ingredient status.');
    }
  }

  function openCreateSupplier() {
    setSupModal({ open: true, mode: 'create', target: null, form: { ...EMPTY_SUPPLIER_FORM }, saving: false, error: '' });
  }

  function openEditSupplier(sup) {
    setSupModal({
      open: true,
      mode: 'edit',
      target: sup,
      form: {
        name: sup.name || '',
        contactName: sup.contactName || '',
        phone: sup.phone || '',
        email: sup.email || '',
        gstin: sup.gstin || '',
        address: sup.address || '',
        notes: sup.notes || '',
      },
      saving: false,
      error: '',
    });
  }

  async function handleSaveSupplier(e) {
    e.preventDefault();
    setSupModal((prev) => ({ ...prev, saving: true, error: '' }));
    setFeedback('');
    try {
      const payload = {
        name: supModal.form.name,
        contactName: supModal.form.contactName || null,
        phone: supModal.form.phone || null,
        email: supModal.form.email || null,
        gstin: supModal.form.gstin || null,
        address: supModal.form.address || null,
        notes: supModal.form.notes || null,
      };
      if (supModal.mode === 'create') {
        await createSupplier(payload);
        setFeedback('Supplier created.');
      } else {
        await updateSupplier(supModal.target.id, payload);
        setFeedback('Supplier updated.');
      }
      setSupModal({ open: false, mode: 'create', target: null, form: EMPTY_SUPPLIER_FORM, saving: false, error: '' });
      setPoRefreshKey((k) => k + 1);
      await Promise.all([loadSuppliers(), loadSummary(), loadAnalyticsFilterOptions()]);
    } catch (err) {
      setSupModal((prev) => ({ ...prev, saving: false, error: err.message || 'Could not save supplier.' }));
    }
  }

  async function handleToggleSupplierStatus(sup) {
    if (sup.active) {
      setDeactivateModal({ open: true, entityType: 'supplier', target: sup });
      return;
    }
    setFeedback('');
    try {
      await updateSupplierStatus(sup.id, true);
      setFeedback('Supplier reactivated.');
      setPoRefreshKey((k) => k + 1);
      await Promise.all([loadSuppliers(), loadSummary(), loadAnalyticsFilterOptions()]);
    } catch (err) {
      setSupError(err.message || 'Could not update supplier status.');
    }
  }

  async function handleConfirmDeactivate(target, reason) {
    setFeedback('');
    if (deactivateModal.entityType === 'ingredient') {
      await updateIngredientStatus(target.id, false, reason);
      setFeedback(`Ingredient "${target.name}" deactivated.`);
      setPoRefreshKey((k) => k + 1);
      await Promise.all([loadIngredients(), loadSummary(), loadAnalyticsFilterOptions()]);
    } else {
      await updateSupplierStatus(target.id, false, reason);
      setFeedback(`Supplier "${target.name}" deactivated.`);
      setPoRefreshKey((k) => k + 1);
      await Promise.all([loadSuppliers(), loadSummary(), loadAnalyticsFilterOptions()]);
    }
  }

  const tabClass = (tab) =>
    `rounded-lg px-4 py-2 text-sm font-medium transition ${
      activeTab === tab
        ? 'bg-amber-700 text-white shadow-sm'
        : 'border border-stone-200 bg-white text-stone-700 hover:bg-amber-50 hover:text-amber-900'
    }`;

  return (
    <StaffLayout>
      <div className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-stone-900">Inventory Master</h1>
            <p className="mt-1 text-sm text-stone-600">
              Manage ingredient catalog, reorder thresholds, low-stock alerts
              {canManage ? ', and supplier directory.' : ' (read-only kitchen view).'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {canManage && (
              <button
                type="button"
                onClick={() => openStockOperation('stock-in')}
                className="rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-800"
              >
                + Stock In
              </button>
            )}
            <button
              type="button"
              onClick={() => openStockOperation('wastage')}
              className="rounded-lg border border-red-300 bg-white px-3 py-2 text-sm font-semibold text-red-700 transition hover:bg-red-50"
            >
              Record Wastage
            </button>
            {canManage && (
              <button
                type="button"
                onClick={() => openStockOperation('adjustment')}
                className="rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm font-semibold text-amber-800 transition hover:bg-amber-50"
              >
                Adjust Stock
              </button>
            )}
            {canManage && activeTab === 'ingredients' && (
              <button
                type="button"
                onClick={openCreateIngredient}
                className="rounded-lg bg-amber-700 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-amber-800"
              >
                + Add Ingredient
              </button>
            )}
            {canManage && activeTab === 'suppliers' && (
              <button
                type="button"
                onClick={openCreateSupplier}
                className="rounded-lg bg-amber-700 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-amber-800"
              >
                + Add Supplier
              </button>
            )}
          </div>
        </div>

        {feedback && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-800">
            {feedback}
          </div>
        )}

        {/* Summary KPI Strip */}
        {summaryError ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            {summaryError}
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <div className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-medium uppercase tracking-wide text-stone-500">Active Ingredients</p>
              <p className="mt-1 text-2xl font-bold text-stone-900">
                {summaryLoading ? '…' : summary?.activeIngredients ?? 0}
              </p>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 shadow-sm">
              <p className="text-xs font-medium uppercase tracking-wide text-amber-800">Low Stock Alerts</p>
              <p className="mt-1 text-2xl font-bold text-amber-900">
                {summaryLoading ? '…' : summary?.lowStockCount ?? 0}
              </p>
            </div>
            <div className="rounded-xl border border-red-200 bg-red-50 p-4 shadow-sm">
              <p className="text-xs font-medium uppercase tracking-wide text-red-700">Out of Stock</p>
              <p className="mt-1 text-2xl font-bold text-red-800">
                {summaryLoading ? '…' : summary?.outOfStockCount ?? 0}
              </p>
            </div>
            {canManage && (
              <div className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
                <p className="text-xs font-medium uppercase tracking-wide text-stone-500">Active Suppliers</p>
                <p className="mt-1 text-2xl font-bold text-stone-900">
                  {summaryLoading ? '…' : summary?.activeSuppliers ?? 0}
                </p>
              </div>
            )}
            {isOwner && summary?.totalStockValue !== undefined && (
              <div className="rounded-xl border border-purple-200 bg-purple-50 p-4 shadow-sm">
                <p className="text-xs font-medium uppercase tracking-wide text-purple-800">Total Stock Value</p>
                <p className="mt-1 text-2xl font-bold text-purple-900">
                  {formatCurrency(summary.totalStockValue)}
                </p>
              </div>
            )}
          </div>
        )}

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setActiveTab('ingredients')} className={tabClass('ingredients')}>
            Ingredients
          </button>
          <button type="button" onClick={() => setActiveTab('alerts')} className={tabClass('alerts')}>
            Low Stock Alerts
            {summary?.lowStockCount > 0 && (
              <span className="ml-2 rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                {summary.lowStockCount}
              </span>
            )}
          </button>
          <button type="button" onClick={() => setActiveTab('movements')} className={tabClass('movements')}>
            Movement History
          </button>
          <button type="button" onClick={() => setActiveTab('lots')} className={tabClass('lots')}>
            Lots &amp; Expiry
          </button>
          {canManage && (
            <button type="button" onClick={() => setActiveTab('reconciliation')} className={tabClass('reconciliation')}>
              Reconciliation
            </button>
          )}
          {canManage && (
            <button type="button" onClick={() => setActiveTab('suppliers')} className={tabClass('suppliers')}>
              Suppliers
            </button>
          )}
          {canManage && (
            <button type="button" onClick={() => setActiveTab('purchase-orders')} className={tabClass('purchase-orders')}>
              Purchase Orders
            </button>
          )}
          <button type="button" onClick={() => setActiveTab('recipes')} className={tabClass('recipes')}>
            Recipes
          </button>
          <button type="button" onClick={() => setActiveTab('analytics')} className={tabClass('analytics')}>
            Analytics &amp; Reports
          </button>
        </div>

        {/* Ingredients Tab */}
        {activeTab === 'ingredients' && (
          <section className="space-y-4 rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <input
                type="text"
                placeholder="Search name, SKU, location…"
                value={ingFilters.q}
                onChange={(e) => setIngFilters((prev) => ({ ...prev, q: e.target.value, page: 1 }))}
                className="rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-amber-600 focus:outline-none"
              />
              <select
                value={ingFilters.category}
                onChange={(e) => setIngFilters((prev) => ({ ...prev, category: e.target.value, page: 1 }))}
                className="rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-amber-600 focus:outline-none"
              >
                <option value="">All Categories</option>
                {(summary?.categories || []).map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
              <select
                value={ingFilters.unit}
                onChange={(e) => setIngFilters((prev) => ({ ...prev, unit: e.target.value, page: 1 }))}
                className="rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-amber-600 focus:outline-none"
              >
                <option value="">All Units</option>
                <option value="g">g</option>
                <option value="ml">ml</option>
                <option value="piece">piece</option>
              </select>
              <select
                value={ingFilters.active}
                onChange={(e) => setIngFilters((prev) => ({ ...prev, active: e.target.value, page: 1 }))}
                className="rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-amber-600 focus:outline-none"
              >
                <option value="true">Active only</option>
                <option value="false">Inactive only</option>
                <option value="">All statuses</option>
              </select>
              <label className="flex items-center gap-2 rounded-lg border border-stone-200 px-3 py-2 text-sm text-stone-700">
                <input
                  type="checkbox"
                  checked={ingFilters.lowStock}
                  onChange={(e) => setIngFilters((prev) => ({ ...prev, lowStock: e.target.checked, page: 1 }))}
                />
                Low stock only
              </label>
            </div>

            {ingError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {ingError}
              </div>
            )}

            {ingLoading ? (
              <p className="py-8 text-center text-sm text-stone-500">Loading ingredients…</p>
            ) : ingredients.length === 0 ? (
              <p className="py-8 text-center text-sm text-stone-500">No ingredients match your filters.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[700px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-stone-200 text-xs uppercase text-stone-500">
                      <th className="px-3 py-2">Ingredient</th>
                      <th className="px-3 py-2">SKU</th>
                      <th className="px-3 py-2">Category</th>
                      <th className="px-3 py-2">Location</th>
                      <th className="px-3 py-2 text-right">Current Qty</th>
                      <th className="px-3 py-2 text-right">Min Qty</th>
                      {isOwner && <th className="px-3 py-2 text-right">Avg Unit Cost</th>}
                      {isOwner && <th className="px-3 py-2 text-right">Stock Value</th>}
                      <th className="px-3 py-2">Status</th>
                      {canManage && <th className="px-3 py-2 text-right">Actions</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {ingredients.map((item) => (
                      <tr key={item.id} className="border-b border-stone-100 hover:bg-stone-50">
                        <td className="px-3 py-2.5 font-medium text-stone-900">
                          {item.name}
                          {item.isLowStock && (
                            <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                              LOW
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-xs text-stone-600">{item.sku || '—'}</td>
                        <td className="px-3 py-2.5 text-stone-700">{item.category || '—'}</td>
                        <td className="px-3 py-2.5 text-stone-700">{item.storageLocation || '—'}</td>
                        <td className="px-3 py-2.5 text-right font-mono text-stone-900">
                          {item.currentQty} {item.unit}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-stone-600">
                          {item.minQty} {item.unit}
                        </td>
                        {isOwner && (
                          <td className="px-3 py-2.5 text-right font-mono text-stone-700">
                            {formatCurrency(item.avgUnitCost)}
                          </td>
                        )}
                        {isOwner && (
                          <td className="px-3 py-2.5 text-right font-mono font-medium text-purple-900">
                            {formatCurrency(item.stockValue)}
                          </td>
                        )}
                        <td className="px-3 py-2.5">
                          <span
                            className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                              item.active ? 'bg-emerald-100 text-emerald-800' : 'bg-stone-200 text-stone-700'
                            }`}
                          >
                            {item.active ? 'Active' : 'Inactive'}
                          </span>
                        </td>
                        {canManage && (
                          <td className="px-3 py-2.5 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => openEditIngredient(item)}
                              className="mr-2 text-xs font-medium text-amber-800 hover:underline"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleIngredientStatus(item)}
                              className="text-xs font-medium text-stone-600 hover:underline"
                            >
                              {item.active ? 'Deactivate' : 'Reactivate'}
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {ingPagination.totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-stone-100 pt-3 text-xs text-stone-600">
                <span>
                  Page {ingPagination.page} of {ingPagination.totalPages} ({ingPagination.total} items)
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={ingPagination.page <= 1}
                    onClick={() => setIngFilters((prev) => ({ ...prev, page: prev.page - 1 }))}
                    className="rounded border border-stone-300 px-3 py-1 disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={ingPagination.page >= ingPagination.totalPages}
                    onClick={() => setIngFilters((prev) => ({ ...prev, page: prev.page + 1 }))}
                    className="rounded border border-stone-300 px-3 py-1 disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </section>
        )}

        {/* Low Stock Alerts Tab */}
        {activeTab === 'alerts' && (
          <section className="space-y-4 rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
            {alertError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {alertError}
              </div>
            )}
            {alertLoading ? (
              <p className="py-8 text-center text-sm text-stone-500">Loading low-stock alerts…</p>
            ) : alerts.length === 0 ? (
              <p className="py-8 text-center text-sm text-emerald-700">
                No low-stock alerts right now. All configured thresholds are healthy.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[600px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-stone-200 text-xs uppercase text-stone-500">
                      <th className="px-3 py-2">Ingredient</th>
                      <th className="px-3 py-2">Category</th>
                      <th className="px-3 py-2 text-right">Current</th>
                      <th className="px-3 py-2 text-right">Min</th>
                      <th className="px-3 py-2 text-right">Deficit</th>
                      {isOwner && <th className="px-3 py-2 text-right">Stock Value</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {alerts.map((item) => (
                      <tr key={item.id} className="border-b border-stone-100">
                        <td className="px-3 py-2.5 font-medium text-stone-900">{item.name}</td>
                        <td className="px-3 py-2.5 text-stone-700">{item.category || '—'}</td>
                        <td className="px-3 py-2.5 text-right font-mono text-red-700">
                          {item.currentQty} {item.unit}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-stone-600">
                          {item.minQty} {item.unit}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-semibold text-amber-900">
                          {item.deficitQty} {item.unit}
                        </td>
                        {isOwner && (
                          <td className="px-3 py-2.5 text-right font-mono text-purple-900">
                            {formatCurrency(item.stockValue)}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {alertPagination.totalPages > 1 && (
              <div className="flex items-center justify-end gap-2 border-t border-stone-100 pt-3 text-xs">
                <button
                  type="button"
                  disabled={alertPage <= 1}
                  onClick={() => setAlertPage((p) => p - 1)}
                  className="rounded border border-stone-300 px-3 py-1 disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={alertPage >= alertPagination.totalPages}
                  onClick={() => setAlertPage((p) => p + 1)}
                  className="rounded border border-stone-300 px-3 py-1 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            )}
          </section>
        )}

        {refsError && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-950"
          >
            <span>Could not load complete dropdown reference lists: {refsError}</span>
            <button
              type="button"
              onClick={loadAnalyticsFilterOptions}
              disabled={refsLoading}
              className="rounded-lg border border-amber-400 bg-white px-3 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
            >
              {refsLoading ? 'Retrying…' : 'Retry'}
            </button>
          </div>
        )}

        {/* Movement History Tab */}
        {activeTab === 'movements' && (
          <StockMovementsPanel
            isOwner={isOwner}
            ingredients={analyticsFilterIngredients}
            refsLoading={refsLoading}
            refsError={refsError}
            refreshKey={movementRefreshKey}
          />
        )}

        {/* Inventory Lots & Expiry Tab */}
        {activeTab === 'lots' && (
          <PurchaseLotsPanel
            role={user?.role}
            ingredients={analyticsFilterIngredients}
            suppliers={analyticsFilterSuppliers}
            refsLoading={refsLoading}
            refsError={refsError}
            refreshKey={movementRefreshKey + poRefreshKey}
          />
        )}

        {/* Ledger Reconciliation Tab (OWNER & RECEPTIONIST only) */}
        {activeTab === 'reconciliation' && canManage && (
          <ReconciliationPanel
            ingredients={analyticsFilterIngredients}
            refsLoading={refsLoading}
            refsError={refsError}
            refreshKey={movementRefreshKey + poRefreshKey}
          />
        )}

        {/* Purchase Orders Tab (OWNER & RECEPTIONIST only) */}
        {activeTab === 'purchase-orders' && canManage && (
          <PurchaseOrdersPanel
            isOwner={isOwner}
            refreshKey={poRefreshKey}
            refIngredients={analyticsFilterIngredients}
            refSuppliers={analyticsFilterSuppliers}
            refsLoading={refsLoading}
            refsError={refsError}
            onStockChanged={() => {
              loadSummary();
              loadIngredients();
              setMovementRefreshKey((k) => k + 1);
            }}
          />
        )}

        {activeTab === 'recipes' && (
          <Suspense
            fallback={
              <div className="rounded-xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">
                Loading recipe manager…
              </div>
            }
          >
            <RecipesPanel
              role={user?.role}
              ingredients={analyticsFilterIngredients}
              refreshKey={movementRefreshKey + poRefreshKey}
            />
          </Suspense>
        )}

        {activeTab === 'analytics' && (
          <Suspense
            fallback={
              <div className="rounded-xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">
                Loading analytics module…
              </div>
            }
          >
            <InventoryAnalyticsPanel
              role={user?.role}
              categories={summary?.categories || []}
              ingredients={analyticsFilterIngredients}
              suppliers={analyticsFilterSuppliers}
              refreshKey={movementRefreshKey + poRefreshKey}
            />
          </Suspense>
        )}

        {activeTab === 'suppliers' && canManage && (
          <section className="space-y-4 rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <input
                type="text"
                placeholder="Search name, contact, phone, GSTIN…"
                value={supFilters.q}
                onChange={(e) => setSupFilters((prev) => ({ ...prev, q: e.target.value, page: 1 }))}
                className="rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-amber-600 focus:outline-none"
              />
              <select
                value={supFilters.active}
                onChange={(e) => setSupFilters((prev) => ({ ...prev, active: e.target.value, page: 1 }))}
                className="rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-amber-600 focus:outline-none"
              >
                <option value="true">Active only</option>
                <option value="false">Inactive only</option>
                <option value="">All statuses</option>
              </select>
            </div>

            {supError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {supError}
              </div>
            )}

            {supLoading ? (
              <p className="py-8 text-center text-sm text-stone-500">Loading suppliers…</p>
            ) : suppliers.length === 0 ? (
              <p className="py-8 text-center text-sm text-stone-500">No suppliers found.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[700px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-stone-200 text-xs uppercase text-stone-500">
                      <th className="px-3 py-2">Supplier</th>
                      <th className="px-3 py-2">Contact</th>
                      <th className="px-3 py-2">Phone / Email</th>
                      <th className="px-3 py-2">GSTIN</th>
                      <th className="px-3 py-2 text-right">Purchases</th>
                      {isOwner && <th className="px-3 py-2 text-right">Total Spend</th>}
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {suppliers.map((sup) => (
                      <tr key={sup.id} className="border-b border-stone-100 hover:bg-stone-50">
                        <td className="px-3 py-2.5 font-medium text-stone-900">{sup.name}</td>
                        <td className="px-3 py-2.5 text-stone-700">{sup.contactName || '—'}</td>
                        <td className="px-3 py-2.5 text-xs text-stone-600">
                          <div>{sup.phone || '—'}</div>
                          <div>{sup.email || ''}</div>
                        </td>
                        <td className="px-3 py-2.5 font-mono text-xs text-stone-700">{sup.gstin || '—'}</td>
                        <td className="px-3 py-2.5 text-right font-mono text-stone-700">{sup.purchaseCount ?? 0}</td>
                        {isOwner && (
                          <td className="px-3 py-2.5 text-right font-mono font-medium text-purple-900">
                            {formatCurrency(sup.totalSpend)}
                          </td>
                        )}
                        <td className="px-3 py-2.5">
                          <span
                            className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                              sup.active ? 'bg-emerald-100 text-emerald-800' : 'bg-stone-200 text-stone-700'
                            }`}
                          >
                            {sup.active ? 'Active' : 'Inactive'}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openEditSupplier(sup)}
                            className="mr-2 text-xs font-medium text-amber-800 hover:underline"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleSupplierStatus(sup)}
                            className="text-xs font-medium text-stone-600 hover:underline"
                          >
                            {sup.active ? 'Deactivate' : 'Reactivate'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {supPagination.totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-stone-100 pt-3 text-xs text-stone-600">
                <span>
                  Page {supPagination.page} of {supPagination.totalPages} ({supPagination.total} suppliers)
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={supPagination.page <= 1}
                    onClick={() => setSupFilters((prev) => ({ ...prev, page: prev.page - 1 }))}
                    className="rounded border border-stone-300 px-3 py-1 disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={supPagination.page >= supPagination.totalPages}
                    onClick={() => setSupFilters((prev) => ({ ...prev, page: prev.page + 1 }))}
                    className="rounded border border-stone-300 px-3 py-1 disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </section>
        )}

        {/* Ingredient Create/Edit Modal */}
        <Modal
          open={ingModal.open}
          onClose={() => setIngModal({ open: false, mode: 'create', target: null, form: EMPTY_INGREDIENT_FORM, saving: false, error: '' })}
          title={ingModal.mode === 'create' ? 'Add Ingredient' : 'Edit Ingredient'}
          maxWidth="max-w-lg"
          busy={ingModal.saving}
        >
          <form onSubmit={handleSaveIngredient} className="space-y-4">
            {ingModal.error && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {ingModal.error}
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm">
                <span className="font-medium text-stone-700">Name *</span>
                <input
                  required
                  value={ingModal.form.name}
                  onChange={(e) => setIngModal((p) => ({ ...p, form: { ...p.form, name: e.target.value } }))}
                  className="staff-input mt-1"
                />
              </label>
              <label className="block text-sm">
                <span className="font-medium text-stone-700">SKU</span>
                <input
                  value={ingModal.form.sku}
                  onChange={(e) => setIngModal((p) => ({ ...p, form: { ...p.form, sku: e.target.value } }))}
                  className="staff-input mt-1"
                />
              </label>
              <label className="block text-sm">
                <span className="font-medium text-stone-700">Category</span>
                <input
                  value={ingModal.form.category}
                  onChange={(e) => setIngModal((p) => ({ ...p, form: { ...p.form, category: e.target.value } }))}
                  className="staff-input mt-1"
                />
              </label>
              <label className="block text-sm">
                <span className="font-medium text-stone-700">Storage Location</span>
                <input
                  value={ingModal.form.storageLocation}
                  onChange={(e) => setIngModal((p) => ({ ...p, form: { ...p.form, storageLocation: e.target.value } }))}
                  className="staff-input mt-1"
                />
              </label>
              <label className="block text-sm">
                <span className="font-medium text-stone-700">Unit *</span>
                <select
                  disabled={ingModal.mode === 'edit' && (ingModal.unitLocked || ingModal.checkingDetail)}
                  value={ingModal.form.unit}
                  onChange={(e) => setIngModal((p) => ({ ...p, form: { ...p.form, unit: e.target.value } }))}
                  className="staff-select mt-1 disabled:bg-stone-100 disabled:text-stone-500"
                >
                  <option value="g">g</option>
                  <option value="ml">ml</option>
                  <option value="piece">piece</option>
                </select>
                {ingModal.mode === 'edit' && ingModal.checkingDetail && (
                  <span className="mt-1 block text-[11px] text-stone-500">Checking usage…</span>
                )}
                {ingModal.mode === 'edit' && !ingModal.checkingDetail && ingModal.detailError && (
                  <span className="mt-1 block text-[11px] text-amber-800">
                    Could not verify ingredient usage — unit is kept locked as a precaution.
                  </span>
                )}
                {ingModal.mode === 'edit' && !ingModal.checkingDetail && !ingModal.detailError && ingModal.unitLocked && (
                  <span className="mt-1 block text-[11px] text-amber-800">
                    Unit is locked because this ingredient is referenced by recipes, stock movements, purchases, or purchase orders.
                  </span>
                )}
              </label>
              <label className="block text-sm">
                <span className="font-medium text-stone-700">Min Qty (Reorder Level)</span>
                <input
                  value={ingModal.form.minQty}
                  onChange={(e) => setIngModal((p) => ({ ...p, form: { ...p.form, minQty: e.target.value } }))}
                  className="staff-input mt-1 font-mono"
                />
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIngModal({ open: false, mode: 'create', target: null, form: EMPTY_INGREDIENT_FORM, saving: false, error: '' })}
                className="staff-btn-secondary"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={ingModal.saving}
                className="staff-btn-primary"
              >
                {ingModal.saving ? 'Saving…' : 'Save Ingredient'}
              </button>
            </div>
          </form>
        </Modal>

        {/* Supplier Create/Edit Modal */}
        <Modal
          open={supModal.open}
          onClose={() => setSupModal({ open: false, mode: 'create', target: null, form: EMPTY_SUPPLIER_FORM, saving: false, error: '' })}
          title={supModal.mode === 'create' ? 'Add Supplier' : 'Edit Supplier'}
          maxWidth="max-w-lg"
          busy={supModal.saving}
        >
          <form onSubmit={handleSaveSupplier} className="space-y-4">
            {supModal.error && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {supModal.error}
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm sm:col-span-2">
                <span className="font-medium text-stone-700">Supplier Name *</span>
                <input
                  required
                  value={supModal.form.name}
                  onChange={(e) => setSupModal((p) => ({ ...p, form: { ...p.form, name: e.target.value } }))}
                  className="staff-input mt-1"
                />
              </label>
              <label className="block text-sm">
                <span className="font-medium text-stone-700">Contact Name</span>
                <input
                  value={supModal.form.contactName}
                  onChange={(e) => setSupModal((p) => ({ ...p, form: { ...p.form, contactName: e.target.value } }))}
                  className="staff-input mt-1"
                />
              </label>
              <label className="block text-sm">
                <span className="font-medium text-stone-700">Phone</span>
                <input
                  value={supModal.form.phone}
                  onChange={(e) => setSupModal((p) => ({ ...p, form: { ...p.form, phone: e.target.value } }))}
                  className="staff-input mt-1"
                />
              </label>
              <label className="block text-sm">
                <span className="font-medium text-stone-700">Email</span>
                <input
                  type="email"
                  value={supModal.form.email}
                  onChange={(e) => setSupModal((p) => ({ ...p, form: { ...p.form, email: e.target.value } }))}
                  className="staff-input mt-1"
                />
              </label>
              <label className="block text-sm">
                <span className="font-medium text-stone-700">GSTIN</span>
                <input
                  value={supModal.form.gstin}
                  onChange={(e) => setSupModal((p) => ({ ...p, form: { ...p.form, gstin: e.target.value } }))}
                  className="staff-input mt-1 font-mono uppercase"
                />
              </label>
              <label className="block text-sm sm:col-span-2">
                <span className="font-medium text-stone-700">Address</span>
                <input
                  value={supModal.form.address}
                  onChange={(e) => setSupModal((p) => ({ ...p, form: { ...p.form, address: e.target.value } }))}
                  className="staff-input mt-1"
                />
              </label>
              <label className="block text-sm sm:col-span-2">
                <span className="font-medium text-stone-700">Notes</span>
                <textarea
                  rows={2}
                  value={supModal.form.notes}
                  onChange={(e) => setSupModal((p) => ({ ...p, form: { ...p.form, notes: e.target.value } }))}
                  className="staff-input mt-1"
                />
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSupModal({ open: false, mode: 'create', target: null, form: EMPTY_SUPPLIER_FORM, saving: false, error: '' })}
                className="staff-btn-secondary"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={supModal.saving}
                className="staff-btn-primary"
              >
                {supModal.saving ? 'Saving…' : 'Save Supplier'}
              </button>
            </div>
          </form>
        </Modal>
        <DeactivateConfirmModal
          open={deactivateModal.open}
          entityType={deactivateModal.entityType}
          target={deactivateModal.target}
          onClose={() => setDeactivateModal({ open: false, entityType: 'ingredient', target: null })}
          onConfirm={handleConfirmDeactivate}
        />
        <StockOperationModal
          open={stockModal.open}
          mode={stockModal.mode}
          ingredient={stockModal.ingredient}
          ingredients={analyticsFilterIngredients}
          suppliers={analyticsFilterSuppliers}
          refsLoading={refsLoading}
          refsError={refsError}
          isOwner={isOwner}
          onClose={() => setStockModal((p) => ({ ...p, open: false }))}
          onSuccess={handleStockOperationSuccess}
        />
      </div>
    </StaffLayout>
  );
}
