import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PageLoader, { InitialPreloader } from '../components/PageLoader.jsx';

function mockMatchMedia(matches = false) {
  window.matchMedia = vi.fn().mockImplementation((query) => ({
    matches,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

describe('PageLoader & InitialPreloader', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockMatchMedia(false);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('renders champagne-gold preloader with rotating ring and Spice Courtyard text', () => {
    render(<PageLoader />);

    const preloader = screen.getByTestId('page-preloader');
    expect(preloader).toHaveAttribute('role', 'status');
    expect(preloader.className).toContain('sc-preload');
    expect(preloader.className).not.toContain('sc-preload-loaded');
    expect(screen.getByText('Spice Courtyard')).toBeInTheDocument();
    expect(screen.getByText('Loading Spice Courtyard')).toBeInTheDocument();
  });

  it('slides out smoothly after initial load and unmounts cleanly', () => {
    render(<InitialPreloader />);

    const preloader = screen.getByTestId('page-preloader');
    expect(preloader.className).not.toContain('sc-preload-loaded');

    act(() => {
      vi.advanceTimersByTime(560);
    });
    expect(screen.getByTestId('page-preloader').className).toContain('sc-preload-loaded');

    act(() => {
      vi.advanceTimersByTime(820);
    });
    expect(screen.queryByTestId('page-preloader')).not.toBeInTheDocument();
  });

  it('skips initial preloader curtain immediately when prefers-reduced-motion is reduced', () => {
    mockMatchMedia(true);
    render(<InitialPreloader />);

    expect(screen.queryByTestId('page-preloader')).not.toBeInTheDocument();
  });
});
