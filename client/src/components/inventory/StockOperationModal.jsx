import { useEffect, useMemo, useRef, useState } from 'react';
import {
  fetchPurchaseLots,
  recordStockAdjustment,
  recordStockIn,
  recordWastage,
} from '../../services/inventoryApi.js';
import { getTodayIstDateString } from '../../utils/decimal.js';
import SearchableSelect from './SearchableSelect.jsx';

function makeIdempotencyKey(prefix) {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

const TITLES = {
  'stock-in': 'Stock In / Direct Purchase',
  wastage: 'Record Wastage',
  adjustment: 'Stock Adjustment / Count',
};

export default function StockOperationModal({
  open,
  mode,
  ingredient = null,
  ingredients = [],
  suppliers = [],
  refsLoading = false,
  refsError = '',
  isOwner = false,
  onClose,
  onSuccess,
}) {
  const idempotencyKeyRef = useRef('');
  const savingRef = useRef(false);
  const [selectedIngredientId, setSelectedIngredientId] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [quantity, setQuantity] = useState('');
  const [totalCost, setTotalCost] = useState('');
  const [purchasedOn, setPurchasedOn] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [batchNumber, setBatchNumber] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [wastageReason, setWastageReason] = useState('EXPIRED');
  const [adjMode, setAdjMode] = useState('PHYSICAL_COUNT');
  const [reasonCategory, setReasonCategory] = useState('PHYSICAL_COUNT');
  const [countedQty, setCountedQty] = useState('');
  const [openingUnitCost, setOpeningUnitCost] = useState('');
  const [notes, setNotes] = useState('');
  const [purchaseId, setPurchaseId] = useState('');
  const [lots, setLots] = useState([]);
  const [lotsLoading, setLotsLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    idempotencyKeyRef.current = makeIdempotencyKey(mode || 'op');
    setSelectedIngredientId(ingredient ? String(ingredient.id) : '');
    setSupplierId('');
    setQuantity('');
    setTotalCost('');
    setPurchasedOn('');
    setExpiryDate('');
    setBatchNumber('');
    setInvoiceNumber('');
    setWastageReason('EXPIRED');
    setAdjMode('PHYSICAL_COUNT');
    setReasonCategory('PHYSICAL_COUNT');
    setCountedQty(ingredient ? String(ingredient.currentQty) : '');
    setOpeningUnitCost('');
    setNotes('');
    setPurchaseId('');
    setError('');
  }, [open, mode, ingredient]);

  useEffect(() => {
    if (!open || mode === 'stock-in' || !selectedIngredientId) {
      setLots([]);
      return;
    }
    let cancelled = false;
    setLotsLoading(true);
    fetchPurchaseLots({ ingredientId: selectedIngredientId, onlyAvailable: true, limit: 50 })
      .then((data) => {
        if (!cancelled) setLots(data.lots || []);
      })
      .catch(() => {
        if (!cancelled) setLots([]);
      })
      .finally(() => {
        if (!cancelled) setLotsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, mode, selectedIngredientId]);

  const ingredientOptions = useMemo(
    () =>
      ingredients
        .filter((i) => i.active)
        .map((i) => ({
          value: String(i.id),
          label: `${i.name} (${i.currentQty} ${i.unit})`,
          searchText: `${i.sku || ''} ${i.category || ''}`,
        })),
    [ingredients]
  );

  const supplierOptions = useMemo(
    () =>
      suppliers
        .filter((s) => s.active)
        .map((s) => ({
          value: String(s.id),
          label: s.name,
          searchText: s.gstin || '',
        })),
    [suppliers]
  );

  if (!open) return null;

  const activeIngredient =
    ingredient || ingredients.find((i) => String(i.id) === String(selectedIngredientId)) || null;

  async function handleSubmit(e) {
    e.preventDefault();
    if (savingRef.current) return;
    setError('');

    const ingId = Number(selectedIngredientId);
    if (!ingId) {
      setError('Select an ingredient.');
      return;
    }

    savingRef.current = true;
    setSaving(true);
    try {
      const idempotencyKey = idempotencyKeyRef.current;
      let result;

      if (mode === 'stock-in') {
        if (!supplierId) {
          throw new Error('Select a supplier.');
        }
        const effectivePurchasedOn = purchasedOn || getTodayIstDateString();
        if (expiryDate && expiryDate < effectivePurchasedOn) {
          throw new Error('Expiry date must be on or after the purchase date.');
        }
        if (isOwner && totalCost.trim() === '') {
          throw new Error('Total cost is required for OWNER stock-in entries.');
        }
        result = await recordStockIn({
          ingredientId: ingId,
          supplierId: Number(supplierId),
          quantity: quantity.trim(),
          ...(isOwner ? { totalCost: totalCost.trim() } : {}),
          ...(purchasedOn ? { purchasedOn } : {}),
          ...(expiryDate ? { expiryDate } : {}),
          batchNumber: batchNumber.trim() || null,
          invoiceNumber: invoiceNumber.trim() || null,
          notes: notes.trim() || null,
          idempotencyKey,
        });
      } else if (mode === 'wastage') {
        result = await recordWastage({
          ingredientId: ingId,
          quantity: quantity.trim(),
          wastageReason,
          notes: notes.trim() || null,
          purchaseId: purchaseId ? Number(purchaseId) : null,
          idempotencyKey,
        });
      } else {
        const payload = {
          ingredientId: ingId,
          mode: adjMode,
          reasonCategory,
          reason: notes.trim(),
          purchaseId: purchaseId ? Number(purchaseId) : null,
          idempotencyKey,
          ...(adjMode === 'PHYSICAL_COUNT'
            ? { countedQty: countedQty.trim() }
            : { quantity: quantity.trim() }),
          ...(isOwner && reasonCategory === 'OPENING_BALANCE' && openingUnitCost.trim() !== ''
            ? { openingUnitCost: openingUnitCost.trim() }
            : {}),
        };
        result = await recordStockAdjustment(payload);
      }

      onSuccess?.(result);
      onClose();
    } catch (err) {
      setError(err.message || 'Operation failed. Please check your inputs.');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <form
        onSubmit={handleSubmit}
        className="max-h-[90vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-xl bg-white p-6 shadow-xl"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-stone-900">{TITLES[mode] || 'Stock Operation'}</h2>
            {activeIngredient && (
              <p className="mt-0.5 text-xs text-stone-600">
                Current on-hand: <span className="font-mono font-semibold">{activeIngredient.currentQty} {activeIngredient.unit}</span>
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded px-2 py-1 text-xs font-medium text-stone-500 hover:bg-stone-100"
          >
            Close
          </button>
        </div>

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          {!ingredient && (
            <div className="block text-sm sm:col-span-2">
              <span className="font-medium text-stone-700">Ingredient *</span>
              <SearchableSelect
                ariaLabel="Stock operation ingredient"
                required
                placeholder="Select ingredient…"
                searchPlaceholder="Search active ingredients…"
                options={ingredientOptions}
                value={selectedIngredientId}
                loading={refsLoading}
                error={refsError}
                onChange={setSelectedIngredientId}
                className="mt-1"
              />
            </div>
          )}

          {mode === 'stock-in' && (
            <>
              <div className="block text-sm sm:col-span-2">
                <span className="font-medium text-stone-700">Supplier *</span>
                <SearchableSelect
                  ariaLabel="Stock operation supplier"
                  required
                  placeholder="Select supplier…"
                  searchPlaceholder="Search active suppliers…"
                  options={supplierOptions}
                  value={supplierId}
                  loading={refsLoading}
                  error={refsError}
                  onChange={setSupplierId}
                  className="mt-1"
                />
              </div>
              <label className="block text-sm">
                <span className="font-medium text-stone-700">
                  Quantity {activeIngredient ? `(${activeIngredient.unit})` : ''} *
                </span>
                <input
                  required
                  inputMode="decimal"
                  placeholder="e.g. 1000.000"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm font-mono"
                />
              </label>
              {isOwner && (
                <label className="block text-sm">
                  <span className="font-medium text-stone-700">Total Cost (₹) *</span>
                  <input
                    required
                    inputMode="decimal"
                    placeholder="e.g. 450.00"
                    value={totalCost}
                    onChange={(e) => setTotalCost(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm font-mono"
                  />
                </label>
              )}
              <label className="block text-sm">
                <span className="font-medium text-stone-700">Purchase Date</span>
                <input
                  type="date"
                  value={purchasedOn}
                  onChange={(e) => setPurchasedOn(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                />
              </label>
              <label className="block text-sm">
                <span className="font-medium text-stone-700">Expiry Date</span>
                <input
                  type="date"
                  value={expiryDate}
                  onChange={(e) => setExpiryDate(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                />
              </label>
              <label className="block text-sm">
                <span className="font-medium text-stone-700">Batch Number</span>
                <input
                  value={batchNumber}
                  onChange={(e) => setBatchNumber(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                />
              </label>
              <label className="block text-sm">
                <span className="font-medium text-stone-700">Invoice Number</span>
                <input
                  value={invoiceNumber}
                  onChange={(e) => setInvoiceNumber(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                />
              </label>
            </>
          )}

          {mode === 'wastage' && (
            <>
              <label className="block text-sm">
                <span className="font-medium text-stone-700">
                  Wastage Qty {activeIngredient ? `(${activeIngredient.unit})` : ''} *
                </span>
                <input
                  required
                  inputMode="decimal"
                  placeholder="e.g. 50.000"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm font-mono"
                />
              </label>
              <label className="block text-sm">
                <span className="font-medium text-stone-700">Reason *</span>
                <select
                  value={wastageReason}
                  onChange={(e) => setWastageReason(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                >
                  <option value="EXPIRED">Expired</option>
                  <option value="DAMAGED">Damaged</option>
                  <option value="PREP_WASTE">Preparation Waste</option>
                  <option value="SPILLAGE">Spillage</option>
                  <option value="OTHER">Other</option>
                </select>
              </label>
              <label className="block text-sm sm:col-span-2">
                <span className="font-medium text-stone-700">Purchase Lot (optional — defaults to FEFO)</span>
                <select
                  disabled={lotsLoading}
                  value={purchaseId}
                  onChange={(e) => setPurchaseId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                >
                  <option value="">Auto-deduct earliest expiry (FEFO)</option>
                  {lots.map((lot) => (
                    <option key={lot.id} value={lot.id}>
                      Lot #{lot.id} — {lot.remainingQty} {lot.unit}
                      {lot.expiryDate ? ` (exp ${lot.expiryDate})` : ' (no expiry)'}
                      {lot.batchNumber ? ` [${lot.batchNumber}]` : ''}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}

          {mode === 'adjustment' && (
            <>
              <label className="block text-sm">
                <span className="font-medium text-stone-700">Category *</span>
                <select
                  value={reasonCategory}
                  onChange={(e) => {
                    const cat = e.target.value;
                    setReasonCategory(cat);
                    if (cat === 'OPENING_BALANCE') setAdjMode('DELTA');
                  }}
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                >
                  <option value="PHYSICAL_COUNT">Physical Count</option>
                  <option value="OPENING_BALANCE">Opening Balance</option>
                  <option value="CORRECTION">Correction</option>
                  <option value="OTHER">Other</option>
                </select>
              </label>
              <label className="block text-sm">
                <span className="font-medium text-stone-700">Mode *</span>
                <select
                  value={adjMode}
                  disabled={reasonCategory === 'OPENING_BALANCE'}
                  onChange={(e) => setAdjMode(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm disabled:bg-stone-100"
                >
                  <option value="PHYSICAL_COUNT">Set Physical Count</option>
                  <option value="DELTA">Signed Delta (+/-)</option>
                </select>
              </label>
              {adjMode === 'PHYSICAL_COUNT' ? (
                <label className="block text-sm sm:col-span-2">
                  <span className="font-medium text-stone-700">
                    Counted Quantity {activeIngredient ? `(${activeIngredient.unit})` : ''} *
                  </span>
                  <input
                    required
                    inputMode="decimal"
                    value={countedQty}
                    onChange={(e) => setCountedQty(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm font-mono"
                  />
                </label>
              ) : (
                <label className="block text-sm sm:col-span-2">
                  <span className="font-medium text-stone-700">
                    Adjustment Delta {activeIngredient ? `(${activeIngredient.unit})` : ''} *
                  </span>
                  <input
                    required
                    inputMode="decimal"
                    placeholder={reasonCategory === 'OPENING_BALANCE' ? 'e.g. 500.000' : 'e.g. +50.000 or -25.000'}
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm font-mono"
                  />
                </label>
              )}
              {isOwner && reasonCategory === 'OPENING_BALANCE' && (
                <label className="block text-sm sm:col-span-2">
                  <span className="font-medium text-stone-700">Opening Unit Cost (₹, optional)</span>
                  <input
                    inputMode="decimal"
                    placeholder="e.g. 0.4500"
                    value={openingUnitCost}
                    onChange={(e) => setOpeningUnitCost(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm font-mono"
                  />
                </label>
              )}
              {reasonCategory !== 'OPENING_BALANCE' && lots.length > 0 && (
                <label className="block text-sm sm:col-span-2">
                  <span className="font-medium text-stone-700">Target Lot for Negative Adjustment (optional)</span>
                  <select
                    value={purchaseId}
                    onChange={(e) => setPurchaseId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                  >
                    <option value="">Auto-deduct earliest expiry (FEFO)</option>
                    {lots.map((lot) => (
                      <option key={lot.id} value={lot.id}>
                        Lot #{lot.id} — {lot.remainingQty} {lot.unit}
                        {lot.expiryDate ? ` (exp ${lot.expiryDate})` : ' (no expiry)'}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </>
          )}

          <label className="block text-sm sm:col-span-2">
            <span className="font-medium text-stone-700">
              {mode === 'adjustment' ? 'Reason (min 5 chars) *' : mode === 'wastage' && wastageReason === 'OTHER' ? 'Notes (required) *' : 'Notes'}
            </span>
            <textarea
              rows={2}
              required={mode === 'adjustment' || (mode === 'wastage' && wastageReason === 'OTHER')}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
            />
          </label>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-amber-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            {saving ? 'Recording…' : 'Confirm'}
          </button>
        </div>
      </form>
    </div>
  );
}
