import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import AboutSection from '../components/customer/AboutSection.jsx';
import AmbientBackdrop from '../components/customer/AmbientBackdrop.jsx';
import FeaturesSection from '../components/customer/FeaturesSection.jsx';
import FoodPhotographyBanner from '../components/customer/FoodPhotographyBanner.jsx';

describe('AmbientBackdrop, FoodPhotographyBanner, Heritage Badges & FeaturesSection', () => {
  it('renders non-intrusive AmbientBackdrop supporting fixed and absolute positioning', () => {
    const { rerender } = render(<AmbientBackdrop />);
    const backdrop = screen.getByTestId('ambient-backdrop');
    expect(backdrop).toHaveAttribute('aria-hidden', 'true');
    expect(backdrop.className).toContain('fixed');
    expect(backdrop.className).toContain('pointer-events-none');

    rerender(<AmbientBackdrop position="absolute" />);
    expect(screen.getByTestId('ambient-backdrop').className).toContain('absolute');
  });

  it('renders wide bright FoodPhotographyBanner with lazy image and CTA', () => {
    render(
      <FoodPhotographyBanner
        src="/images/dish-biryani.jpg"
        alt="Steaming saffron dum biryani"
        eyebrow="Slow-Sealed Clay Handis"
        title="Saffron Dum"
        accentTitle="Biryani"
        description="Aged basmati layered over saffron milk."
        ctaLabel="Browse Tasting Menu"
        ctaHref="/#menu"
      />
    );

    const img = screen.getByAltText('Steaming saffron dum biryani');
    expect(img).toHaveAttribute('src', '/images/dish-biryani.jpg');
    expect(img).toHaveAttribute('loading', 'lazy');
    expect(img.className).toContain('object-cover');
    expect(screen.getByRole('heading', { name: /Saffron Dum Biryani/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse Tasting Menu' })).toHaveAttribute(
      'href',
      '/#menu'
    );
  });

  it('renders three overlapping Heritage badges with stationary back layers and rotating front badge-2', () => {
    render(<AboutSection brandName="Spice Courtyard" restaurant={{}} />);

    const badgesContainer = screen.getByTestId('heritage-badges');
    expect(badgesContainer).toHaveAttribute('aria-hidden', 'true');

    const badge1 = screen.getByTestId('heritage-badge-1');
    const badge2 = screen.getByTestId('heritage-badge-2');
    const badge3 = screen.getByTestId('heritage-badge-3');

    expect(badge1).toHaveAttribute('alt', '');
    expect(badge2).toHaveAttribute('alt', '');
    expect(badge3).toHaveAttribute('alt', '');

    expect(badge1.className).toContain('z-10');
    expect(badge3.className).toContain('z-10');
    expect(badge1.className).not.toContain('sc-badge-spin');
    expect(badge3.className).not.toContain('sc-badge-spin');
    expect(badge2.className).toContain('sc-badge-spin');
    expect(badge2.parentElement.className).toContain('z-20');
  });

  it('renders three unique features-icon images in FeaturesSection with proportional sizing', () => {
    render(<FeaturesSection />);

    expect(screen.getByRole('heading', { name: /Why Dine With Us/i })).toBeInTheDocument();
    const icons = screen.getAllByRole('img');
    expect(icons).toHaveLength(3);

    const srcs = icons.map((img) => img.getAttribute('src'));
    expect(new Set(srcs).size).toBe(3);
    for (const img of icons) {
      expect(img).toHaveAttribute('width', '100');
      expect(img).toHaveAttribute('height', '80');
    }

    expect(screen.getByText('Whole Spices & Freshly Prepared')).toBeInTheDocument();
    expect(screen.getByText('Courtyard Dining & QR Service')).toBeInTheDocument();
    expect(screen.getByText('Copper Handi & Tandoor Craft')).toBeInTheDocument();
  });
});
