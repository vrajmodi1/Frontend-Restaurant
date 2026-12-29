import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import CustomerNavbar from '../components/customer/CustomerNavbar.jsx';
import { LuxuryImage, Reveal } from '../components/customer/Reveal.jsx';

function mockMatchMedia(reducedMotion) {
  window.matchMedia = vi.fn().mockImplementation((query) => ({
    matches: query === '(prefers-reduced-motion: reduce)' ? reducedMotion : false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
  }));
}

describe('Homepage cinematic animations, Reveal, LuxuryImage & Navbar', () => {
  let observeMock;
  let unobserveMock;
  let observerCallback;

  beforeEach(() => {
    mockMatchMedia(false);
    observeMock = vi.fn();
    unobserveMock = vi.fn();
    observerCallback = null;

    globalThis.IntersectionObserver = vi.fn().mockImplementation((cb) => {
      observerCallback = cb;
      return {
        observe: observeMock,
        unobserve: unobserveMock,
        disconnect: vi.fn(),
      };
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    delete globalThis.IntersectionObserver;
  });

  it('reveals elements once on viewport entry and unobserves immediately to avoid scroll replay', () => {
    render(
      <Reveal variant="up" delay={160} threshold={0.11} rootMargin="0px 0px -5px 0px">
        <span>Signature Tandoor</span>
      </Reveal>
    );

    const wrapper = screen.getByText('Signature Tandoor').parentElement;
    expect(wrapper.getAttribute('data-revealed')).toBe('false');
    expect(wrapper.getAttribute('data-reveal-variant')).toBe('up');
    expect(wrapper.style.transitionDelay).toBe('160ms');
    expect(observeMock).toHaveBeenCalledWith(wrapper);

    act(() => {
      observerCallback([{ target: wrapper, isIntersecting: false }]);
    });
    expect(wrapper.getAttribute('data-revealed')).toBe('false');

    act(() => {
      observerCallback([{ target: wrapper, isIntersecting: true }]);
    });
    expect(wrapper.getAttribute('data-revealed')).toBe('true');
    expect(unobserveMock).toHaveBeenCalledWith(wrapper);
  });

  it('reveals immediately and skips delay when prefers-reduced-motion is active', () => {
    mockMatchMedia(true);

    render(
      <Reveal variant="left" delay={200} threshold={0.21} rootMargin="0px 0px -9px 0px">
        <span>Reduced Motion Content</span>
      </Reveal>
    );

    const wrapper = screen.getByText('Reduced Motion Content').parentElement;
    expect(wrapper.getAttribute('data-revealed')).toBe('true');
    expect(wrapper.style.transitionDelay).toBe('');
  });

  it('holds LuxuryImage at opacity-0 until loaded event completes', () => {
    const imgDescriptor = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'complete');
    Object.defineProperty(HTMLImageElement.prototype, 'complete', {
      configurable: true,
      get: () => false,
    });

    try {
      render(<LuxuryImage src="/images/dish-tandoor.jpg" alt="Smoked Paneer Tikka" />);
      const img = screen.getByAltText('Smoked Paneer Tikka');
      expect(img.getAttribute('data-image-loaded')).toBe('false');
      expect(img.className).toContain('opacity-0');

      fireEvent.load(img);
      expect(img.getAttribute('data-image-loaded')).toBe('true');
      expect(img.className).toContain('opacity-100');
    } finally {
      if (imgDescriptor) {
        Object.defineProperty(HTMLImageElement.prototype, 'complete', imgDescriptor);
      }
    }
  });

  it('transitions CustomerNavbar smoothly from transparent to smoked obsidian on scroll', () => {
    Object.defineProperty(window, 'scrollY', { configurable: true, writable: true, value: 0 });
    render(
      <MemoryRouter>
        <CustomerNavbar brandName="Spice Courtyard" />
      </MemoryRouter>
    );

    const header = screen.getByRole('banner');
    expect(header.className).toContain('bg-transparent');
    expect(header.className).toContain('border-transparent');

    const navbarLogo = screen.getByRole('img', { name: 'Spice Courtyard Restaurant logo' });
    expect(navbarLogo.getAttribute('width')).toBe('3584');
    expect(navbarLogo.getAttribute('height')).toBe('1120');
    expect(navbarLogo.className).toContain('object-contain');
    expect(screen.queryByText(/^SC$/)).not.toBeInTheDocument();

    act(() => {
      window.scrollY = 120;
      window.dispatchEvent(new Event('scroll'));
    });

    expect(header.className).toContain('bg-[#090908]/95');
    expect(header.className).toContain('border-[#9F783C]/25');
  });
});
