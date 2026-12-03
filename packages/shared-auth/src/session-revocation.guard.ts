import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { type UserAccessTokenPayload } from '@claw/shared-types';
import { verifyAccessToken, verifyUserAccessToken } from '@claw/shared-utilities';

import { IS_PUBLIC_KEY } from './decorators';
import { PasswordChangeRequiredException } from './password-change-required.exception';
import { PASSWORD_CHANGE_ALLOWED_KEY } from './password-change.constants';
import { readUserToken } from './request-token';
import { type TokenCarrier } from './request-token.types';
import {
  isPasswordChangeRequiredForUser,
  isPasswordChangeSatisfied,
  isSessionRevoked,
} from './session-revocation';

/**
 * What a signed token cannot say on its own: whether its session was revoked (TD-033), and
 * whether its account still has to change its password (ADR-265).
 *
 * A signed token is not read from the database, so after a logout — or after
 * a family was revoked for token theft — it kept working for up to
 * `JWT_ACCESS_EXPIRY`. auth-service now writes every revoked session to Redis
 * with that same lifetime, and this asks.
 *
 * It is a **second** global guard, registered after each service's own
 * AuthGuard, because thirteen services carry their own copy of that guard and
 * none of them reads `sessionId`. One guard registered once per service is
 * the whole change; the copies stay as they are.
 *
 * It only ever refuses. Anything it cannot read — no token, a token it cannot
 * verify, no `JWT_SECRET` — it passes through, because the service's own
 * AuthGuard has already decided that case.
 */
@Injectable()
export class SessionRevocationGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (this.hasFlag(IS_PUBLIC_KEY, context)) {
      return true;
    }

    const token = readUserToken(context.switchToHttp().getRequest<TokenCarrier>());
    const secret = process.env['JWT_SECRET'];
    if (!token || !secret) {
      return true;
    }

    const claims = this.readUserClaims(token, secret);
    if (claims === null) {
      await this.assertSubjectHasNoPendingChange(token, secret, context);
      return true;
    }

    if (await isSessionRevoked(claims.sessionId)) {
      throw new UnauthorizedException('Session revoked');
    }
    if (
      claims.mustChangePassword === true &&
      !this.hasFlag(PASSWORD_CHANGE_ALLOWED_KEY, context) &&
      !(await isPasswordChangeSatisfied(claims.sessionId))
    ) {
      throw new PasswordChangeRequiredException();
    }
    return true;
  }

  private hasFlag(key: string, context: ExecutionContext): boolean {
    return (
      this.reflector.getAllAndOverride<boolean>(key, [context.getHandler(), context.getClass()]) ===
      true
    );
  }

  private readUserClaims(token: string, secret: string): UserAccessTokenPayload | null {
    try {
      return verifyUserAccessToken(token, secret);
    } catch {
      return null;
    }
  }

  /**
   * Several services verify a bearer by signature only, so any other token signed with
   * `JWT_SECRET` is accepted there as its subject. Agent device tokens were (they now have
   * their own key, ADR-269; ones issued before that live until expiry). No claim, so ask by user.
   */
  private async assertSubjectHasNoPendingChange(
    token: string,
    secret: string,
    context: ExecutionContext,
  ): Promise<void> {
    let subject: unknown;
    try {
      subject = verifyAccessToken<{ sub?: unknown }>(token, secret).sub;
    } catch {
      return;
    }
    if (
      typeof subject === 'string' &&
      !this.hasFlag(PASSWORD_CHANGE_ALLOWED_KEY, context) &&
      (await isPasswordChangeRequiredForUser(subject))
    ) {
      throw new PasswordChangeRequiredException();
    }
  }
}
