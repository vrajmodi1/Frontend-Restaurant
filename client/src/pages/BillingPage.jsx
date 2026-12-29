import { useCallback, useEffect, useRef, useState } from 'react';
import { formatInr } from '../components/DishCard.jsx';
import StaffLayout from '../components/StaffLayout.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { apiDownloadBlob, apiFetch, getAccessToken } from '../utils/api.js';
import { createStaffSocket } from '../utils/socket.js';
import { playAlertChime } from '../utils/sound.js';

const BILL_BADGE = {
  PENDING: 'bg-amber-100 text-amber-900 border-amber-300',
  PAID: 'bg-emerald-100 text-emerald-800 border-emerald-300',
  CANCELLED: 'bg-stone-200 text-stone-700 border-stone-300',
};

function makeIdemKey() {
  return crypto?.randomUUID ? `pay-${crypto.randomUUID()}` : `pay-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function BillingPage() {
  const { user } = useAuth();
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
  const payIdemRef = useRef(makeIdemKey());

  const loadData = useCallback(async () => {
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
      setNotice({ type: 'warning', text: `Table ${evt.tableNumber} requested the bill!` });
      loadData();
    });
    socket.on('bill:generated', loadData);
    socket.on('payment:received', loadData);
    socket.on('bill:paid', (evt) => {
      playAlertChime('ready');
      setNotice({ type: 'success', text: `Bill ${evt.billNumber} (Table ${evt.tableNumber}) marked PAID.` });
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

  async function handleRecordCashSubmit(e) {
    e.preventDefault();
    if (!payModal.bill) return;
    setBusyKey(`pay-${payModal.bill.id}`);
    setModalError('');
    try {
      const res = await apiFetch(`/api/bills/${payModal.bill.id}/pay`, {
        method: 'POST',
        headers: { 'Idempotency-Key': payIdemRef.current },
        body: JSON.stringify({
          method: 'CASH',
          amountReceived: payModal.amountReceived.trim(),
          idempotencyKey: payIdemRef.current,
        }),
      });
      setNotice({
        type: 'success',
        text: `Cash payment recorded (${res.payment.referenceNumber}). Change to return: ${formatInr(res.payment.changeReturned)}.`,
      });
      setPayModal({ open: false, bill: null, amountReceived: '' });
      payIdemRef.current = makeIdemKey();
      await loadData();
    } catch (err) {
      setModalError(err.message || 'Payment failed.');
      setNotice({ type: 'error', text: err.message || 'Payment failed.' });
    } finally {
      setBusyKey(null);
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
    try {
      await apiDownloadBlob(`/api/bills/${bill.id}/receipt`, `${bill.billNumber}.pdf`);
      setNotice({ type: 'success', text: `Downloaded ${bill.billNumber}.pdf` });
    } catch (err) {
      setNotice({ type: 'error', text: err.message || 'Unable to download receipt.' });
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
            onClick={loadData}
            className="rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100"
          >
            Refresh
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

        {/* Bills Table */}
        <section className="overflow-x-auto rounded-2xl border border-stone-200 bg-white shadow-sm">
          <table className="w-full min-w-[780px] text-left text-sm">
            <thead className="border-b border-stone-200 bg-stone-50 text-xs font-semibold text-stone-600 uppercase">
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
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-stone-500">
                    Loading bills…
                  </td>
                </tr>
              ) : bills.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-stone-500">
                    No bills found.
                  </td>
                </tr>
              ) : (
                bills.map((bill) => (
                  <tr key={bill.id}>
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-stone-900">
                      {bill.billNumber}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-stone-900">Table {bill.tableNumber}</p>
                      <p className="text-xs text-stone-500">{bill.guestName}</p>
                    </td>
                    <td className="px-4 py-3 text-stone-700">
                      {formatInr(bill.subtotal)}
                      {Number(bill.discount) > 0 && (
                        <p className="text-[10px] text-red-700">−{formatInr(bill.discount)} disc.</p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-stone-600">
                      {formatInr(Number(bill.cgst) + Number(bill.sgst))}
                    </td>
                    <td className="px-4 py-3 font-bold text-stone-900">
                      {formatInr(bill.total)}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${BILL_BADGE[bill.status]}`}>
                        {bill.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        {bill.status === 'PENDING' && (
                          <button
                            type="button"
                            onClick={() => {
                              payIdemRef.current = makeIdemKey();
                              setPayModal({ open: true, bill, amountReceived: String(bill.total) });
                            }}
                            className="rounded-lg bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-800"
                          >
                            Collect Cash
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDownloadPdf(bill)}
                          className="rounded-lg border border-stone-300 px-2.5 py-1 text-xs font-medium text-stone-700 hover:bg-stone-100"
                        >
                          PDF
                        </button>
                        {bill.status === 'PAID' && bill.sessionStatus !== 'CLOSED' && (
                          <button
                            type="button"
                            disabled={busyKey === `close-${bill.sessionId}`}
                            onClick={() => handleCloseSession(bill)}
                            className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                          >
                            Close Table
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </section>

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
      {genModal.open && genModal.req && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <form onSubmit={handleGenerateBillSubmit} className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-bold text-stone-900">
              Generate Bill — Table {genModal.req.tableNumber}
            </h2>
            <p className="mt-1 text-xs text-stone-500">
              Aggregates all SERVED orders ({genModal.req.servedOrderCount}). Unserved &amp; cancelled orders are excluded.
            </p>
            {modalError && (
              <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
                {modalError}
              </div>
            )}
            <div className="mt-4 space-y-4">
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
                      className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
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
                        className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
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
              <button type="button" onClick={() => { setModalError(''); setGenModal({ open: false, req: null, discount: '0.00', discountReason: '', serviceChargeAccepted: false }); }} className="rounded-xl border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700">
                Cancel
              </button>
              <button type="submit" disabled={Boolean(busyKey)} className="rounded-xl bg-amber-700 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-800 disabled:opacity-50">
                {busyKey ? 'Generating…' : 'Generate Bill'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Record Cash Payment Modal */}
      {payModal.open && payModal.bill && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <form onSubmit={handleRecordCashSubmit} className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-bold text-stone-900">
              Collect Cash — {payModal.bill.billNumber}
            </h2>
            <p className="mt-1 text-sm text-stone-600">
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
                className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-base font-semibold outline-none focus:border-emerald-600"
              />
              {changePreview !== null && (
                <p className={`mt-2 text-xs font-semibold ${changePreview < 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                  {changePreview < 0
                    ? `Short by ${formatInr(Math.abs(changePreview))} (underpayment blocked)`
                    : `Change to return: ${formatInr(changePreview)}`}
                </p>
              )}
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => { setModalError(''); setPayModal({ open: false, bill: null, amountReceived: '' }); }} className="rounded-xl border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700">
                Cancel
              </button>
              <button
                type="submit"
                disabled={Boolean(busyKey) || (changePreview !== null && changePreview < 0)}
                className="rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                {busyKey ? 'Recording…' : 'Confirm Cash Paid'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Close Table Confirmation Modal (Android Chrome safe) */}
      {closeModalBill && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-bold text-stone-900">
              Close Table {closeModalBill.tableNumber}?
            </h2>
            <p className="mt-2 text-sm text-stone-600">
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
                className="rounded-xl border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(busyKey)}
                onClick={confirmCloseSession}
                className="rounded-xl bg-amber-700 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
              >
                {busyKey ? 'Closing…' : 'Confirm Close'}
              </button>
            </div>
          </div>
        </div>
      )}
    </StaffLayout>
  );
}

