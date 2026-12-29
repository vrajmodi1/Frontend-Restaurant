import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import SignatureDishesSection from '../components/customer/SignatureDishesSection.jsx';
import { resolveDishImage, selectSignatureDishes } from '../utils/menuSelection.js';

describe('Signature Dishes data selection, honest photography & states', () => {
  it('filters out sold-out/inactive items, avoids duplicates, and diversifies across categories', () => {
    const featuredItems = [
      {
        id: 1,
        name: 'Sold Out Kebab',
        categoryId: 1,
        categoryName: 'Starters',
        available: false,
        orderedCount: 50,
      },
      {
        id: 2,
        name: 'Paneer Tikka',
        categoryId: 1,
        categoryName: 'Starters',
        available: true,
        active: true,
        orderedCount: 15,
      },
      {
        id: 2,
        name: 'Paneer Tikka Duplicate',
        categoryId: 1,
        categoryName: 'Starters',
        available: true,
        orderedCount: 15,
      },
    ];
    const fallbackItems = [
      { id: 2, name: 'Paneer Tikka', categoryId: 1, categoryName: 'Starters', available: true },
      { id: 3, name: 'Dal Makhani', categoryId: 2, categoryName: 'Main Course', available: true },
      { id: 4, name: 'Butter Naan', categoryId: 3, categoryName: 'Breads & Rice', available: true },
      { id: 5, name: 'Gulab Jamun', categoryId: 4, categoryName: 'Desserts', available: true },
      { id: 6, name: 'Tandoori Wings', categoryId: 1, categoryName: 'Starters', available: true },
      {
        id: 7,
        name: 'Inactive Stew',
        categoryId: 2,
        categoryName: 'Main Course',
        available: true,
        active: false,
      },
    ];

    const selected = selectSignatureDishes({ featuredItems, fallbackItems, limit: 6 });
    expect(selected.map((d) => d.id)).toEqual([2, 3, 4, 5, 6]);
    expect(selected.every((d) => d.available === true && d.active !== false)).toBe(true);
  });

  it('matches dish photography reasonably and returns null for unrelated items', () => {
    expect(
      resolveDishImage({ name: 'Custom Dish', imageUrl: 'https://cdn.example.com/a.jpg' })
    ).toBe('https://cdn.example.com/a.jpg');
    expect(resolveDishImage({ name: 'Paneer Tikka', categoryName: 'Starters' })).toBe(
      '/images/dish-tandoor.jpg'
    );
    expect(resolveDishImage({ name: 'Subz Dum Biryani', categoryName: 'Breads & Rice' })).toBe(
      '/images/dish-biryani.jpg'
    );
    expect(resolveDishImage({ name: 'Garlic Naan', categoryName: 'Breads & Rice' })).toBe(
      '/images/signature/garlic-naan.png'
    );
    expect(resolveDishImage({ name: 'Rasmalai', categoryName: 'Desserts' })).toBe(
      '/images/signature/rasmalai.png'
    );
    expect(resolveDishImage({ name: 'Masala Chai', categoryName: 'Beverages' })).toBe(
      '/images/signature/masala-chai.png'
    );
    expect(resolveDishImage({ name: 'Crispy Corn Pepper', categoryName: 'Starters' })).toBe(
      '/images/signature/crispy-corn-pepper.png'
    );
    expect(resolveDishImage({ name: 'Paneer Butter Masala', categoryName: 'Main Course' })).toBe(
      '/images/signature/paneer-butter-masala.png'
    );
    expect(resolveDishImage({ name: 'Tandoori Roti', categoryName: 'Breads & Rice' })).toBe(
      '/images/signature/tandoori-roti.png'
    );
    expect(resolveDishImage({ name: 'Fresh Lime Soda', categoryName: 'Beverages' })).toBe(
      '/images/menu/fresh-lime-soda.png'
    );
    expect(
      resolveDishImage({ name: 'Hyderabadi Chicken Biryani', categoryName: 'Breads & Rice' })
    ).toBe('/images/menu/hyderabadi-chicken.png');
    expect(resolveDishImage({ name: 'Butter Chicken', categoryName: 'Main Course' })).toBe(
      '/images/menu/butter-chicken.png'
    );
    expect(resolveDishImage({ name: 'Sparkling Water', categoryName: 'Beverages' })).toBeNull();
    expect(resolveDishImage({ name: 'Roasted Tomato Soup', categoryName: 'Soups' })).toBeNull();
  });

  it('renders loading skeletons, retryable API error state, and clean empty state', () => {
    const { rerender } = render(<SignatureDishesSection loading dishes={[]} />);
    expect(screen.getByRole('status', { name: 'Loading signature dishes' })).toBeInTheDocument();

    const onRetry = vi.fn();
    rerender(
      <SignatureDishesSection
        loading={false}
        errorMessage="Unable to reach Spice Courtyard menu service."
        onRetry={onRetry}
        dishes={[]}
      />
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Kitchen highlights are temporarily unavailable'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledTimes(1);

    rerender(<SignatureDishesSection loading={false} errorMessage="" dishes={[]} />);
    expect(
      screen.getByText('Featured dishes will appear here once active menu items are available.')
    ).toBeInTheDocument();
  });

  it('never falsely labels unranked dishes as Chef Signature or Bestseller', () => {
    render(
      <SignatureDishesSection
        dishes={[
          {
            id: 10,
            name: 'Paneer Tikka',
            categoryName: 'Starters',
            price: '320.00',
            isVeg: true,
            available: true,
            orderedCount: 8,
            description: 'Smoky tandoor paneer.',
          },
          {
            id: 11,
            name: 'Fresh Lime Soda',
            categoryName: 'Beverages',
            price: '110.00',
            isVeg: true,
            available: true,
            orderedCount: 0,
            description: 'Chilled sparkling citrus refresher.',
          },
        ]}
      />
    );

    expect(screen.getByText('Paneer Tikka')).toBeInTheDocument();
    expect(screen.getByText('Fresh Lime Soda')).toBeInTheDocument();
    expect(screen.getByText('₹110.00')).toBeInTheDocument();
    expect(screen.getByText(/Smoke, Saffron/i)).toBeInTheDocument();
    expect(
      screen.getByAltText(
        'Charcoal-seared tandoor platter with whole spices, fresh herbs, and red chilli chutney'
      )
    ).toBeInTheDocument();
    expect(screen.getAllByText('Chef Signature')).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Browse Complete Menu →' })).toHaveAttribute(
      'href',
      '/#menu'
    );
  });
});
