import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

const ToastContext = createContext(null);

const VARIANT_STYLES = {
  success: 'border-emerald-300 bg-emerald-50 text-emerald-950',
  error: 'border-red-300 bg-red-50 text-red-950',
  warning: 'border-amber-300 bg-amber-50 text-amber-950',
  info: 'border-sky-300 bg-sky-50 text-sky-950',
};

const VARIANT_ACCENT = {
  success: 'bg-emerald-600',
  error: 'bg-red-600',
  warning: 'bg-amber-600',
  info: 'bg-sky-600',
};

let toastSeq = 0;

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const timersRef = useRef(new Map());

  const dismissToast = useCallback((id) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    ({
      variant = 'info',
      title = '',
      message = '',
      durationMs,
      actionLabel = '',
      onAction = null,
    }) => {
      const id = `toast-${++toastSeq}`;
      const resolvedDuration =
        durationMs !== undefined ? durationMs : variant === 'error' ? 6500 : 4500;

      setToasts((prev) => [
        ...prev.slice(-3),
        { id, variant, title, message, actionLabel, onAction },
      ]);

      if (resolvedDuration > 0) {
        const timer = window.setTimeout(() => {
          dismissToast(id);
        }, resolvedDuration);
        timersRef.current.set(id, timer);
      }

      return id;
    },
    [dismissToast]
  );

  useEffect(() => {
    const map = timersRef.current;
    return () => {
      for (const timer of map.values()) {
        window.clearTimeout(timer);
      }
      map.clear();
    };
  }, []);

  return (
    <ToastContext.Provider value={{ toasts, showToast, dismissToast }}>
      {children}
      <div
        aria-live="polite"
        aria-relevant="additions text"
        className="pointer-events-none fixed inset-x-3 bottom-3 z-50 flex flex-col gap-2 sm:inset-x-auto sm:right-5 sm:bottom-5 sm:w-full sm:max-w-sm"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            role={t.variant === 'error' ? 'alert' : 'status'}
            className={`pointer-events-auto flex items-start gap-3 rounded-xl border px-4 py-3 shadow-lg ${
              VARIANT_STYLES[t.variant] || VARIANT_STYLES.info
            }`}
          >
            <span
              aria-hidden="true"
              className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                VARIANT_ACCENT[t.variant] || VARIANT_ACCENT.info
              }`}
            />
            <div className="min-w-0 flex-1 text-xs">
              {t.title && <p className="font-bold">{t.title}</p>}
              {t.message && <p className={t.title ? 'mt-0.5 opacity-90' : 'font-medium'}>{t.message}</p>}
              {t.actionLabel && t.onAction && (
                <button
                  type="button"
                  onClick={() => {
                    t.onAction();
                    dismissToast(t.id);
                  }}
                  className="mt-1.5 font-bold underline underline-offset-2"
                >
                  {t.actionLabel}
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(t.id)}
              aria-label="Dismiss notification"
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md opacity-70 transition hover:bg-black/5 hover:opacity-100"
            >
              <span aria-hidden="true" className="text-sm leading-none">
                ×
              </span>
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

const NOOP_TOAST = {
  toasts: [],
  showToast: () => '',
  dismissToast: () => {},
};

export function useToast() {
  return useContext(ToastContext) || NOOP_TOAST;
}
