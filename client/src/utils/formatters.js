/**
 * Format a numeric value or decimal string as Indian Rupees (INR).
 */
export function formatInr(amount) {
  const num = Number(amount);
  if (!Number.isFinite(num)) return `₹${amount}`;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
}

/**
 * Format an ISO timestamp in Asia/Kolkata (IST).
 */
export function formatIstDateTime(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}
