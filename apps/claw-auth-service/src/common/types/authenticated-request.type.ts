import { type ClientSurface } from '@claw/shared-types';
import { type Request } from 'express';
import { type UserRole } from '../enums';

export interface AuthenticatedUser {
  id: string;
  email: string;
  role: UserRole;
  sessionId: string;
  /** Which app (from the signed session claim). Analytics only; absent reads as UNKNOWN. */
  clientSurface?: ClientSurface;
}

export interface AuthenticatedRequest extends Request {
  user: AuthenticatedUser;
}
