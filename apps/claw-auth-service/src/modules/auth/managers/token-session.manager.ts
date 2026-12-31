import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import { USER_TOKEN_KIND } from '@claw/shared-constants';
import { type ClientSurface, resolveClientSurface } from '@claw/shared-types';
import { hashBearerToken } from '@claw/shared-utilities';
import { signAccessToken, signRefreshToken } from '@common/utilities';
import { AppConfig } from '../../../app/config/app.config';
import { InvalidRefreshTokenException, SessionTerminatedException } from '../../../common/errors';
import { SOURCE_AUTH_REFRESH } from '../../abuse-defense/constants/abuse-defense.constants';
import { AbuseSignalCode } from '../../abuse-defense/enums/abuse-signal-code.enum';
import { AbuseSignalService } from '../../abuse-defense/services/abuse-signal.service';
import { SessionTerminationReason } from '../../sessions/enums/session-termination-reason.enum';
import { UserRole, UserStatus } from '../../../common/enums';
import {
  DEFAULT_ACCESS_TOKEN_TTL_SECONDS,
  DEFAULT_REFRESH_TOKEN_TTL_SECONDS,
  HEARTBEAT_ONLY_PRESENCE_KINDS,
  TOKEN_TYPE,
  UNKNOWN_SESSION_ORIGIN,
} from '../constants/token-session.constants';
import { AuthRepository } from '../repositories/auth.repository';
import { AccountBanGateService } from '../services/account-ban-gate.service';
import { authSettingsRegistry } from '../../tunable-settings/settings/auth.settings';
import { SessionRevocationCacheService } from '../services/session-revocation-cache.service';
import { UserPresenceService } from '../services/user-presence.service';
import type {
  EndedSession,
  SessionClient,
  SessionSeed,
  TokenPair,
  TokenSessionUser,
} from '../types/token-session.types';
import { expirySeconds } from '../utilities/expiry-seconds.utility';
import { originOf } from '../utilities/session-origin.utility';
import { isWithinReuseGrace } from '../utilities/refresh-reuse.utility';
import type { Session } from '../../../generated/prisma';

@Injectable()
export class TokenSessionManager {
  private readonly logger = new Logger(TokenSessionManager.name);

  constructor(
    private readonly authRepository: AuthRepository,
    private readonly revocationCache: SessionRevocationCacheService,
    private readonly banGate: AccountBanGateService,
    private readonly presence: UserPresenceService,
    private readonly abuse: AbuseSignalService,
    private readonly settings: CachedSettingsReader,
  ) {}

  /**
   * Revokes a family and tells every service, so an access token signed a
   * moment ago stops working now instead of at its expiry (TD-033).
   */
  private async revokeFamily(familyId: string, reason: SessionTerminationReason): Promise<void> {
    await this.revocationCache.revoke(
      await this.authRepository.revokeSessionFamily(familyId, reason),
    );
  }

  async issue(user: TokenSessionUser, client: SessionClient): Promise<TokenPair> {
    // Every sign-in path (password, VS Code, device) ends here, so a ban cannot be bypassed by choosing another one.
    await this.banGate.assertNotBanned(user);
    const tokens = await this.createSessionTokens(user, {
      familyId: randomUUID(),
      clientKind: client.kind,
      ...(client.name ? { clientName: client.name } : {}),
      persistent: client.persistent ?? true,
      origin: client.origin ?? UNKNOWN_SESSION_ORIGIN,
    });
    await this.markSeen(user.id, client.kind);
    return tokens;
  }

  async rotate(rawRefreshToken: string): Promise<TokenPair> {
    const config = AppConfig.get();
    const currentSession = await this.findByRefreshToken(rawRefreshToken);

    if (!currentSession) {
      throw new InvalidRefreshTokenException();
    }

    const now = new Date();
    if (currentSession.revokedAt || currentSession.expiresAt <= now) {
      // A refresh token of a login someone already closed keeps its reason; anything else presented
      // dead (an expired token replayed while a newer one lives) is treated as reuse.
      await this.revokeFamily(
        currentSession.familyId,
        this.reasonOf(currentSession) ?? SessionTerminationReason.TOKEN_REUSE,
      );
      // A ban closes the family first, so a banned user's refresh lands here. Say so with the
      // coded error (ADR-200) instead of the generic one; every other case stays generic.
      await this.rejectIfBanned(currentSession.userId);
      if (this.reasonOf(currentSession) !== null) {
        throw new SessionTerminatedException();
      }
      throw new InvalidRefreshTokenException();
    }

    // A replay after the grace window is treated as theft.
    if (
      currentSession.usedAt &&
      !isWithinReuseGrace(currentSession.usedAt, now, this.reuseGraceMs())
    ) {
      await this.revokeFamily(currentSession.familyId, SessionTerminationReason.TOKEN_REUSE);
      await this.flagTokenReuse(currentSession.userId);
      throw new InvalidRefreshTokenException();
    }

    const user = await this.authRepository.findUserById(currentSession.userId);
    if (user?.status !== UserStatus.ACTIVE) {
      await this.revokeFamily(
        currentSession.familyId,
        SessionTerminationReason.ACCOUNT_DEACTIVATED,
      );
      throw new InvalidRefreshTokenException();
    }

    // A banned account is refused here with the coded error and its whole family is closed (ADR-200).
    try {
      await this.banGate.assertNotBanned(user);
    } catch (error: unknown) {
      await this.revokeFamily(currentSession.familyId, SessionTerminationReason.ACCOUNT_BANNED);
      throw error;
    }
    await this.markSeen(user.id, currentSession.clientKind);

    if (currentSession.usedAt) {
      return this.issueSibling(user, currentSession);
    }

    const replacementRefreshToken = signRefreshToken();
    const refreshExpiresIn = this.refreshTtlSeconds(currentSession.persistent);
    const replacementId = randomUUID();
    const replacementSession = await this.authRepository.rotateSession({
      currentSessionId: currentSession.id,
      usedAt: now,
      replacement: {
        id: replacementId,
        userId: user.id,
        refreshTokenHash: this.hashRefreshToken(replacementRefreshToken, config.JWT_SECRET),
        familyId: currentSession.familyId,
        clientKind: currentSession.clientKind,
        ...(currentSession.clientName ? { clientName: currentSession.clientName } : {}),
        persistent: currentSession.persistent,
        // The login's origin belongs to the family: a refresh never overwrites it (ADR-204).
        ...originOf(currentSession),
        expiresAt: new Date(now.getTime() + refreshExpiresIn * 1000),
      },
    });
    if (!replacementSession) {
      return this.recoverLostRace(user, currentSession.id, currentSession.familyId);
    }
    await this.refuseIfEnded(currentSession);
    return this.createTokenPair(
      user,
      { id: replacementSession.id, client: resolveClientSurface(currentSession.clientKind) },
      replacementRefreshToken,
      refreshExpiresIn,
    );
  }

  /**
   * A logout (or any other ending) can land while this refresh is in flight. The parent is read again once the new
   * session exists: ended by then, the whole family ends, the new one included.
   */
  private async refuseIfEnded(parent: Session): Promise<void> {
    const latest = await this.authRepository.findSessionById(parent.id);
    if (!latest?.revokedAt) {
      return;
    }
    await this.revokeFamily(
      parent.familyId,
      this.reasonOf(latest) ?? SessionTerminationReason.TOKEN_REUSE,
    );
    throw new SessionTerminatedException();
  }

  /** A sign-in or a refresh says the person is on that app, unless the app also runs unattended. */
  private async markSeen(userId: string, kind: SessionSeed['clientKind']): Promise<void> {
    if (HEARTBEAT_ONLY_PRESENCE_KINDS.includes(kind)) return;
    await this.presence.touch(userId, resolveClientSurface(kind));
  }

  /** Throws ACCOUNT_BANNED when the account is banned right now; any other state returns quietly. */
  private async rejectIfBanned(userId: string): Promise<void> {
    const user = await this.authRepository.findUserById(userId);
    if (user) {
      await this.banGate.assertNotBanned(user);
    }
  }

  /** "Remember me" of the login this refresh token belongs to. An unknown token is never remembered. */
  async isPersistent(rawRefreshToken: string): Promise<boolean> {
    return (await this.findByRefreshToken(rawRefreshToken))?.persistent ?? false;
  }

  /**
   * Browser sign-out (ADR-279): the cookie names the login, so the whole family
   * ends, every tab's access token included. Null when nothing was open.
   */
  async revokeByRefreshToken(rawRefreshToken: string): Promise<EndedSession | null> {
    const session = await this.findByRefreshToken(rawRefreshToken);
    if (!session) {
      return null;
    }
    const ids = await this.authRepository.revokeSessionFamily(
      session.familyId,
      SessionTerminationReason.USER_LOGOUT,
    );
    if (ids.length === 0) {
      return null;
    }
    await this.revocationCache.revoke(ids);
    return { userId: session.userId, clientKind: session.clientKind };
  }

  /**
   * Sign-out of a bearer client: the whole login ends, as it does for the web cookie. Ending only this session
   * left the refresh token it was rotated from inside its reuse grace, and that token signed the login back in.
   */
  async revokeCurrent(userId: string, sessionId: string): Promise<void> {
    const session = await this.authRepository.findSessionById(sessionId);
    if (session?.userId === userId) {
      await this.revokeFamily(session.familyId, SessionTerminationReason.USER_LOGOUT);
    }
  }

  /**
   * Another rotation of the same token won the race a moment ago. That is two
   * tabs refreshing together, not theft, as long as the session is still live.
   */
  private async recoverLostRace(
    user: TokenSessionUser,
    sessionId: string,
    familyId: string,
  ): Promise<TokenPair> {
    const latest = await this.authRepository.findSessionById(sessionId);
    if (
      latest?.usedAt &&
      !latest.revokedAt &&
      isWithinReuseGrace(latest.usedAt, new Date(), this.reuseGraceMs())
    ) {
      return this.issueSibling(user, latest);
    }
    await this.revokeFamily(familyId, SessionTerminationReason.TOKEN_REUSE);
    await this.flagTokenReuse(user.id);
    throw new InvalidRefreshTokenException();
  }

  /**
   * A refresh token was replayed after rotation: the family is already revoked, so a thief holding
   * the old token is shut out. The account is flagged for an administrator and NEVER counted
   * towards a suspension: whoever replays a token is not the account's authenticated self, and
   * punishing the owner for a theft would punish the victim (ADR-233).
   */
  private async flagTokenReuse(userId: string): Promise<void> {
    await this.abuse.record({
      userId,
      code: AbuseSignalCode.TOKEN_REUSE,
      source: SOURCE_AUTH_REFRESH,
    });
  }

  /** A new token in the same family; whoever holds the first replacement keeps it. */
  private async issueSibling(user: TokenSessionUser, session: Session): Promise<TokenPair> {
    this.logger.log(
      `rotate: refresh token reused within ${String(this.reuseGraceMs())}ms; issued a sibling in family ${session.familyId}`,
    );
    const pair = await this.createSessionTokens(user, {
      familyId: session.familyId,
      clientKind: session.clientKind,
      ...(session.clientName ? { clientName: session.clientName } : {}),
      persistent: session.persistent,
      origin: originOf(session),
    });
    await this.refuseIfEnded(session);
    return pair;
  }

  private async createSessionTokens(user: TokenSessionUser, seed: SessionSeed): Promise<TokenPair> {
    const refreshToken = signRefreshToken();
    const config = AppConfig.get();
    const refreshExpiresIn = this.refreshTtlSeconds(seed.persistent);
    const session = await this.authRepository.createSession({
      userId: user.id,
      refreshTokenHash: this.hashRefreshToken(refreshToken, config.JWT_SECRET),
      familyId: seed.familyId,
      clientKind: seed.clientKind,
      ...(seed.clientName ? { clientName: seed.clientName } : {}),
      persistent: seed.persistent,
      ...seed.origin,
      expiresAt: new Date(Date.now() + refreshExpiresIn * 1000),
    });

    return this.createTokenPair(
      user,
      { id: session.id, client: resolveClientSurface(seed.clientKind) },
      refreshToken,
      refreshExpiresIn,
    );
  }

  /** The reason a session row was closed on purpose, or null when it was not (or is a legacy row). */
  private reasonOf(session: Session): SessionTerminationReason | null {
    return (
      Object.values(SessionTerminationReason).find((r) => r === session.terminationReason) ?? null
    );
  }

  private refreshTtlSeconds(persistent: boolean): number {
    return persistent
      ? expirySeconds(AppConfig.get().JWT_REFRESH_EXPIRY, DEFAULT_REFRESH_TOKEN_TTL_SECONDS)
      : this.settings.get(authSettingsRegistry.settings.sessionOnlyRefreshTtlSeconds);
  }

  /** The registry setting `auth.refreshReuseGraceMs`, read from the cached reader (default 30 s). */
  private reuseGraceMs(): number {
    return this.settings.get(authSettingsRegistry.settings.refreshReuseGraceMs);
  }

  private createTokenPair(
    user: TokenSessionUser,
    session: { id: string; client: ClientSurface },
    refreshToken: string,
    refreshExpiresIn: number,
  ): TokenPair {
    const config = AppConfig.get();
    const expiresIn = expirySeconds(config.JWT_ACCESS_EXPIRY, DEFAULT_ACCESS_TOKEN_TTL_SECONDS);
    const accessToken = signAccessToken(
      {
        sub: user.id,
        email: user.email,
        role: this.toUserRole(user.role),
        tokenKind: USER_TOKEN_KIND,
        sessionId: session.id,
        // Which app, from the session row. Analytics only: never read it for a
        // permission, a limit or a price (the client named itself).
        clientSurface: session.client,
        // Every service refuses such a token outside the password change itself (ADR-265).
        ...(user.mustChangePassword ? { mustChangePassword: true } : {}),
      },
      config.JWT_SECRET,
      expiresIn,
    );

    return {
      accessToken,
      refreshToken,
      expiresIn,
      refreshExpiresIn,
      tokenType: TOKEN_TYPE,
    };
  }

  private findByRefreshToken(rawRefreshToken: string): Promise<Session | null> {
    return this.authRepository.findSessionByRefreshTokenHash(
      this.hashRefreshToken(rawRefreshToken, AppConfig.get().JWT_SECRET),
    );
  }

  private hashRefreshToken(token: string, secret: string): string {
    return hashBearerToken(token, `refresh-token:${secret}`);
  }

  private toUserRole(role: string): UserRole {
    switch (role) {
      case UserRole.ADMIN:
        return UserRole.ADMIN;
      case UserRole.OPERATOR:
        return UserRole.OPERATOR;
      case UserRole.USER:
        return UserRole.USER;
      case UserRole.VIEWER:
        return UserRole.VIEWER;
      default:
        throw new InvalidRefreshTokenException();
    }
  }
}
