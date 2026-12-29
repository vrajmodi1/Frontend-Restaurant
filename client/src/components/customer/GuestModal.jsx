import { useEffect, useRef } from 'react';

/**
 * Accessible dark-luxury dialog overlay supporting Escape dismissal,
 * backdrop click, ARIA dialog semantics, and mobile bottom-sheet layout.
 */
export default function GuestModal({
  open,
  onClose,
  titleId,
  children,
  align = 'center', // 'center' | 'sheet'
  maxWidthClass = 'max-w-lg',
}) {
  const panelRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const prevFocused = document.activeElement;
    panelRef.current?.focus();

    function handleKeyDown(e) {
      if (e.key === 'Escape') {
        onClose();
      }
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      if (prevFocused && typeof prevFocused.focus === 'function') {
        prevFocused.focus();
      }
    };
  }, [open, onClose]);

  if (!open) return null;

  const containerAlign =
    align === 'sheet'
      ? 'items-end justify-center sm:items-center sm:p-4'
      : 'items-center justify-center p-4';

  const panelShape =
    align === 'sheet' ? 'max-h-[90dvh] rounded-t-3xl sm:rounded-3xl' : 'max-h-[90dvh] rounded-3xl';

  return (
    <div className={`fixed inset-0 z-50 flex ${containerAlign}`}>
      <button
        type="button"
        tabIndex={-1}
        aria-label="Close modal"
        onClick={onClose}
        className="fixed inset-0 cursor-default bg-[#050504]/80 backdrop-blur-sm"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`relative z-10 flex w-full ${maxWidthClass} flex-col overflow-hidden border border-[#9F783C]/40 bg-[#141210] text-[#F5EFE6] shadow-2xl outline-none ${panelShape}`}
      >
        {children}
      </div>
    </div>
  );
}
