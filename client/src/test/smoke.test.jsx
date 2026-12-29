import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import DishCard, { formatInr } from '../components/DishCard.jsx';
import VegBadge from '../components/VegBadge.jsx';
import AboutSection from '../components/customer/AboutSection.jsx';
import CustomerFooter from '../components/customer/CustomerFooter.jsx';
import GallerySection from '../components/customer/GallerySection.jsx';
import UnauthorizedPage from '../pages/UnauthorizedPage.jsx';

describe('Customer-facing component smoke suite', () => {
  it('formats INR currency amounts accurately', () => {
    expect(formatInr(280)).toBe('₹280.00');
    expect(formatInr('1250.5')).toBe('₹1,250.50');
  });

  it('renders VegBadge with valid img role and accessible label', () => {
    render(<VegBadge isVeg showLabel />);
    expect(screen.getByRole('img', { name: 'Vegetarian' })).toBeInTheDocument();
    expect(screen.getByText('Veg')).toBeInTheDocument();
  });

  it('renders DishCard details, category photography fallback, and availability state', () => {
    render(
      <DishCard
        featured
        item={{
          id: 1,
          name: 'Paneer Tikka',
          categoryName: 'Starters',
          price: '320.00',
          isVeg: true,
          available: true,
          orderedCount: 12,
          description: 'Charcoal-grilled cottage cheese marinated in spiced yogurt.',
        }}
      />
    );
    expect(screen.getByText('Paneer Tikka')).toBeInTheDocument();
    expect(screen.getByText('₹320.00')).toBeInTheDocument();
    expect(screen.getByText('Chef Signature')).toBeInTheDocument();
    expect(screen.getByText('Available')).toBeInTheDocument();
    expect(screen.getByAltText('Paneer Tikka')).toHaveAttribute('src', '/images/dish-tandoor.jpg');
  });

  it('renders About, Gallery, and Footer sections and hides demo GSTIN/FSSAI IDs', () => {
    const restaurant = {
      address: '42 Indiranagar 100 Feet Road, Bengaluru',
      timings: 'Mon–Sun: 11:30 AM – 11:00 PM IST',
      contactPhone: '+91 80 4123 5678',
      contactEmail: 'hello@spicecourtyard.in',
      gstin: '29AABCS1429B1Z5',
      fssaiNumber: '11223344005566',
      gstRate: '5.00',
      serviceChargeRate: '0.00',
      policies: 'Prices exclude GST.',
    };

    render(
      <MemoryRouter>
        <AboutSection brandName="Spice Courtyard" restaurant={restaurant} />
        <GallerySection brandName="Spice Courtyard" />
        <CustomerFooter brandName="Spice Courtyard" restaurant={restaurant} />
      </MemoryRouter>
    );

    expect(screen.getByText('Prices exclude GST.')).toBeInTheDocument();
    expect(screen.getByText('The Evening Courtyard')).toBeInTheDocument();
    expect(screen.getByText('hello@spicecourtyard.in')).toBeInTheDocument();
    expect(screen.queryByText(/29AABCS1429B1Z5/)).not.toBeInTheDocument();
    expect(screen.queryByText(/11223344005566/)).not.toBeInTheDocument();
  });

  it('displays genuine non-demo GSTIN and FSSAI identifiers in footer', () => {
    render(
      <MemoryRouter>
        <CustomerFooter
          brandName="Spice Courtyard"
          restaurant={{
            gstin: '29ABCDE1234F1Z5',
            fssaiNumber: '10020030040050',
          }}
        />
      </MemoryRouter>
    );

    expect(screen.getByText('GSTIN: 29ABCDE1234F1Z5')).toBeInTheDocument();
    expect(screen.getByText('FSSAI: 10020030040050')).toBeInTheDocument();
  });

  it('renders UnauthorizedPage links', () => {
    render(
      <MemoryRouter>
        <UnauthorizedPage />
      </MemoryRouter>
    );
    expect(screen.getByRole('heading', { name: 'Access Denied' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to Staff Portal' })).toHaveAttribute(
      'href',
      '/staff'
    );
  });
});
