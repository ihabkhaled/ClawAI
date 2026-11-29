import { Permission } from '@claw/shared-types';

/**
 * The most permissions one role can hold: every permission there is. A fixed number (it was 100)
 * would start refusing a role that holds them all as soon as the catalogue grew past it.
 */
export const ROLE_PERMISSIONS_MAX = Object.values(Permission).length;
