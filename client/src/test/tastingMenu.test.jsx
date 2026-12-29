import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import TastingMenuSection from '../components/customer/TastingMenuSection.jsx';

const SAMPLE_CATEGORIES = [
  { id: 1, name: 'Starters', description: 'Charcoal oven starters', itemCount: 4 },
  { id: 2, name: 'Main Course', description: 'Slow-simmered curries', itemCount: 6 },
];

const SAMPLE_ITEMS = [
  {
    id: 10,
    name: 'Paneer Tikka',
    categoryName: 'Starters',
    price: '280.00',
    isVeg: true,
    available: true,
    orderedCount: 15,
    description: 'Char-grilled cottage cheese cubes marinated in hung curd and spices.',
  },
  {
    id: 11,
    name: 'Murgh Makhani',
    categoryName: 'Main Course',
    price: '390.00',
    isVeg: false,
    available: false,
    orderedCount: 22,
    description: 'Charred chicken simmered in velvety tomato and fenugreek butter gravy.',
  },
];

function createBaseProps(overrides = {}) {
  return {
    categories: SAMPLE_CATEGORIES,
    selectedCategory: '',
    onSelectCategory: vi.fn(),
    searchInput: '',
    onSearchChange: vi.fn(),
    dietFilter: 'all',
    onDietChange: vi.fn(),
    sortBy: 'name',
    sortOrder: 'asc',
    onSortChange: vi.fn(),
    onlyAvailable: false,
    onOnlyAvailableChange: vi.fn(),
    items: SAMPLE_ITEMS,
    pagination: { page: 1, totalPages: 1, total: 2, hasPreviousPage: false, hasNextPage: false },
    page: 1,
    onPageChange: vi.fn(),
    loading: false,
    errorMessage: '',
    onRetry: vi.fn(),
    onClearFilters: vi.fn(),
    gstRate: '5.00',
    ...overrides,
  };
}

describe('TastingMenuSection editorial redesign & interactions', () => {
  it('renders header copy, GST disclosure, course pills, and dish cards', () => {
    const props = createBaseProps({ selectedCategory: '1' });
    render(<TastingMenuSection {...props} />);

    expect(screen.getByText('Freshly Prepared Daily')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /The Tasting Menu/i })).toBeInTheDocument();
    expect(
      screen.getByText('All prices in INR (₹) excluding applicable GST (5.00%).')
    ).toBeInTheDocument();

    expect(screen.getByRole('button', { name: 'All Courses' })).toHaveAttribute(
      'aria-pressed',
      'false'
    );
    const startersBtn = screen.getByRole('button', { name: /Starters/i });
    expect(startersBtn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Charcoal oven starters')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Main Course/i }));
    expect(props.onSelectCategory).toHaveBeenCalledWith('2');

    expect(screen.getByText('Paneer Tikka')).toBeInTheDocument();
    expect(screen.getByText('₹280.00')).toBeInTheDocument();
    expect(screen.getByText('Murgh Makhani')).toBeInTheDocument();
    expect(screen.getByText('Sold Out')).toBeInTheDocument();
  });

  it('supports search input, conditional clear button, dietary filters, sort select, and available switch', () => {
    const props = createBaseProps({ searchInput: 'Paneer' });
    const { rerender } = render(<TastingMenuSection {...props} />);

    const searchBox = screen.getByLabelText('Search dishes');
    expect(searchBox).toHaveValue('Paneer');

    const clearBtn = screen.getByRole('button', { name: 'Clear search' });
    fireEvent.click(clearBtn);
    expect(props.onSearchChange).toHaveBeenCalledWith('');

    rerender(<TastingMenuSection {...props} searchInput="" />);
    expect(screen.queryByRole('button', { name: 'Clear search' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Veg' }));
    expect(props.onDietChange).toHaveBeenCalledWith('veg');
    fireEvent.click(screen.getByRole('button', { name: 'Non-Veg' }));
    expect(props.onDietChange).toHaveBeenCalledWith('nonveg');
    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    expect(props.onDietChange).toHaveBeenCalledWith('all');

    const sortSelect = screen.getByLabelText('Sort menu items');
    expect([...sortSelect.options].map((o) => o.value)).toEqual([
      'name-asc',
      'price-asc',
      'price-desc',
      'popular-desc',
    ]);
    fireEvent.change(sortSelect, { target: { value: 'price-desc' } });
    expect(props.onSortChange).toHaveBeenCalledTimes(1);

    const availableSwitch = screen.getByRole('switch', { name: 'Available only' });
    expect(availableSwitch).not.toBeChecked();
    fireEvent.click(availableSwitch);
    expect(props.onOnlyAvailableChange).toHaveBeenCalledWith(true);
  });

  it('renders loading skeletons, retryable error alert, and Reset Filters empty state', () => {
    const props = createBaseProps({ loading: true, items: [] });
    const { rerender } = render(<TastingMenuSection {...props} />);

    expect(screen.getByRole('status', { name: 'Loading tasting menu' })).toBeInTheDocument();

    const retryProps = createBaseProps({
      loading: false,
      items: [],
      searchInput: 'Kofta',
      errorMessage: 'Unable to load menu items.',
    });
    rerender(<TastingMenuSection {...retryProps} />);
    expect(screen.getByRole('alert')).toHaveTextContent('The tasting menu could not be loaded');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(retryProps.onRetry).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Reset Filters' }));
    expect(retryProps.onClearFilters).toHaveBeenCalledTimes(1);

    const emptyProps = createBaseProps({
      loading: false,
      items: [],
      errorMessage: '',
    });
    rerender(<TastingMenuSection {...emptyProps} />);
    expect(screen.getByText('No dishes match your filters')).toBeInTheDocument();
    expect(
      screen.getByText('Try clearing the search term or choosing another course.')
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reset Filters' }));
    expect(emptyProps.onClearFilters).toHaveBeenCalledTimes(1);
  });

  it('renders pagination controls and fires previous/next page handlers', () => {
    const props = createBaseProps({
      page: 2,
      pagination: {
        page: 2,
        totalPages: 3,
        total: 26,
        hasPreviousPage: true,
        hasNextPage: true,
      },
    });
    render(<TastingMenuSection {...props} />);

    expect(screen.getByText('Page 2 of 3 (26 dishes)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
    expect(props.onPageChange).toHaveBeenCalledWith(1);
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(props.onPageChange).toHaveBeenCalledWith(3);
  });
});
