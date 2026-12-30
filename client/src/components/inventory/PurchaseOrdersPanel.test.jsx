import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import PurchaseOrdersPanel from './PurchaseOrdersPanel.jsx';

vi.mock('../../services/inventoryApi.js', () => ({
  fetchSuppliers: vi.fn(async () => ({
    pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
    suppliers: [{ id: 1, name: 'Fresh Farms', active: true }],
  })),
  fetchIngredients: vi.fn(async () => ({
    pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
    ingredients: [{ id: 10, name: 'Paneer', unit: 'kg', active: true }],
  })),
  fetchPurchaseOrderSummary: vi.fn(async () => ({
    summary: {
      total: 1,
      draftCount: 0,
      submittedCount: 1,
      partiallyReceivedCount: 0,
      receivedCount: 0,
      cancelledCount: 0,
      openCount: 1,
      expectedOpenValue: '1200.00',
    },
  })),
  fetchPurchaseOrders: vi.fn(async () => ({
    pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
    purchaseOrders: [
      {
        id: 5,
        poNumber: 'PO-2026-00005',
        supplierId: 1,
        supplierName: 'Fresh Farms',
        status: 'SUBMITTED',
        expectedDate: '2027-01-15',
        itemCount: 1,
        totalOrderedQty: '4.000',
        totalReceivedQty: '0.000',
        totalOutstandingQty: '4.000',
        progressPct: 0,
        expectedTotal: '1200.00',
      },
    ],
  })),
  fetchGoodsReceipts: vi.fn(async () => ({
    pagination: { page: 1, limit: 25, total: 1, totalPages: 1 },
    receipts: [
      {
        id: 21,
        poNumber: 'PO-2026-00005',
        supplierName: 'Fresh Farms',
        ingredientName: 'Paneer',
        unit: 'kg',
        receivedQty: '2.000',
        receivedOn: '2026-12-29',
        batchNumber: 'BATCH-1',
        invoiceNumber: 'INV-1',
        expiryDate: '2027-02-01',
        receivedByName: 'Owner',
        totalCost: '600.00',
      },
    ],
  })),
  fetchPurchaseOrderById: vi.fn(),
  createPurchaseOrder: vi.fn(),
  updatePurchaseOrder: vi.fn(),
  submitPurchaseOrder: vi.fn(),
  cancelPurchaseOrder: vi.fn(),
  receivePurchaseOrder: vi.fn(),
}));

describe('PurchaseOrdersPanel role financial visibility', () => {
  it('displays Open PO Value, Expected Total, and receipt Total Cost for OWNER', async () => {
    render(<PurchaseOrdersPanel isOwner={true} />);

    await waitFor(() => expect(screen.getByText('PO-2026-00005')).toBeInTheDocument());
    expect(screen.getByText('Open PO Value')).toBeInTheDocument();
    expect(screen.getByText('Expected Total')).toBeInTheDocument();
    expect(screen.getAllByText('₹1200.00').length).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getByRole('button', { name: 'GRN Receiving History' }));
    await waitFor(() => expect(screen.getByText('Total Cost')).toBeInTheDocument());
    expect(screen.getByText('₹600.00')).toBeInTheDocument();
  });

  it('hides all financial columns and Open PO Value from RECEPTIONIST', async () => {
    render(<PurchaseOrdersPanel isOwner={false} />);

    await waitFor(() => expect(screen.getByText('PO-2026-00005')).toBeInTheDocument());
    expect(screen.queryByText('Open PO Value')).not.toBeInTheDocument();
    expect(screen.queryByText('Expected Total')).not.toBeInTheDocument();
    expect(screen.queryByText('₹1200.00')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'GRN Receiving History' }));
    await waitFor(() => expect(screen.getByText('BATCH-1', { exact: false })).toBeInTheDocument());
    expect(screen.queryByText('Total Cost')).not.toBeInTheDocument();
    expect(screen.queryByText('₹600.00')).not.toBeInTheDocument();
  });
});
