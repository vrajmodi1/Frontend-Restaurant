import { formatInr, formatIstDateTime } from '../../utils/formatters.js';

const TIMELINE_STEPS = ['PENDING_APPROVAL', 'WAITING', 'PREPARING', 'READY', 'SERVED'];
const STEP_LABELS = {
  PENDING_APPROVAL: 'Pending',
  WAITING: 'Waiting',
  PREPARING: 'Preparing',
  READY: 'Ready',
  SERVED: 'Served',
};

const STATUS_STYLE = {
  PENDING_APPROVAL: 'border-amber-400/40 bg-amber-950/75 text-amber-100',
  WAITING: 'border-sky-400/40 bg-sky-950/75 text-sky-100',
  PREPARING: 'border-orange-400/40 bg-orange-950/75 text-orange-100',
  READY: 'border-emerald-400/45 bg-emerald-950/80 text-emerald-100',
  SERVED: 'border-[#9F783C]/40 bg-[#1E1A15] text-[#E6C27A]',
  CANCELLED: 'border-red-400/45 bg-red-950/80 text-red-100',
};

export default function GuestOrderCard({ order, onRequestCancel }) {
  const stepIdx = TIMELINE_STEPS.indexOf(order.status);

  return (
    <article className="rounded-3xl border border-[#9F783C]/30 bg-[#141210] p-6 shadow-lg">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-mono text-sm font-bold text-[#E6C27A]">{order.orderNumber}</p>
          <p className="mt-0.5 text-xs text-[#ABA090]">{formatIstDateTime(order.createdAt)}</p>
        </div>
        <span
          className={`rounded-full border px-3 py-1 text-[11px] font-semibold tracking-wider uppercase ${
            STATUS_STYLE[order.status] || 'border-[#9F783C]/35 bg-[#090908] text-[#F5EFE6]'
          }`}
        >
          {order.statusLabel}
        </span>
      </div>

      {order.status !== 'CANCELLED' ? (
        <div className="mt-5 grid grid-cols-5 gap-1.5" aria-label="Order progress">
          {TIMELINE_STEPS.map((st, idx) => (
            <div key={st} className="text-center">
              <div
                className={`h-1.5 rounded-full transition-colors ${
                  idx <= stepIdx ? 'bg-[#D4AF63]' : 'bg-white/10'
                }`}
              />
              <p
                className={`mt-1.5 text-[11px] leading-tight ${
                  idx <= stepIdx ? 'font-semibold text-[#E6C27A]' : 'text-[#ABA090]'
                }`}
              >
                {STEP_LABELS[st]}
              </p>
            </div>
          ))}
        </div>
      ) : (
        <div className="mt-4 rounded-xl border border-red-400/35 bg-red-950/60 px-3.5 py-2.5 text-xs font-medium text-red-100">
          Cancelled{order.cancelReason ? `: ${order.cancelReason}` : '.'}
        </div>
      )}

      <ul className="mt-5 divide-y divide-[#9F783C]/15 text-sm">
        {order.items.map((it) => (
          <li key={it.id} className="flex items-start justify-between gap-3 py-2.5">
            <div>
              <p className="font-medium text-[#F5EFE6]">
                {it.quantity}× {it.name}
              </p>
              {it.notes && <p className="text-xs text-[#ABA090] italic">Note: {it.notes}</p>}
            </div>
            <span className="shrink-0 font-mono font-semibold text-[#E6C27A] tabular-nums">
              {formatInr(it.lineTotal)}
            </span>
          </li>
        ))}
      </ul>

      <div className="mt-4 space-y-1.5 border-t border-[#9F783C]/20 pt-3.5 text-xs text-[#CFC6B8]">
        <div className="flex justify-between">
          <span>Subtotal</span>
          <span className="font-mono tabular-nums">{formatInr(order.totals.subtotal)}</span>
        </div>
        <div className="flex justify-between">
          <span>CGST ({Number(order.totals.gstRate) / 2}%)</span>
          <span className="font-mono tabular-nums">{formatInr(order.totals.cgst)}</span>
        </div>
        <div className="flex justify-between">
          <span>SGST ({Number(order.totals.gstRate) / 2}%)</span>
          <span className="font-mono tabular-nums">{formatInr(order.totals.sgst)}</span>
        </div>
        <div className="flex justify-between pt-2 text-sm font-bold text-[#F5EFE6]">
          <span>Grand Total</span>
          <span className="font-mono text-[#E6C27A] tabular-nums">
            {formatInr(order.totals.grandTotal)}
          </span>
        </div>
      </div>

      {order.canGuestCancel && (
        <div className="mt-4 flex justify-end">
          <button
            type="button"
            onClick={() => onRequestCancel(order)}
            className="inline-flex min-h-10 items-center rounded-full border border-red-400/45 bg-red-950/60 px-4 py-1.5 text-xs font-semibold text-red-100 transition hover:bg-red-900/70"
          >
            Cancel Order
          </button>
        </div>
      )}
    </article>
  );
}
