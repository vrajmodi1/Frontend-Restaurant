import { useCallback, useEffect, useState } from 'react';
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
import StaffLayout from '../components/StaffLayout.jsx';
import { apiDownloadBlob, apiFetch } from '../utils/api.js';

const TABS = [
  { id: 'analytics', label: 'Analytics' },
  { id: 'reports', label: 'PDF Reports' },
  { id: 'settings', label: 'Settings' },
  { id: 'audit', label: 'Audit Logs' },
];

const PERIODS = [
  { value: '1m', label: 'Last 1 month' },
  { value: '3m', label: 'Last 3 months' },
  { value: '6m', label: 'Last 6 months' },
  { value: '12m', label: 'Last 12 months' },
];

const REPORT_CARDS = [
  { type: 'revenue', title: 'Revenue Report', desc: 'Paid revenue, previous-period comparison, CGST/SGST split, and monthly breakdown.' },
  { type: 'monthly-sales', title: 'Monthly Sales Report', desc: 'Month-by-month paid bills, average bill value, discounts, taxes, and revenue.' },
  { type: 'dishes', title: 'Best & Worst Dishes', desc: 'Top-selling and lowest-selling items using historical order snapshots.' },
  { type: 'busy-hours', title: 'Busy Hours Report', desc: 'Hourly (IST) and day-of-week order volume and paid revenue.' },
  { type: 'waiter-performance', title: 'Waiter Performance', desc: 'Sessions, served orders, paid revenue, and reliable average service time.' },
  { type: 'feedback', title: 'Customer Feedback', desc: 'Average rating, 1–5 star distribution, and guest review comments.' },
];

function formatInr(val) {
  const num = Number(val || 0);
  return `₹${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatIstDateTime(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function DeltaBadge({ delta, isMoney = false }) {
  if (!delta) return null;
  const pct = delta.percentChange;
  const diffNum = Number(delta.delta || 0);
  const positive = diffNum > 0;
  const negative = diffNum < 0;
  const cls = positive
    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
    : negative
      ? 'bg-red-50 text-red-700 border-red-200'
      : 'bg-stone-100 text-stone-600 border-stone-200';
  const diffText = isMoney
    ? `${positive ? '+' : ''}${formatInr(delta.delta)}`
    : `${positive ? '+' : ''}${delta.delta}`;
  return (
    <span className={`mt-1 inline-flex flex-wrap items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${cls}`}>
      <span>{diffText}</span>
      <span>·</span>
      <span>{pct === null ? 'New (no prev baseline)' : `${positive ? '+' : ''}${pct}%`}</span>
    </span>
  );
}

export default function OwnerDashboardPage() {
  const [activeTab, setActiveTab] = useState('analytics');
  const [period, setPeriod] = useState('12m');
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // PDF Reports
  const [downloadingType, setDownloadingType] = useState(null);

  // Settings
  const [settingsForm, setSettingsForm] = useState(null);
  const [settingsConfirmOpen, setSettingsConfirmOpen] = useState(false);
  const [settingsBusy, setSettingsBusy] = useState(false);
  const [settingsError, setSettingsError] = useState('');

  // Audit Logs
  const [auditData, setAuditData] = useState(null);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditFilters, setAuditFilters] = useState({
    startDate: '',
    endDate: '',
    userId: '',
    action: '',
    entity: '',
    page: 1,
  });
  const [expandedAuditId, setExpandedAuditId] = useState(null);

  const loadAnalytics = useCallback(async (selectedPeriod = period) => {
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch(`/api/owner/analytics?period=${encodeURIComponent(selectedPeriod)}`);
      setAnalytics(data);
    } catch (err) {
      setError(err.message || 'Unable to load owner analytics.');
    } finally {
      setLoading(false);
    }
  }, [period]);

  const loadSettings = useCallback(async () => {
    setSettingsError('');
    try {
      const data = await apiFetch('/api/owner/settings');
      const s = data.settings;
      setSettingsForm({
        restaurantName: s.restaurantName || '',
        address: s.address || '',
        contactPhone: s.contactPhone || '',
        contactEmail: s.contactEmail || '',
        gstin: s.gstin || '',
        fssaiNumber: s.fssaiNumber || '',
        timings: s.timings || '',
        gstRate: String(s.gstRate ?? '5.00'),
        serviceChargeRate: String(s.serviceChargeRate ?? '0.00'),
        policies: s.policies || '',
      });
    } catch (err) {
      setSettingsError(err.message || 'Unable to load restaurant settings.');
    }
  }, []);

  const loadAuditLogs = useCallback(async (filters = auditFilters) => {
    setAuditLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (filters.startDate) qs.set('startDate', filters.startDate);
      if (filters.endDate) qs.set('endDate', filters.endDate);
      if (filters.userId) qs.set('userId', filters.userId);
      if (filters.action) qs.set('action', filters.action);
      if (filters.entity) qs.set('entity', filters.entity);
      qs.set('page', String(filters.page || 1));
      qs.set('limit', '25');
      const data = await apiFetch(`/api/owner/audit-logs?${qs.toString()}`);
      setAuditData(data);
    } catch (err) {
      setError(err.message || 'Unable to load audit logs.');
    } finally {
      setAuditLoading(false);
    }
  }, [auditFilters]);

  useEffect(() => {
    loadAnalytics(period);
  }, [period, loadAnalytics]);

  useEffect(() => {
    if (activeTab === 'settings' && !settingsForm) loadSettings();
    if (activeTab === 'audit') loadAuditLogs(auditFilters);
  }, [activeTab, settingsForm, loadSettings, loadAuditLogs, auditFilters]);

  async function handleDownloadReport(type) {
    setDownloadingType(type);
    setError('');
    setNotice('');
    try {
      await apiDownloadBlob(
        `/api/owner/reports/${type}?period=${encodeURIComponent(period)}`,
        `spice-courtyard-${type}-${period}.pdf`
      );
      setNotice(`Downloaded ${type} PDF report for ${analytics?.range?.label || period}.`);
    } catch (err) {
      setError(err.message || 'Unable to download PDF report.');
    } finally {
      setDownloadingType(null);
    }
  }

  async function confirmSaveSettings() {
    if (!settingsForm) return;
    setSettingsBusy(true);
    setSettingsError('');
    setNotice('');
    try {
      const payload = {
        restaurantName: settingsForm.restaurantName.trim(),
        address: settingsForm.address.trim(),
        contactPhone: settingsForm.contactPhone.trim(),
        contactEmail: settingsForm.contactEmail.trim(),
        gstin: settingsForm.gstin.trim().toUpperCase(),
        fssaiNumber: settingsForm.fssaiNumber.trim(),
        timings: settingsForm.timings.trim(),
        gstRate: settingsForm.gstRate.trim(),
        serviceChargeRate: settingsForm.serviceChargeRate.trim(),
        policies: settingsForm.policies.trim(),
      };
      const res = await apiFetch('/api/owner/settings', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      setSettingsForm({
        ...payload,
        gstRate: String(res.settings.gstRate),
        serviceChargeRate: String(res.settings.serviceChargeRate),
      });
      setSettingsConfirmOpen(false);
      setNotice('Restaurant settings updated and recorded in audit logs. Historical bills are unchanged.');
    } catch (err) {
      setSettingsError(err.message || 'Unable to save settings.');
    } finally {
      setSettingsBusy(false);
    }
  }

  const s = analytics?.summary;

  return (
    <StaffLayout>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold tracking-wide text-purple-700 uppercase">
              Owner Exclusive Console · Asia/Kolkata · INR
            </p>
            <h1 className="text-2xl font-bold text-stone-900">Owner Dashboard &amp; Analytics</h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(activeTab === 'analytics' || activeTab === 'reports') && (
              <select
                aria-label="Reporting period"
                value={period}
                onChange={(e) => setPeriod(e.target.value)}
                className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-medium text-stone-800"
              >
                {PERIODS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            {error}
          </div>
        )}
        {notice && (
          <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice('')} className="text-xs underline">
              Dismiss
            </button>
          </div>
        )}

        {/* Navigation tabs */}
        <div className="flex gap-2 overflow-x-auto pb-1">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`shrink-0 rounded-xl px-4 py-2 text-sm font-semibold transition ${
                activeTab === t.id
                  ? 'bg-amber-700 text-white shadow-sm'
                  : 'border border-stone-200 bg-white text-stone-700 hover:bg-amber-50'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* TAB 1: ANALYTICS */}
        {activeTab === 'analytics' && (
          loading ? (
            <div className="rounded-2xl border border-stone-200 bg-white p-10 text-center text-sm text-stone-500">
              Calculating real-time analytics from PostgreSQL…
            </div>
          ) : s ? (
            <div className="space-y-6">
              <p className="text-xs text-stone-500">
                Showing <strong>{analytics.range.startDate}</strong> to <strong>{analytics.range.endDate}</strong> ({analytics.range.label}) vs immediately preceding equal period. Revenue counts <strong>PAID bills only</strong>.
              </p>

              {/* Summary KPI cards */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
                  <p className="text-xs font-medium text-emerald-800">Paid Revenue</p>
                  <p className="mt-1 text-xl font-bold text-emerald-950">{formatInr(s.totalRevenue.current)}</p>
                  <DeltaBadge delta={s.totalRevenue} isMoney />
                </div>
                <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
                  <p className="text-xs font-medium text-stone-500">Paid Bills</p>
                  <p className="mt-1 text-xl font-bold text-stone-900">{s.paidBillsCount.current}</p>
                  <DeltaBadge delta={s.paidBillsCount} />
                </div>
                <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
                  <p className="text-xs font-medium text-stone-500">Total Orders (excl. cancelled)</p>
                  <p className="mt-1 text-xl font-bold text-stone-900">{s.totalOrders.current}</p>
                  <DeltaBadge delta={s.totalOrders} />
                </div>
                <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
                  <p className="text-xs font-medium text-stone-500">Average Bill Value</p>
                  <p className="mt-1 text-xl font-bold text-stone-900">{formatInr(s.avgBillValue.current)}</p>
                  <DeltaBadge delta={s.avgBillValue} isMoney />
                </div>
                <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
                  <p className="text-xs font-medium text-stone-500">Feedback Submissions</p>
                  <p className="mt-1 text-xl font-bold text-stone-900">{s.feedbackCount.current}</p>
                  <DeltaBadge delta={s.feedbackCount} />
                </div>
                <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
                  <p className="text-xs font-medium text-amber-800">Average Rating</p>
                  <p className="mt-1 text-xl font-bold text-amber-950">{Number(s.avgRating.current).toFixed(2)} ★</p>
                  <DeltaBadge delta={s.avgRating} />
                </div>
                <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
                  <p className="text-xs font-medium text-stone-500">Occupied Tables (Live)</p>
                  <p className="mt-1 text-xl font-bold text-amber-700">{s.occupiedTables}</p>
                </div>
                <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
                  <p className="text-xs font-medium text-stone-500">Active Staff</p>
                  <p className="mt-1 text-xl font-bold text-stone-900">{s.activeStaff}</p>
                </div>
              </div>

              {/* Revenue Charts */}
              <div className="grid gap-4 lg:grid-cols-2">
                <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
                  <h2 className="text-sm font-bold text-stone-900">Revenue vs Previous Period (INR)</h2>
                  <div className="mt-3 h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={analytics.monthly}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip formatter={(v) => formatInr(v)} />
                        <Legend />
                        <Bar dataKey="revenueNum" name="Current Period" fill="#b45309" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="prevRevenueNum" name="Previous Period" fill="#d6d3d1" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
                  <h2 className="text-sm font-bold text-stone-900">Paid Bills &amp; Average Bill Value</h2>
                  <div className="mt-3 h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={analytics.monthly}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                        <YAxis yAxisId="left" tick={{ fontSize: 11 }} />
                        <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Legend />
                        <Line yAxisId="left" type="monotone" dataKey="paidBills" name="Paid Bills" stroke="#047857" strokeWidth={2} />
                        <Line yAxisId="right" type="monotone" dataKey="avgBillNum" name="Avg Bill (₹)" stroke="#7c3aed" strokeWidth={2} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              {/* Busy Hours & Days */}
              <div className="grid gap-4 lg:grid-cols-2">
                <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-bold text-stone-900">Busy Hours (IST)</h2>
                    <span className="text-xs font-semibold text-amber-700">
                      Peak: {analytics.busiestHour ? `${analytics.busiestHour.label} (${analytics.busiestHour.orders} orders)` : 'No data'}
                    </span>
                  </div>
                  <div className="mt-3 h-56 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={analytics.busyHours}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="label" tick={{ fontSize: 10 }} interval={2} />
                        <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                        <Tooltip />
                        <Bar dataKey="orders" name="Orders" fill="#0369a1" radius={[3, 3, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-bold text-stone-900">Day of Week Orders</h2>
                    <span className="text-xs font-semibold text-amber-700">
                      Peak: {analytics.busiestDay ? `${analytics.busiestDay.day} (${analytics.busiestDay.orders} orders)` : 'No data'}
                    </span>
                  </div>
                  <div className="mt-3 h-56 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={analytics.busiestDays}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="day" tick={{ fontSize: 10 }} tickFormatter={(d) => d.slice(0, 3)} />
                        <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                        <Tooltip />
                        <Bar dataKey="orders" name="Orders" fill="#b45309" radius={[3, 3, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              {/* Best & Worst Performing Dishes */}
              <div className="grid gap-4 lg:grid-cols-2">
                <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
                  <h2 className="mb-3 text-sm font-bold text-stone-900">Best-Selling Dishes</h2>
                  {analytics.bestDishes.length === 0 ? (
                    <p className="text-sm text-stone-500">No non-cancelled order items in this period.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-stone-200 text-stone-500 uppercase">
                          <tr>
                            <th className="py-2 pr-2">Dish</th>
                            <th className="py-2 pr-2 text-right">Orders</th>
                            <th className="py-2 pr-2 text-right">Qty</th>
                            <th className="py-2 text-right">Revenue</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-100">
                          {analytics.bestDishes.map((d) => (
                            <tr key={d.menuItemId}>
                              <td className="py-2 pr-2 font-medium text-stone-900">{d.name}</td>
                              <td className="py-2 pr-2 text-right">{d.orderCount}</td>
                              <td className="py-2 pr-2 text-right font-semibold text-emerald-700">{d.quantitySold}</td>
                              <td className="py-2 text-right font-semibold">{formatInr(d.revenue)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
                  <h2 className="mb-3 text-sm font-bold text-stone-900">Lowest-Selling Dishes</h2>
                  {analytics.worstDishes.length === 0 ? (
                    <p className="text-sm text-stone-500">No non-cancelled order items in this period.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-stone-200 text-stone-500 uppercase">
                          <tr>
                            <th className="py-2 pr-2">Dish</th>
                            <th className="py-2 pr-2 text-right">Qty</th>
                            <th className="py-2 text-right">Revenue</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-100">
                          {analytics.worstDishes.map((d) => (
                            <tr key={d.menuItemId}>
                              <td className="py-2 pr-2 font-medium text-stone-900">{d.name}</td>
                              <td className="py-2 pr-2 text-right font-semibold text-amber-700">{d.quantitySold}</td>
                              <td className="py-2 text-right">{formatInr(d.revenue)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>

              {/* Waiter Performance */}
              <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
                <h2 className="text-sm font-bold text-stone-900">Waiter Performance</h2>
                <p className="mt-1 text-xs text-stone-500">
                  Average service time uses only orders with recorded <code>ready_at</code> and <code>served_at</code> timestamps; older records without them show <strong>N/A</strong>.
                </p>
                {analytics.waiterPerformance.length === 0 ? (
                  <p className="mt-3 text-sm text-stone-500">No waiter data available.</p>
                ) : (
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full min-w-[540px] text-left text-xs">
                      <thead className="border-b border-stone-200 text-stone-500 uppercase">
                        <tr>
                          <th className="py-2 pr-3">Waiter</th>
                          <th className="py-2 pr-3 text-right">Sessions</th>
                          <th className="py-2 pr-3 text-right">Served Orders</th>
                          <th className="py-2 pr-3 text-right">Avg Service Time</th>
                          <th className="py-2 text-right">Paid Revenue</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {analytics.waiterPerformance.map((w) => (
                          <tr key={w.waiterId}>
                            <td className="py-2.5 pr-3 font-medium text-stone-900">
                              {w.name}
                              {!w.active && <span className="ml-1.5 text-[10px] text-stone-400">(inactive)</span>}
                            </td>
                            <td className="py-2.5 pr-3 text-right">{w.sessionsCount}</td>
                            <td className="py-2.5 pr-3 text-right">{w.servedOrders}</td>
                            <td className="py-2.5 pr-3 text-right">
                              {w.avgServiceMinutes !== null
                                ? `${w.avgServiceMinutes} min (${w.timedOrdersCount} timed)`
                                : 'N/A'}
                            </td>
                            <td className="py-2.5 text-right font-semibold text-emerald-700">
                              {formatInr(w.paidRevenue)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">
              No analytics data available.
            </div>
          )
        )}

        {/* TAB 2: PDF REPORTS */}
        {activeTab === 'reports' && (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {REPORT_CARDS.map((r) => (
              <div key={r.type} className="flex flex-col justify-between rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
                <div>
                  <h2 className="text-base font-bold text-stone-900">{r.title}</h2>
                  <p className="mt-1.5 text-xs text-stone-600">{r.desc}</p>
                  <p className="mt-2 text-[11px] font-medium text-amber-800">
                    Period: {PERIODS.find((p) => p.value === period)?.label}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={downloadingType !== null}
                  onClick={() => handleDownloadReport(r.type)}
                  className="mt-4 w-full rounded-xl bg-amber-700 py-2.5 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
                >
                  {downloadingType === r.type ? 'Generating PDF…' : 'Download PDF'}
                </button>
              </div>
            ))}
          </div>
        )}

        {/* TAB 3: RESTAURANT SETTINGS */}
        {activeTab === 'settings' && (
          <div className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-bold text-stone-900">Restaurant Settings</h2>
            <p className="mt-1 text-xs text-stone-500">
              Tax and service charge updates apply only to <strong>new</strong> bills — historical bills and order snapshots are never altered.
            </p>
            {settingsError && (
              <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-800">
                {settingsError}
              </div>
            )}
            {!settingsForm ? (
              <p className="mt-4 text-sm text-stone-500">Loading settings…</p>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setSettingsError('');
                  setSettingsConfirmOpen(true);
                }}
                className="mt-5 grid gap-4 sm:grid-cols-2"
              >
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-stone-700">Restaurant Name</label>
                  <input
                    type="text"
                    required
                    value={settingsForm.restaurantName}
                    onChange={(e) => setSettingsForm((f) => ({ ...f, restaurantName: e.target.value }))}
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-stone-700">Address</label>
                  <textarea
                    rows={2}
                    required
                    value={settingsForm.address}
                    onChange={(e) => setSettingsForm((f) => ({ ...f, address: e.target.value }))}
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">Contact Phone</label>
                  <input
                    type="text"
                    value={settingsForm.contactPhone}
                    onChange={(e) => setSettingsForm((f) => ({ ...f, contactPhone: e.target.value }))}
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">Contact Email</label>
                  <input
                    type="email"
                    value={settingsForm.contactEmail}
                    onChange={(e) => setSettingsForm((f) => ({ ...f, contactEmail: e.target.value }))}
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">GSTIN (15 chars)</label>
                  <input
                    type="text"
                    required
                    maxLength={15}
                    value={settingsForm.gstin}
                    onChange={(e) => setSettingsForm((f) => ({ ...f, gstin: e.target.value.toUpperCase() }))}
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 font-mono text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">FSSAI Number (14 digits)</label>
                  <input
                    type="text"
                    required
                    maxLength={14}
                    value={settingsForm.fssaiNumber}
                    onChange={(e) => setSettingsForm((f) => ({ ...f, fssaiNumber: e.target.value }))}
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 font-mono text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    GST Rate (%) — default 5%, supports 18%
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    value={settingsForm.gstRate}
                    onChange={(e) => setSettingsForm((f) => ({ ...f, gstRate: e.target.value }))}
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
                  />
                  <p className="mt-1 text-[11px] text-stone-500">
                    Split equally: CGST {(Number(settingsForm.gstRate || 0) / 2).toFixed(2)}% + SGST {(Number(settingsForm.gstRate || 0) / 2).toFixed(2)}%
                  </p>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    Optional Service Charge (%) — 0% disabled by default
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    value={settingsForm.serviceChargeRate}
                    onChange={(e) => setSettingsForm((f) => ({ ...f, serviceChargeRate: e.target.value }))}
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
                  />
                  <p className="mt-1 text-[11px] text-stone-500">
                    Applied only with explicit guest consent; GST applies to service charge.
                  </p>
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-stone-700">Operating Hours</label>
                  <input
                    type="text"
                    value={settingsForm.timings}
                    onChange={(e) => setSettingsForm((f) => ({ ...f, timings: e.target.value }))}
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    Restaurant Policies (Cancellation, Service Charge, Terms)
                  </label>
                  <textarea
                    rows={5}
                    required
                    value={settingsForm.policies}
                    onChange={(e) => setSettingsForm((f) => ({ ...f, policies: e.target.value }))}
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="flex justify-end sm:col-span-2">
                  <button
                    type="submit"
                    className="rounded-xl bg-amber-700 px-6 py-2.5 text-sm font-semibold text-white hover:bg-amber-800"
                  >
                    Save Settings
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        {/* TAB 4: AUDIT LOGS (READ-ONLY) */}
        {activeTab === 'audit' && (
          <div className="space-y-4 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
            <div>
              <h2 className="text-lg font-bold text-stone-900">Audit Logs (Read-Only)</h2>
              <p className="text-xs text-stone-500">
                Sensitive fields (passwords, hashes, JWTs, refresh tokens, 2FA secrets) are automatically redacted. Logs cannot be edited or deleted.
              </p>
            </div>

            <div className="grid gap-2 sm:grid-cols-5">
              <input
                type="date"
                value={auditFilters.startDate}
                onChange={(e) => setAuditFilters((f) => ({ ...f, startDate: e.target.value, page: 1 }))}
                className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs"
              />
              <input
                type="date"
                value={auditFilters.endDate}
                onChange={(e) => setAuditFilters((f) => ({ ...f, endDate: e.target.value, page: 1 }))}
                className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs"
              />
              <select
                value={auditFilters.userId}
                onChange={(e) => setAuditFilters((f) => ({ ...f, userId: e.target.value, page: 1 }))}
                className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs"
              >
                <option value="">All staff</option>
                {(auditData?.filterOptions?.staff || []).map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.role})
                  </option>
                ))}
              </select>
              <select
                value={auditFilters.action}
                onChange={(e) => setAuditFilters((f) => ({ ...f, action: e.target.value, page: 1 }))}
                className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs"
              >
                <option value="">All actions</option>
                {(auditData?.filterOptions?.actions || []).map((a) => (
                  <option key={a} value={a}>{a}</option>
                ))}
              </select>
              <select
                value={auditFilters.entity}
                onChange={(e) => setAuditFilters((f) => ({ ...f, entity: e.target.value, page: 1 }))}
                className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs"
              >
                <option value="">All entities</option>
                {(auditData?.filterOptions?.entities || []).map((en) => (
                  <option key={en} value={en}>{en}</option>
                ))}
              </select>
            </div>

            {auditLoading ? (
              <p className="py-6 text-center text-sm text-stone-500">Loading audit logs…</p>
            ) : (auditData?.logs || []).length === 0 ? (
              <p className="py-6 text-center text-sm text-stone-500">No audit entries match these filters.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-left text-xs">
                  <thead className="border-b border-stone-200 text-stone-500 uppercase">
                    <tr>
                      <th className="py-2 pr-3">Timestamp (IST)</th>
                      <th className="py-2 pr-3">User</th>
                      <th className="py-2 pr-3">Action</th>
                      <th className="py-2 pr-3">Entity</th>
                      <th className="py-2 pr-3">IP</th>
                      <th className="py-2 text-right">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {auditData.logs.map((log) => (
                      <tr key={log.id} className="align-top">
                        <td className="py-2.5 pr-3 whitespace-nowrap">{formatIstDateTime(log.createdAt)}</td>
                        <td className="py-2.5 pr-3">
                          <span className="font-medium text-stone-900">{log.userName}</span>
                          {log.userRole && <span className="ml-1 text-[10px] text-stone-500">({log.userRole})</span>}
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-[11px] font-semibold text-amber-900">{log.action}</td>
                        <td className="py-2.5 pr-3">
                          {log.entity}
                          {log.entityId ? ` #${log.entityId}` : ''}
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-[10px] text-stone-500">{log.ipAddress || '—'}</td>
                        <td className="py-2.5 text-right">
                          {(log.oldValue || log.newValue) && (
                            <button
                              type="button"
                              onClick={() => setExpandedAuditId((cur) => (cur === log.id ? null : log.id))}
                              className="font-semibold text-amber-700 underline"
                            >
                              {expandedAuditId === log.id ? 'Hide' : 'View'}
                            </button>
                          )}
                          {expandedAuditId === log.id && (
                            <div className="mt-2 grid gap-2 text-left sm:grid-cols-2">
                              {log.oldValue && (
                                <pre className="max-h-40 overflow-auto rounded-lg bg-red-50 p-2 text-[10px] text-red-900">
                                  {JSON.stringify(log.oldValue, null, 2)}
                                </pre>
                              )}
                              {log.newValue && (
                                <pre className="max-h-40 overflow-auto rounded-lg bg-emerald-50 p-2 text-[10px] text-emerald-900">
                                  {JSON.stringify(log.newValue, null, 2)}
                                </pre>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {auditData?.pagination && (
              <div className="flex items-center justify-between border-t border-stone-100 pt-3 text-xs text-stone-600">
                <span>
                  Page {auditData.pagination.page} of {auditData.pagination.totalPages} ({auditData.pagination.total} entries)
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={auditData.pagination.page <= 1}
                    onClick={() => setAuditFilters((f) => ({ ...f, page: f.page - 1 }))}
                    className="rounded-lg border border-stone-300 px-3 py-1 disabled:opacity-40"
                  >
                    Prev
                  </button>
                  <button
                    type="button"
                    disabled={auditData.pagination.page >= auditData.pagination.totalPages}
                    onClick={() => setAuditFilters((f) => ({ ...f, page: f.page + 1 }))}
                    className="rounded-lg border border-stone-300 px-3 py-1 disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Confirmation modal for Restaurant Settings updates */}
      {settingsConfirmOpen && settingsForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h3 className="text-lg font-bold text-stone-900">Confirm Settings Update</h3>
            <p className="mt-2 text-sm text-stone-600">
              Apply changes to <strong>{settingsForm.restaurantName}</strong> (GST: <strong>{settingsForm.gstRate}%</strong>, Service Charge: <strong>{settingsForm.serviceChargeRate}%</strong>)? Historical bills remain completely unchanged, and this update will be logged in Audit Logs.
            </p>
            {settingsError && (
              <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
                {settingsError}
              </div>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={settingsBusy}
                onClick={() => setSettingsConfirmOpen(false)}
                className="rounded-xl border border-stone-300 px-4 py-2 text-sm text-stone-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={settingsBusy}
                onClick={confirmSaveSettings}
                className="rounded-xl bg-amber-700 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
              >
                {settingsBusy ? 'Saving…' : 'Confirm Save'}
              </button>
            </div>
          </div>
        </div>
      )}
    </StaffLayout>
  );
}

