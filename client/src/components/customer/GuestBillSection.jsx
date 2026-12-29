import { formatInr, formatIstDateTime } from '../../utils/formatters.js';

export default function GuestBillSection({
  restaurant,
  session,
  billData,
  billLoading,
  onRequestBill,
  onServiceChargeConsent,
  onDownloadReceipt,
  feedbackRating,
  onFeedbackRatingChange,
  feedbackComment,
  onFeedbackCommentChange,
  feedbackBusy,
  feedbackError,
  onSubmitFeedback,
}) {
  if (billLoading) {
    return (
      <div className="space-y-3">
        <div className="h-44 animate-pulse rounded-3xl border border-[#9F783C]/20 bg-[#141210]" />
      </div>
    );
  }

  if (!billData.bill) {
    return (
      <div className="rounded-3xl border border-[#9F783C]/30 bg-[#141210] p-10 text-center shadow-lg">
        <h2 className="font-serif text-3xl font-semibold text-[#F5EFE6]">
          No Final Bill Generated Yet
        </h2>
        <p className="mx-auto mt-2.5 max-w-md text-sm text-[#CFC6B8]">
          When you are ready, press &ldquo;Request Bill&rdquo; and your waiter will prepare it from
          all served orders.
        </p>
        <button
          type="button"
          disabled={session?.status === 'BILL_REQUESTED'}
          onClick={onRequestBill}
          className="sc-btn-primary mt-6 min-h-11 px-7 py-2.5"
        >
          {session?.status === 'BILL_REQUESTED' ? 'Bill Requested — Please Wait' : 'Request Bill'}
        </button>
      </div>
    );
  }

  const { bill, serviceChargeRate } = billData;

  return (
    <div className="space-y-6">
      <section className="rounded-3xl border border-[#9F783C]/30 bg-[#141210] p-6 shadow-lg">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#9F783C]/20 pb-4">
          <div>
            <p className="font-mono text-base font-bold text-[#E6C27A]">{bill.billNumber}</p>
            <p className="mt-0.5 text-xs text-[#ABA090]">
              Table {bill.tableNumber} · {formatIstDateTime(bill.createdAt)}
            </p>
          </div>
          <span
            className={`rounded-full border px-3 py-1 text-[11px] font-bold tracking-wider uppercase ${
              bill.status === 'PAID'
                ? 'border-emerald-400/45 bg-emerald-950/80 text-emerald-200'
                : 'border-amber-400/45 bg-amber-950/75 text-amber-100'
            }`}
          >
            {bill.status}
          </span>
        </div>

        <ul className="mt-4 divide-y divide-[#9F783C]/15 text-sm">
          {bill.items.map((it) => (
            <li key={it.id} className="flex justify-between gap-3 py-2.5">
              <span className="text-[#F5EFE6]">
                {it.quantity}× {it.name}
              </span>
              <span className="font-mono font-semibold text-[#E6C27A] tabular-nums">
                {formatInr(it.lineTotal)}
              </span>
            </li>
          ))}
        </ul>

        <div className="mt-4 space-y-1.5 border-t border-[#9F783C]/20 pt-4 text-xs text-[#CFC6B8]">
          <div className="flex justify-between">
            <span>Subtotal</span>
            <span className="font-mono tabular-nums">{formatInr(bill.subtotal)}</span>
          </div>
          {Number(bill.discount) > 0 && (
            <div className="flex justify-between text-red-200">
              <span>Discount {bill.discountReason ? `(${bill.discountReason})` : ''}</span>
              <span className="font-mono tabular-nums">−{formatInr(bill.discount)}</span>
            </div>
          )}
          {Number(bill.serviceCharge) > 0 && (
            <div className="flex justify-between">
              <span>Service Charge</span>
              <span className="font-mono tabular-nums">{formatInr(bill.serviceCharge)}</span>
            </div>
          )}
          <div className="flex justify-between">
            <span>CGST ({Number(bill.gstRate) / 2}%)</span>
            <span className="font-mono tabular-nums">{formatInr(bill.cgst)}</span>
          </div>
          <div className="flex justify-between">
            <span>SGST ({Number(bill.gstRate) / 2}%)</span>
            <span className="font-mono tabular-nums">{formatInr(bill.sgst)}</span>
          </div>
          <div className="flex justify-between pt-2 text-base font-bold text-[#F5EFE6]">
            <span>Grand Total</span>
            <span className="font-mono text-[#E6C27A] tabular-nums">{formatInr(bill.total)}</span>
          </div>
        </div>

        {bill.status === 'PENDING' && Number(serviceChargeRate) > 0 && (
          <label
            htmlFor="guest-service-charge"
            className="mt-4 flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border border-[#D4AF63]/40 bg-[#090908] px-3.5 py-2.5 text-xs font-medium text-[#E6C27A]"
          >
            <input
              id="guest-service-charge"
              type="checkbox"
              checked={Boolean(bill.serviceChargeAccepted)}
              onChange={(e) => onServiceChargeConsent(e.target.checked)}
              className="h-4 w-4 accent-[#D4AF63]"
            />
            I explicitly agree to add optional {serviceChargeRate}% service charge (GST applies).
          </label>
        )}

        {bill.status === 'PENDING' ? (
          <p className="mt-5 rounded-xl border border-amber-400/35 bg-amber-950/60 px-4 py-3 text-center text-xs font-semibold text-amber-100">
            Please pay cash ({formatInr(bill.total)}) to your waiter or receptionist.
          </p>
        ) : (
          <div className="mt-5 space-y-3">
            {bill.payments?.[0] && (
              <div className="rounded-xl border border-emerald-400/35 bg-emerald-950/70 p-3.5 text-xs text-emerald-100">
                <p className="font-semibold">Paid by CASH ({bill.payments[0].referenceNumber})</p>
                <p className="mt-1">
                  Received: {formatInr(bill.payments[0].amountReceived)} · Change Returned:{' '}
                  {formatInr(bill.payments[0].changeReturned)}
                </p>
              </div>
            )}
            <button
              type="button"
              onClick={onDownloadReceipt}
              className="sc-btn-primary min-h-12 w-full px-5 py-3"
            >
              Download PDF Receipt
            </button>
          </div>
        )}
      </section>

      {bill.status === 'PAID' && (
        <section className="rounded-3xl border border-[#9F783C]/30 bg-[#141210] p-6 shadow-lg">
          {bill.feedbackSubmitted ? (
            <div className="text-center">
              <p className="font-serif text-3xl font-semibold text-emerald-200">
                Thank you for your feedback!
              </p>
              <p className="mt-1.5 text-sm text-[#CFC6B8]">
                We appreciate your visit to {restaurant.name}.
              </p>
            </div>
          ) : (
            <form onSubmit={onSubmitFeedback} className="space-y-4">
              <div>
                <h2 className="font-serif text-3xl font-semibold text-[#F5EFE6]">
                  How was your evening?
                </h2>
                <p className="text-xs text-[#ABA090]">Select a rating (1 to 5 stars)</p>
              </div>

              <div className="flex gap-2.5" role="group" aria-label="Star rating">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    aria-label={`Rate ${star} star${star === 1 ? '' : 's'}`}
                    aria-pressed={star <= feedbackRating}
                    onClick={() => onFeedbackRatingChange(star)}
                    className={`h-11 w-11 rounded-xl border text-lg font-bold transition ${
                      star <= feedbackRating
                        ? 'border-[#E6C27A] bg-[#241E15] text-[#E6C27A]'
                        : 'border-[#9F783C]/30 bg-[#090908] text-[#ABA090]'
                    }`}
                  >
                    ★
                  </button>
                ))}
              </div>

              <div>
                <label
                  htmlFor="guest-feedback-comment"
                  className="mb-1.5 block text-xs font-semibold tracking-[0.12em] text-[#CFC6B8] uppercase"
                >
                  Optional comment
                </label>
                <textarea
                  id="guest-feedback-comment"
                  rows={3}
                  maxLength={500}
                  value={feedbackComment}
                  onChange={(e) => onFeedbackCommentChange(e.target.value)}
                  placeholder="Share thoughts on the dishes or hospitality…"
                  className="w-full rounded-xl border border-[#9F783C]/35 bg-[#090908] px-3.5 py-2.5 text-sm text-[#F5EFE6] placeholder-[#ABA090] outline-none focus:border-[#E6C27A] focus:ring-2 focus:ring-[#D4AF63]/25"
                />
              </div>

              {feedbackError && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-400/45 bg-red-950/75 px-3.5 py-2.5 text-xs font-medium text-red-100"
                >
                  {feedbackError}
                </div>
              )}

              <button
                type="submit"
                disabled={feedbackBusy}
                className="inline-flex min-h-11 w-full items-center justify-center rounded-full bg-emerald-700 px-5 py-2.5 text-xs font-semibold tracking-[0.16em] text-white uppercase transition hover:bg-emerald-600 disabled:opacity-60"
              >
                {feedbackBusy ? 'Submitting…' : 'Submit Feedback'}
              </button>
            </form>
          )}
        </section>
      )}
    </div>
  );
}
