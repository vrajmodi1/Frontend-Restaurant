import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import RecipesPanel from './RecipesPanel.jsx';

const sampleRecipeList = [
  {
    menuItemId: 10,
    menuItemName: 'Paneer Tikka',
    categoryName: 'Starters',
    isVeg: true,
    available: true,
    autoSoldOut: false,
    isConfigured: true,
    ingredientCount: 1,
    hasInactiveIngredient: false,
  },
  {
    menuItemId: 11,
    menuItemName: 'Masala Chai',
    categoryName: 'Beverages',
    isVeg: true,
    available: true,
    autoSoldOut: false,
    active: false,
    isConfigured: false,
    ingredientCount: 0,
    hasInactiveIngredient: false,
  },
];

const mockFetchRecipes = vi.fn(async () => ({
  pagination: { page: 1, limit: 20, total: 2, totalPages: 1 },
  recipes: sampleRecipeList,
}));

const mockFetchRecipeByMenuItem = vi.fn(async (id) => ({
  recipe:
    id === 10
      ? {
          ...sampleRecipeList[0],
          estimatedRecipeCost: '90.00',
          items: [
            {
              id: 1,
              ingredientId: 100,
              ingredientName: 'Paneer',
              unit: 'g',
              currentQty: '500.000',
              ingredientActive: true,
              quantity: '200.000',
              isShortfall: false,
              estimatedLineCost: '90.00',
            },
          ],
        }
      : {
          ...sampleRecipeList[1],
          estimatedRecipeCost: '0.00',
          items: [],
        },
}));

const mockCreateRecipe = vi.fn(async (_id, items) => ({
  recipe: {
    ...sampleRecipeList[1],
    isConfigured: true,
    ingredientCount: items.length,
    estimatedRecipeCost: '15.00',
    items: items.map((it, idx) => ({
      id: idx + 10,
      ingredientId: it.ingredientId,
      ingredientName: 'Milk',
      unit: 'ml',
      currentQty: '1000.000',
      ingredientActive: true,
      quantity: it.quantity,
      isShortfall: false,
      estimatedLineCost: '15.00',
    })),
  },
}));

const mockClearRecipe = vi.fn(async () => ({
  recipe: {
    ...sampleRecipeList[0],
    isConfigured: false,
    ingredientCount: 0,
    estimatedRecipeCost: '0.00',
    items: [],
  },
}));

vi.mock('../../services/inventoryApi.js', () => ({
  fetchRecipes: (...args) => mockFetchRecipes(...args),
  fetchRecipeByMenuItem: (...args) => mockFetchRecipeByMenuItem(...args),
  createRecipe: (...args) => mockCreateRecipe(...args),
  replaceRecipe: vi.fn(),
  clearRecipe: (...args) => mockClearRecipe(...args),
}));

const ingredients = [
  { id: 100, name: 'Paneer', unit: 'g', active: true },
  { id: 101, name: 'Milk', unit: 'ml', active: true },
];

describe('RecipesPanel CRUD & role visibility', () => {
  it('allows OWNER to view cost, configure a new recipe, reject duplicate ingredients, and clear with confirmation', async () => {
    render(<RecipesPanel role="OWNER" ingredients={ingredients} />);

    await waitFor(() => expect(screen.getByText('Paneer Tikka')).toBeInTheDocument());
    fireEvent.click(screen.getByText('Paneer Tikka'));
    await waitFor(() => expect(screen.getByText('₹90.00', { selector: 'strong' })).toBeInTheDocument());

    // Clear recipe confirmation modal
    fireEvent.click(screen.getByRole('button', { name: 'Clear Recipe' }));
    expect(screen.getByText(/Clear recipe for Paneer Tikka/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Clear' }));
    await waitFor(() => expect(mockClearRecipe).toHaveBeenCalledWith(10));

    // Configure Masala Chai with duplicate ingredient validation first
    fireEvent.click(screen.getByText('Masala Chai'));
    await waitFor(() => expect(screen.getByRole('button', { name: '+ Configure Recipe' })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: '+ Configure Recipe' }));

    fireEvent.change(screen.getByLabelText('Ingredient row 1'), { target: { value: '101' } });
    fireEvent.change(screen.getByLabelText('Quantity row 1'), { target: { value: '150' } });
    fireEvent.click(screen.getByRole('button', { name: '+ Add Ingredient' }));
    fireEvent.change(screen.getByLabelText('Ingredient row 2'), { target: { value: '101' } });
    fireEvent.change(screen.getByLabelText('Quantity row 2'), { target: { value: '50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Recipe' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/Duplicate ingredients/));

    // Remove duplicate row and save
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove' })[1]);
    fireEvent.click(screen.getByRole('button', { name: 'Save Recipe' }));
    await waitFor(() => expect(mockCreateRecipe).toHaveBeenCalledWith(11, [{ ingredientId: 101, quantity: '150' }]));
  });

  it('shows read-only view with zero financial cost info and no mutation controls for CHEF and RECEPTIONIST', async () => {
    const { rerender } = render(<RecipesPanel role="CHEF" ingredients={ingredients} />);
    await waitFor(() => expect(screen.getByText('Paneer Tikka')).toBeInTheDocument());
    fireEvent.click(screen.getByText('Paneer Tikka'));
    await waitFor(() => expect(screen.getByText('200.000 g')).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Edit Recipe' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Clear Recipe' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Estimated Recipe Cost/)).not.toBeInTheDocument();

    rerender(<RecipesPanel role="RECEPTIONIST" ingredients={ingredients} />);
    expect(screen.queryByRole('button', { name: 'Edit Recipe' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Estimated Recipe Cost/)).not.toBeInTheDocument();
  });

  it('displays Inactive badge, preserves unsaved edits across socket refreshKey updates, and warns before discarding edits', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { rerender } = render(<RecipesPanel role="OWNER" ingredients={ingredients} refreshKey={0} />);

    await waitFor(() => expect(screen.getByText('Masala Chai')).toBeInTheDocument());
    expect(screen.getByText('Inactive')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Paneer Tikka'));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit Recipe' })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Edit Recipe' }));

    const qtyInput = screen.getByLabelText('Quantity row 1');
    fireEvent.change(qtyInput, { target: { value: '275.500' } });

    // Simulate inventory:stock_updated / purchase_order:updated refreshKey bump
    rerender(<RecipesPanel role="OWNER" ingredients={ingredients} refreshKey={1} />);
    rerender(<RecipesPanel role="OWNER" ingredients={ingredients} refreshKey={2} />);
    expect(screen.getByLabelText('Quantity row 1')).toHaveValue('275.500');
    expect(screen.getByRole('button', { name: 'Save Recipe' })).toBeInTheDocument();

    // Switching menu items warns before discarding; cancelling keeps edits intact
    fireEvent.click(screen.getByText('Masala Chai'));
    expect(confirmSpy).toHaveBeenCalled();
    expect(screen.getByLabelText('Quantity row 1')).toHaveValue('275.500');
    confirmSpy.mockRestore();
  });
});
