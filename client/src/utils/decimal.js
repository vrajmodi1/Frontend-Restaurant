/**
 * Exact BigInt-backed decimal string helpers for inventory quantities.
 * Avoids IEEE 754 floating-point precision drift in UI comparisons.
 */
export function getTodayIstDateString() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function parseScaledDecimalString(value, scale = 3) {
  if (value === undefined || value === null) return null;
  const str = String(value).trim();
  if (!str) return null;
  const match = str.match(/^([+-]?)(\d+)(?:\.(\d+))?$/);
  if (!match) return null;
  const sign = match[1] === '-' ? -1n : 1n;
  const whole = match[2];
  const fracRaw = match[3] || '';
  if (fracRaw.length > scale) {
    const extra = fracRaw.slice(scale);
    if (!/^0+$/.test(extra)) return null;
  }
  const frac = fracRaw.slice(0, scale).padEnd(scale, '0');
  const factor = 10n ** BigInt(scale);
  return sign * (BigInt(whole) * factor + BigInt(frac || '0'));
}

export function isValidDecimalString(value, scale = 3) {
  return parseScaledDecimalString(value, scale) !== null;
}

export function isPositiveDecimal(value, scale = 3) {
  const scaled = parseScaledDecimalString(value, scale);
  return scaled !== null && scaled > 0n;
}

export function isNonZeroDecimal(value, scale = 3) {
  const scaled = parseScaledDecimalString(value, scale);
  return scaled !== null && scaled !== 0n;
}

export function compareDecimalStrings(a, b, scale = 3) {
  const sa = parseScaledDecimalString(a, scale);
  const sb = parseScaledDecimalString(b, scale);
  if (sa === null || sb === null) return null;
  if (sa < sb) return -1;
  if (sa > sb) return 1;
  return 0;
}
