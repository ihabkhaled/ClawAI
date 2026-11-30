import { type Request } from 'express';
import { type ClientSurface } from '@claw/shared-types';

import { type UserRole } from '../enums';

export interface AuthenticatedUser {
  id: string;
  email: string;
  role: UserRole;
  clientSurface?: ClientSurface;
}

export interface AuthenticatedRequest extends Request {
  user: AuthenticatedUser;
}
