import { z } from 'zod';

const phoneRegex = /^\+?\d[\d\s-]{6,18}\d$/;

export const createTableSchema = z.object({
  number: z.coerce
    .number({ required_error: 'Table number is required.' })
    .int('Table number must be a whole number.')
    .min(1, 'Table number must be at least 1.')
    .max(999, 'Table number must be at most 999.'),
  label: z
    .string()
    .trim()
    .max(80, 'Table label must be at most 80 characters.')
    .nullable()
    .optional(),
  seats: z.coerce
    .number({ required_error: 'Seating capacity is required.' })
    .int('Capacity must be a whole number.')
    .min(1, 'Capacity must be at least 1 seat.')
    .max(30, 'Capacity must be at most 30 seats.'),
});

export const updateTableSchema = z
  .object({
    number: z.coerce.number().int().min(1).max(999).optional(),
    label: z.string().trim().max(80).nullable().optional(),
    seats: z.coerce.number().int().min(1).max(30).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Provide at least one field to update.',
  });

export const tableStatusSchema = z.object({
  active: z.boolean({ required_error: 'active (boolean) is required.' }),
});

export const tableListQuerySchema = z.object({
  search: z.string().trim().max(80).optional(),
  status: z.enum(['AVAILABLE', 'OCCUPIED', 'INACTIVE']).optional(),
  includeInactive: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  pendingWaiterOnly: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});

export const openSessionSchema = z.object({
  qrToken: z
    .string({ required_error: 'QR token is required.' })
    .trim()
    .min(16, 'Invalid QR token.')
    .max(200, 'Invalid QR token.'),
  guestName: z
    .string({ required_error: 'Please enter your name.' })
    .trim()
    .min(2, 'Name must be at least 2 characters.')
    .max(120, 'Name must be at most 120 characters.'),
  guestPhone: z
    .string({ required_error: 'Please enter your phone number.' })
    .trim()
    .regex(phoneRegex, 'Enter a valid phone number (8–15 digits).')
    .transform((v) => v.replace(/[\s-]/g, ''))
    .refine((v) => {
      const digits = v.replace(/\D/g, '');
      return digits.length >= 8 && digits.length <= 15;
    }, 'Phone number must contain 8 to 15 digits.'),
});

export const assignWaiterSchema = z.object({
  waiterId: z.coerce
    .number({ required_error: 'Select a waiter.' })
    .int()
    .positive('Select a valid waiter.'),
});

export const closeSessionSchema = z.object({
  rotateQr: z.boolean().optional().default(false),
});

