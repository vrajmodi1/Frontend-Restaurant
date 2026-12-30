import { useCallback, useEffect, useRef, useState } from 'react';
import { formatInr } from '../components/DishCard.jsx';
import StaffLayout from '../components/StaffLayout.jsx';
import { EmptyState, Modal, SkeletonGrid, StatusBadge, useToast } from '../components/ui/index.js';
import { useAuth } from '../context/AuthContext.jsx';
import { apiDownloadBlob, apiFetch, getAccessToken } from '../utils/api.js';
import { createStaffSocket } from '../utils/socket.js';
import { playAlertChime } from '../utils/sound.js';

function makeIdemKey() {
  return crypto?.randomUUID ? `pay-${crypto.randomUUID()}` : `pay-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function BillingPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const canDiscountAndFeedback = user?.role === 'OWNER' || user?.role === 'RECEPTIONIST';

  const [bills, setBills] = useState([]);
  const [billRequests, setBillRequests] = useState([]);
  const [summary, setSummary] = useState({
    paidBillCount: 0,
    pendingBillCount: 0,
    paidRevenue: '0.00',
    totalCgst: '0.00',
    totalSgst: '0.00',
  });
  const [feedbackData, setFeedbackData] = useState({ summary: { totalCount: 0, averageRating: '0.00' }, feedback: [] });
  const [serviceChargeRate, setServiceChargeRate] = useState('0.00');

  const [loading, setLoading] = useState(true);
  const [liveConnected, setLiveConnected] = useState(false);
  const [notice, setNotice] = useState({ type: '', text: '' });
  const [busyKey, setBusyKey] = useState(null);

  // Modals
  const [genModal, setGenModal] = useState({ open: false, req: null, discount: '0.00', discountReason: '', serviceChargeAccepted: false });
  const [payModal, setPayModal] = useState({ open: false, bill: null, amountReceived: '' });
  const [closeModalBill, setCloseModalBill] = useState(null);
  const [modalError, setModalError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  // idle | checking | verified_pending | verify_failed
  const [paymentVerifyState, setPaymentVerifyState] = useState('idle');
  // Preserve idempotency key per billId so retrying after a timeout/close never records a duplicate payment.
  const payIdemKeysRef = useRef(new Map());

  function getOrCreatePayIdemKey(billId) {
    let key = payIdemKeysRef.current.get(billId);
    if (!key) {
      key = makeIdemKey();
      payIdemKeysRef.current.set(billId, key);
    }
    return key;
  }

  const loadData = useCallback(async ({ manual = false } = {}) => {
    if (manual) setRefreshing(true);
    try {
      const [billsRes, restRes, fbRes] = await Promise.all([
        apiFetch('/api/bills?limit=50'),
        apiFetch('/api/menu/public/restaurant'),
        canDiscountAndFeedback ? apiFetch('/api/feedback') : Promise.resolve(null),
      ]);
      setBills(billsRes.bills || []);
      setBillRequests(billsRes.billRequests || []);
      setSummary(billsRes.summary || {});
      if (restRes?.restaurant?.serviceChargeRate) {
        setServiceChargeRate(String(restRes.restaurant.serviceChargeRate));
      }
      if (fbRes) {
        setFeedbackData({ summary: fbRes.summary, feedback: fbRes.feedback || [] });
      }
    } catch (err) {
      setNotice({ type: 'error', text: err.message || 'Unable to load billing data.' });
    } finally {
      setLoading(false);
      if (manual) setRefreshing(false);
    }
  }, [canDiscountAndFeedback]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Live Socket.IO updates
  useEffect(() => {
    const token = getAccessToken();
    if (!token) return undefined;

    const socket = createStaffSocket();

    socket.on('connect', () => {
      setLiveConnected(true);
      loadData();
    });
    socket.on('disconnect', () => setLiveConnected(false));

    socket.on('bill:requested', (evt) => {
      playAlertChime('urgent');
      const msg = `Table ${evt.tableNumber} requested the bill!`;
      setNotice({ type: 'warning', text: msg });
      showToast({ variant: 'warning', message: msg });
      loadData();
    });
    socket.on('bill:generated', loadData);
    socket.on('payment:received', loadData);
    socket.on('bill:paid', (evt) => {
      playAlertChime('ready');
      const msg = `Bill ${evt.billNumber} (Table ${evt.tableNumber}) marked PAID.`;
      setNotice({ type: 'success', text: msg });
      showToast({ variant: 'success', message: msg });
      loadData();
    });
    socket.on('session:closed', loadData);
    socket.on('feedback:submitted', (evt) => {
      setNotice({ type: 'success', text: `New ${evt.rating}★ feedback received from Table ${evt.tableNumber}.` });
      loadData();
    });

    return () => {
      socket.disconnect();
    };
  }, [loadData]);

  async function handleGenerateBillSubmit(e) {
    e.preventDefault();
    if (!genModal.req) return;
    setBusyKey(`gen-${genModal.req.sessionId}`);
    setModalError('');
    try {
      const payload = {
        discount: canDiscountAndFeedback ? (genModal.discount.trim() || '0.00') : '0.00',
        ...(canDiscountAndFeedback && Number(genModal.discount) > 0
          ? { discountReason: genModal.discountReason.trim() }
          : {}),
        serviceChargeAccepted: Boolean(genModal.serviceChargeAccepted),
      };
      const res = await apiFetch(`/api/bills/session/${genModal.req.sessionId}/generate`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setNotice({
        type: 'success',
        text: `Generated ${res.bill.billNumber} for Table ${res.bill.tableNumber} (${formatInr(res.bill.total)}).`,
      });
      setGenModal({ open: false, req: null, discount: '0.00', discountReason: '', serviceChargeAccepted: false });
      await loadData();
    } catch (err) {
      setModalError(err.message || 'Unable to generate bill.');
      setNotice({ type: 'error', text: err.message || 'Unable to generate bill.' });
    } finally {
      setBusyKey(null);
    }
  }

  async function verifyBillStatusBeforeRetry(billId) {
    setPaymentVerifyState('checking');
    setModalError('Checking whether the payment was already recorded…');
    try {
      const statusRes = await apiFetch(`/api/bills/${billId}`);
      const latestBill = statusRes?.bill;
      if (latestBill?.status === 'PAID') {
        payIdemKeysRef.current.delete(billId);
        setPaymentVerifyState('idle');
        setModalError('');
        setPayModal({ open: false, bill: null, amountReceived: '' });
        setNotice({
          type: 'success',
          text: `Bill ${latestBill.billNumber} is already PAID — no duplicate payment was recorded.`,
        });
        await loadData();
        return;
      }
      if (latestBill?.status === 'CANCELLED') {
        payIdemKeysRef.current.delete(billId);
        setPaymentVerifyState('idle');
        setModalError('');
        setPayModal({ open: false, bill: null, amountReceived: '' });
        setNotice({
          type: 'warning',
          text: `Bill ${latestBill.billNumber} has been cancelled.`,
        });
        await loadData();
        return;
      }
      setPaymentVerifyState('verified_pending');
      setModalError(
        `Verified: Bill ${latestBill?.billNumber || ''} is still PENDING. It is safe to retry cash collection.`
      );
    } catch {
      setPaymentVerifyState('verify_failed');
      setModalError(
        'Could not verify the bill status yet. Please click "Check Bill Status" before attempting payment again so no duplicate is recorded.'
      );
    }
  }

  async function handleRecordCashSubmit(e) {
    e.preventDefault();
    if (!payModal.bill || busyKey) return;
    if (paymentVerifyState === 'checking' || paymentVerifyState === 'verify_failed') return;

    const billId = payModal.bill.id;
    const idemKey = getOrCreatePayIdemKey(billId);
    setBusyKey(`pay-${billId}`);
    setModalError('');
    let shouldVerifyAfterUncertainFailure = false;
    try {
      const res = await apiFetch(`/api/bills/${billId}/pay`, {
        method: 'POST',
        headers: { 'Idempotency-Key': idemKey },
        body: JSON.stringify({
          method: 'CASH',
          amountReceived: payModal.amountReceived.trim(),
          idempotencyKey: idemKey,
        }),
      });
      payIdemKeysRef.current.delete(billId);
      setPaymentVerifyState('idle');
      setNotice({
        type: 'success',
        text: res.duplicate
          ? `Bill ${res.bill.billNumber} was already paid (${res.payment.referenceNumber}). No duplicate recorded.`
          : `Cash payment recorded (${res.payment.referenceNumber}). Change to return: ${formatInr(res.payment.changeReturned)}.`,
      });
      setPayModal({ open: false, bill: null, amountReceived: '' });
      await loadData();
    } catch (err) {
      const isUncertain =
        Boolean(err?.isTimeout) ||
        err?.code === 'REQUEST_TIMEOUT' ||
        err?.code === 'TRANSACTION_TIMEOUT' ||
        err?.code === 'DATABASE_UNAVAILABLE' ||
        err?.code === 'DATABASE_POOL_TIMEOUT' ||
        err?.status === 503 ||
        err?.status === 504 ||
        err?.status === 408 ||
        !err?.status;

      if (isUncertain) {
        shouldVerifyAfterUncertainFailure = true;
      } else {
        setModalError(err.message || 'Payment failed.');
        setNotice({ type: 'error', text: err.message || 'Payment failed.' });
      }
    } finally {
      setBusyKey(null);
    }

    if (shouldVerifyAfterUncertainFailure) {
      await verifyBillStatusBeforeRetry(billId);
    }
  }

  function handleCloseSession(bill) {
    setModalError('');
    setCloseModalBill(bill);
  }

  async function confirmCloseSession() {
    if (!closeModalBill) return;
    const bill = closeModalBill;
    setBusyKey(`close-${bill.sessionId}`);
    setModalError('');
    try {
      await apiFetch(`/api/sessions/${bill.sessionId}/close`, {
        method: 'POST',
        body: JSON.stringify({ rotateQr: false }),
      });
      setNotice({ type: 'success', text: `Table ${bill.tableNumber} session closed and now AVAILABLE.` });
      setCloseModalBill(null);
      await loadData();
    } catch (err) {
      setModalError(err.message || 'Unable to close session.');
      setNotice({ type: 'error', text: err.message || 'Unable to close session.' });
    } finally {
      setBusyKey(null);
    }
  }

  async function handleDownloadPdf(bill) {
    if (busyKey) return;
    setBusyKey(`pdf-${bill.id}`);
    try {
      await apiDownloadBlob(`/api/bills/${bill.id}/receipt`, `${bill.billNumber}.pdf`);
      setNotice({ type: 'success', text: `Downloaded ${bill.billNumber}.pdf` });
    } catch (err) {
      setNotice({ type: 'error', text: err.message || 'Unable to download receipt.' });
    } finally {
      setBusyKey(null);
    }
  }

  const changePreview =
    payModal.bill && /^\d+(\.\d{1,2})?$/.test(payModal.amountReceived.trim())
      ? Number(payModal.amountReceived) - Number(payModal.bill.total)
      : null;

  return (
    <StaffLayout>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold text-stone-900">Billing, Cash Payments &amp; Receipts</h1>
              <span
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                  liveConnected
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : 'border-stone-200 bg-stone-100 text-stone-500'
                }`}
              >
                {liveConnected ? 'Live' : 'Connecting'}
              </span>
            </div>
            <p className="mt-0.5 text-sm text-stone-600">
              CASH payments only · Revenue counts PAID bills only · Bills are never deleted.
            </p>
          </div>
          <button
            type="button"
            disabled={refreshing || loading}
            onClick={() => loadData({ manual: true })}
            className="rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-60"
          >
            {refreshing ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>

        {/* Summary KPI Cards */}
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
            <p className="text-xs font-medium text-emerald-800">Paid Revenue</p>
            <p className="mt-1 text-xl font-bold text-emerald-950">{formatInr(summary.paidRevenue)}</p>
          </div>
          <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
            <p className="text-xs font-medium text-stone-500">Paid Bills</p>
            <p className="mt-1 text-xl font-bold text-stone-900">{summary.paidBillCount}</p>
          </div>
          <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
            <p className="text-xs font-medium text-amber-800">Pending Bills</p>
            <p className="mt-1 text-xl font-bold text-amber-950">{summary.pendingBillCount}</p>
          </div>
          <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
            <p className="text-xs font-medium text-stone-500">Bill Requests</p>
            <p className="mt-1 text-xl font-bold text-stone-900">{billRequests.length}</p>
          </div>
        </div>

        {notice.text && (
          <div
            role="status"
            className={`flex items-center justify-between rounded-xl border px-4 py-3 text-sm ${
              notice.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : notice.type === 'warning'
                  ? 'border-amber-300 bg-amber-50 text-amber-900'
                  : 'border-red-200 bg-red-50 text-red-800'
            }`}
          >
            <span>{notice.text}</span>
            <button type="button" onClick={() => setNotice({ type: '', text: '' })} className="ml-3 text-xs font-semibold underline">
              Dismiss
            </button>
          </div>
        )}

        {/* Bill Requests Awaiting Generation */}
        {billRequests.length > 0 && (
          <section className="rounded-2xl border-2 border-amber-400 bg-amber-50 p-5 shadow-sm">
            <h2 className="mb-3 text-base font-bold text-amber-950">
              Bill Requests ({billRequests.length})
            </h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {billRequests.map((req) => (
                <div key={req.sessionId} className="rounded-xl border border-amber-200 bg-white p-4 shadow-sm">
                  <div className="flex items-start justify-between">
                    <div>
                      <p className="text-base font-bold text-stone-900">Table {req.tableNumber}</p>
                      <p className="text-xs text-stone-500">Guest: {req.guestName}</p>
                    </div>
                    <span className="text-sm font-bold text-amber-800">
                      ~{formatInr(req.estimatedSubtotal)}
                    </span>
                  </div>
                  <p className="mt-2 text-xs text-stone-600">
                    {req.servedOrderCount} served order{req.servedOrderCount === 1 ? '' : 's'} ready for billing.
                  </p>
                  <button
                    type="button"
                    disabled={req.servedOrderCount === 0}
                    onClick={() =>
                      setGenModal({
                        open: true,
                        req,
                        discount: '0.00',
                        discountReason: '',
                        serviceChargeAccepted: false,
                      })
                    }
                    className="mt-3 w-full rounded-xl bg-amber-700 py-2 text-xs font-semibold text-white hover:bg-amber-800 disabled:bg-stone-300"
                  >
                    {req.servedOrderCount === 0 ? 'No Served Orders Yet' : 'Generate Bill'}
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Bills List (Responsive mobile cards -> desktop table without duplicate buttons) */}
        {loading ? (
          <SkeletonGrid count={4} columns="grid-cols-1 gap-3" itemHeight="h-20" />
        ) : bills.length === 0 ? (
          <EmptyState
            title="No bills generated yet"
            description="Generated guest bills and payment receipts will appear here."
          />
        ) : (
          <section className="overflow-x-auto rounded-2xl border border-stone-200 bg-white shadow-sm">
            <table className="w-full text-left text-sm">
              <thead className="hidden border-b border-stone-200 bg-stone-50 text-xs font-semibold text-stone-600 uppercase md:table-header-group">
                <tr>
                  <th className="px-4 py-3">Bill #</th>
                  <th className="px-4 py-3">Table / Guest</th>
                  <th className="px-4 py-3">Subtotal</th>
                  <th className="px-4 py-3">GST (C+S)</th>
                  <th className="px-4 py-3">Total</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {bills.map((bill) => (
                  <tr
                    key={bill.id}
                    className="flex flex-col gap-2 px-4 py-4 md:table-row md:px-0 md:py-0"
                  >
                    <td className="font-mono text-xs font-semibold text-stone-900 md:px-4 md:py-3">
                      <span className="mr-2 font-sans text-[11px] font-medium text-stone-400 md:hidden">Bill:</span>
                      {bill.billNumber}
                    </td>
                    <td className="md:px-4 md:py-3">
                      <p className="font-medium text-stone-900">Table {bill.tableNumber}</p>
                      <p className="text-xs text-stone-500">{bill.guestName}</p>
                    </td>
                    <td className="text-stone-700 md:px-4 md:py-3">
                      <span className="mr-1 text-xs text-stone-400 md:hidden">Subtotal:</span>
                      {formatInr(bill.subtotal)}
                      {Number(bill.discount) > 0 && (
                        <p className="text-[10px] text-red-700">−{formatInr(bill.discount)} disc.</p>
                      )}
                    </td>
                    <td className="text-xs text-stone-600 md:px-4 md:py-3">
                      <span className="mr-1 text-stone-400 md:hidden">GST:</span>
                      {formatInr(Number(bill.cgst) + Number(bill.sgst))}
                    </td>
                    <td className="font-bold text-stone-900 md:px-4 md:py-3">
                      <span className="mr-1 font-normal text-xs text-stone-400 md:hidden">Total:</span>
                      {formatInr(bill.total)}
                    </td>
                    <td className="md:px-4 md:py-3">
                      <StatusBadge status={bill.status} />
                    </td>
                    <td className="pt-1 text-left md:px-4 md:py-3 md:pt-3 md:text-right">
                      <div className="inline-flex flex-wrap justify-start gap-1.5 md:justify-end">
                        {bill.status === 'PENDING' && (
                          <button
                            type="button"
                            onClick={() => {
                              setModalError('');
                              setPaymentVerifyState('idle');
                              getOrCreatePayIdemKey(bill.id);
                              setPayModal({ open: true, bill, amountReceived: String(bill.total) });
                            }}
                            className="rounded-lg bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                          >
                            Collect Cash
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyKey === `pdf-${bill.id}`}
                          onClick={() => handleDownloadPdf(bill)}
                          className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-60"
                        >
                          {busyKey === `pdf-${bill.id}` ? 'PDF…' : 'PDF'}
                        </button>
                        {bill.status === 'PAID' && bill.sessionStatus !== 'CLOSED' && (
                          <button
                            type="button"
                            disabled={busyKey === `close-${bill.sessionId}`}
                            onClick={() => handleCloseSession(bill)}
                            className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                          >
                            Close Table
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {/* Feedback Overview (OWNER & RECEPTIONIST) */}
        {canDiscountAndFeedback && (
          <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-base font-bold text-stone-900">Guest Feedback</h2>
              <span className="text-xs font-semibold text-amber-800">
                Avg {feedbackData.summary.averageRating} ★ ({feedbackData.summary.totalCount} total)
              </span>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {feedbackData.feedback.slice(0, 6).map((f) => (
                <div key={f.id} className="rounded-xl bg-stone-50 p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-stone-900">
                      Table {f.tableNumber} · {f.guestName}
                    </span>
                    <span className="font-bold text-amber-700">{'★'.repeat(f.rating)}</span>
                  </div>
                  {f.comment && <p className="mt-1 text-stone-600">{f.comment}</p>}
                </div>
              ))}
            </div>
          </section>
        )}
      </div>

      {/* Generate Bill Modal */}
      <Modal
        open={genModal.open && Boolean(genModal.req)}
        onClose={() => {
          setModalError('');
          setGenModal({ open: false, req: null, discount: '0.00', discountReason: '', serviceChargeAccepted: false });
        }}
        title={genModal.req ? `Generate Bill — Table ${genModal.req.tableNumber}` : 'Generate Bill'}
        subtitle={
          genModal.req
            ? `Aggregates all SERVED orders (${genModal.req.servedOrderCount}). Unserved & cancelled orders are excluded.`
            : undefined
        }
        maxWidth="max-w-md"
        busy={Boolean(busyKey)}
      >
        {genModal.req && (
          <form onSubmit={handleGenerateBillSubmit}>
            {modalError && (
              <div className="mb-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
                {modalError}
              </div>
            )}
            <div className="space-y-4">
              {canDiscountAndFeedback && (
                <>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-stone-700">
                      Discount (INR, optional)
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={genModal.discount}
                      onChange={(e) => setGenModal((m) => ({ ...m, discount: e.target.value }))}
                      className="staff-input"
                    />
                  </div>
                  {Number(genModal.discount) > 0 && (
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-stone-700">
                        Discount Reason (required) *
                      </label>
                      <input
                        type="text"
                        required
                        minLength={3}
                        value={genModal.discountReason}
                        onChange={(e) => setGenModal((m) => ({ ...m, discountReason: e.target.value }))}
                        placeholder="e.g. Regular guest courtesy discount"
                        className="staff-input"
                      />
                    </div>
                  )}
                </>
              )}

              {Number(serviceChargeRate) > 0 && (
                <label className="flex cursor-pointer items-center gap-2 text-xs text-stone-700">
                  <input
                    type="checkbox"
                    checked={genModal.serviceChargeAccepted}
                    onChange={(e) => setGenModal((m) => ({ ...m, serviceChargeAccepted: e.target.checked }))}
                    className="h-4 w-4 accent-amber-700"
                  />
                  Guest explicitly accepted optional {serviceChargeRate}% service charge (GST applies)
                </label>
              )}
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setModalError('');
                  setGenModal({ open: false, req: null, discount: '0.00', discountReason: '', serviceChargeAccepted: false });
                }}
                className="staff-btn-secondary"
              >
                Cancel
              </button>
              <button type="submit" disabled={Boolean(busyKey)} className="staff-btn-primary">
                {busyKey ? 'Generating…' : 'Generate Bill'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Record Cash Payment Modal */}
      <Modal
        open={payModal.open && Boolean(payModal.bill)}
        onClose={() => {
          if (Boolean(busyKey) || paymentVerifyState === 'checking') return;
          setModalError('');
          setPaymentVerifyState('idle');
          setPayModal({ open: false, bill: null, amountReceived: '' });
        }}
        title={payModal.bill ? `Collect Cash — ${payModal.bill.billNumber}` : 'Collect Cash'}
        maxWidth="max-w-sm"
        busy={Boolean(busyKey) || paymentVerifyState === 'checking'}
      >
        {payModal.bill && (
          <form onSubmit={handleRecordCashSubmit}>
            <p className="text-sm text-stone-600">
              Table {payModal.bill.tableNumber} · Total Due:{' '}
              <strong className="text-stone-900">{formatInr(payModal.bill.total)}</strong>
            </p>
            {modalError && (
              <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
                {modalError}
              </div>
            )}
            <div className="mt-4">
              <label className="mb-1 block text-xs font-semibold text-stone-700">
                Cash Amount Received (INR) *
              </label>
              <input
                type="text"
                inputMode="decimal"
                required
                value={payModal.amountReceived}
                onChange={(e) => setPayModal((m) => ({ ...m, amountReceived: e.target.value }))}
                className="staff-input text-base font-semibold"
              />
              {changePreview !== null && (
                <p className={`mt-2 text-xs font-semibold ${changePreview < 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                  {changePreview < 0
                    ? `Short by ${formatInr(Math.abs(changePreview))} (underpayment blocked)`
                    : `Change to return: ${formatInr(changePreview)}`}
                </p>
              )}
            </div>
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                disabled={Boolean(busyKey) || paymentVerifyState === 'checking'}
                onClick={() => {
                  setModalError('');
                  setPaymentVerifyState('idle');
                  setPayModal({ open: false, bill: null, amountReceived: '' });
                }}
                className="staff-btn-secondary"
              >
                Cancel
              </button>
              {paymentVerifyState === 'verify_failed' && (
                <button
                  type="button"
                  onClick={() => verifyBillStatusBeforeRetry(payModal.bill.id)}
                  className="rounded-xl border border-amber-400 bg-amber-50 px-4 py-2 text-sm font-semibold text-amber-900 hover:bg-amber-100"
                >
                  Check Bill Status
                </button>
              )}
              <button
                type="submit"
                disabled={
                  Boolean(busyKey) ||
                  paymentVerifyState === 'checking' ||
                  paymentVerifyState === 'verify_failed' ||
                  (changePreview !== null && changePreview < 0)
                }
                className="rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                {busyKey
                  ? 'Recording…'
                  : paymentVerifyState === 'checking'
                    ? 'Checking Status…'
                    : 'Confirm Cash Paid'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Close Table Confirmation Modal (Android Chrome safe) */}
      <Modal
        open={Boolean(closeModalBill)}
        onClose={() => {
          if (busyKey) return;
          setModalError('');
          setCloseModalBill(null);
        }}
        title={closeModalBill ? `Close Table ${closeModalBill.tableNumber}?` : 'Close Table'}
        maxWidth="max-w-sm"
        busy={Boolean(busyKey)}
      >
        {closeModalBill && (
          <>
            <p className="text-sm text-stone-600">
              This closes the guest session for {closeModalBill.billNumber} and marks Table {closeModalBill.tableNumber} as AVAILABLE again. All history is preserved.
            </p>
            {modalError && (
              <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
                {modalError}
              </div>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={Boolean(busyKey)}
                onClick={() => {
                  setModalError('');
                  setCloseModalBill(null);
                }}
                className="staff-btn-secondary"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(busyKey)}
                onClick={confirmCloseSession}
                className="staff-btn-primary"
              >
                {busyKey ? 'Closing…' : 'Confirm Close'}
              </button>
            </div>
          </>
        )}
      </Modal>
    </StaffLayout>
  );
}

