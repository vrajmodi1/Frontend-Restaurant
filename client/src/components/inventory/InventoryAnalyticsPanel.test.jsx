import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import InventoryAnalyticsPanel from './InventoryAnalyticsPanel.jsx';

globalThis.ResizeObserver ||= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const mockDownload = vi.fn(async () => ({ filename: 'inventory-overview.csv', truncated: false, totalRows: 5, exportedRows: 5, limit: 50000 }));
const mockOverview = vi.fn(async () => ({
  range: { period: '30d', startDate: '2026-11-30', endDate: '2026-12-29', dayCount: 30, timezone: 'Asia/Kolkata' },
  kpis: {
    activeIngredients: 12,
    lowStockCount: 3,
    outOfStockCount: 1,
    periodReceiptCount: 5,
    totalStockValue: '4500.00',
    periodPurchaseSpend: '2100.00',
    periodWastageEstimate: '150.00',
    periodWastageUncostedCount: 1,
    periodConsumptionEstimate: '980.00',
    periodConsumptionUncostedCount: 0,
  },
  categoryUnitSummary: [
    { category: 'Dairy', unit: 'g', ingredientCount: 4, lowStockCount: 1, outOfStockCount: 0, totalQty: '2500.000', stockValue: '1250.00' },
  ],
  movementSummary: [
    { type: 'ORDER', unit: 'g', movementCount: 8, inflowQty: '0.000', outflowQty: '1000.000', netQty: '-1000.000', estimatedValue: '500.00', uncostedMovementCount: 0 },
  ],
}));
const mockConsumption = vi.fn(async () => ({
  range: { period: '30d', startDate: '2026-11-30', endDate: '2026-12-29', dayCount: 30 },
  note: 'Recipe-based consumption only.',
  periodComparison: [{ unit: 'ml', current: '500.000', previous: '400.000', delta: '100.000', percentChange: '25.0' }],
  byIngredient: [],
  dailyTrend: [{ date: '2026-12-29', unit: 'ml', netConsumedQty: '500.000', grossOrderQty: '500.000', reversalQty: '0.000' }],
}));
const mockPurchases = vi.fn(async () => ({
  range: { period: '30d', startDate: '2026-11-30', endDate: '2026-12-29', dayCount: 30 },
  summary: { receiptCount: 2, poLinkedCount: 1, directCount: 1 },
  history: [
    { id: 1, purchasedOn: '2026-12-29', supplierName: 'Dairy Co', ingredientName: 'Milk', unit: 'ml', purchasedQty: '1000.000', isPoLinked: true },
  ],
  dailyTrend: [],
}));
const mockReorder = vi.fn(async () => ({
  parameters: { lookbackDays: 30, targetDays: 14 },
  summary: { totalEvaluated: 0, needsReorderCount: 0 },
  recommendations: [],
}));

vi.mock('../../services/inventoryApi.js', () => ({
  fetchAnalyticsOverview: (...args) => mockOverview(...args),
  fetchConsumptionAnalytics: (...args) => mockConsumption(...args),
  fetchWastageAnalytics: vi.fn(async () => ({ range: {}, summary: { totalEvents: 0 }, byIngredient: [], mostWastedIngredients: [], byReason: [], dailyTrend: [] })),
  fetchPurchaseAnalytics: (...args) => mockPurchases(...args),
  fetchSupplierPerformanceAnalytics: vi.fn(async () => ({ range: {}, cohorts: { purchaseOrders: 'po.created_at', deliveriesAndSpend: 'p.purchased_on' }, suppliers: [] })),
  fetchAdjustmentAnalytics: vi.fn(async () => ({ range: {}, summary: { totalAdjustments: 0, openingBalanceCount: 0, correctionCount: 0 }, history: [] })),
  fetchValuationAnalytics: vi.fn(async () => ({ summary: { totalBookValue: '4500.00', totalLottedValue: '4200.00', valuationVariance: '300.00', uncostedActiveLotCount: 1, inactiveWithStockCount: 1 }, ingredients: [] })),
  fetchReorderRecommendations: (...args) => mockReorder(...args),
  downloadInventoryReport: (...args) => mockDownload(...args),
}));

describe('InventoryAnalyticsPanel role visibility, validation & exports', () => {
  it('shows Valuation tab, financial KPIs, and triggers CSV/PDF export with row count feedback for OWNER', async () => {
    render(<InventoryAnalyticsPanel role="OWNER" categories={['Dairy']} />);

    await waitFor(() => expect(screen.getByText('Total Stock Value')).toBeInTheDocument());
    expect(screen.getByText('₹4500.00')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Valuation' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }));
    await waitFor(() => expect(mockDownload).toHaveBeenCalledWith('overview', 'csv', expect.any(Object)));
    await waitFor(() => expect(screen.getByText(/Downloaded overview CSV report \(5 rows\)/)).toBeInTheDocument());

    // Truncated PDF warning banner
    mockDownload.mockResolvedValueOnce({ filename: 'inventory-overview.pdf', truncated: true, totalRows: 2500, exportedRows: 2000, limit: 2000 });
    fireEvent.click(screen.getByRole('button', { name: 'Export PDF' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/PDF capped at 2000 of 2500/));
  });

  it('hides Valuation, Uncosted Receipts, Cost Status, and financial KPIs from RECEPTIONIST', async () => {
    render(<InventoryAnalyticsPanel role="RECEPTIONIST" categories={['Dairy']} />);

    await waitFor(() => expect(screen.getByText('Stock by Category & Unit')).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Valuation' })).not.toBeInTheDocument();
    expect(screen.queryByText('Total Stock Value')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Purchases' }));
    await waitFor(() => expect(screen.getByText('Direct Receipts')).toBeInTheDocument());
    expect(screen.queryByText('Uncosted Receipts')).not.toBeInTheDocument();
    expect(screen.queryByText('Cost Status')).not.toBeInTheDocument();
  });

  it('restricts CHEF to Overview, Consumption, and Wastage with zero financial fields', async () => {
    render(<InventoryAnalyticsPanel role="CHEF" categories={['Dairy']} />);

    await waitFor(() => expect(screen.getByText('Active Ingredients')).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Purchases' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Valuation' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reorder' })).not.toBeInTheDocument();
  });

  it('auto-falls back chart unit to ml when dailyTrend only contains ml', async () => {
    render(<InventoryAnalyticsPanel role="OWNER" categories={['Beverages']} />);
    await waitFor(() => expect(screen.getByText('Active Ingredients')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Consumption' }));
    await waitFor(() => expect(screen.getByText('Daily Consumption Trend (ml)')).toBeInTheDocument());
  });

  it('validates partial custom date range and invalid reorder inputs without firing bad API calls', async () => {
    mockOverview.mockClear();
    render(<InventoryAnalyticsPanel role="OWNER" categories={[]} />);
    await waitFor(() => expect(mockOverview).toHaveBeenCalledTimes(1));

    // Set only startDate -> shows validation hint and does NOT fire fallback request
    fireEvent.change(screen.getByLabelText('Start date'), { target: { value: '2026-12-01' } });
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/Select both start and end dates/));
    expect(mockOverview).toHaveBeenCalledTimes(1);

    // Clear startDate & switch to Reorder -> invalid lookbackDays shows inline validation
    fireEvent.change(screen.getByLabelText('Start date'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reorder' }));
    await waitFor(() => expect(mockReorder).toHaveBeenCalledTimes(1));

    fireEvent.change(screen.getByLabelText('Lookback days'), { target: { value: '0' } });
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/Lookback days must be a whole number/));
    expect(mockReorder).toHaveBeenCalledTimes(1);
  });

  it('shows error state when analytics API fails', async () => {
    mockOverview.mockRejectedValueOnce(new Error('Analytics unavailable right now.'));
    render(<InventoryAnalyticsPanel role="OWNER" categories={[]} />);
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Analytics unavailable right now.'));
  });
});
