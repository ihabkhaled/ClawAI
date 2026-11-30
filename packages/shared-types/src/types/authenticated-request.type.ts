import { type Request } from 'express';
import { type ClientSurface, type UserRole } from '../enums';

export interface AuthenticatedUser {
  id: string;
  email: string;
  role: UserRole;
  sessionId: string;
  /** Analytics only (see ClientSurface). Absent on an older token: read it as UNKNOWN. */
  clientSurface?: ClientSurface;
}

export interface AuthenticatedRequest extends Request {
  user: AuthenticatedUser;
}
