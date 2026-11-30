import { type ClientSurface } from '@claw/shared-types';
import { type UserRole } from '../enums';

export interface JwtPayload {
  sub: string;
  email: string;
  role: UserRole;
  /** Which app (from the signed claim). Analytics only; absent reads as UNKNOWN. */
  clientSurface?: ClientSurface;
  iat?: number;
  exp?: number;
}
