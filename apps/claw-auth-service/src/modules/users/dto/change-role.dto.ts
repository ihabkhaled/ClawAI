import { z } from 'zod';
import { UserRole } from '../../../common/enums';
import {
  ROLE_ID_MAX_LENGTH,
  ROLE_ID_PATTERN,
  ROLE_SELECTION_EXACTLY_ONE_MESSAGE,
} from '../constants/user-admin.constants';
import { type RoleSelection } from '../types/user-role.types';

/** Exactly one of a built-in role (`role`) or any role by id (`roleId`, how a custom role is picked). */
export const changeRoleSchema = z
  .object({
    role: z.nativeEnum(UserRole).optional(),
    roleId: z.string().trim().max(ROLE_ID_MAX_LENGTH).regex(ROLE_ID_PATTERN).optional(),
  })
  .refine((value) => (value.role === undefined) !== (value.roleId === undefined), {
    message: ROLE_SELECTION_EXACTLY_ONE_MESSAGE,
    path: ['roleId'],
  })
  .transform((value): RoleSelection =>
    value.roleId === undefined ? { role: value.role as UserRole } : { roleId: value.roleId },
  );

export type ChangeRoleDto = z.infer<typeof changeRoleSchema>;
