import { z } from 'zod';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-\d{2}$/;
const TIME_OR_ISO_RE = /^(\d{2}:\d{2}(:\d{2})?|\d{4}-\d{2}-\d{2}T.+)$/;

export const ATTENDANCE_STATUSES = ['PRESENT', 'ABSENT', 'LATE', 'HALF_DAY', 'ON_LEAVE'];

function isValidCalendarDate(dateStr) {
  if (!DATE_RE.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export const dateStrSchema = z
  .string()
  .trim()
  .refine(isValidCalendarDate, 'Date must be a valid YYYY-MM-DD calendar date.');

export const monthStrSchema = z
  .string()
  .trim()
  .refine((v) => {
    if (!MONTH_RE.test(v)) return false;
    const [, m] = v.split('-').map(Number);
    return m >= 1 && m <= 12;
  }, 'Month must be in YYYY-MM format.');

const optionalTimeOrIso = z
  .string()
  .trim()
  .refine((v) => TIME_OR_ISO_RE.test(v), 'Time must be HH:mm (IST) or an ISO timestamp.')
  .nullable()
  .optional();

export const markAttendanceSchema = z
  .object({
    userId: z.coerce.number().int().positive('Valid staff member ID is required.'),
    date: dateStrSchema.optional(),
    status: z.enum(ATTENDANCE_STATUSES, {
      required_error: 'Status must be PRESENT, ABSENT, LATE, HALF_DAY, or ON_LEAVE.',
    }),
    checkInAt: optionalTimeOrIso,
    checkOutAt: optionalTimeOrIso,
  })
  .strict();

export const checkInSchema = z
  .object({
    userId: z.coerce.number().int().positive('Valid staff member ID is required.'),
    date: dateStrSchema.optional(),
    checkInAt: optionalTimeOrIso,
  })
  .strict();

export const checkOutSchema = z
  .object({
    userId: z.coerce.number().int().positive('Valid staff member ID is required.'),
    date: dateStrSchema.optional(),
    checkOutAt: optionalTimeOrIso,
  })
  .strict();

export const correctAttendanceSchema = z
  .object({
    status: z.enum(ATTENDANCE_STATUSES).optional(),
    checkInAt: optionalTimeOrIso,
    checkOutAt: optionalTimeOrIso,
    reason: z
      .string({ required_error: 'Correction reason is required.' })
      .trim()
      .min(5, 'Correction reason must be at least 5 characters.')
      .max(500, 'Correction reason must be at most 500 characters.'),
  })
  .strict();

export const attendanceTodayQuerySchema = z.object({
  date: dateStrSchema.optional(),
  role: z.enum(['WAITER', 'CHEF', 'RECEPTIONIST', 'OWNER']).optional(),
  search: z.string().trim().max(80).optional(),
  missingCheckoutOnly: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});

export const attendanceHistoryQuerySchema = z.object({
  date: dateStrSchema.optional(),
  month: monthStrSchema.optional(),
  userId: z.coerce.number().int().positive().optional(),
  status: z.enum(ATTENDANCE_STATUSES).optional(),
  missingCheckoutOnly: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  limit: z.coerce.number().int().min(1).max(200).optional().default(100),
});

export const attendanceSummaryQuerySchema = z.object({
  month: monthStrSchema.optional(),
});

export const transferSessionSchema = z
  .object({
    targetTableId: z.coerce
      .number({ required_error: 'Target table ID is required.' })
      .int()
      .positive('Select a valid target table.'),
    reason: z.string().trim().max(300, 'Reason must be at most 300 characters.').optional(),
  })
  .strict();

export const staffCancelOrderSchema = z
  .object({
    reason: z
      .string({ required_error: 'Cancellation reason is required.' })
      .trim()
      .min(3, 'Cancellation reason must be at least 3 characters.')
      .max(500, 'Cancellation reason must be at most 500 characters.'),
  })
  .strict();

