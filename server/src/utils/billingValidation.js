import { z } from 'zod';

const moneyRegex = /^\d{1,7}(\.\d{1,2})?$/;

const optionalMoneyField = z
  .union([z.string(), z.number()])
  .transform((val) => String(val).trim())
  .refine((val) => moneyRegex.test(val), {
    message: 'Amount must be a non-negative INR value with at most 2 decimal places.',
  })
  .transform((val) => {
    const [whole, frac = ''] = val.split('.');
    return `${whole}.${frac.padEnd(2, '0')}`;
  });

const positiveMoneyField = optionalMoneyField.refine((val) => Number(val) > 0, {
  message: 'Amount must be greater than 0.00 INR.',
});

export const generateBillSchema = z
  .object({
    discount: optionalMoneyField.optional().default('0.00'),
    discountReason: z
      .string()
      .trim()
      .max(300, 'Discount reason must be at most 300 characters.')
      .nullable()
      .optional(),
    serviceChargeAccepted: z.boolean().optional().default(false),
  })
  .strict() // Rejects any client-supplied subtotal, cgst, sgst, total, billNumber, or gstRate!
  .refine(
    (data) =>
      Number(data.discount) === 0 ||
      Boolean(data.discountReason && data.discountReason.trim().length >= 3),
    {
      message: 'A reason (at least 3 characters) is required when applying a discount.',
      path: ['discountReason'],
    }
  );

export const serviceChargeConsentSchema = z
  .object({
    accepted: z.boolean({ required_error: 'accepted (boolean) is required.' }),
  })
  .strict();

export const recordCashPaymentSchema = z
  .object({
    method: z
      .literal('CASH', {
        errorMap: () => ({ message: 'Only CASH payments are supported in this version.' }),
      })
      .default('CASH'),
    amountReceived: positiveMoneyField,
    idempotencyKey: z
      .string()
      .trim()
      .min(8, 'idempotencyKey must be at least 8 characters.')
      .max(128, 'idempotencyKey must be at most 128 characters.')
      .regex(/^[A-Za-z0-9._:-]+$/, 'idempotencyKey contains invalid characters.')
      .optional(),
  })
  .strict();

export const submitFeedbackSchema = z
  .object({
    rating: z.coerce
      .number({ required_error: 'Rating is required.' })
      .int('Rating must be a whole number from 1 to 5.')
      .min(1, 'Rating must be at least 1.')
      .max(5, 'Rating cannot exceed 5.'),
    comment: z
      .string()
      .trim()
      .max(500, 'Comment must be at most 500 characters.')
      .nullable()
      .optional(),
  })
  .strict();

