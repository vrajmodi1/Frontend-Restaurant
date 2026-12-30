import { useEffect, useState } from 'react';
import { fetchIngredientById, fetchSupplierById } from '../../services/inventoryApi.js';
import { isPositiveDecimal } from '../../utils/decimal.js';

export default function DeactivateConfirmModal({
  open,
  entityType, // 'ingredient' | 'supplier'
  target,
  onClose,
  onConfirm,
}) {
  const [reason, setReason] = useState('');
  const [detail, setDetail] = useState(null);
  const [impactError, setImpactError] = useState('');
  const [loadingImpact, setLoadingImpact] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !target) return undefined;
    setReason('');
    setDetail(null);
    setImpactError('');
    setError('');
    let cancelled = false;
    setLoadingImpact(true);
    const req =
      entityType === 'ingredient'
        ? fetchIngredientById(target.id).then((d) => d.ingredient)
        : fetchSupplierById(target.id).then((d) => d.supplier);
    req
      .then((res) => {
        if (!cancelled) setDetail(res || null);
      })
      .catch((err) => {
        if (!cancelled) {
          setDetail(null);
          setImpactError(
            err?.message ||
              'Could not verify related recipes, open purchase orders, or stock impact. Check dependencies before confirming deactivation.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingImpact(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, entityType, target]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape' && !submitting) onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, submitting, onClose]);

  if (!open || !target) return null;

  const warnings = [];
  if (entityType === 'ingredient' && detail) {
    if (Number(detail.recipeCount || 0) > 0) {
      warnings.push(
        `Referenced by ${detail.recipeCount} recipe line(s). Affected menu items will automatically be marked unavailable (auto-sold-out).`
      );
    }
    if (Number(detail.openPoCount || 0) > 0) {
      warnings.push(`Included in ${detail.openPoCount} open purchase order item(s).`);
    }
    if (isPositiveDecimal(detail.currentQty, 3)) {
      warnings.push(
        `Still holds ${detail.currentQty} ${detail.unit || ''} in current stock. Historical stock records remain preserved.`
      );
    }
  } else if (entityType === 'supplier' && detail) {
    if (Number(detail.openPoCount || 0) > 0) {
      warnings.push(`Has ${detail.openPoCount} open purchase order(s) (draft/submitted/partially received).`);
    }
    if (Number(detail.purchaseCount || 0) > 0) {
      warnings.push(
        `Linked to ${detail.purchaseCount} historical purchase lot(s). Past purchase records remain preserved.`
      );
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (submitting) return;
    setError('');
    const trimmed = reason.trim();
    if (trimmed.length < 5) {
      setError('Please enter a deactivation reason of at least 5 characters.');
      return;
    }
    setSubmitting(true);
    try {
      await onConfirm(target, trimmed);
      onClose?.();
    } catch (err) {
      setError(err.message || `Could not deactivate ${entityType}.`);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="deactivate-modal-title"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md space-y-4 rounded-xl bg-white p-6 shadow-xl"
      >
        <h2 id="deactivate-modal-title" className="text-lg font-bold text-stone-900">
          Deactivate {entityType === 'ingredient' ? 'Ingredient' : 'Supplier'}: {target.name}
        </h2>
        <p className="text-xs text-stone-600">
          This performs a soft deactivation only. Historical stock movements, purchase lots, and
          orders are never deleted.
        </p>

        {loadingImpact ? (
          <p className="text-xs text-stone-500">Checking related recipes and purchase orders…</p>
        ) : impactError ? (
          <div
            role="alert"
            className="space-y-1 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950"
          >
            <p className="font-semibold">Impact Check Unavailable</p>
            <p>{impactError}</p>
          </div>
        ) : warnings.length > 0 ? (
          <div className="space-y-1.5 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
            <p className="font-semibold">Impact Warning</p>
            <ul className="list-disc space-y-1 pl-4">
              {warnings.map((w, idx) => (
                <li key={idx}>{w}</li>
              ))}
            </ul>
          </div>
        ) : null}

        {error && (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {error}
          </div>
        )}

        <label className="block text-sm">
          <span className="font-medium text-stone-700">Reason for deactivation (min 5 chars) *</span>
          <textarea
            required
            minLength={5}
            maxLength={500}
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Discontinued seasonal item or supplier contract ended"
            className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-amber-600 focus:outline-none"
          />
        </label>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-50"
          >
            {submitting ? 'Deactivating…' : 'Confirm Deactivate'}
          </button>
        </div>
      </form>
    </div>
  );
}
