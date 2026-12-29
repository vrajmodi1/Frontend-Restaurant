import { z } from 'zod';

const orderItemInputSchema = z
  .object({
    menuItemId: z.coerce
      .number({ required_error: 'menuItemId is required.' })
      .int('menuItemId must be a whole number.')
      .positive('menuItemId must be positive.'),
    quantity: z.coerce
      .number({ required_error: 'Quantity is required.' })
      .int('Quantity must be a whole number.')
      .min(1, 'Quantity must be at least 1.')
      .max(50, 'Maximum quantity per item is 50.'),
    notes: z
      .string()
      .trim()
      .max(250, 'Cooking instructions must be at most 250 characters.')
      .nullable()
      .optional(),
  })
  .strict(); // Rejects any client-tampered price, unitPrice, taxRate, discount, or total!

export const placeOrderSchema = z
  .object({
    items: z
      .array(orderItemInputSchema, { required_error: 'Order items are required.' })
      .min(1, 'Add at least one dish to your order.')
      .max(50, 'Too many items in a single order.'),
    notes: z
      .string()
      .trim()
      .max(300, 'Order notes must be at most 300 characters.')
      .nullable()
      .optional(),
    idempotencyKey: z
      .string()
      .trim()
      .min(8, 'idempotencyKey must be at least 8 characters.')
      .max(128, 'idempotencyKey must be at most 128 characters.')
      .regex(/^[A-Za-z0-9._:-]+$/, 'idempotencyKey contains invalid characters.')
      .optional(),
  })
  .strict(); // Rejects any client-injected price, gst, total, status, sessionId, etc.

export const cancelGuestOrderSchema = z
  .object({
    reason: z
      .string({ required_error: 'Please provide a reason for cancellation.' })
      .trim()
      .min(3, 'Cancellation reason must be at least 3 characters.')
      .max(300, 'Cancellation reason must be at most 300 characters.'),
  })
  .strict();

export const rejectOrderSchema = cancelGuestOrderSchema;

export const waiterCallSchema = z
  .object({
    note: z
      .string()
      .trim()
      .max(200, 'Message must be at most 200 characters.')
      .optional()
      .nullable(),
  })
  .strict();

