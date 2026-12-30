import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import DeactivateConfirmModal from './DeactivateConfirmModal.jsx';
import PurchaseLotsPanel from './PurchaseLotsPanel.jsx';
import PurchaseOrdersPanel from './PurchaseOrdersPanel.jsx';
import ReconciliationPanel from './ReconciliationPanel.jsx';
import SearchableSelect from './SearchableSelect.jsx';
import StockOperationModal from './StockOperationModal.jsx';
import { fetchAllIngredients, fetchAllSuppliers } from '../../services/inventoryApi.js';
import {
  compareDecimalStrings,
  getTodayIstDateString,
  isNonZeroDecimal,
  isPositiveDecimal,
  isValidDecimalString,
  parseScaledDecimalString,
} from '../../utils/decimal.js';

const mockApiFetch = vi.fn();

vi.mock('../../utils/api.js', () => ({
  apiFetch: (...args) => mockApiFetch(...args),
  apiDownloadBlob: vi.fn(),
}));

describe('Phase 3 M6.2 — Inventory Workflow Completion UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockApiFetch.mockReset();
  });

  it('1. decimal.js performs exact BigInt comparisons without float drift and rejects invalid/excess precision', () => {
    expect(isPositiveDecimal('0.001', 3)).toBe(true);
    expect(isPositiveDecimal('0.000', 3)).toBe(false);
    expect(isPositiveDecimal('-0.001', 3)).toBe(false);
    expect(isPositiveDecimal('0.0009', 3)).toBe(false);
    expect(isValidDecimalString('0.0009', 3)).toBe(false);
    expect(isValidDecimalString('0.1000', 3)).toBe(true);
    expect(parseScaledDecimalString('', 3)).toBeNull();
    expect(parseScaledDecimalString(null, 3)).toBeNull();
    expect(isNonZeroDecimal('-1.500', 3)).toBe(true);
    expect(isNonZeroDecimal('0.000', 3)).toBe(false);
    expect(compareDecimalStrings('999999999.999', '999999999.998', 3)).toBe(1);
    expect(compareDecimalStrings('0.100', '0.1', 3)).toBe(0);
    expect(compareDecimalStrings('abc', '1.000', 3)).toBeNull();
  });

  it('2. fetchAllIngredients and fetchAllSuppliers paginate beyond 100 items and throw on limit exceeded', async () => {
    const page1 = Array.from({ length: 100 }, (_, i) => ({ id: i + 1, name: `Ing ${i + 1}`, unit: 'g', active: true }));
    const page2 = Array.from({ length: 25 }, (_, i) => ({ id: i + 101, name: `Ing ${i + 101}`, unit: 'g', active: true }));
    mockApiFetch.mockImplementation((url) => {
      if (url.includes('/suppliers')) {
        if (url.includes('page=1')) {
          return Promise.resolve({
            suppliers: Array.from({ length: 100 }, (_, i) => ({ id: i + 1, name: `Sup ${i + 1}`, active: true })),
            pagination: { page: 1, totalPages: 2 },
          });
        }
        return Promise.resolve({
          suppliers: Array.from({ length: 15 }, (_, i) => ({ id: i + 101, name: `Sup ${i + 101}`, active: true })),
          pagination: { page: 2, totalPages: 2 },
        });
      }
      if (url.includes('page=1')) return Promise.resolve({ ingredients: page1, pagination: { page: 1, totalPages: 2 } });
      return Promise.resolve({ ingredients: page2, pagination: { page: 2, totalPages: 2 } });
    });
    const all = await fetchAllIngredients();
    expect(all).toHaveLength(125);
    expect(all[124].name).toBe('Ing 125');

    const allSups = await fetchAllSuppliers();
    expect(allSups).toHaveLength(115);
    expect(allSups[114].name).toBe('Sup 115');

    mockApiFetch.mockImplementation(() =>
      Promise.resolve({ ingredients: [{ id: 1, name: 'X' }], pagination: { page: 1, totalPages: 51 } })
    );
    await expect(fetchAllIngredients()).rejects.toThrow(/exceeds the 5000-item dropdown limit/i);
  });

  it('3. SearchableSelect filters lists while keeping selected item visible, clears query, and resets on resetKey', () => {
    const options = Array.from({ length: 5 }, (_, i) => ({
      value: String(i + 1),
      label: i === 2 ? 'Saffron Threads' : `Item ${i + 1}`,
    }));
    const onChange = vi.fn();
    const { rerender } = render(
      <SearchableSelect
        ariaLabel="Ingredient"
        options={options}
        value="1"
        resetKey={1}
        onChange={onChange}
        searchPlaceholder="Search ingredients…"
      />
    );
    const searchInput = screen.getByPlaceholderText('Search ingredients…');
    fireEvent.change(searchInput, { target: { value: 'saffron' } });
    expect(screen.getByRole('option', { name: 'Saffron Threads' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Item 1' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Item 5' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Clear Ingredient search' }));
    expect(searchInput.value).toBe('');
    expect(screen.getByRole('option', { name: 'Item 5' })).toBeInTheDocument();

    fireEvent.change(searchInput, { target: { value: 'saffron' } });
    rerender(
      <SearchableSelect
        ariaLabel="Ingredient"
        options={options}
        value="1"
        resetKey={2}
        onChange={onChange}
        searchPlaceholder="Search ingredients…"
      />
    );
    expect(searchInput.value).toBe('');
  });

  it('4. PurchaseLotsPanel shows costs to OWNER only and redacts financials for RECEPTIONIST & CHEF', async () => {
    mockApiFetch.mockImplementation(() =>
      Promise.resolve({
        lots: [
          {
            id: 42,
            ingredientId: 1,
            ingredientName: 'Fresh Cream',
            unit: 'ml',
            supplierName: 'Dairy Direct',
            batchNumber: 'DC-09',
            purchasedOn: '2026-12-01',
            expiryDate: '2026-12-10',
            isExpired: true,
            purchasedQty: '1000.000',
            remainingQty: '250.000',
            unitCost: '0.4000',
            totalCost: '400.00',
          },
        ],
        pagination: { page: 1, limit: 25, total: 1, totalPages: 1 },
      })
    );

    const { rerender } = render(
      <PurchaseLotsPanel
        role="OWNER"
        ingredients={[{ id: 1, name: 'Fresh Cream', active: true }]}
        suppliers={[{ id: 1, name: 'Dairy Direct', active: true }]}
      />
    );
    expect(await screen.findByText('DC-09')).toBeInTheDocument();
    expect(screen.getByText('Expired')).toBeInTheDocument();
    expect(screen.getByText('₹400.00')).toBeInTheDocument();
    expect(screen.getByText('₹0.4000')).toBeInTheDocument();

    rerender(
      <PurchaseLotsPanel
        role="RECEPTIONIST"
        ingredients={[{ id: 1, name: 'Fresh Cream', active: true }]}
        suppliers={[{ id: 1, name: 'Dairy Direct', active: true }]}
      />
    );
    await screen.findByText('DC-09');
    expect(screen.queryByText('₹400.00')).not.toBeInTheDocument();
    expect(screen.queryByText('Unit Cost')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Lot supplier filter')).toBeInTheDocument();

    rerender(
      <PurchaseLotsPanel
        role="CHEF"
        ingredients={[{ id: 1, name: 'Fresh Cream', active: true }]}
        suppliers={[]}
      />
    );
    await screen.findByText('DC-09');
    expect(screen.queryByText('₹400.00')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Lot supplier filter')).not.toBeInTheDocument();
  });

  it('5. ReconciliationPanel highlights discrepancies read-only without mutating stock', async () => {
    mockApiFetch.mockResolvedValue({
      summary: { totalIngredients: 2, reconciledCount: 1, discrepancyCount: 1, withUnlottedDifferenceCount: 1 },
      pagination: { page: 1, limit: 50, total: 2, totalPages: 1 },
      items: [
        { ingredientId: 1, name: 'Salt', unit: 'g', active: true, currentQty: '500.000', ledgerQty: '500.000', discrepancyQty: '0.000', lottedQty: '500.000', unlottedQty: '0.000', isReconciled: true },
        { ingredientId: 2, name: 'Ghee', unit: 'ml', active: true, currentQty: '200.000', ledgerQty: '190.000', discrepancyQty: '10.000', lottedQty: '150.000', unlottedQty: '50.000', isReconciled: false },
      ],
    });

    render(<ReconciliationPanel ingredients={[{ id: 1, name: 'Salt', active: true }, { id: 2, name: 'Ghee', active: true }]} />);
    expect(await screen.findByText('Matched')).toBeInTheDocument();
    expect(screen.getByText('Mismatch')).toBeInTheDocument();
    expect(screen.getByText(/never silently modified/i)).toBeInTheDocument();
  });

  it('6. DeactivateConfirmModal displays impact warnings and enforces reason >= 5 chars', async () => {
    mockApiFetch.mockResolvedValue({
      ingredient: { id: 5, name: 'Paneer', unit: 'g', currentQty: '300.000', recipeCount: 4, openPoCount: 2 },
    });
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    render(
      <DeactivateConfirmModal
        open
        entityType="ingredient"
        target={{ id: 5, name: 'Paneer' }}
        onClose={vi.fn()}
        onConfirm={onConfirm}
      />
    );

    expect(await screen.findByText(/Referenced by 4 recipe line/i)).toBeInTheDocument();
    expect(screen.getByText(/2 open purchase order/i)).toBeInTheDocument();
    expect(screen.getByText(/300.000 g/i)).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText(/Discontinued seasonal/i), { target: { value: 'no' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Deactivate' }));
    expect(await screen.findByText(/at least 5 characters/i)).toBeInTheDocument();
    expect(onConfirm).not.toHaveBeenCalled();

    fireEvent.change(screen.getByPlaceholderText(/Discontinued seasonal/i), { target: { value: 'Seasonal change' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Deactivate' }));
    await waitFor(() => {
      expect(onConfirm).toHaveBeenCalledWith({ id: 5, name: 'Paneer' }, 'Seasonal change');
    });
  });

  it('7. StockOperationModal rejects expiryDate earlier than purchasedOn client-side', async () => {
    render(
      <StockOperationModal
        open
        mode="stock-in"
        isOwner
        ingredients={[{ id: 1, name: 'Milk', unit: 'ml', currentQty: '0.000', active: true }]}
        suppliers={[{ id: 1, name: 'Dairy', active: true }]}
        onClose={vi.fn()}
        onSuccess={vi.fn()}
      />
    );
    fireEvent.change(screen.getByLabelText('Stock operation ingredient'), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText('Stock operation supplier'), { target: { value: '1' } });
    fireEvent.change(screen.getByPlaceholderText('e.g. 1000.000'), { target: { value: '100.000' } });
    fireEvent.change(screen.getByPlaceholderText('e.g. 450.00'), { target: { value: '50.00' } });
    fireEvent.change(screen.getByLabelText('Purchase Date'), { target: { value: '2026-12-20' } });
    fireEvent.change(screen.getByLabelText('Expiry Date'), { target: { value: '2026-12-10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(await screen.findByText(/Expiry date must be on or after the purchase date/i)).toBeInTheDocument();
    expect(mockApiFetch).not.toHaveBeenCalled();
  });

  it('8. PurchaseOrdersPanel guards against double-click Submit PO', async () => {
    let submitCalls = 0;
    let resolveSubmit;
    mockApiFetch.mockImplementation((url, opts) => {
      if (url.includes('/purchase-orders/summary')) {
        return Promise.resolve({ summary: { draftCount: 1, submittedCount: 0, partiallyReceivedCount: 0, receivedCount: 0 } });
      }
      if (url.includes('/purchase-orders/9/submit') && opts?.method === 'POST') {
        submitCalls += 1;
        return new Promise((resolve) => {
          resolveSubmit = () => resolve({ purchaseOrder: { id: 9, poNumber: 'PO-2026-00009', status: 'SUBMITTED' } });
        });
      }
      if (url.startsWith('/api/inventory/purchase-orders')) {
        return Promise.resolve({
          purchaseOrders: [
            { id: 9, poNumber: 'PO-2026-00009', supplierName: 'Acme', status: 'DRAFT', itemCount: 1, totalOrderedQty: '10.000', totalReceivedQty: '0.000', createdAt: '2026-12-29T00:00:00Z' },
          ],
          pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
        });
      }
      return Promise.resolve({});
    });

    render(
      <PurchaseOrdersPanel
        isOwner={false}
        refIngredients={[{ id: 1, name: 'Rice', unit: 'g', active: true }]}
        refSuppliers={[{ id: 1, name: 'Acme', active: true }]}
      />
    );

    const submitBtn = await screen.findByRole('button', { name: 'Submit' });
    fireEvent.click(submitBtn);
    fireEvent.click(submitBtn);
    await waitFor(() => expect(submitCalls).toBe(1));
    resolveSubmit();
    expect(await screen.findByText(/submitted for receiving/i)).toBeInTheDocument();
  });

  it('9. DeactivateConfirmModal surfaces supplier impact-fetch failure clearly instead of hiding warnings', async () => {
    mockApiFetch.mockRejectedValue(new Error('Network unavailable'));
    render(
      <DeactivateConfirmModal
        open
        entityType="supplier"
        target={{ id: 8, name: 'Acme Vendor' }}
        onClose={vi.fn()}
        onConfirm={vi.fn()}
      />
    );
    expect(await screen.findByText('Impact Check Unavailable')).toBeInTheDocument();
    expect(screen.getByText(/Network unavailable/i)).toBeInTheDocument();
  });

  it('10. PurchaseLotsPanel forces includeExpired on when selecting Already expired and clarifies labels', async () => {
    mockApiFetch.mockResolvedValue({ lots: [], pagination: { page: 1, limit: 25, total: 0, totalPages: 1 } });
    render(
      <PurchaseLotsPanel
        role="OWNER"
        ingredients={[{ id: 1, name: 'Milk', active: true }]}
        suppliers={[{ id: 1, name: 'Dairy', active: true }]}
      />
    );
    await screen.findByText(/No purchase lots match/i);
    const includeExpiredCb = screen.getByRole('checkbox', { name: /Include expired/i });
    fireEvent.click(includeExpiredCb);
    expect(includeExpiredCb).not.toBeChecked();
    expect(screen.getByRole('option', { name: 'Due within 7 days (excl. expired)' })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Expiring within days'), { target: { value: '0' } });
    expect(includeExpiredCb).toBeChecked();
    expect(includeExpiredCb).toBeDisabled();
    expect(screen.getByText(/Include expired is forced on/i)).toBeInTheDocument();
  });

  it('11. PurchaseOrdersPanel prevents double PO save, allows per-PO submit, validates GRN expiry vs IST today, and uses SearchableSelect in Receipts', async () => {
    let createCalls = 0;
    let resolveCreate;
    const submitUrls = [];
    const todayIst = getTodayIstDateString();
    const yesterday = new Date(`${todayIst}T00:00:00Z`);
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    const yesterdayStr = yesterday.toISOString().slice(0, 10);

    mockApiFetch.mockImplementation((url, opts) => {
      if (url.includes('/purchase-orders/summary')) {
        return Promise.resolve({ summary: { draftCount: 2, submittedCount: 1, partiallyReceivedCount: 0, receivedCount: 0 } });
      }
      if (url === '/api/inventory/purchase-orders' && opts?.method === 'POST') {
        createCalls += 1;
        return new Promise((resolve) => {
          resolveCreate = () => resolve({ purchaseOrder: { id: 99, poNumber: 'PO-2026-00099', status: 'DRAFT' } });
        });
      }
      if (url.includes('/submit') && opts?.method === 'POST') {
        submitUrls.push(url);
        return Promise.resolve({ purchaseOrder: { id: 10, poNumber: 'PO-2026-00010', status: 'SUBMITTED' } });
      }
      if (url.includes('/purchase-orders/12')) {
        return Promise.resolve({
          purchaseOrder: {
            id: 12,
            poNumber: 'PO-2026-00012',
            status: 'SUBMITTED',
            items: [{ id: 120, ingredientName: 'Rice', unit: 'g', orderedQty: '10.000', receivedQty: '0.000', outstandingQty: '10.000' }],
          },
        });
      }
      if (url.includes('/purchase-orders/receipts')) {
        return Promise.resolve({ receipts: [], pagination: { page: 1, limit: 25, total: 0, totalPages: 1 } });
      }
      if (url.startsWith('/api/inventory/purchase-orders')) {
        return Promise.resolve({
          purchaseOrders: [
            { id: 9, poNumber: 'PO-2026-00009', supplierName: 'Acme', status: 'DRAFT', itemCount: 1, totalOrderedQty: '10.000', totalReceivedQty: '0.000', createdAt: '2026-12-29T00:00:00Z' },
            { id: 10, poNumber: 'PO-2026-00010', supplierName: 'Acme', status: 'DRAFT', itemCount: 1, totalOrderedQty: '5.000', totalReceivedQty: '0.000', createdAt: '2026-12-29T00:00:00Z' },
            { id: 12, poNumber: 'PO-2026-00012', supplierName: 'Acme', status: 'SUBMITTED', itemCount: 1, totalOrderedQty: '10.000', totalReceivedQty: '0.000', createdAt: '2026-12-29T00:00:00Z' },
          ],
          pagination: { page: 1, limit: 20, total: 3, totalPages: 1 },
        });
      }
      return Promise.resolve({});
    });

    render(
      <PurchaseOrdersPanel
        isOwner={false}
        refIngredients={[{ id: 1, name: 'Rice', unit: 'g', active: true }]}
        refSuppliers={[{ id: 1, name: 'Acme', active: true }]}
      />
    );

    // Per-PO independent submit
    const submitBtns = await screen.findAllByRole('button', { name: 'Submit' });
    fireEvent.click(submitBtns[0]);
    fireEvent.click(submitBtns[1]);
    await waitFor(() => expect(submitUrls).toHaveLength(2));

    // Double-submit guard on Save Draft PO
    fireEvent.click(screen.getByRole('button', { name: '+ Create Purchase Order' }));
    fireEvent.change(screen.getByLabelText('Purchase order supplier'), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText('PO line 1 ingredient'), { target: { value: '1' } });
    fireEvent.change(screen.getByPlaceholderText('Qty'), { target: { value: '10.000' } });
    const saveBtn = screen.getByRole('button', { name: 'Save Draft PO' });
    fireEvent.click(saveBtn);
    fireEvent.click(saveBtn);
    await waitFor(() => expect(createCalls).toBe(1));
    resolveCreate();
    await screen.findByText(/PO-2026-00099/);

    // GRN expiry < IST today blocked client-side even when receivedOn is blank
    fireEvent.click(screen.getByRole('button', { name: 'Receive' }));
    const qtyInput = await screen.findByPlaceholderText('Qty (max 10.000)');
    fireEvent.change(qtyInput, { target: { value: '5.000' } });
    fireEvent.change(screen.getByLabelText('Rice expiry date'), { target: { value: yesterdayStr } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Receipt' }));
    expect(await screen.findByText(/Expiry date must be on or after the received date/i)).toBeInTheDocument();
    const cancelBtns = screen.getAllByRole('button', { name: 'Cancel' });
    fireEvent.click(cancelBtns[cancelBtns.length - 1]);

    // GRN receipts tab uses SearchableSelect for supplier filter
    fireEvent.click(screen.getByRole('button', { name: 'GRN Receiving History' }));
    expect(await screen.findByLabelText('Filter receipts by supplier')).toBeInTheDocument();
  });
});
