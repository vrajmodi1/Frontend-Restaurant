/**
 * Exact integer-paise billing & GST calculation utility.
 * Never uses floating-point arithmetic for monetary totals.
 *
 * Indian standalone restaurant default:
 *   GST = 5.00% (CGST = 2.50%, SGST = 2.50%)
 *   Service charge = 0.00% (off by default; GST applies if charged with guest agreement)
 */

/**
 * Convert a decimal rupee string/number/Decimal to integer paise.
 * @param {string|number|import('../../generated/postgresql/index.js').Prisma.Decimal} value
 * @returns {number}
 */
export function toPaise(value) {
  const str = String(value).trim();
  if (!/^-?\d+(\.\d{1,2})?$/.test(str)) {
    throw new Error(`Invalid monetary value: "${str}"`);
  }
  const negative = str.startsWith('-');
  const abs = negative ? str.slice(1) : str;
  const [rupeesPart, paisePart = ''] = abs.split('.');
  const paise = Number(rupeesPart) * 100 + Number(paisePart.padEnd(2, '0'));
  return negative ? -paise : paise;
}

/**
 * Convert integer paise to a fixed 2-decimal rupee string (safe for Prisma Decimal).
 * @param {number} paise
 * @returns {string}
 */
export function fromPaise(paise) {
  const rounded = Math.round(paise);
  const negative = rounded < 0;
  const abs = Math.abs(rounded);
  const rupees = Math.floor(abs / 100);
  const rem = String(abs % 100).padStart(2, '0');
  return `${negative ? '-' : ''}${rupees}.${rem}`;
}

/**
 * Convert a percentage rate (e.g. "5.00") to integer basis points (e.g. 500).
 * @param {string|number|import('../../generated/postgresql/index.js').Prisma.Decimal} rate
 * @returns {number}
 */
export function toBasisPoints(rate) {
  const str = String(rate).trim();
  if (!/^\d+(\.\d{1,2})?$/.test(str)) {
    throw new Error(`Invalid percentage rate: "${str}"`);
  }
  const [whole, frac = ''] = str.split('.');
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'));
}

/**
 * Multiply integer paise by basis points and divide by 10000 using half-up integer rounding.
 * @param {number} paise
 * @param {number} bps
 * @returns {number}
 */
function applyRateBps(paise, bps) {
  return Math.floor((paise * bps + 5000) / 10000);
}

/**
 * Calculate a restaurant bill strictly on the server using integer paise arithmetic.
 *
 * @param {Object} params
 * @param {Array<{ unitPrice: string|number, quantity: number, taxRate?: string|number }>} params.items
 * @param {string|number} [params.discount='0.00']
 * @param {string|number} [params.gstRate='5.00']
 * @param {string|number} [params.serviceChargeRate='0.00']
 * @param {boolean} [params.serviceChargeAccepted=false]
 * @returns {{
 *   subtotal: string,
 *   discount: string,
 *   serviceCharge: string,
 *   cgst: string,
 *   sgst: string,
 *   total: string
 * }}
 */
export function calculateBillTotals({
  items,
  discount = '0.00',
  gstRate = '5.00',
  serviceChargeRate = '0.00',
  serviceChargeAccepted = false,
}) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error('Cannot calculate a bill with no items.');
  }

  let subtotalPaise = 0;
  for (const item of items) {
    if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
      throw new Error(`Invalid item quantity: ${item.quantity}`);
    }
    const unitPaise = toPaise(item.unitPrice);
    if (unitPaise < 0) {
      throw new Error(`Unit price cannot be negative: ${item.unitPrice}`);
    }
    subtotalPaise += unitPaise * item.quantity;
  }

  const discountPaise = toPaise(discount);
  if (discountPaise < 0 || discountPaise > subtotalPaise) {
    throw new Error('Discount must be between 0.00 and subtotal.');
  }

  const discountedSubtotalPaise = subtotalPaise - discountPaise;

  const scRateBps = serviceChargeAccepted ? toBasisPoints(serviceChargeRate) : 0;
  const serviceChargePaise = scRateBps > 0 ? applyRateBps(discountedSubtotalPaise, scRateBps) : 0;

  // Per PDF rule: GST applies to service charge if charged.
  const taxableBasePaise = discountedSubtotalPaise + serviceChargePaise;

  const gstRateBps = toBasisPoints(gstRate);
  const halfGstBps = Math.floor(gstRateBps / 2);
  const cgstPaise = applyRateBps(taxableBasePaise, halfGstBps);
  const sgstPaise = applyRateBps(taxableBasePaise, gstRateBps - halfGstBps);

  const totalPaise = taxableBasePaise + cgstPaise + sgstPaise;

  return {
    subtotal: fromPaise(subtotalPaise),
    discount: fromPaise(discountPaise),
    serviceCharge: fromPaise(serviceChargePaise),
    cgst: fromPaise(cgstPaise),
    sgst: fromPaise(sgstPaise),
    total: fromPaise(totalPaise),
  };
}

