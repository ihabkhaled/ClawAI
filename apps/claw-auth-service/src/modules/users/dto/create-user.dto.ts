import { z } from 'zod';
import { UserRole } from '../../../common/enums';
import {
  ROLE_ID_MAX_LENGTH,
  ROLE_ID_PATTERN,
  ROLE_SELECTION_NOT_BOTH_MESSAGE,
} from '../constants/user-admin.constants';

export const createUserSchema = z
  .object({
    email: z
      .string()
      .email('Invalid email address')
      .max(255, 'Email must be at most 255 characters'),
    username: z
      .string()
      .min(3, 'Username must be at least 3 characters')
      .max(32, 'Username must be at most 32 characters')
      .regex(
        /^[a-zA-Z0-9_-]+$/,
        'Username may only contain letters, numbers, hyphens, and underscores',
      ),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters')
      .max(128, 'Password must be at most 128 characters')
      .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
      .regex(/[a-z]/, 'Password must contain at least one lowercase letter')
      .regex(/[0-9]/, 'Password must contain at least one digit')
      .regex(/[^A-Za-z0-9]/, 'Password must contain at least one special character'),
    firstName: z.string().trim().min(1).max(64).optional(),
    lastName: z.string().trim().min(1).max(64).optional(),
    phone: z
      .string()
      .trim()
      .regex(/^\+[1-9]\d{6,14}$/)
      .optional(),
    // Neither means VIEWER (applied by the service); `roleId` is how a custom role is picked.
    role: z.nativeEnum(UserRole).optional(),
    roleId: z.string().trim().max(ROLE_ID_MAX_LENGTH).regex(ROLE_ID_PATTERN).optional(),
  })
  .refine((value) => value.role === undefined || value.roleId === undefined, {
    message: ROLE_SELECTION_NOT_BOTH_MESSAGE,
    path: ['roleId'],
  });

export type CreateUserDto = z.infer<typeof createUserSchema>;
