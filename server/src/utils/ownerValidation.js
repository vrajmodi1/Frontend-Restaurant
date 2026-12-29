import { z } from 'zod';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const FSSAI_RE = /^\d{14}$/;
const PHONE_RE = /^\+?[\d\s()-]{7,20}$/;
const PCT_RE = /^\d{1,2}(\.\d{1,2})?$/;

function isValidCalendarDate(dateStr) {
  if (!DATE_RE.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

const dateString = z
  .string()
  .trim()
  .refine(isValidCalendarDate, 'Date must be a valid YYYY-MM-DD calendar date.');

export const PERIOD_VALUES = ['1m', '3m', '6m', '12m'];
export const REPORT_TYPES = [
  'revenue',
  'monthly-sales',
  'dishes',
  'busy-hours',
  'waiter-performance',
  'feedback',
];

export const ownerPeriodQuerySchema = z.object({
  period: z.enum(PERIOD_VALUES).optional().default('3m'),
});

export const ownerReportQuerySchema = z
  .object({
    period: z.enum(PERIOD_VALUES).optional().default('3m'),
    startDate: dateString.optional(),
    endDate: dateString.optional(),
  })
  .refine(
    (q) => (!q.startDate && !q.endDate) || (Boolean(q.startDate) && Boolean(q.endDate)),
    { message: 'Provide both startDate and endDate when using a custom range.' }
  )
  .refine((q) => !q.startDate || !q.endDate || q.startDate <= q.endDate, {
    message: 'startDate must be on or before endDate.',
  });

const pctField = (maxVal, label) =>
  z
    .union([z.string(), z.number()])
    .transform((v) => String(v).trim())
    .refine((v) => PCT_RE.test(v), `${label} must be a non-negative percentage with up to 2 decimal places.`)
    .refine((v) => Number(v) >= 0 && Number(v) <= maxVal, `${label} must be between 0% and ${maxVal}%.`)
    .transform((v) => {
      const [whole, frac = ''] = v.split('.');
      return `${whole}.${frac.padEnd(2, '0')}`;
    });

export const updateSettingsSchema = z
  .object({
    restaurantName: z.string().trim().min(2, 'Restaurant name must be at least 2 characters.').max(150).optional(),
    address: z.string().trim().min(5, 'Address must be at least 5 characters.').max(500).optional(),
    contactPhone: z
      .string()
      .trim()
      .refine((v) => v === '' || PHONE_RE.test(v), 'Enter a valid contact phone number.')
      .transform((v) => (v === '' ? null : v))
      .nullable()
      .optional(),
    contactEmail: z
      .string()
      .trim()
      .refine(
        (v) => v === '' || z.string().email().safeParse(v).success,
        'Enter a valid contact email address.'
      )
      .transform((v) => (v === '' ? null : v))
      .nullable()
      .optional(),
    gstin: z
      .string()
      .trim()
      .transform((v) => v.toUpperCase())
      .refine((v) => GSTIN_RE.test(v), 'GSTIN must be a valid 15-character Indian GSTIN.')
      .optional(),
    fssaiNumber: z
      .string()
      .trim()
      .refine((v) => FSSAI_RE.test(v), 'FSSAI registration number must be 14 digits.')
      .optional(),
    timings: z
      .string()
      .trim()
      .max(200)
      .transform((v) => (v === '' ? null : v))
      .nullable()
      .optional(),
    gstRate: pctField(28, 'GST rate').optional(),
    serviceChargeRate: pctField(25, 'Service charge rate').optional(),
    policies: z.string().trim().min(10, 'Policies must be at least 10 characters.').max(4000).optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Provide at least one setting to update.',
  });

export const auditLogQuerySchema = z
  .object({
    startDate: dateString.optional(),
    endDate: dateString.optional(),
    userId: z.coerce.number().int().positive().optional(),
    action: z.string().trim().max(100).optional(),
    entity: z.string().trim().max(100).optional(),
    page: z.coerce.number().int().min(1).optional().default(1),
    limit: z.coerce.number().int().min(1).max(100).optional().default(25),
  })
  .refine((q) => !q.startDate || !q.endDate || q.startDate <= q.endDate, {
    message: 'startDate must be on or before endDate.',
  });

