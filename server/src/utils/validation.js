import { z } from 'zod';

export const loginSchema = z.object({
  identifier: z
    .string({ required_error: 'Email or phone number is required.' })
    .trim()
    .min(3, 'Enter a valid email or phone number.')
    .max(191, 'Identifier is too long.'),
  password: z
    .string({ required_error: 'Password is required.' })
    .min(1, 'Password is required.')
    .max(128, 'Password is too long.'),
});

export const verifyTwoFactorLoginSchema = z
  .object({
    challengeToken: z.string().min(10, 'Invalid 2FA challenge token.'),
    code: z
      .string()
      .trim()
      .regex(/^\d{6}$/, 'Enter a 6-digit authenticator code.')
      .optional(),
    recoveryCode: z
      .string()
      .trim()
      .min(8, 'Enter a valid recovery code.')
      .max(20, 'Recovery code is too long.')
      .optional(),
  })
  .refine((data) => Boolean(data.code || data.recoveryCode), {
    message: 'Provide either a 6-digit authenticator code or a recovery code.',
    path: ['code'],
  });

export const enableTwoFactorSchema = z.object({
  code: z
    .string({ required_error: 'Authenticator code is required.' })
    .trim()
    .regex(/^\d{6}$/, 'Enter the 6-digit code from your authenticator app.'),
});

export const disableTwoFactorSchema = z.object({
  password: z.string().min(1, 'Current password is required.').max(128),
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Enter a valid 6-digit authenticator code.'),
});

export function validateBody(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      const details = result.error.issues.map((issue) => ({
        field: issue.path.join('.') || 'body',
        message: issue.message,
      }));
      return res.status(400).json({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: details[0]?.message || 'Invalid request input.',
          details,
        },
      });
    }
    req.validatedBody = result.data;
    return next();
  };
}

