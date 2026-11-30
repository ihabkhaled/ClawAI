import { type ClientSurface } from '@claw/shared-types';

import { type UserRole } from '../enums';

export interface JwtPayload {
  sub: string;
  email: string;
  role: UserRole;
  clientSurface?: ClientSurface;
  iat?: number;
  exp?: number;
}
