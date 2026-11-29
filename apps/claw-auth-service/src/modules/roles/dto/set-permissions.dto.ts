import { z } from 'zod';
import { Permission } from '@claw/shared-types';

import { ROLE_PERMISSIONS_MAX } from '../constants/role-permissions.constants';

export const setPermissionsSchema = z.object({
  permissions: z.array(z.nativeEnum(Permission)).max(ROLE_PERMISSIONS_MAX),
});

export type SetPermissionsDto = z.infer<typeof setPermissionsSchema>;
