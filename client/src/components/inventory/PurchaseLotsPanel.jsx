import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fetchPurchaseLots } from '../../services/inventoryApi.js';
import SearchableSelect from './SearchableSelect.jsx';

function formatMoney(val) {
  if (val === undefined || val === null || val === '') return '—';
  return `₹${val}`;
}

export default function PurchaseLotsPanel({
  role,
  ingredients = [],
  suppliers = [],
  refsLoading = false,
  refsError = '',
  refreshKey = 0,
}) {
  const isOwner = role === 'OWNER';
  const canFilterSupplier = role === 'OWNER' || role === 'RECEPTIONIST';

  const [lots, setLots] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 25, total: 0, totalPages: 1 });
  const [filters, setFilters] = useState({
    ingredientId: '',
    supplierId: '',
    onlyAvailable: true,
    includeExpired: true,
    expiringWithinDays: '',
    page: 1,
  });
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

  const supplierOptions = useMemo(
    () =>
      suppliers.map((s) => ({
        value: String(s.id),
        label: `${s.name}${s.active ? '' : ' (Inactive)'}`,
        searchText: s.gstin || '',
      })),
    [suppliers]
  );

  const loadLots = useCallback(async () => {
    const reqId = ++requestIdRef.current;
    setLoading(true);
    setError('');
    try {
      const data = await fetchPurchaseLots({
        ingredientId: filters.ingredientId,
        supplierId: canFilterSupplier ? filters.supplierId : '',
        onlyAvailable: filters.onlyAvailable,
        includeExpired: filters.expiringWithinDays === '0' ? true : filters.includeExpired,
        expiringWithinDays: filters.expiringWithinDays,
        page: filters.page,
        limit: 25,
      });
      if (reqId !== requestIdRef.current) return;
      setLots(data.lots || []);
      setPagination(data.pagination || { page: 1, limit: 25, total: 0, totalPages: 1 });
    } catch (err) {
      if (reqId !== requestIdRef.current) return;
      setError(err.message || 'Failed to load inventory purchase lots.');
    } finally {
      if (reqId === requestIdRef.current) setLoading(false);
    }
  }, [filters, canFilterSupplier]);

  useEffect(() => {
    loadLots();
  }, [loadLots, refreshKey]);

  return (
    <section className="space-y-4 rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-stone-900">Inventory Lots &amp; Expiry</h2>
          <p className="text-xs text-stone-500">
            FEFO-ordered purchase lots tracking batch numbers, expiry dates, and remaining quantities.
          </p>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <SearchableSelect
          ariaLabel="Lot ingredient filter"
          placeholder="All Ingredients"
          searchPlaceholder="Search ingredients…"
          options={ingredientOptions}
          value={filters.ingredientId}
          loading={refsLoading}
          error={refsError}
          onChange={(val) => setFilters((p) => ({ ...p, ingredientId: val, page: 1 }))}
        />
        {canFilterSupplier && (
          <SearchableSelect
            ariaLabel="Lot supplier filter"
            placeholder="All Suppliers"
            searchPlaceholder="Search suppliers…"
            options={supplierOptions}
            value={filters.supplierId}
            loading={refsLoading}
            error={refsError}
            onChange={(val) => setFilters((p) => ({ ...p, supplierId: val, page: 1 }))}
          />
        )}
        <select
          aria-label="Expiring within days"
          value={filters.expiringWithinDays}
          onChange={(e) => {
            const val = e.target.value;
            setFilters((p) => ({
              ...p,
              expiringWithinDays: val,
              includeExpired: val === '0' ? true : p.includeExpired,
              page: 1,
            }));
          }}
          className="h-fit rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-amber-600 focus:outline-none"
        >
          <option value="">Any expiry date</option>
          <option value="0">Already expired</option>
          <option value="7">
            {filters.includeExpired ? 'Expired or due within 7 days' : 'Due within 7 days (excl. expired)'}
          </option>
          <option value="14">
            {filters.includeExpired ? 'Expired or due within 14 days' : 'Due within 14 days (excl. expired)'}
          </option>
          <option value="30">
            {filters.includeExpired ? 'Expired or due within 30 days' : 'Due within 30 days (excl. expired)'}
          </option>
        </select>
        <label className="flex h-fit items-center gap-2 rounded-lg border border-stone-200 px-3 py-2 text-sm text-stone-700">
          <input
            type="checkbox"
            checked={filters.onlyAvailable}
            onChange={(e) => setFilters((p) => ({ ...p, onlyAvailable: e.target.checked, page: 1 }))}
          />
          Available only
        </label>
        <label
          className={`flex h-fit items-center gap-2 rounded-lg border border-stone-200 px-3 py-2 text-sm ${
            filters.expiringWithinDays === '0' ? 'bg-stone-50 text-stone-400' : 'text-stone-700'
          }`}
        >
          <input
            type="checkbox"
            disabled={filters.expiringWithinDays === '0'}
            checked={filters.expiringWithinDays === '0' ? true : filters.includeExpired}
            onChange={(e) => setFilters((p) => ({ ...p, includeExpired: e.target.checked, page: 1 }))}
          />
          Include expired
        </label>
      </div>
      {filters.expiringWithinDays === '0' && (
        <p className="text-[11px] text-amber-800">
          Showing lots with expiry dates on or before today (Include expired is forced on).
        </p>
      )}

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <p className="py-8 text-center text-sm text-stone-500">Loading purchase lots…</p>
      ) : lots.length === 0 ? (
        <p className="py-8 text-center text-sm text-stone-500">No purchase lots match your filters.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-stone-200 text-xs uppercase text-stone-500">
                <th className="px-3 py-2">Lot</th>
                <th className="px-3 py-2">Ingredient</th>
                <th className="px-3 py-2">Supplier</th>
                <th className="px-3 py-2">Batch / Invoice</th>
                <th className="px-3 py-2">Purchased On</th>
                <th className="px-3 py-2">Expiry Date</th>
                <th className="px-3 py-2 text-right">Purchased</th>
                <th className="px-3 py-2 text-right">Remaining</th>
                {isOwner && <th className="px-3 py-2 text-right">Unit Cost</th>}
                {isOwner && <th className="px-3 py-2 text-right">Total Cost</th>}
              </tr>
            </thead>
            <tbody>
              {lots.map((lot) => (
                <tr key={lot.id} className="border-b border-stone-100 hover:bg-stone-50">
                  <td className="px-3 py-2.5 font-mono text-xs text-stone-700">#{lot.id}</td>
                  <td className="px-3 py-2.5 font-medium text-stone-900">
                    {lot.ingredientName || `#${lot.ingredientId}`}
                  </td>
                  <td className="px-3 py-2.5 text-stone-700">{lot.supplierName || '—'}</td>
                  <td className="px-3 py-2.5 text-xs text-stone-600">
                    <div>{lot.batchNumber || '—'}</div>
                    {lot.invoiceNumber && <div className="text-stone-400">Inv: {lot.invoiceNumber}</div>}
                  </td>
                  <td className="px-3 py-2.5 text-xs whitespace-nowrap text-stone-600">
                    {lot.purchasedOn || '—'}
                  </td>
                  <td className="px-3 py-2.5 text-xs whitespace-nowrap">
                    {lot.expiryDate ? (
                      <span className={lot.isExpired ? 'font-semibold text-red-700' : 'text-stone-700'}>
                        {lot.expiryDate}
                        {lot.isExpired && (
                          <span className="ml-1.5 rounded-full bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-800">
                            Expired
                          </span>
                        )}
                      </span>
                    ) : (
                      <span className="text-stone-400">No expiry</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-stone-700 whitespace-nowrap">
                    {lot.purchasedQty} {lot.unit || ''}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono font-semibold text-stone-900 whitespace-nowrap">
                    {lot.remainingQty} {lot.unit || ''}
                  </td>
                  {isOwner && (
                    <td className="px-3 py-2.5 text-right font-mono text-purple-900 whitespace-nowrap">
                      {formatMoney(lot.unitCost)}
                    </td>
                  )}
                  {isOwner && (
                    <td className="px-3 py-2.5 text-right font-mono text-purple-900 whitespace-nowrap">
                      {formatMoney(lot.totalCost)}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pagination.totalPages > 1 && (
        <div className="flex items-center justify-between border-t border-stone-100 pt-3 text-xs text-stone-600">
          <span>
            Page {pagination.page} of {pagination.totalPages} ({pagination.total} lots)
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
