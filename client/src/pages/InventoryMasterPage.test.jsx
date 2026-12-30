import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import InventoryMasterPage from './InventoryMasterPage.jsx';
import {
  fetchAllIngredients,
  fetchAllSuppliers,
  fetchIngredientById,
  fetchIngredients,
  fetchSuppliers,
} from '../services/inventoryApi.js';

let mockRole = 'OWNER';

vi.mock('../context/AuthContext.jsx', () => ({
  useAuth: () => ({
    user: { id: 1, name: 'Test User', role: mockRole },
    logout: vi.fn(),
  }),
}));

vi.mock('../components/StaffLayout.jsx', () => ({
  default: ({ children }) => <div data-testid="staff-layout">{children}</div>,
}));

vi.mock('../services/inventoryApi.js', () => ({
  fetchInventorySummary: vi.fn(async () => ({
    summary: {
      totalIngredients: 2,
      activeIngredients: 2,
      inactiveIngredients: 0,
      lowStockCount: 1,
      outOfStockCount: 0,
      categories: ['Dairy'],
      ...(mockRole !== 'CHEF' ? { activeSuppliers: 1 } : {}),
      ...(mockRole === 'OWNER' ? { totalStockValue: '450.00' } : {}),
    },
  })),
  fetchIngredients: vi.fn(async () => ({
    pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
    ingredients: [
      {
        id: 1,
        name: 'Paneer',
        sku: 'DAIRY-001',
        category: 'Dairy',
        storageLocation: 'Chiller 1',
        unit: 'g',
        currentQty: '100.000',
        minQty: '500.000',
        deficitQty: '400.000',
        isLowStock: true,
        isOutOfStock: false,
        active: true,
        ...(mockRole === 'OWNER' ? { avgUnitCost: '0.4500', stockValue: '45.00' } : {}),
      },
    ],
  })),
  fetchIngredientById: vi.fn(async () => ({
    ingredient: {
      id: 1,
      name: 'Paneer',
      unit: 'g',
      currentQty: '100.000',
      unitLocked: true,
      recipeCount: 0,
      openPoCount: 0,
    },
  })),
  fetchAllIngredients: vi.fn(async () => [
    {
      id: 1,
      name: 'Paneer',
      sku: 'DAIRY-001',
      category: 'Dairy',
      unit: 'g',
      currentQty: '100.000',
      active: true,
    },
  ]),
  fetchAllSuppliers: vi.fn(async () => []),
  fetchSupplierById: vi.fn(async () => ({
    supplier: { id: 1, name: 'Test Supplier', openPoCount: 0, purchaseCount: 0 },
  })),
  fetchLowStockAlerts: vi.fn(async () => ({ pagination: { page: 1, limit: 20, total: 0, totalPages: 1 }, alerts: [] })),
  fetchSuppliers: vi.fn(async () => ({ pagination: { page: 1, limit: 20, total: 0, totalPages: 1 }, suppliers: [] })),
  fetchStockMovements: vi.fn(async () => ({ pagination: { page: 1, limit: 25, total: 0, totalPages: 1 }, movements: [] })),
  fetchPurchaseLots: vi.fn(async () => ({ pagination: { page: 1, limit: 50, total: 0, totalPages: 1 }, lots: [] })),
  fetchPurchaseOrderSummary: vi.fn(async () => ({ summary: { draftCount: 0, submittedCount: 0, partiallyReceivedCount: 0, receivedCount: 0 } })),
  fetchPurchaseOrders: vi.fn(async () => ({ pagination: { page: 1, limit: 20, total: 0, totalPages: 1 }, purchaseOrders: [] })),
  fetchGoodsReceipts: vi.fn(async () => ({ pagination: { page: 1, limit: 25, total: 0, totalPages: 1 }, receipts: [] })),
  fetchAnalyticsOverview: vi.fn(async () => ({
    range: { period: '30d', startDate: '2026-11-30', endDate: '2026-12-29', dayCount: 30 },
    kpis: { activeIngredients: 1, lowStockCount: 1, outOfStockCount: 0, periodReceiptCount: 0 },
    categoryUnitSummary: [],
    movementSummary: [],
  })),
  recordStockIn: vi.fn(),
  recordWastage: vi.fn(),
  recordStockAdjustment: vi.fn(),
  createIngredient: vi.fn(),
  updateIngredient: vi.fn(),
  updateIngredientStatus: vi.fn(),
  createSupplier: vi.fn(),
  updateSupplier: vi.fn(),
  updateSupplierStatus: vi.fn(),
}));

describe('InventoryMasterPage role visibility', () => {
  it('shows financial valuation, cost columns, suppliers tab, and Add button for OWNER', async () => {
    mockRole = 'OWNER';
    render(
      <MemoryRouter>
        <InventoryMasterPage />
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByText('Paneer')).toBeInTheDocument());
    expect(screen.getByText('Total Stock Value')).toBeInTheDocument();
    expect(screen.getByText('₹450.00')).toBeInTheDocument();
    expect(screen.getByText('Avg Unit Cost')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Suppliers' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Purchase Orders' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Recipes' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Analytics & Reports' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Movement History' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '+ Stock In' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Record Wastage' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Adjust Stock' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '+ Add Ingredient' })).toBeInTheDocument();
  });

  it('hides financial fields from RECEPTIONIST while keeping suppliers and Add button', async () => {
    mockRole = 'RECEPTIONIST';
    render(
      <MemoryRouter>
        <InventoryMasterPage />
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByText('Paneer')).toBeInTheDocument());
    expect(screen.queryByText('Total Stock Value')).not.toBeInTheDocument();
    expect(screen.queryByText('Avg Unit Cost')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Suppliers' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Purchase Orders' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Recipes' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Analytics & Reports' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Movement History' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '+ Stock In' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Record Wastage' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Adjust Stock' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '+ Add Ingredient' })).toBeInTheDocument();
  });

  it('shows read-only redacted view for CHEF with no suppliers tab or mutation buttons', async () => {
    mockRole = 'CHEF';
    render(
      <MemoryRouter>
        <InventoryMasterPage />
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByText('Paneer')).toBeInTheDocument());
    expect(screen.queryByText('Total Stock Value')).not.toBeInTheDocument();
    expect(screen.queryByText('Avg Unit Cost')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Suppliers' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Purchase Orders' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '+ Add Ingredient' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '+ Stock In' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Adjust Stock' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Record Wastage' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Movement History' })).toBeInTheDocument();
  });

  it('loads independent full ingredient and supplier filter options when opening Analytics & Reports', async () => {
    mockRole = 'OWNER';
    fetchAllIngredients.mockClear();
    fetchAllSuppliers.mockClear();
    fetchIngredients.mockClear();
    fetchSuppliers.mockClear();
    render(
      <MemoryRouter>
        <InventoryMasterPage />
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByText('Paneer')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Analytics & Reports' }));

    await waitFor(() => expect(fetchAllIngredients).toHaveBeenCalled());
    await waitFor(() => expect(fetchAllSuppliers).toHaveBeenCalled());
  });

  it('locks ingredient unit when unitLocked is true, unlocks when false, and shows precaution message on detail failure', async () => {
    mockRole = 'OWNER';
    fetchIngredientById
      .mockResolvedValueOnce({ ingredient: { id: 1, name: 'Paneer', unit: 'g', unitLocked: true } })
      .mockResolvedValueOnce({ ingredient: { id: 1, name: 'Paneer', unit: 'g', unitLocked: false } })
      .mockRejectedValueOnce(new Error('Network down'));

    render(
      <MemoryRouter>
        <InventoryMasterPage />
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByText('Paneer')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(await screen.findByText(/Unit is locked because this ingredient is referenced/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    await waitFor(() =>
      expect(screen.queryByText(/Unit is locked because this ingredient is referenced/i)).not.toBeInTheDocument()
    );
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(await screen.findByText(/Could not verify ingredient usage/i)).toBeInTheDocument();
  });

  it('shows Retry banner when loading complete reference lists fails and recovers on click', async () => {
    mockRole = 'OWNER';
    fetchAllIngredients.mockRejectedValueOnce(new Error('Catalog timeout')).mockResolvedValueOnce([{ id: 1, name: 'Paneer', unit: 'g', active: true }]);

    render(
      <MemoryRouter>
        <InventoryMasterPage />
      </MemoryRouter>
    );

    expect(await screen.findByText(/Catalog timeout/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.queryByText(/Catalog timeout/i)).not.toBeInTheDocument());
  });
});
