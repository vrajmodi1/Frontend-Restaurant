import { z } from 'zod';
import { AppError } from './AppError.js';

const priceRegex = /^\d{1,7}(\.\d{1,2})?$/;

const priceField = z
  .union([z.string(), z.number()])
  .transform((val) => String(val).trim())
  .refine((val) => priceRegex.test(val), {
    message: 'Price must be a positive INR amount with at most 2 decimal places.',
  })
  .refine((val) => Number(val) > 0 && Number(val) <= 100000, {
    message: 'Price must be greater than 0.00 and at most 100000.00 INR.',
  })
  .transform((val) => {
    const [whole, frac = ''] = val.split('.');
    return `${whole}.${frac.padEnd(2, '0')}`;
  });

const optionalImageUrl = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((val) => {
    if (val === null || val === undefined) return null;
    const trimmed = val.trim();
    return trimmed === '' ? null : trimmed;
  })
  .refine(
    (val) => {
      if (val === null) return true;
      if (val.startsWith('/')) return !val.startsWith('//');
      try {
        const parsed = new URL(val);
        return parsed.protocol === 'https:' || parsed.protocol === 'http:';
      } catch {
        return false;
      }
    },
    { message: 'Image URL must be a valid http(s) URL or relative path.' }
  )
  .refine((val) => val === null || val.length <= 500, {
    message: 'Image URL must be at most 500 characters.',
  });

export const createCategorySchema = z.object({
  name: z
    .string({ required_error: 'Category name is required.' })
    .trim()
    .min(2, 'Category name must be at least 2 characters.')
    .max(100, 'Category name must be at most 100 characters.'),
  description: z
    .string()
    .trim()
    .max(1000, 'Description must be at most 1000 characters.')
    .optional()
    .nullable(),
  sortOrder: z.coerce
    .number()
    .int('Display order must be a whole number.')
    .min(0, 'Display order cannot be negative.')
    .max(9999, 'Display order is too large.')
    .default(0),
});

export const updateCategorySchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Category name must be at least 2 characters.')
      .max(100, 'Category name must be at most 100 characters.')
      .optional(),
    description: z
      .string()
      .trim()
      .max(1000, 'Description must be at most 1000 characters.')
      .nullable()
      .optional(),
    sortOrder: z.coerce
      .number()
      .int('Display order must be a whole number.')
      .min(0, 'Display order cannot be negative.')
      .max(9999, 'Display order is too large.')
      .optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Provide at least one field to update.',
  });

export const statusSchema = z.object({
  active: z.boolean({ required_error: 'active (boolean) is required.' }),
});

export const availabilitySchema = z.object({
  available: z.boolean({ required_error: 'available (boolean) is required.' }),
});

export const createMenuItemSchema = z.object({
  categoryId: z.coerce
    .number({ required_error: 'Category is required.' })
    .int()
    .positive('Select a valid category.'),
  name: z
    .string({ required_error: 'Dish name is required.' })
    .trim()
    .min(2, 'Dish name must be at least 2 characters.')
    .max(150, 'Dish name must be at most 150 characters.'),
  description: z
    .string()
    .trim()
    .max(1000, 'Description must be at most 1000 characters.')
    .nullable()
    .optional(),
  price: priceField,
  isVeg: z.boolean({ required_error: 'Veg / Non-veg classification is required.' }),
  imageUrl: optionalImageUrl.optional(),
  available: z.boolean().default(true),
});

export const updateMenuItemSchema = z
  .object({
    categoryId: z.coerce.number().int().positive('Select a valid category.').optional(),
    name: z
      .string()
      .trim()
      .min(2, 'Dish name must be at least 2 characters.')
      .max(150, 'Dish name must be at most 150 characters.')
      .optional(),
    description: z
      .string()
      .trim()
      .max(1000, 'Description must be at most 1000 characters.')
      .nullable()
      .optional(),
    price: priceField.optional(),
    isVeg: z.boolean().optional(),
    imageUrl: optionalImageUrl.optional(),
    available: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Provide at least one field to update.',
  });

const optionalBooleanQuery = z
  .enum(['true', 'false'])
  .transform((v) => v === 'true')
  .optional();

const optionalPriceQuery = z
  .string()
  .trim()
  .refine((v) => v === '' || /^\d{1,7}(\.\d{1,2})?$/.test(v), {
    message: 'Price filter must be a valid non-negative number.',
  })
  .transform((v) => (v === '' ? undefined : v))
  .optional();

export const menuListQuerySchema = z
  .object({
    search: z.string().trim().max(100).optional(),
    categoryId: z.coerce.number().int().positive().optional(),
    isVeg: optionalBooleanQuery,
    available: optionalBooleanQuery,
    active: optionalBooleanQuery,
    includeInactive: optionalBooleanQuery,
    minPrice: optionalPriceQuery,
    maxPrice: optionalPriceQuery,
    sortBy: z.enum(['name', 'price', 'category', 'popular']).default('name'),
    sortOrder: z.enum(['asc', 'desc']).default('asc'),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .refine(
    (q) =>
      q.minPrice === undefined ||
      q.maxPrice === undefined ||
      Number(q.minPrice) <= Number(q.maxPrice),
    { message: 'minPrice cannot be greater than maxPrice.', path: ['minPrice'] }
  );

export function parsePositiveIntId(raw, label = 'ID') {
  if (!/^\d+$/.test(String(raw))) {
    throw new AppError(`Invalid ${label}.`, 400, 'INVALID_ID');
  }
  const num = Number(raw);
  if (!Number.isSafeInteger(num) || num <= 0) {
    throw new AppError(`Invalid ${label}.`, 400, 'INVALID_ID');
  }
  return num;
}

export function validateQuery(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.query);
    if (!result.success) {
      const details = result.error.issues.map((issue) => ({
        field: issue.path.join('.') || 'query',
        message: issue.message,
      }));
      return res.status(400).json({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: details[0]?.message || 'Invalid query parameters.',
          details,
        },
      });
    }
    req.validatedQuery = result.data;
    return next();
  };
}

