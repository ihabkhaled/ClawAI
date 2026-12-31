import { type CanActivate, type ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

/** Stands in for the JWT guard: `Bearer <user id>:<role>`, and like it lets only a public route pass without. */
export class FakeUserGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{
      headers: Record<string, string | undefined>;
      user?: { id: string; role: string };
    }>();
    const bearer = request.headers['authorization']?.slice('Bearer '.length);
    if (bearer !== undefined) {
      const [id = '', role = ''] = bearer.split(':');
      request.user = { id, role };
      return true;
    }
    const isPublic = new Reflector().getAllAndOverride<boolean>('isPublic', [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }
    throw new UnauthorizedException();
  }
}
