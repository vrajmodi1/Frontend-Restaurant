import { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchStockMovements } from '../../services/inventoryApi.js';
import SearchableSelect from './SearchableSelect.jsx';

const TYPE_STYLES = {
  PURCHASE: 'bg-emerald-100 text-emerald-800',
  ORDER: 'bg-blue-100 text-blue-800',
  ORDER_REVERSAL: 'bg-cyan-100 text-cyan-800',
  RETURN_TO_SUPPLIER: 'bg-orange-100 text-orange-800',
  WASTAGE: 'bg-red-100 text-red-800',
  COUNT: 'bg-amber-100 text-amber-800',
};

export default function StockMovementsPanel({
  isOwner = false,
  ingredients = [],
  refsLoading = false,
  refsError = '',
  refreshKey = 0,
}) {
  const ingredientOptions = useMemo(
    () =>
      ingredients.map((i) => ({
        value: String(i.id),
        label: `${i.name}${i.active ? '' : ' (Inactive)'}`,
        searchText: `${i.sku || ''} ${i.category || ''}`,
      })),
    [ingredients]
  );
  const [movements, setMovements] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 25, total: 0, totalPages: 1 });
  const [filters, setFilters] = useState({
    ingredientId: '',
    type: '',
    startDate: '',
    endDate: '',
    q: '',
    page: 1,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadMovements = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await fetchStockMovements({
        ingredientId: filters.ingredientId,
        type: filters.type,
        startDate: filters.startDate,
        endDate: filters.endDate,
        q: filters.q,
        page: filters.page,
        limit: 25,
      });
      setMovements(data.movements || []);
      setPagination(data.pagination || { page: 1, limit: 25, total: 0, totalPages: 1 });
    } catch (err) {
      setError(err.message || 'Failed to load movement history.');
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    loadMovements();
  }, [loadMovements, refreshKey]);

  return (
    <section className="space-y-4 rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <input
          type="text"
          placeholder="Search reason, batch, invoice…"
          value={filters.q}
          onChange={(e) => setFilters((p) => ({ ...p, q: e.target.value, page: 1 }))}
          className="rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-amber-600 focus:outline-none"
        />
        <SearchableSelect
          ariaLabel="Movement ingredient filter"
          placeholder="All Ingredients"
          searchPlaceholder="Search ingredients…"
          options={ingredientOptions}
          value={filters.ingredientId}
          loading={refsLoading}
          error={refsError}
          onChange={(val) => setFilters((p) => ({ ...p, ingredientId: val, page: 1 }))}
        />
        <select
          value={filters.type}
          onChange={(e) => setFilters((p) => ({ ...p, type: e.target.value, page: 1 }))}
          className="rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-amber-600 focus:outline-none"
        >
          <option value="">All Types</option>
          <option value="PURCHASE">PURCHASE</option>
          <option value="WASTAGE">WASTAGE</option>
          <option value="COUNT">COUNT</option>
          <option value="ORDER">ORDER</option>
          <option value="ORDER_REVERSAL">ORDER_REVERSAL</option>
          <option value="RETURN_TO_SUPPLIER">RETURN_TO_SUPPLIER</option>
        </select>
        <input
          type="date"
          value={filters.startDate}
          onChange={(e) => setFilters((p) => ({ ...p, startDate: e.target.value, page: 1 }))}
          aria-label="Start date"
          className="rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-amber-600 focus:outline-none"
        />
        <input
          type="date"
          value={filters.endDate}
          onChange={(e) => setFilters((p) => ({ ...p, endDate: e.target.value, page: 1 }))}
          aria-label="End date"
          className="rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-amber-600 focus:outline-none"
        />
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <p className="py-8 text-center text-sm text-stone-500">Loading movement history…</p>
      ) : movements.length === 0 ? (
        <p className="py-8 text-center text-sm text-stone-500">No stock movements match your filters.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-stone-200 text-xs uppercase text-stone-500">
                <th className="px-3 py-2">When</th>
                <th className="px-3 py-2">Ingredient</th>
                <th className="px-3 py-2">Type</th>
                <th className="px-3 py-2 text-right">Quantity</th>
                {isOwner && <th className="px-3 py-2 text-right">Unit Cost</th>}
                <th className="px-3 py-2">Lot / Ref</th>
                <th className="px-3 py-2">Reason</th>
                <th className="px-3 py-2">Actor</th>
              </tr>
            </thead>
            <tbody>
              {movements.map((mv) => {
                const isNegative = String(mv.quantity || '').startsWith('-');
                return (
                  <tr key={mv.id} className="border-b border-stone-100 hover:bg-stone-50">
                    <td className="px-3 py-2.5 text-xs text-stone-600 whitespace-nowrap">
                      {new Date(mv.createdAt).toLocaleString('en-IN')}
                    </td>
                    <td className="px-3 py-2.5 font-medium text-stone-900">
                      {mv.ingredientName || `#${mv.ingredientId}`}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          TYPE_STYLES[mv.type] || 'bg-stone-100 text-stone-700'
                        }`}
                      >
                        {mv.type}
                      </span>
                    </td>
                    <td
                      className={`px-3 py-2.5 text-right font-mono font-semibold whitespace-nowrap ${
                        isNegative ? 'text-red-700' : 'text-emerald-700'
                      }`}
                    >
                      {isNegative ? mv.quantity : `+${mv.quantity}`} {mv.unit || ''}
                    </td>
                    {isOwner && (
                      <td className="px-3 py-2.5 text-right font-mono text-purple-900 whitespace-nowrap">
                        {mv.unitCost !== null && mv.unitCost !== undefined ? `₹${mv.unitCost}` : '—'}
                      </td>
                    )}
                    <td className="px-3 py-2.5 text-xs text-stone-600">
                      {mv.purchase ? (
                        <div>
                          <div>Lot #{mv.purchase.id}</div>
                          {mv.purchase.batchNumber && <div>Batch: {mv.purchase.batchNumber}</div>}
                          {mv.purchase.invoiceNumber && <div>Inv: {mv.purchase.invoiceNumber}</div>}
                        </div>
                      ) : (
                        'Unlotted'
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-xs text-stone-700">{mv.reason || '—'}</td>
                    <td className="px-3 py-2.5 text-xs text-stone-600">
                      {mv.actor ? `${mv.actor.name} (${mv.actor.role})` : 'System'}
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
            Page {pagination.page} of {pagination.totalPages} ({pagination.total} movements)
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
