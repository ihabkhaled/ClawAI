import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import {
  type AuthenticatedRequest,
  type AuthenticatedUser,
  type UserRole,
} from '@claw/shared-types';
import { PASSWORD_CHANGE_ALLOWED_KEY } from './password-change.constants';

export const IS_PUBLIC_KEY = 'isPublic';
export const Public = (): ReturnType<typeof SetMetadata> => SetMetadata(IS_PUBLIC_KEY, true);

/**
 * Opens a route to an account that still has to change its password (ADR-265). Everything else is
 * refused, so add it only to what changing the password, signing out or reading oneself needs.
 */
export const AllowDuringPasswordChange = (): ReturnType<typeof SetMetadata> =>
  SetMetadata(PASSWORD_CHANGE_ALLOWED_KEY, true);

export const ROLES_KEY = 'roles';
export const Roles = (...roles: UserRole[]): ReturnType<typeof SetMetadata> =>
  SetMetadata(ROLES_KEY, roles);

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedUser => {
    const request = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    return request.user;
  },
);
