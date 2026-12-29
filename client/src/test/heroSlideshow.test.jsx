import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import HeroSlideshow from '../components/customer/HeroSlideshow.jsx';

function mockMatchMedia(matches) {
  window.matchMedia = vi.fn().mockImplementation((query) => ({
    matches: query === '(prefers-reduced-motion: reduce)' ? matches : false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
  }));
}

describe('Homepage HeroSlideshow (3 reference editorial slides)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockMatchMedia(false);
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('renders Slide 1 with exact copy, /#menu CTA, preloads Slide 2, and removes previous branding copy', () => {
    render(<HeroSlideshow />);

    expect(screen.getByText('delightful experience')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Flavors Inspired bythe Seasons'
    );
    expect(
      screen.getByText('Come with family & feel the joy of mouthwatering food')
    ).toBeInTheDocument();

    const cta = screen.getByRole('link', { name: 'View Our Menu' });
    expect(cta).toHaveAttribute('href', '/#menu');

    // Old hero copy must not exist
    expect(screen.queryByText(/Contemporary Indian Dining/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Explore Menu/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Signature Dishes/i)).not.toBeInTheDocument();

    // Slide 0 active + Slide 1 preloaded (2 images initially, 1.4s crossfade, 5s Ken Burns)
    const slides = screen.getAllByTestId('hero-slideshow-image');
    expect(slides).toHaveLength(2);
    expect(slides[0].getAttribute('data-slide-key')).toBe('hero-slider-1');
    expect(slides[0].getAttribute('data-active')).toBe('true');
    expect(slides[0].style.transitionDuration).toBe('1400ms');
    expect(slides[0].style.animationName).toBe('scHeroSlideKenBurns');
    expect(slides[0].style.animationDuration).toBe('5000ms');
  });

  it('advances smoothly through all 3 slides every 5 seconds and loops continuously', () => {
    render(<HeroSlideshow />);

    // Remains on Slide 1 before 5 seconds
    act(() => {
      vi.advanceTimersByTime(4999);
    });
    expect(screen.getByText('delightful experience')).toBeInTheDocument();

    // Slide 2 at 5000ms while Slide 1 remains visible underneath
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.getByText('amazing & delicious')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Where every flavortells a story'
    );

    const imgsAtSlide2 = screen.getAllByTestId('hero-slideshow-image');
    expect(imgsAtSlide2[0].getAttribute('data-outgoing')).toBe('true');
    expect(imgsAtSlide2[0].className).toContain('opacity-100');
    expect(imgsAtSlide2[0].className).toContain('z-10');
    expect(imgsAtSlide2[1].getAttribute('data-active')).toBe('true');
    expect(imgsAtSlide2[1].className).toContain('z-20');

    // Slide 3 at 10000ms (with corrected "Traditional & Hygiene" spelling)
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.getByText('Traditional & Hygiene')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'For the love ofdelicious food'
    );

    // Loops cleanly back to Slide 1 at 15000ms
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.getByText('delightful experience')).toBeInTheDocument();
  });

  it('supports manual indicator selection and resets the 5-second countdown', () => {
    render(<HeroSlideshow />);
    const indicators = screen.getAllByRole('button', { name: /Show slide/i });
    expect(indicators).toHaveLength(3);
    expect(indicators[0].getAttribute('aria-pressed')).toBe('true');

    act(() => {
      vi.advanceTimersByTime(3000);
    });

    fireEvent.click(indicators[2]);
    expect(indicators[2].getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('Traditional & Hygiene')).toBeInTheDocument();

    // Fresh 5000ms countdown after manual selection
    act(() => {
      vi.advanceTimersByTime(4999);
    });
    expect(indicators[2].getAttribute('aria-pressed')).toBe('true');

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(indicators[0].getAttribute('aria-pressed')).toBe('true');
  });

  it('pauses when tab is hidden, resumes on visibility restore, and cleans up timers on unmount', () => {
    const clearIntervalSpy = vi.spyOn(window, 'clearInterval');
    const removeDocListenerSpy = vi.spyOn(document, 'removeEventListener');
    const { unmount } = render(<HeroSlideshow />);
    const indicators = screen.getAllByRole('button', { name: /Show slide/i });

    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(indicators[1].getAttribute('aria-pressed')).toBe('true');

    act(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });

    const pausedImg = screen
      .getAllByTestId('hero-slideshow-image')
      .find((el) => el.getAttribute('data-active') === 'true');
    expect(pausedImg.style.animationPlayState).toBe('paused');

    act(() => {
      vi.advanceTimersByTime(15000);
    });
    expect(indicators[1].getAttribute('aria-pressed')).toBe('true');

    act(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: false });
      document.dispatchEvent(new Event('visibilitychange'));
    });

    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(indicators[2].getAttribute('aria-pressed')).toBe('true');

    unmount();
    expect(clearIntervalSpy).toHaveBeenCalled();
    expect(removeDocListenerSpy).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
  });

  it('displays static Slide 1 without transitions or zoom under prefers-reduced-motion', () => {
    mockMatchMedia(true);
    render(<HeroSlideshow />);

    const slides = screen.getAllByTestId('hero-slideshow-image');
    expect(slides).toHaveLength(1);
    expect(slides[0].getAttribute('data-slide-key')).toBe('hero-slider-1');
    expect(slides[0].style.transitionDuration).toBe('0ms');
    expect(slides[0].style.animationName).toBe('none');

    act(() => {
      vi.advanceTimersByTime(15000);
    });
    expect(screen.getByText('delightful experience')).toBeInTheDocument();
  });
});
