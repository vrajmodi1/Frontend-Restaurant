import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import AmbientBackdrop from '../components/customer/AmbientBackdrop.jsx';
import BrandLogo from '../components/customer/BrandLogo.jsx';
import GoldSeparator from '../components/customer/GoldSeparator.jsx';
import { BRAND_ASSETS } from '../constants/brandAssets.js';
import { apiUrl } from '../utils/config.js';
import { createGuestSocket } from '../utils/socket.js';

const storageKeyForQr = (qrToken) => `sc_guest_session_${qrToken.slice(0, 12)}`;

export default function GuestTableEntryPage() {
  const { qrToken } = useParams();

  const [validating, setValidating] = useState(true);
  const [qrInfo, setQrInfo] = useState(null);
  const [qrError, setQrError] = useState('');

  // Guest check-in form
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Active session state
  const [sessionToken, setSessionToken] = useState(() => {
    try {
      return sessionStorage.getItem(storageKeyForQr(qrToken || '')) || null;
    } catch {
      return null;
    }
  });
  const [activeSession, setActiveSession] = useState(null);
  const [occupiedNotice, setOccupiedNotice] = useState(false);

  useEffect(() => {
    const name = qrInfo?.restaurantName || 'Spice Courtyard';
    document.title = `Table Check-In — ${name}`;
  }, [qrInfo]);

  // 1. Automatically validate scanned QR token
  useEffect(() => {
    let mounted = true;
    async function validate() {
      try {
        const res = await fetch(apiUrl(`/api/sessions/qr/${encodeURIComponent(qrToken || '')}`));
        const data = await res.json();
        if (!mounted) return;
        if (!res.ok) {
          setQrError(data?.error?.message || 'This QR code is invalid or expired.');
          setQrInfo(null);
        } else {
          setQrError('');
          setQrInfo(data);
        }
      } catch {
        if (mounted) {
          setQrError('Unable to verify table QR code. Please ask staff for assistance.');
        }
      } finally {
        if (mounted) setValidating(false);
      }
    }
    validate();
    return () => {
      mounted = false;
    };
  }, [qrToken]);

  // 2. If guest already holds a session token in this tab, check its live validity
  useEffect(() => {
    if (!sessionToken) return undefined;
    let mounted = true;
    async function loadSession() {
      try {
        const res = await fetch(apiUrl('/api/sessions/current'), {
          headers: { 'X-Session-Token': sessionToken },
        });
        const data = await res.json();
        if (!mounted) return;
        if (!res.ok) {
          setSessionToken(null);
          setActiveSession(null);
          try {
            sessionStorage.removeItem(storageKeyForQr(qrToken || ''));
          } catch {
            // ignore
          }
          if (data?.error?.code === 'SESSION_CLOSED') {
            setQrError('');
          }
        } else {
          setActiveSession(data.session);
        }
      } catch {
        // leave current state
      }
    }
    loadSession();
    return () => {
      mounted = false;
    };
  }, [sessionToken, qrToken]);

  // 3. Subscribe guest to their own session room for waiter assignment / closure updates
  useEffect(() => {
    if (!sessionToken || !activeSession) return undefined;
    const socket = createGuestSocket(sessionToken);

    socket.on('waiter:assigned', (evt) => {
      setActiveSession((prev) =>
        prev
          ? {
              ...prev,
              waiterName: evt.waiterName,
              pendingWaiterAssignment: false,
            }
          : prev
      );
    });

    socket.on('session:closed', () => {
      setActiveSession(null);
      setSessionToken(null);
      try {
        sessionStorage.removeItem(storageKeyForQr(qrToken || ''));
      } catch {
        // ignore
      }
      setQrError('Your table session has ended. Thank you for dining with us!');
    });

    return () => {
      socket.disconnect();
    };
  }, [sessionToken, activeSession, qrToken]);

  async function handleSubmit(e) {
    e.preventDefault();
    setFormError('');

    if (guestName.trim().length < 2) {
      setFormError('Please enter your name (at least 2 characters).');
      return;
    }
    const digits = guestPhone.replace(/\D/g, '');
    if (digits.length < 8 || digits.length > 15) {
      setFormError('Please enter a valid phone number (8–15 digits).');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(apiUrl('/api/sessions/open'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          qrToken,
          guestName: guestName.trim(),
          guestPhone: guestPhone.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data?.error?.message || 'Unable to start your table session.');
        return;
      }

      if (data.alreadyOccupied) {
        setOccupiedNotice(true);
        setActiveSession(data.session);
      } else if (data.sessionToken) {
        setOccupiedNotice(false);
        setSessionToken(data.sessionToken);
        setActiveSession(data.session);
        try {
          sessionStorage.setItem(storageKeyForQr(qrToken || ''), data.sessionToken);
        } catch {
          // ignore
        }
      }
    } catch {
      setFormError('Network error. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-[#090908] px-4 py-10 text-[#E8DFD0]">
      <AmbientBackdrop />
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0">
        <img
          src={BRAND_ASSETS.heroSlider2}
          alt=""
          className="h-full w-full object-cover opacity-[0.52] brightness-[1.12] contrast-[1.03]"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#090908]/85 via-[#090908]/72 to-[#090908]" />
      </div>

      <main className="sc-fade-up relative z-10 w-full max-w-md">
        <div className="mb-8 text-center">
          <BrandLogo
            alt={`${qrInfo?.restaurantName || 'Spice Courtyard'} Restaurant logo`}
            className="mx-auto mb-3 h-9 w-auto sm:h-10"
          />
          <h1 className="font-serif text-4xl font-semibold tracking-tight text-[#E8DFD0]">
            {qrInfo?.restaurantName || 'Spice Courtyard'}
          </h1>
          <p className="mt-1.5 text-[11px] font-semibold tracking-[0.26em] text-[#D8BD86] uppercase">
            Dine-In Table Check-In
          </p>
          <GoldSeparator centered className="mt-2.5" />
        </div>

        <div className="rounded-3xl border border-[#9F783C]/35 bg-[#141210]/95 p-6 text-[#F5EFE6] shadow-2xl backdrop-blur-xl sm:p-8">
          {validating ? (
            <div className="py-10 text-center" role="status">
              <div className="mx-auto h-8 w-8 animate-spin rounded-full border-4 border-[#9F783C]/30 border-t-[#E6C27A]" />
              <p className="mt-3 text-sm font-medium text-[#CFC6B8]">Validating table QR code…</p>
            </div>
          ) : qrError ? (
            <div className="text-center">
              <div
                aria-hidden="true"
                className="mx-auto mb-3.5 flex h-12 w-12 items-center justify-center rounded-full border border-red-400/40 bg-red-950/70 text-lg font-bold text-red-200"
              >
                !
              </div>
              <h2 className="font-serif text-2xl font-semibold text-[#F5EFE6]">
                QR Code Unavailable
              </h2>
              <p className="mt-2 text-sm text-[#CFC6B8]">{qrError}</p>
              <Link
                to="/"
                className="mt-6 inline-flex min-h-11 items-center rounded-full bg-[#D4AF63] px-7 py-2.5 text-xs font-semibold tracking-[0.16em] text-[#090908] uppercase transition hover:bg-[#E6C27A]"
              >
                Visit Home Page
              </Link>
            </div>
          ) : activeSession ? (
            <div className="space-y-5 text-center">
              <div
                aria-hidden="true"
                className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-emerald-400/45 bg-emerald-950/80 text-lg font-bold text-emerald-200"
              >
                ✓
              </div>
              <div>
                <h2 className="font-serif text-3xl font-semibold text-[#F5EFE6]">
                  Table {activeSession.tableNumber} —{' '}
                  {occupiedNotice ? 'Session Active' : 'Checked In'}
                </h2>
                {occupiedNotice ? (
                  <p className="mt-1.5 text-sm text-[#CFC6B8]">
                    This table currently has an active session in progress. Please ask your waiter
                    if you need assistance joining this table.
                  </p>
                ) : (
                  <p className="mt-1.5 text-sm text-[#CFC6B8]">
                    Welcome{activeSession.guestName ? `, ${activeSession.guestName}` : ''}! Your
                    table session is open.
                  </p>
                )}
              </div>

              <dl className="grid grid-cols-2 gap-3 rounded-2xl border border-[#9F783C]/25 bg-[#090908] p-4 text-left text-xs">
                <div>
                  <dt className="text-[#ABA090]">Status</dt>
                  <dd className="mt-1 font-semibold text-emerald-300">{activeSession.status}</dd>
                </div>
                <div>
                  <dt className="text-[#ABA090]">Assigned Waiter</dt>
                  <dd className="mt-1 font-semibold text-[#F5EFE6]">
                    {activeSession.waiterName || 'Being assigned…'}
                  </dd>
                </div>
              </dl>

              {activeSession.pendingWaiterAssignment && (
                <p className="rounded-xl border border-amber-400/40 bg-amber-950/60 px-3.5 py-2.5 text-xs font-medium text-amber-100">
                  Our receptionist has been notified and will assign a waiter to your table shortly.
                </p>
              )}

              {sessionToken && !occupiedNotice ? (
                <Link
                  to={`/t/${encodeURIComponent(qrToken || '')}/menu`}
                  className="sc-btn-primary min-h-12 w-full px-5 py-3 shadow-lg"
                >
                  Browse Menu &amp; Order →
                </Link>
              ) : (
                <p className="rounded-xl border border-[#9F783C]/25 bg-[#090908] px-3.5 py-2.5 text-xs text-[#CFC6B8]">
                  Only the guest who opened this table session can place orders from this device.
                </p>
              )}
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="space-y-5">
              <div className="rounded-2xl border border-[#9F783C]/35 bg-[#090908] px-4 py-4 text-center">
                <p className="text-[10px] font-semibold tracking-[0.24em] text-[#E6C27A] uppercase">
                  Verified Table
                </p>
                <p className="mt-1 font-serif text-3xl font-semibold text-[#F5EFE6]">
                  Table {qrInfo.tableNumber}
                </p>
                <p className="mt-1 text-xs text-[#CFC6B8]">
                  {qrInfo.tableLabel ? `${qrInfo.tableLabel} · ` : ''}
                  {qrInfo.seats} seats ·{' '}
                  {qrInfo.status === 'OCCUPIED' ? 'Currently occupied' : 'Available'}
                </p>
              </div>

              {formError && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-400/45 bg-red-950/75 px-4 py-3 text-sm font-medium text-red-100"
                >
                  {formError}
                </div>
              )}

              <div>
                <label
                  htmlFor="guestName"
                  className="mb-1.5 block text-xs font-semibold tracking-[0.14em] text-[#E6C27A] uppercase"
                >
                  Your Name
                </label>
                <input
                  id="guestName"
                  type="text"
                  required
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  placeholder="Enter your name"
                  className="min-h-11 w-full rounded-xl border border-[#9F783C]/35 bg-[#090908] px-3.5 py-2.5 text-sm text-[#F5EFE6] placeholder-[#ABA090] outline-none focus:border-[#E6C27A] focus:ring-2 focus:ring-[#D4AF63]/25"
                />
              </div>

              <div>
                <label
                  htmlFor="guestPhone"
                  className="mb-1.5 block text-xs font-semibold tracking-[0.14em] text-[#E6C27A] uppercase"
                >
                  Phone Number
                </label>
                <input
                  id="guestPhone"
                  type="tel"
                  required
                  value={guestPhone}
                  onChange={(e) => setGuestPhone(e.target.value)}
                  placeholder="e.g. 9876543210"
                  className="min-h-11 w-full rounded-xl border border-[#9F783C]/35 bg-[#090908] px-3.5 py-2.5 text-sm text-[#F5EFE6] placeholder-[#ABA090] outline-none focus:border-[#E6C27A] focus:ring-2 focus:ring-[#D4AF63]/25"
                />
              </div>

              <p className="rounded-xl border border-[#9F783C]/20 bg-[#090908]/80 px-3.5 py-2.5 text-[11px] leading-relaxed text-[#CFC6B8]">
                We collect only your name and phone number to manage your table session and share
                your digital receipt.
              </p>

              <button
                type="submit"
                disabled={submitting}
                className="sc-btn-primary min-h-12 w-full px-5 py-3 shadow-lg"
              >
                {submitting ? 'Starting session…' : 'Check In to Table'}
              </button>
            </form>
          )}
        </div>

        <p className="mt-6 text-center text-xs text-[#CFC6B8]">
          <Link to="/" className="font-medium text-[#E6C27A] hover:underline">
            ← Explore Spice Courtyard Home &amp; Menu
          </Link>
        </p>
      </main>
    </div>
  );
}
