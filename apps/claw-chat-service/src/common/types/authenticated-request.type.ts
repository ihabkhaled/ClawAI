import { type ClientSurface } from '@claw/shared-types';
import { type Request } from 'express';
import { type UserRole } from '../enums';

export interface AuthenticatedUser {
  id: string;
  email: string;
  role: UserRole;
  /** Which app (from the signed claim). Analytics only; absent reads as UNKNOWN. */
  clientSurface?: ClientSurface;
  expiresAtEpochSeconds?: number;
}

export interface AuthenticatedRequest extends Request {
  user: AuthenticatedUser;
}
