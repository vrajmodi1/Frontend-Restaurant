import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fetchInventoryReconciliation } from '../../services/inventoryApi.js';
import { isNonZeroDecimal } from '../../utils/decimal.js';
import SearchableSelect from './SearchableSelect.jsx';

export default function ReconciliationPanel({
  ingredients = [],
  refsLoading = false,
  refsError = '',
  refreshKey = 0,
}) {
  const [summary, setSummary] = useState(null);
  const [items, setItems] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 50, total: 0, totalPages: 1 });
  const [filters, setFilters] = useState({ ingredientId: '', onlyDiscrepancies: false, page: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const requestIdRef = useRef(0);

  const ingredientOptions = useMemo(
    () =>
      ingredients.map((i) => ({
        value: String(i.id),
        label: `${i.name}${i.active ? '' : ' (Inactive)'}`,
        searchText: `${i.sku || ''} ${i.category || ''}`,
      })),
    [ingredients]
  );

  const loadReconciliation = useCallback(async () => {
    const reqId = ++requestIdRef.current;
    setLoading(true);
    setError('');
    try {
      const data = await fetchInventoryReconciliation({
        ingredientId: filters.ingredientId,
        onlyDiscrepancies: filters.onlyDiscrepancies,
        page: filters.page,
        limit: 50,
      });
      if (reqId !== requestIdRef.current) return;
      setSummary(data.summary || null);
      setItems(data.items || []);
      setPagination(data.pagination || { page: 1, limit: 50, total: 0, totalPages: 1 });
    } catch (err) {
      if (reqId !== requestIdRef.current) return;
      setError(err.message || 'Failed to load ledger reconciliation.');
    } finally {
      if (reqId === requestIdRef.current) setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    loadReconciliation();
  }, [loadReconciliation, refreshKey]);

  return (
    <section className="space-y-4 rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-stone-900">Ledger Reconciliation</h2>
          <p className="text-xs text-stone-500">
            Compares each ingredient&apos;s current on-hand quantity against the immutable append-only
            stock movement ledger (SUM of movements). Read-only — stock is never silently modified.
          </p>
        </div>
        <button
          type="button"
          onClick={loadReconciliation}
          disabled={loading}
          className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-50"
        >
          {loading ? 'Checking…' : 'Refresh'}
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-stone-200 bg-stone-50 p-3.5">
          <p className="text-[11px] font-medium uppercase tracking-wide text-stone-500">Total Checked</p>
          <p className="mt-1 text-xl font-bold text-stone-900">{summary?.totalIngredients ?? 0}</p>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5">
          <p className="text-[11px] font-medium uppercase tracking-wide text-emerald-800">Reconciled</p>
          <p className="mt-1 text-xl font-bold text-emerald-900">{summary?.reconciledCount ?? 0}</p>
        </div>
        <div
          className={`rounded-xl border p-3.5 ${
            Number(summary?.discrepancyCount || 0) > 0
              ? 'border-red-300 bg-red-50'
              : 'border-stone-200 bg-stone-50'
          }`}
        >
          <p
            className={`text-[11px] font-medium uppercase tracking-wide ${
              Number(summary?.discrepancyCount || 0) > 0 ? 'text-red-800' : 'text-stone-500'
            }`}
          >
            Discrepancies
          </p>
          <p
            className={`mt-1 text-xl font-bold ${
              Number(summary?.discrepancyCount || 0) > 0 ? 'text-red-900' : 'text-stone-900'
            }`}
          >
            {summary?.discrepancyCount ?? 0}
          </p>
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5">
          <p className="text-[11px] font-medium uppercase tracking-wide text-amber-800">
            With Unlotted Balance
          </p>
          <p className="mt-1 text-xl font-bold text-amber-900">
            {summary?.withUnlottedDifferenceCount ?? 0}
          </p>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <SearchableSelect
          ariaLabel="Reconciliation ingredient filter"
          placeholder="All Ingredients"
          searchPlaceholder="Search ingredients…"
          options={ingredientOptions}
          value={filters.ingredientId}
          loading={refsLoading}
          error={refsError}
          onChange={(val) => setFilters((p) => ({ ...p, ingredientId: val, page: 1 }))}
        />
        <label className="flex h-fit items-center gap-2 rounded-lg border border-stone-200 px-3 py-2 text-sm text-stone-700">
          <input
            type="checkbox"
            checked={filters.onlyDiscrepancies}
            onChange={(e) =>
              setFilters((p) => ({ ...p, onlyDiscrepancies: e.target.checked, page: 1 }))
            }
          />
          Show discrepancies only
        </label>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <p className="py-8 text-center text-sm text-stone-500">Reconciling ledger balances…</p>
      ) : items.length === 0 ? (
        <p className="py-8 text-center text-sm text-stone-500">
          {filters.onlyDiscrepancies
            ? 'No discrepancies found — all checked ingredients match the ledger.'
            : 'No ingredients found.'}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-stone-200 text-xs uppercase text-stone-500">
                <th className="px-3 py-2">Ingredient</th>
                <th className="px-3 py-2 text-right">Current Stock</th>
                <th className="px-3 py-2 text-right">Ledger Balance</th>
                <th className="px-3 py-2 text-right">Discrepancy</th>
                <th className="px-3 py-2 text-right">Lotted Stock</th>
                <th className="px-3 py-2 text-right">Unlotted</th>
                <th className="px-3 py-2">Status</th>
              </tr>
            </thead>
            <tbody>
              {items.map((row) => {
                const hasDiscrepancy = !row.isReconciled || isNonZeroDecimal(row.discrepancyQty, 3);
                return (
                  <tr
                    key={row.ingredientId}
                    className={`border-b border-stone-100 ${
                      hasDiscrepancy ? 'bg-red-50/70' : 'hover:bg-stone-50'
                    }`}
                  >
                    <td className="px-3 py-2.5 font-medium text-stone-900">
                      <div>{row.name}</div>
                      {!row.active && (
                        <span className="text-[10px] font-semibold uppercase text-stone-500">
                          Inactive
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono whitespace-nowrap">
                      {row.currentQty} {row.unit}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono whitespace-nowrap">
                      {row.ledgerQty} {row.unit}
                    </td>
                    <td
                      className={`px-3 py-2.5 text-right font-mono font-semibold whitespace-nowrap ${
                        hasDiscrepancy ? 'text-red-700' : 'text-stone-600'
                      }`}
                    >
                      {row.discrepancyQty} {row.unit}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-stone-600 whitespace-nowrap">
                      {row.lottedQty} {row.unit}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-stone-600 whitespace-nowrap">
                      {row.unlottedQty} {row.unit}
                    </td>
                    <td className="px-3 py-2.5">
                      {hasDiscrepancy ? (
                        <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-800">
                          Mismatch
                        </span>
                      ) : (
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">
                          Matched
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {pagination.totalPages > 1 && (
        <div className="flex items-center justify-between border-t border-stone-100 pt-3 text-xs text-stone-600">
          <span>
            Page {pagination.page} of {pagination.totalPages} ({pagination.total} ingredients)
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
    </section>
  );
}
