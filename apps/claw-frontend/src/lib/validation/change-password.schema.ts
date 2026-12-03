import { z } from 'zod';

// Every message is an i18n KEY, rendered through t() by ChangePasswordCard.
export const changePasswordSchema = z
  .object({
    currentPassword: z
      .string()
      .min(1, 'settings.currentPasswordRequired')
      .max(128, 'auth.signup.passwordTooLong'),
    newPassword: z
      .string()
      .min(8, 'auth.signup.passwordTooShort')
      .max(128, 'auth.signup.passwordTooLong')
      .regex(/[A-Z]/, 'auth.signup.passwordNeedsUppercase')
      .regex(/[a-z]/, 'auth.signup.passwordNeedsLowercase')
      .regex(/\d/, 'auth.signup.passwordNeedsNumber'),
    confirmPassword: z.string().min(1, 'auth.signup.confirmPasswordRequired'),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: 'auth.signup.passwordsDoNotMatch',
    path: ['confirmPassword'],
  });

export type ChangePasswordFormValues = z.infer<typeof changePasswordSchema>;
