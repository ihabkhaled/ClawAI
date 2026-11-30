import { type ClientSurface } from '@claw/shared-types';
import { type UserRole } from '../enums';

export interface JwtPayload {
  sub: string;
  email: string;
  role: UserRole;
  tokenKind: 'user';
  sessionId: string;
  clientSurface?: ClientSurface;
  iat?: number;
  exp?: number;
}
