import { Permission } from '@claw/shared-types';

/** Every `ADMIN_*` permission is administrator authority: giving it away needs the super administrator. */
export const ADMIN_CLASS_PERMISSION_PREFIX = 'ADMIN_';

/** Administrator authority whose name does not carry the prefix. */
export const ADMIN_CLASS_PERMISSIONS_WITHOUT_PREFIX: readonly string[] = [Permission.PLUGINS_ADMIN];
