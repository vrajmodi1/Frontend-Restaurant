import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import LoginSlideshow from '../components/customer/LoginSlideshow.jsx';
import LoginPage from '../pages/LoginPage.jsx';

vi.mock('../context/AuthContext.jsx', () => ({
  useAuth: () => ({
    isAuthenticated: false,
    loading: false,
    login: vi.fn(),
    verifyTwoFactorLogin: vi.fn(),
  }),
}));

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

describe('LoginSlideshow & split-screen LoginPage', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockMatchMedia(false);
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('holds each image for 5s, uses a 1.5s crossfade, and keeps outgoing frame visible underneath', () => {
    render(<LoginSlideshow />);
    const slides = screen.getAllByTestId('login-slideshow-image');
    expect(slides).toHaveLength(7);
    expect(slides[0].getAttribute('data-active')).toBe('true');
    expect(slides[0].style.transitionDuration).toBe('1500ms');
    expect(slides[0].style.animationName).toBe('scLoginKenBurns');
    expect(slides[0].style.animationDuration).toBe('5000ms');

    // Remains unchanged before 5 seconds
    act(() => {
      vi.advanceTimersByTime(4999);
    });
    expect(slides[0].getAttribute('data-active')).toBe('true');
    expect(slides[1].getAttribute('data-active')).toBe('false');

    // Transitions cleanly to the next image at 5 seconds while keeping outgoing visible underneath
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(slides[0].getAttribute('data-active')).toBe('false');
    expect(slides[0].getAttribute('data-outgoing')).toBe('true');
    expect(slides[0].className).toContain('opacity-100');
    expect(slides[0].className).toContain('z-10');
    expect(slides[1].getAttribute('data-active')).toBe('true');
    expect(slides[1].className).toContain('opacity-100');
    expect(slides[1].className).toContain('z-20');

    // Holds slide 1 until 10 seconds total
    act(() => {
      vi.advanceTimersByTime(4999);
    });
    expect(slides[1].getAttribute('data-active')).toBe('true');

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(slides[2].getAttribute('data-active')).toBe('true');
    expect(slides[1].getAttribute('data-outgoing')).toBe('true');
  });

  it('pauses rotation when tab is hidden, resumes cleanly, and cleans up timers on unmount', () => {
    const clearIntervalSpy = vi.spyOn(window, 'clearInterval');
    const removeDocListenerSpy = vi.spyOn(document, 'removeEventListener');
    const { unmount } = render(<LoginSlideshow />);
    const slides = screen.getAllByTestId('login-slideshow-image');

    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(slides[1].getAttribute('data-active')).toBe('true');

    // Hide browser tab -> timer and animation pause
    act(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(slides[1].style.animationPlayState).toBe('paused');

    act(() => {
      vi.advanceTimersByTime(12000);
    });
    expect(slides[1].getAttribute('data-active')).toBe('true');

    // Restore visibility -> resumes clean 5s interval without immediate jump
    act(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: false });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(slides[1].style.animationPlayState).toBe('running');

    act(() => {
      vi.advanceTimersByTime(4999);
    });
    expect(slides[1].getAttribute('data-active')).toBe('true');

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(slides[2].getAttribute('data-active')).toBe('true');

    unmount();
    expect(clearIntervalSpy).toHaveBeenCalled();
    expect(removeDocListenerSpy).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
  });

  it('respects prefers-reduced-motion by disabling transitions, Ken Burns zoom, and rotation', () => {
    mockMatchMedia(true);
    render(<LoginSlideshow />);
    const slides = screen.getAllByTestId('login-slideshow-image');

    expect(slides[0].style.transitionDuration).toBe('0ms');
    expect(slides[0].style.animationName).toBe('none');

    act(() => {
      vi.advanceTimersByTime(10000);
    });
    expect(slides[0].getAttribute('data-active')).toBe('true');
  });

  it('renders split-screen LoginPage with stationary branding and interactive form controls', () => {
    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>
    );

    expect(screen.getByRole('heading', { name: 'Spice Courtyard' })).toBeInTheDocument();
    expect(screen.getByLabelText('Email or Phone Number')).toBeInTheDocument();

    const passwordInput = screen.getByLabelText('Password');
    expect(passwordInput).toHaveAttribute('type', 'password');

    fireEvent.click(screen.getByRole('button', { name: 'Show password' }));
    expect(passwordInput).toHaveAttribute('type', 'text');
    expect(screen.getByRole('button', { name: 'Hide password' })).toBeInTheDocument();
  });
});
