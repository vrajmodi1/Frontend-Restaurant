import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  downloadInventoryReport,
  fetchAdjustmentAnalytics,
  fetchAnalyticsOverview,
  fetchConsumptionAnalytics,
  fetchPurchaseAnalytics,
  fetchReorderRecommendations,
  fetchSupplierPerformanceAnalytics,
  fetchValuationAnalytics,
  fetchWastageAnalytics,
} from '../../services/inventoryApi.js';

const PERIODS = [
  { value: '7d', label: 'Last 7 days' },
  { value: '14d', label: 'Last 14 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: '90d', label: 'Last 90 days' },
  { value: '12m', label: 'Last 12 months' },
];

const SECTIONS = [
  { id: 'overview', label: 'Overview', roles: ['OWNER', 'RECEPTIONIST', 'CHEF'] },
  { id: 'consumption', label: 'Consumption', roles: ['OWNER', 'RECEPTIONIST', 'CHEF'] },
  { id: 'wastage', label: 'Wastage', roles: ['OWNER', 'RECEPTIONIST', 'CHEF'] },
  { id: 'purchases', label: 'Purchases', roles: ['OWNER', 'RECEPTIONIST'] },
  { id: 'suppliers', label: 'Suppliers', roles: ['OWNER', 'RECEPTIONIST'] },
  { id: 'adjustments', label: 'Adjustments', roles: ['OWNER', 'RECEPTIONIST'] },
  { id: 'valuation', label: 'Valuation', roles: ['OWNER'] },
  { id: 'reorder-recommendations', label: 'Reorder', roles: ['OWNER', 'RECEPTIONIST'] },
];

function money(val) {
  if (val === undefined || val === null || val === '') return '—';
  return `₹${val}`;
}

function diffDaysInclusive(startDate, endDate) {
  const [sy, sm, sd] = startDate.split('-').map(Number);
  const [ey, em, ed] = endDate.split('-').map(Number);
  return Math.floor((Date.UTC(ey, em - 1, ed) - Date.UTC(sy, sm - 1, sd)) / (24 * 60 * 60 * 1000)) + 1;
}

function isValidReorderDays(val) {
  const s = String(val ?? '').trim();
  if (!/^\d+$/.test(s)) return false;
  const n = Number(s);
  return n >= 1 && n <= 90;
}

export default function InventoryAnalyticsPanel({
  role = 'CHEF',
  categories = [],
  ingredients = [],
  suppliers = [],
  refreshKey = 0,
}) {
  const isOwner = role === 'OWNER';
  const visibleSections = useMemo(
    () => SECTIONS.filter((s) => s.roles.includes(role)),
    [role]
  );

  const [section, setSection] = useState('overview');
  const [filters, setFilters] = useState({
    period: '30d',
    startDate: '',
    endDate: '',
    category: '',
    unit: '',
    ingredientId: '',
    supplierId: '',
    lookbackDays: '30',
    targetDays: '14',
    onlyNeedsReorder: false,
    page: 1,
  });
  const [reorderDraft, setReorderDraft] = useState({ lookbackDays: '30', targetDays: '14' });
  const [chartUnit, setChartUnit] = useState('g');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(''); // '' | 'csv' | 'pdf'
  const [exportNotice, setExportNotice] = useState(null); // { tone: 'success'|'warning', text: string }
  const requestIdRef = useRef(0);

  // Keep active section valid if role changes
  useEffect(() => {
    if (!visibleSections.some((s) => s.id === section)) {
      setSection(visibleSections[0]?.id || 'overview');
    }
  }, [visibleSections, section]);

  const reorderValidationError = useMemo(() => {
    if (!isValidReorderDays(reorderDraft.lookbackDays)) {
      return 'Lookback days must be a whole number between 1 and 90.';
    }
    if (!isValidReorderDays(reorderDraft.targetDays)) {
      return 'Target coverage days must be a whole number between 1 and 90.';
    }
    return '';
  }, [reorderDraft.lookbackDays, reorderDraft.targetDays]);

  // Debounce valid reorder input changes so typing does not fire invalid 400 requests per keystroke
  useEffect(() => {
    if (reorderValidationError) return undefined;
    if (
      reorderDraft.lookbackDays === filters.lookbackDays &&
      reorderDraft.targetDays === filters.targetDays
    ) {
      return undefined;
    }
    const timer = setTimeout(() => {
      setFilters((p) => ({
        ...p,
        lookbackDays: String(Number(reorderDraft.lookbackDays)),
        targetDays: String(Number(reorderDraft.targetDays)),
        page: 1,
      }));
    }, 350);
    return () => clearTimeout(timer);
  }, [reorderDraft.lookbackDays, reorderDraft.targetDays, reorderValidationError, filters.lookbackDays, filters.targetDays]);

  const dateRangeValidationError = useMemo(() => {
    const hasStart = Boolean(filters.startDate);
    const hasEnd = Boolean(filters.endDate);
    if (hasStart !== hasEnd) {
      return 'Select both start and end dates to apply a custom date range.';
    }
    if (hasStart && hasEnd) {
      if (filters.startDate > filters.endDate) {
        return 'Start date must be on or before end date.';
      }
      const span = diffDaysInclusive(filters.startDate, filters.endDate);
      if (span > 366) {
        return `Custom date range cannot exceed 366 days (selected: ${span} days).`;
      }
    }
    return '';
  }, [filters.startDate, filters.endDate]);

  const showDateRange = section !== 'valuation' && section !== 'reorder-recommendations';
  const showUnitSelector = ['consumption', 'wastage', 'purchases'].includes(section);
  const activeValidationError =
    (showDateRange && dateRangeValidationError) ||
    (section === 'reorder-recommendations' && reorderValidationError) ||
    '';

  const queryParams = useMemo(() => {
    const useCustom = Boolean(filters.startDate && filters.endDate);
    return {
      ...(useCustom
        ? { startDate: filters.startDate, endDate: filters.endDate }
        : { period: filters.period }),
      category: filters.category,
      unit: filters.unit,
      ingredientId: filters.ingredientId,
      supplierId: filters.supplierId,
      lookbackDays: filters.lookbackDays,
      targetDays: filters.targetDays,
      onlyNeedsReorder: filters.onlyNeedsReorder,
      page: filters.page,
      limit: 25,
    };
  }, [filters]);

  const loadSection = useCallback(async () => {
    if (activeValidationError) {
      setLoading(false);
      return;
    }
    const myRequestId = requestIdRef.current + 1;
    requestIdRef.current = myRequestId;
    setLoading(true);
    setError('');
    try {
      let res;
      if (section === 'overview') res = await fetchAnalyticsOverview(queryParams);
      else if (section === 'consumption') res = await fetchConsumptionAnalytics(queryParams);
      else if (section === 'wastage') res = await fetchWastageAnalytics(queryParams);
      else if (section === 'purchases') res = await fetchPurchaseAnalytics(queryParams);
      else if (section === 'suppliers') res = await fetchSupplierPerformanceAnalytics(queryParams);
      else if (section === 'adjustments') res = await fetchAdjustmentAnalytics(queryParams);
      else if (section === 'valuation') res = await fetchValuationAnalytics(queryParams);
      else res = await fetchReorderRecommendations(queryParams);
      if (myRequestId !== requestIdRef.current) return;
      setData(res);
    } catch (err) {
      if (myRequestId !== requestIdRef.current) return;
      setError(err.message || 'Unable to load inventory analytics.');
      setData(null);
    } finally {
      if (myRequestId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, [section, queryParams, activeValidationError]);

  useEffect(() => {
    loadSection();
  }, [loadSection, refreshKey]);

  async function handleExport(format) {
    if (exporting || activeValidationError) return;
    setExporting(format);
    setExportNotice(null);
    setError('');
    try {
      const meta = await downloadInventoryReport(section, format, queryParams);
      if (meta?.truncated) {
        setExportNotice({
          tone: 'warning',
          text: `PDF capped at ${meta.exportedRows} of ${meta.totalRows} matching rows (limit: ${meta.limit}). Summary KPIs reflect all records — export CSV for the complete dataset.`,
        });
      } else {
        const countLabel = meta?.exportedRows ? ` (${meta.exportedRows} row${meta.exportedRows === 1 ? '' : 's'})` : '';
        setExportNotice({
          tone: 'success',
          text: `Downloaded ${section} ${format.toUpperCase()} report${countLabel}.`,
        });
      }
    } catch (err) {
      setError(err.message || `Failed to export ${format.toUpperCase()} report.`);
    } finally {
      setExporting('');
    }
  }

  function handleSectionChange(nextSection) {
    setSection(nextSection);
    setExportNotice(null);
    setFilters((p) => ({ ...p, page: 1 }));
  }

  // Strictly keep chart axes single-unit (never sum g + ml + piece) with auto-fallback
  const availableTrendUnits = useMemo(
    () => [...new Set((data?.dailyTrend || []).map((r) => r.unit).filter(Boolean))],
    [data]
  );
  const effectiveChartUnit =
    filters.unit ||
    (availableTrendUnits.includes(chartUnit) ? chartUnit : availableTrendUnits[0] || chartUnit);

  const consumptionTrendForUnit = useMemo(() => {
    return (data?.dailyTrend || [])
      .filter((r) => r.unit === effectiveChartUnit)
      .map((r) => ({
        date: r.date,
        netConsumed: Number(r.netConsumedQty || 0),
        grossOrder: Number(r.grossOrderQty || 0),
        reversals: Number(r.reversalQty || 0),
      }));
  }, [data, effectiveChartUnit]);

  const wastageTrendForUnit = useMemo(() => {
    return (data?.dailyTrend || [])
      .filter((r) => r.unit === effectiveChartUnit)
      .map((r) => ({
        date: r.date,
        wastedQty: Number(r.wastedQty || 0),
      }));
  }, [data, effectiveChartUnit]);

  const purchaseTrendForUnit = useMemo(() => {
    return (data?.dailyTrend || [])
      .filter((r) => r.unit === effectiveChartUnit)
      .map((r) => ({
        date: r.date,
        purchasedQty: Number(r.purchasedQty || 0),
      }));
  }, [data, effectiveChartUnit]);

  const pagination = data?.pagination;

  return (
    <section className="space-y-4">
      {/* Sub-section navigation + export toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {visibleSections.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => handleSectionChange(s.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition sm:text-sm ${
                section === s.id
                  ? 'bg-stone-900 text-white'
                  : 'border border-stone-200 bg-white text-stone-700 hover:bg-stone-100'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={loading || Boolean(activeValidationError)}
            onClick={loadSection}
            className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100 disabled:opacity-50"
          >
            {loading ? 'Loading…' : 'Refresh'}
          </button>
          <button
            type="button"
            disabled={Boolean(exporting) || loading || Boolean(activeValidationError)}
            onClick={() => handleExport('csv')}
            className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
          >
            {exporting === 'csv' ? 'Exporting…' : 'Export CSV'}
          </button>
          <button
            type="button"
            disabled={Boolean(exporting) || loading || Boolean(activeValidationError)}
            onClick={() => handleExport('pdf')}
            className="rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
          >
            {exporting === 'pdf' ? 'Exporting…' : 'Export PDF'}
          </button>
        </div>
      </div>

      {/* Filters bar */}
      <div className="grid gap-2.5 rounded-xl border border-stone-200 bg-white p-3 shadow-sm sm:grid-cols-2 lg:grid-cols-6">
        {showDateRange && (
          <>
            <select
              aria-label="Period"
              value={filters.startDate && filters.endDate ? 'custom' : filters.period}
              onChange={(e) => {
                if (e.target.value === 'custom') return;
                setFilters((p) => ({ ...p, period: e.target.value, startDate: '', endDate: '', page: 1 }));
              }}
              className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs"
            >
              {PERIODS.map((p) => (
                <option key={p.value} value={p.value}>{p.label}</option>
              ))}
              {filters.startDate && filters.endDate && <option value="custom">Custom range</option>}
            </select>
            <input
              type="date"
              aria-label="Start date"
              value={filters.startDate}
              onChange={(e) => setFilters((p) => ({ ...p, startDate: e.target.value, page: 1 }))}
              className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs"
            />
            <input
              type="date"
              aria-label="End date"
              value={filters.endDate}
              onChange={(e) => setFilters((p) => ({ ...p, endDate: e.target.value, page: 1 }))}
              className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs"
            />
          </>
        )}

        {section !== 'suppliers' && (
          <>
            <select
              aria-label="Category filter"
              value={filters.category}
              onChange={(e) => setFilters((p) => ({ ...p, category: e.target.value, page: 1 }))}
              className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs"
            >
              <option value="">All Categories</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
            <select
              aria-label="Unit filter"
              value={filters.unit}
              onChange={(e) => setFilters((p) => ({ ...p, unit: e.target.value, page: 1 }))}
              className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs"
            >
              <option value="">All Units (separated)</option>
              <option value="g">g</option>
              <option value="ml">ml</option>
              <option value="piece">piece</option>
            </select>
          </>
        )}

        {section !== 'suppliers' && ingredients.length > 0 && (
          <select
            aria-label="Ingredient filter"
            value={filters.ingredientId}
            onChange={(e) => setFilters((p) => ({ ...p, ingredientId: e.target.value, page: 1 }))}
            className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs"
          >
            <option value="">All Ingredients</option>
            {ingredients.map((i) => (
              <option key={i.id} value={i.id}>{i.name}</option>
            ))}
          </select>
        )}

        {(section === 'purchases' || section === 'suppliers') && suppliers.length > 0 && (
          <select
            aria-label="Supplier filter"
            value={filters.supplierId}
            onChange={(e) => setFilters((p) => ({ ...p, supplierId: e.target.value, page: 1 }))}
            className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs"
          >
            <option value="">All Suppliers</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        )}

        {section === 'reorder-recommendations' && (
          <>
            <label className="flex items-center gap-1.5 text-xs text-stone-700">
              <span>Lookback (d)</span>
              <input
                type="number"
                aria-label="Lookback days"
                min={1}
                max={90}
                value={reorderDraft.lookbackDays}
                onChange={(e) => setReorderDraft((p) => ({ ...p, lookbackDays: e.target.value }))}
                className="w-16 rounded border border-stone-300 px-2 py-1 text-xs"
              />
            </label>
            <label className="flex items-center gap-1.5 text-xs text-stone-700">
              <span>Target (d)</span>
              <input
                type="number"
                aria-label="Target coverage days"
                min={1}
                max={90}
                value={reorderDraft.targetDays}
                onChange={(e) => setReorderDraft((p) => ({ ...p, targetDays: e.target.value }))}
                className="w-16 rounded border border-stone-300 px-2 py-1 text-xs"
              />
            </label>
            <label className="flex items-center gap-1.5 text-xs text-stone-700">
              <input
                type="checkbox"
                checked={filters.onlyNeedsReorder}
                onChange={(e) => setFilters((p) => ({ ...p, onlyNeedsReorder: e.target.checked, page: 1 }))}
              />
              Needs reorder only
            </label>
          </>
        )}
      </div>

      {activeValidationError && (
        <div role="status" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
          {activeValidationError}
        </div>
      )}

      {showUnitSelector && !filters.unit && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-stone-600">
          <span>Chart unit (never mixes g/ml/piece):</span>
          {['g', 'ml', 'piece'].map((u) => {
            const hasRows = availableTrendUnits.includes(u);
            const active = effectiveChartUnit === u;
            return (
              <button
                key={u}
                type="button"
                onClick={() => setChartUnit(u)}
                className={`rounded-full px-2.5 py-0.5 font-semibold ${
                  active
                    ? 'bg-amber-700 text-white'
                    : hasRows
                      ? 'bg-stone-200 text-stone-800 hover:bg-stone-300'
                      : 'bg-stone-100 text-stone-400'
                }`}
              >
                {u}
              </button>
            );
          })}
        </div>
      )}

      {exportNotice && (
        <div
          role={exportNotice.tone === 'warning' ? 'alert' : 'status'}
          className={`rounded-lg border px-3 py-2 text-xs font-medium ${
            exportNotice.tone === 'warning'
              ? 'border-amber-300 bg-amber-50 text-amber-900'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          {exportNotice.text}
        </div>
      )}
      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="rounded-xl border border-stone-200 bg-white p-10 text-center text-sm text-stone-500">
          Loading {section.replace('-', ' ')} analytics…
        </div>
      ) : !data ? null : (
        <div className="space-y-4">
          {data.note && (
            <p className="rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 text-xs text-stone-600">
              {data.note}
            </p>
          )}
          {data.warning && (
            <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
              {data.warning}
            </p>
          )}

          {/* ===================== OVERVIEW ===================== */}
          {section === 'overview' && (
            <>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <KpiCard label="Active Ingredients" value={data.kpis?.activeIngredients ?? 0} />
                <KpiCard label="Low Stock" value={data.kpis?.lowStockCount ?? 0} tone="amber" />
                <KpiCard label="Out of Stock" value={data.kpis?.outOfStockCount ?? 0} tone="red" />
                <KpiCard label="Period Receipts" value={data.kpis?.periodReceiptCount ?? 0} />
                {isOwner && data.kpis?.totalStockValue !== undefined && (
                  <KpiCard label="Total Stock Value" value={money(data.kpis.totalStockValue)} tone="purple" />
                )}
                {isOwner && data.kpis?.periodPurchaseSpend !== undefined && (
                  <KpiCard label="Period Purchase Spend" value={money(data.kpis.periodPurchaseSpend)} tone="purple" />
                )}
                {isOwner && data.kpis?.periodWastageEstimate !== undefined && (
                  <KpiCard
                    label="Period Wastage Est."
                    value={money(data.kpis.periodWastageEstimate)}
                    sub={data.kpis.periodWastageUncostedCount > 0 ? `${data.kpis.periodWastageUncostedCount} uncosted` : undefined}
                    tone="purple"
                  />
                )}
                {isOwner && data.kpis?.periodConsumptionEstimate !== undefined && (
                  <KpiCard
                    label="Period Consumption Est."
                    value={money(data.kpis.periodConsumptionEstimate)}
                    sub={data.kpis.periodConsumptionUncostedCount > 0 ? `${data.kpis.periodConsumptionUncostedCount} uncosted` : undefined}
                    tone="purple"
                  />
                )}
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <TableCard title="Stock by Category & Unit">
                  {(data.categoryUnitSummary || []).length === 0 ? (
                    <EmptyRow text="No active ingredients found." />
                  ) : (
                    <table className="w-full min-w-[420px] text-left text-xs">
                      <thead className="border-b border-stone-200 text-stone-500 uppercase">
                        <tr>
                          <th className="py-2 pr-2">Category</th>
                          <th className="px-2 py-2">Unit</th>
                          <th className="px-2 py-2 text-right">Items</th>
                          <th className="px-2 py-2 text-right">Total Qty</th>
                          {isOwner && <th className="py-2 pl-2 text-right">Value</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {data.categoryUnitSummary.map((r) => (
                          <tr key={`${r.category}-${r.unit}`}>
                            <td className="py-2 pr-2 font-medium text-stone-900">{r.category}</td>
                            <td className="px-2 py-2 text-stone-600">{r.unit}</td>
                            <td className="px-2 py-2 text-right">{r.ingredientCount}</td>
                            <td className="px-2 py-2 text-right font-mono">{r.totalQty}</td>
                            {isOwner && <td className="py-2 pl-2 text-right font-mono text-purple-900">{money(r.stockValue)}</td>}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </TableCard>

                <TableCard title="Movement Summary">
                  {(data.movementSummary || []).length === 0 ? (
                    <EmptyRow text="No movements in this period." />
                  ) : (
                    <table className="w-full min-w-[420px] text-left text-xs">
                      <thead className="border-b border-stone-200 text-stone-500 uppercase">
                        <tr>
                          <th className="py-2 pr-2">Type</th>
                          <th className="px-2 py-2">Unit</th>
                          <th className="px-2 py-2 text-right">Count</th>
                          <th className="px-2 py-2 text-right">Net Qty</th>
                          {isOwner && <th className="py-2 pl-2 text-right">Est. Value</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {data.movementSummary.map((m) => (
                          <tr key={`${m.type}-${m.unit}`}>
                            <td className="py-2 pr-2 font-semibold text-stone-800">{m.type}</td>
                            <td className="px-2 py-2 text-stone-600">{m.unit}</td>
                            <td className="px-2 py-2 text-right">{m.movementCount}</td>
                            <td className="px-2 py-2 text-right font-mono">{m.netQty}</td>
                            {isOwner && <td className="py-2 pl-2 text-right font-mono text-purple-900">{money(m.estimatedValue)}</td>}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </TableCard>
              </div>
            </>
          )}

          {/* ===================== CONSUMPTION ===================== */}
          {section === 'consumption' && (
            <>
              {(data.periodComparison || []).length > 0 && (
                <div className="grid gap-3 sm:grid-cols-3">
                  {data.periodComparison.map((c) => (
                    <KpiCard
                      key={c.unit}
                      label={`Net Consumed (${c.unit})`}
                      value={`${c.current} ${c.unit}`}
                      sub={`Prev: ${c.previous} ${c.unit}${c.percentChange !== null ? ` (${c.percentChange}%)` : ''}`}
                    />
                  ))}
                </div>
              )}

              <ChartCard title={`Daily Consumption Trend (${effectiveChartUnit})`}>
                {consumptionTrendForUnit.length === 0 ? (
                  <EmptyRow text="No consumption data for this unit and period." />
                ) : (
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={consumptionTrendForUnit}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
                        <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Legend />
                        <Line type="monotone" dataKey="netConsumed" name="Net Consumed" stroke="#b45309" strokeWidth={2} />
                        <Line type="monotone" dataKey="reversals" name="Reversals" stroke="#0284c7" strokeWidth={1.5} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </ChartCard>

              <TableCard title="Consumption by Ingredient">
                {(data.byIngredient || []).length === 0 ? (
                  <EmptyRow text="No recipe-based consumption recorded in this period." />
                ) : (
                  <table className="w-full min-w-[640px] text-left text-xs">
                    <thead className="border-b border-stone-200 text-stone-500 uppercase">
                      <tr>
                        <th className="py-2 pr-2">Ingredient</th>
                        <th className="px-2 py-2">Category</th>
                        <th className="px-2 py-2 text-right">ORDER</th>
                        <th className="px-2 py-2 text-right">Reversal</th>
                        <th className="px-2 py-2 text-right">Net Used</th>
                        {isOwner && <th className="px-2 py-2 text-right">Est. Cost</th>}
                        {isOwner && <th className="py-2 pl-2 text-right">Uncosted</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {data.byIngredient.map((r) => (
                        <tr key={r.ingredientId}>
                          <td className="py-2 pr-2 font-medium text-stone-900">{r.ingredientName}</td>
                          <td className="px-2 py-2 text-stone-600">{r.category}</td>
                          <td className="px-2 py-2 text-right font-mono">{r.grossOrderQty} {r.unit}</td>
                          <td className="px-2 py-2 text-right font-mono text-sky-700">{r.reversalQty} {r.unit}</td>
                          <td className="px-2 py-2 text-right font-mono font-semibold">{r.netConsumedQty} {r.unit}</td>
                          {isOwner && <td className="px-2 py-2 text-right font-mono text-purple-900">{money(r.estimatedCost)}</td>}
                          {isOwner && <td className="py-2 pl-2 text-right">{r.uncostedMovementCount ?? 0}</td>}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </TableCard>
            </>
          )}

          {/* ===================== WASTAGE ===================== */}
          {section === 'wastage' && (
            <>
              <div className="grid gap-3 sm:grid-cols-3">
                <KpiCard label="Wastage Events" value={data.summary?.totalEvents ?? 0} tone="red" />
                {isOwner && (
                  <KpiCard
                    label="Est. Wastage Cost"
                    value={money(data.summary?.totalEstimatedCost)}
                    sub={data.summary?.uncostedMovementCount > 0 ? `${data.summary.uncostedMovementCount} uncosted` : undefined}
                    tone="purple"
                  />
                )}
              </div>

              <ChartCard title={`Daily Wastage Trend (${effectiveChartUnit})`}>
                {wastageTrendForUnit.length === 0 ? (
                  <EmptyRow text="No wastage recorded for this unit and period." />
                ) : (
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={wastageTrendForUnit}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
                        <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Bar dataKey="wastedQty" name="Wasted Qty" fill="#b91c1c" />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </ChartCard>

              <div className="grid gap-4 lg:grid-cols-2">
                <TableCard title="By Reason">
                  {(data.byReason || []).length === 0 ? (
                    <EmptyRow text="No wastage reasons recorded." />
                  ) : (
                    <table className="w-full min-w-[360px] text-left text-xs">
                      <thead className="border-b border-stone-200 text-stone-500 uppercase">
                        <tr>
                          <th className="py-2 pr-2">Reason</th>
                          <th className="px-2 py-2 text-right">Events</th>
                          <th className="px-2 py-2 text-right">Wasted Qty</th>
                          {isOwner && <th className="py-2 pl-2 text-right">Est. Cost</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {data.byReason.map((r) => (
                          <tr key={`${r.reason}-${r.unit}`}>
                            <td className="py-2 pr-2 font-medium text-stone-900">{r.reason}</td>
                            <td className="px-2 py-2 text-right">{r.eventCount}</td>
                            <td className="px-2 py-2 text-right font-mono">{r.wastedQty} {r.unit}</td>
                            {isOwner && <td className="py-2 pl-2 text-right font-mono text-purple-900">{money(r.estimatedCost)}</td>}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </TableCard>

                <TableCard title="Most-Wasted Ingredients (Top 10 per Unit)">
                  {(data.mostWastedIngredients || []).length === 0 ? (
                    <EmptyRow text="No wasted ingredients recorded." />
                  ) : (
                    <table className="w-full min-w-[360px] text-left text-xs">
                      <thead className="border-b border-stone-200 text-stone-500 uppercase">
                        <tr>
                          <th className="py-2 pr-2">Ingredient</th>
                          <th className="px-2 py-2 text-right">Events</th>
                          <th className="px-2 py-2 text-right">Wasted Qty</th>
                          {isOwner && <th className="py-2 pl-2 text-right">Est. Cost</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {data.mostWastedIngredients.map((r) => (
                          <tr key={`${r.unit}-${r.ingredientId}`}>
                            <td className="py-2 pr-2 font-medium text-stone-900">{r.ingredientName}</td>
                            <td className="px-2 py-2 text-right">{r.eventCount}</td>
                            <td className="px-2 py-2 text-right font-mono">{r.wastedQty} {r.unit}</td>
                            {isOwner && <td className="py-2 pl-2 text-right font-mono text-purple-900">{money(r.estimatedCost)}</td>}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </TableCard>
              </div>
            </>
          )}

          {/* ===================== PURCHASES ===================== */}
          {section === 'purchases' && (
            <>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <KpiCard label="Total Receipts" value={data.summary?.receiptCount ?? 0} />
                <KpiCard label="PO-Linked" value={data.summary?.poLinkedCount ?? 0} />
                {isOwner ? (
                  <KpiCard label="Uncosted Receipts" value={data.summary?.uncostedReceiptCount ?? 0} tone="amber" />
                ) : (
                  <KpiCard label="Direct Receipts" value={data.summary?.directCount ?? 0} />
                )}
                {isOwner && <KpiCard label="Total Spend" value={money(data.summary?.totalSpend)} tone="purple" />}
              </div>

              <ChartCard title={`Daily Purchases (${effectiveChartUnit})`}>
                {purchaseTrendForUnit.length === 0 ? (
                  <EmptyRow text="No purchases recorded for this unit and period." />
                ) : (
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={purchaseTrendForUnit}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
                        <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Bar dataKey="purchasedQty" name="Purchased Qty" fill="#047857" />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </ChartCard>

              <TableCard title="Purchase History">
                {(data.history || []).length === 0 ? (
                  <EmptyRow text="No purchase records in this period." />
                ) : (
                  <table className="w-full min-w-[680px] text-left text-xs">
                    <thead className="border-b border-stone-200 text-stone-500 uppercase">
                      <tr>
                        <th className="py-2 pr-2">Date</th>
                        <th className="px-2 py-2">Supplier</th>
                        <th className="px-2 py-2">Ingredient</th>
                        <th className="px-2 py-2 text-right">Qty</th>
                        <th className="px-2 py-2">Type</th>
                        {isOwner && <th className="px-2 py-2">Cost Status</th>}
                        {isOwner && <th className="py-2 pl-2 text-right">Total Cost</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {data.history.map((r) => (
                        <tr key={r.id}>
                          <td className="py-2 pr-2">{r.purchasedOn}</td>
                          <td className="px-2 py-2">{r.supplierName}</td>
                          <td className="px-2 py-2 font-medium text-stone-900">{r.ingredientName}</td>
                          <td className="px-2 py-2 text-right font-mono">{r.purchasedQty} {r.unit}</td>
                          <td className="px-2 py-2">{r.isPoLinked ? 'PO GRN' : 'Direct'}</td>
                          {isOwner && <td className="px-2 py-2">{r.isUncosted ? 'Uncosted' : 'Costed'}</td>}
                          {isOwner && <td className="py-2 pl-2 text-right font-mono text-purple-900">{money(r.totalCost)}</td>}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </TableCard>
            </>
          )}

          {/* ===================== SUPPLIERS ===================== */}
          {section === 'suppliers' && (
            <TableCard title="Supplier Performance">
              {data.cohorts && (
                <p className="mb-3 text-[11px] text-stone-500">
                  PO cohort: <strong>{data.cohorts.purchaseOrders}</strong> · Delivery &amp; spend cohort: <strong>{data.cohorts.deliveriesAndSpend}</strong>
                </p>
              )}
              {(data.suppliers || []).length === 0 ? (
                <EmptyRow text="No suppliers found." />
              ) : (
                <table className="w-full min-w-[780px] text-left text-xs">
                  <thead className="border-b border-stone-200 text-stone-500 uppercase">
                    <tr>
                      <th className="py-2 pr-2">Supplier</th>
                      <th className="px-2 py-2 text-right">POs</th>
                      <th className="px-2 py-2 text-right">Received</th>
                      <th className="px-2 py-2 text-right">Open</th>
                      <th className="px-2 py-2 text-right">Fill Rate</th>
                      <th className="px-2 py-2 text-right">Deliveries</th>
                      <th className="px-2 py-2 text-right">Avg Lead</th>
                      <th className="px-2 py-2 text-right">On-Time</th>
                      <th className="px-2 py-2 text-right">Direct</th>
                      {isOwner && <th className="py-2 pl-2 text-right">Total Spend</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {data.suppliers.map((s) => (
                      <tr key={s.supplierId}>
                        <td className="py-2 pr-2 font-medium text-stone-900">{s.supplierName}</td>
                        <td className="px-2 py-2 text-right">{s.totalOrders}</td>
                        <td className="px-2 py-2 text-right">{s.receivedOrders}</td>
                        <td className="px-2 py-2 text-right">{s.outstandingOrders}</td>
                        <td className="px-2 py-2 text-right font-mono">{s.fillRatePct !== null ? `${s.fillRatePct}%` : 'N/A'}</td>
                        <td className="px-2 py-2 text-right">{s.poDeliveryCount ?? 0}</td>
                        <td className="px-2 py-2 text-right font-mono">{s.avgLeadTimeDays !== null ? `${s.avgLeadTimeDays}d` : 'N/A'}</td>
                        <td className="px-2 py-2 text-right font-mono">{s.onTimeDeliveryRatePct !== null ? `${s.onTimeDeliveryRatePct}%` : 'N/A'}</td>
                        <td className="px-2 py-2 text-right">{s.directPurchaseCount}</td>
                        {isOwner && <td className="py-2 pl-2 text-right font-mono text-purple-900">{money(s.totalSpend)}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </TableCard>
          )}

          {/* ===================== ADJUSTMENTS ===================== */}
          {section === 'adjustments' && (
            <>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <KpiCard label="Total Adjustments" value={data.summary?.totalAdjustments ?? 0} />
                <KpiCard label="Opening Balances" value={data.summary?.openingBalanceCount ?? 0} />
                <KpiCard label="Corrections / Counts" value={data.summary?.correctionCount ?? 0} />
                {isOwner && (
                  <KpiCard label="Est. Variance Value" value={money(data.summary?.estimatedVarianceValue)} tone="purple" />
                )}
              </div>

              <TableCard title="Stock Adjustment History">
                {(data.history || []).length === 0 ? (
                  <EmptyRow text="No COUNT adjustments recorded in this period." />
                ) : (
                  <table className="w-full min-w-[660px] text-left text-xs">
                    <thead className="border-b border-stone-200 text-stone-500 uppercase">
                      <tr>
                        <th className="py-2 pr-2">Ingredient</th>
                        <th className="px-2 py-2">Category</th>
                        <th className="px-2 py-2 text-right">Delta</th>
                        <th className="px-2 py-2">Reason</th>
                        <th className="px-2 py-2">Actor</th>
                        {isOwner && <th className="py-2 pl-2 text-right">Unit Cost</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {data.history.map((a) => (
                        <tr key={a.id}>
                          <td className="py-2 pr-2 font-medium text-stone-900">{a.ingredientName}</td>
                          <td className="px-2 py-2">
                            <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${a.isOpeningBalance ? 'bg-blue-100 text-blue-800' : 'bg-amber-100 text-amber-800'}`}>
                              {a.reasonCategory}
                            </span>
                          </td>
                          <td className="px-2 py-2 text-right font-mono">{a.quantity} {a.unit}</td>
                          <td className="px-2 py-2 text-stone-600">{a.reason || '—'}</td>
                          <td className="px-2 py-2 text-stone-600">{a.actorName || 'System'}</td>
                          {isOwner && <td className="py-2 pl-2 text-right font-mono text-purple-900">{money(a.unitCost)}</td>}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </TableCard>
            </>
          )}

          {/* ===================== VALUATION (OWNER ONLY) ===================== */}
          {section === 'valuation' && isOwner && (
            <>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <KpiCard label="Total Book Value" value={money(data.summary?.totalBookValue)} tone="purple" />
                <KpiCard label="Lot Cross-Check Value" value={money(data.summary?.totalLottedValue)} tone="purple" />
                <KpiCard label="Book vs Lot Variance" value={money(data.summary?.valuationVariance)} tone="amber" />
                <KpiCard label="Uncosted Active Lots" value={data.summary?.uncostedActiveLotCount ?? 0} tone="red" />
                <KpiCard label="Inactive w/ Stock" value={data.summary?.inactiveWithStockCount ?? 0} tone={data.summary?.inactiveWithStockCount > 0 ? 'amber' : 'stone'} />
              </div>

              <TableCard title="Ingredient Valuation">
                {(data.ingredients || []).length === 0 ? (
                  <EmptyRow text="No active or stocked ingredients found." />
                ) : (
                  <table className="w-full min-w-[700px] text-left text-xs">
                    <thead className="border-b border-stone-200 text-stone-500 uppercase">
                      <tr>
                        <th className="py-2 pr-2">Ingredient</th>
                        <th className="px-2 py-2">Category</th>
                        <th className="px-2 py-2 text-right">Current Qty</th>
                        <th className="px-2 py-2 text-right">Avg Unit Cost</th>
                        <th className="px-2 py-2 text-right">Book Value</th>
                        <th className="px-2 py-2 text-right">Lot Value</th>
                        <th className="py-2 pl-2 text-right">Uncosted Lots</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {data.ingredients.map((v) => (
                        <tr key={v.ingredientId}>
                          <td className="py-2 pr-2 font-medium text-stone-900">
                            {v.ingredientName}
                            {v.active === false && (
                              <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                                Inactive
                              </span>
                            )}
                          </td>
                          <td className="px-2 py-2 text-stone-600">{v.category}</td>
                          <td className="px-2 py-2 text-right font-mono">{v.currentQty} {v.unit}</td>
                          <td className="px-2 py-2 text-right font-mono">{money(v.avgUnitCost)}</td>
                          <td className="px-2 py-2 text-right font-mono font-semibold text-purple-900">{money(v.bookValue)}</td>
                          <td className="px-2 py-2 text-right font-mono">{money(v.lottedValue)}</td>
                          <td className="py-2 pl-2 text-right">{v.uncostedActiveLotCount}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </TableCard>
            </>
          )}

          {/* ===================== REORDER RECOMMENDATIONS ===================== */}
          {section === 'reorder-recommendations' && (
            <>
              <div className="grid gap-3 sm:grid-cols-3">
                <KpiCard label="Evaluated" value={data.summary?.totalEvaluated ?? 0} />
                <KpiCard label="Needs Reorder" value={data.summary?.needsReorderCount ?? 0} tone="amber" />
                {isOwner && (
                  <KpiCard label="Est. Reorder Cost" value={money(data.summary?.totalEstimatedOrderCost)} tone="purple" />
                )}
              </div>

              <TableCard title="Reorder Recommendations">
                {(data.recommendations || []).length === 0 ? (
                  <EmptyRow text="No ingredients match the current reorder filters." />
                ) : (
                  <table className="w-full min-w-[740px] text-left text-xs">
                    <thead className="border-b border-stone-200 text-stone-500 uppercase">
                      <tr>
                        <th className="py-2 pr-2">Ingredient</th>
                        <th className="px-2 py-2 text-right">Current</th>
                        <th className="px-2 py-2 text-right">Min</th>
                        <th className="px-2 py-2 text-right">On Order</th>
                        <th className="px-2 py-2 text-right">Avg/Day</th>
                        <th className="px-2 py-2 text-right">Cover (d)</th>
                        <th className="px-2 py-2 text-right">Suggested Qty</th>
                        <th className="px-2 py-2">Basis</th>
                        {isOwner && <th className="py-2 pl-2 text-right">Est. Cost</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {data.recommendations.map((r) => (
                        <tr key={r.ingredientId}>
                          <td className="py-2 pr-2 font-medium text-stone-900">{r.ingredientName}</td>
                          <td className="px-2 py-2 text-right font-mono">{r.currentQty} {r.unit}</td>
                          <td className="px-2 py-2 text-right font-mono">{r.minQty} {r.unit}</td>
                          <td className="px-2 py-2 text-right font-mono">{r.onOrderQty} {r.unit}</td>
                          <td className="px-2 py-2 text-right font-mono">{r.averageDailyUsage}</td>
                          <td className="px-2 py-2 text-right font-mono">{r.daysOfCover !== null ? r.daysOfCover : 'N/A'}</td>
                          <td className={`px-2 py-2 text-right font-mono font-semibold ${r.needsReorder ? 'text-amber-900' : 'text-stone-500'}`}>
                            {r.suggestedReorderQty} {r.unit}
                          </td>
                          <td className="px-2 py-2 text-[10px] text-stone-600">{r.basis}</td>
                          {isOwner && <td className="py-2 pl-2 text-right font-mono text-purple-900">{money(r.estimatedOrderCost)}</td>}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </TableCard>
            </>
          )}

          {pagination && pagination.totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-stone-200 pt-3 text-xs text-stone-600">
              <span>Page {pagination.page} of {pagination.totalPages} ({pagination.total} rows)</span>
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
    </section>
  );
}

function KpiCard({ label, value, sub, tone = 'stone' }) {
  const styles = {
    stone: 'border-stone-200 bg-white text-stone-900',
    amber: 'border-amber-200 bg-amber-50 text-amber-900',
    red: 'border-red-200 bg-red-50 text-red-800',
    purple: 'border-purple-200 bg-purple-50 text-purple-900',
  };
  return (
    <div className={`rounded-xl border p-3.5 shadow-sm ${styles[tone] || styles.stone}`}>
      <p className="text-[11px] font-medium uppercase tracking-wide opacity-80">{label}</p>
      <p className="mt-1 text-xl font-bold">{value}</p>
      {sub && <p className="mt-0.5 text-[11px] opacity-75">{sub}</p>}
    </div>
  );
}

function ChartCard({ title, children }) {
  return (
    <div className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
      <h3 className="mb-3 text-sm font-bold text-stone-900">{title}</h3>
      {children}
    </div>
  );
}

function TableCard({ title, children }) {
  return (
    <div className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
      <h3 className="mb-3 text-sm font-bold text-stone-900">{title}</h3>
      <div className="overflow-x-auto">{children}</div>
    </div>
  );
}

function EmptyRow({ text }) {
  return <p className="py-6 text-center text-xs text-stone-500">{text}</p>;
}
