import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { seedUser } from '../../../../infrastructure/database/prisma/__tests__/support/spec-factories.helper';
import { type PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { SessionTerminationReason } from '../../../sessions/enums/session-termination-reason.enum';
import { EMAIL_CHANGE_OTP_MAX_ATTEMPTS } from '../../constants/email-change.constants';
import { EmailChangeStage } from '../../enums/email-change-stage.enum';
import { AuthRepository } from '../auth.repository';
import { DeviceAuthorizationRepository } from '../device-authorization.repository';
import { EmailChangeRepository } from '../email-change.repository';
import { EmailVerificationRepository } from '../email-verification.repository';
import { PasswordResetRepository } from '../password-reset.repository';

const HOUR = 3_600_000;
const soon = (): Date => new Date(Date.now() + HOUR);
const past = (): Date => new Date(Date.now() - HOUR);

describe.skipIf(!specDatabaseUrl)('auth repositories on PostgreSQL', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;
  let auth: AuthRepository;

  beforeAll(() => {
    const database = connectSpecDatabase();
    prisma = database.prisma;
    close = database.close;
    auth = new AuthRepository(prisma);
  });

  afterAll(async () => close());

  const session = (userId: string, familyId: string, expiresAt = soon()) =>
    auth.createSession({ userId, familyId, refreshTokenHash: randomUUID(), expiresAt });

  describe('AuthRepository', () => {
    it('finds a user by every key and deletes it once', async () => {
      const user = await auth.createUser({
        email: `${randomUUID()}@example.test`,
        username: randomUUID(),
        passwordHash: 'h',
      });

      expect((await auth.findUserByEmail(user.email))?.id).toBe(user.id);
      expect((await auth.findUserByUsername(user.username))?.id).toBe(user.id);
      expect((await auth.findUserById(user.id))?.passwordHash).toBe('h');
      await auth.deleteUserById(user.id);
      expect(await auth.findUserById(user.id)).toBeNull();
      await expect(auth.deleteUserById(user.id)).rejects.toThrow('User');
    });

    it('rotates a session once, revokes the family and drops expired sessions', async () => {
      const user = await seedUser(prisma);
      const familyId = randomUUID();
      const first = await session(user.id, familyId);
      const replacement = {
        id: randomUUID(),
        userId: user.id,
        familyId,
        refreshTokenHash: randomUUID(),
        expiresAt: soon(),
      };
      const input = { currentSessionId: first.id, usedAt: new Date(), replacement };

      expect((await auth.rotateSession(input))?.id).toBe(replacement.id);
      expect(await auth.rotateSession(input)).toBeNull();
      expect((await auth.findSessionById(first.id))?.replacedBySessionId).toBe(replacement.id);
      expect((await auth.findSessionByRefreshTokenHash(replacement.refreshTokenHash))?.id).toBe(
        replacement.id,
      );

      const revoked = await auth.revokeSessionFamily(
        familyId,
        SessionTerminationReason.USER_LOGOUT,
      );
      expect([...revoked].sort()).toEqual([first.id, replacement.id].sort());
      expect(
        await auth.revokeSessionFamily(familyId, SessionTerminationReason.USER_LOGOUT),
      ).toEqual([]);

      const expired = await session(user.id, randomUUID(), past());
      expect(await auth.deleteExpiredSessions()).toBeGreaterThanOrEqual(1);
      expect(await auth.findSessionById(expired.id)).toBeNull();
      await auth.deleteSession(first.id);
      await expect(auth.deleteSession(first.id)).rejects.toThrow('Session');
    });
  });

  describe('DeviceAuthorizationRepository', () => {
    const grant = async (repository: DeviceAuthorizationRepository, expiresAt = soon()) =>
      repository.create({
        deviceCodeHash: randomUUID(),
        userCode: randomUUID(),
        clientName: 'cli',
        clientVersion: '1',
        expiresAt,
      });

    it('approves, slows down, polls and consumes once', async () => {
      const repository = new DeviceAuthorizationRepository(prisma);
      const user = await seedUser(prisma);
      const pending = await grant(repository);
      const now = new Date();

      expect(await repository.consume(pending.id, now)).toBe(false);
      expect(await repository.recordPoll(pending.id, now)).toBe(true);
      expect(await repository.slowDown(pending.id, now, 5)).toBe(pending.intervalSeconds + 5);
      expect(await repository.approve(pending.userCode, user.id, now)).toBe(true);
      expect(await repository.deny(pending.userCode, now)).toBe(false);
      expect(await repository.consume(pending.id, now)).toBe(true);
      expect(await repository.consume(pending.id, now)).toBe(false);
      expect(await repository.recordPoll(pending.id, now)).toBe(false);
      const stored = await repository.findByDeviceCodeHash(pending.deviceCodeHash);
      expect(stored).toMatchObject({
        status: 'CONSUMED',
        approvedByUserId: user.id,
        pollViolationCount: 1,
      });
    });

    it('denies a pending grant and ignores an expired one', async () => {
      const repository = new DeviceAuthorizationRepository(prisma);
      const user = await seedUser(prisma);
      const denied = await grant(repository);
      const expired = await grant(repository, past());

      expect(await repository.deny(denied.userCode, new Date())).toBe(true);
      expect(await repository.approve(expired.userCode, user.id, new Date())).toBe(false);
      expect(await repository.deny(expired.userCode, new Date())).toBe(false);
    });
  });

  describe('EmailChangeRepository', () => {
    const open = async (repository: EmailChangeRepository) => {
      const user = await seedUser(prisma);
      const request = await repository.createRequest({
        userId: user.id,
        newEmail: `new-${randomUUID()}@example.test`,
        stage: EmailChangeStage.OLD_EMAIL_PENDING,
        activeKey: user.id,
        oldEmailOtpHash: 'otp',
        oldEmailOtpExpiresAt: soon(),
      });
      return { user, request };
    };

    it('finds, touches, counts and cancels the active request', async () => {
      const repository = new EmailChangeRepository(prisma);
      const { user, request } = await open(repository);

      expect((await repository.findActiveByUserId(user.id))?.id).toBe(request.id);
      expect((await repository.findActiveById(request.id))?.userId).toBe(user.id);
      expect(await repository.countRecentForUser(user.id, past())).toBe(1);
      expect(await repository.countRecentForUser(user.id, soon())).toBe(0);
      expect(await repository.touchLastSentAt(request.id)).toBe(true);
      expect(await repository.cancel(request.id)).toBe(true);
      expect(await repository.cancel(request.id)).toBe(false);
      expect(await repository.touchLastSentAt(request.id)).toBe(false);
      expect(await repository.findActiveById(request.id)).toBeNull();
      expect(await repository.findActiveByUserId(user.id)).toBeNull();
    });

    it('counts wrong codes, resets them with a new code, then cancels at the limit', async () => {
      const repository = new EmailChangeRepository(prisma);
      const { request } = await open(repository);

      expect((await repository.recordOldEmailFailure(request.id))?.oldEmailAttempts).toBe(1);
      const renewed = await repository.updateOldEmailOtp(request.id, 'otp2', soon());
      expect(renewed).toMatchObject({ oldEmailOtpHash: 'otp2', oldEmailAttempts: 0 });
      let last = null;
      for (let attempt = 0; attempt < EMAIL_CHANGE_OTP_MAX_ATTEMPTS; attempt += 1) {
        last = await repository.recordOldEmailFailure(request.id);
      }
      expect(last).toMatchObject({ stage: EmailChangeStage.CANCELLED, activeKey: null });
      expect(await repository.recordOldEmailFailure(request.id)).toBeNull();
      expect(await repository.updateOldEmailOtp(request.id, 'x', soon())).toBeNull();
      expect(await repository.markOldEmailVerified(request.id, randomUUID(), soon())).toBe(false);
    });

    it('applies the new address once and ends every other credential', async () => {
      const repository = new EmailChangeRepository(prisma);
      const { user, request } = await open(repository);
      const token = randomUUID();
      const open_ = await session(user.id, randomUUID());

      expect(await repository.consumeAndApplyEmailChange(token)).toEqual({ changed: false });
      expect(await repository.markOldEmailVerified(request.id, token, soon())).toBe(true);
      expect(await repository.consumeAndApplyEmailChange(token)).toEqual({
        changed: true,
        oldEmail: user.email,
      });
      expect((await auth.findUserById(user.id))?.email).toBe(request.newEmail);
      expect(await auth.findSessionById(open_.id)).toBeNull();
      expect(await repository.consumeAndApplyEmailChange(token)).toEqual({ changed: false });
    });

    it('does not take an address another account holds', async () => {
      const repository = new EmailChangeRepository(prisma);
      const { user, request } = await open(repository);
      const token = randomUUID();
      await repository.markOldEmailVerified(request.id, token, soon());
      await seedUser(prisma, { email: request.newEmail });

      expect(await repository.consumeAndApplyEmailChange(token)).toEqual({ changed: false });
      expect((await auth.findUserById(user.id))?.email).toBe(user.email);
    });
  });

  describe('EmailVerificationRepository', () => {
    it('replaces the open token and activates the account once', async () => {
      const repository = new EmailVerificationRepository(prisma);
      const user = await seedUser(prisma, { status: 'PENDING' });
      const old = randomUUID();
      const current = randomUUID();
      await repository.create({ userId: user.id, tokenHash: old, expiresAt: soon() });
      await repository.replaceForUser(user.id, { tokenHash: current, expiresAt: soon() });

      expect(await repository.consumeAndActivate(old)).toBe(false);
      expect(await repository.consumeAndActivate(current)).toBe(true);
      expect(await repository.consumeAndActivate(current)).toBe(false);
      const stored = await auth.findUserById(user.id);
      expect(stored?.status).toBe('ACTIVE');
      expect(stored?.emailVerifiedAt).toBeInstanceOf(Date);
    });
  });

  describe('PasswordResetRepository', () => {
    it('consumes a live token once, never an expired one', async () => {
      const repository = new PasswordResetRepository(prisma);
      const user = await seedUser(prisma);
      const live = await repository.create({
        userId: user.id,
        tokenHash: randomUUID(),
        expiresAt: soon(),
      });
      const dead = await repository.create({
        userId: user.id,
        tokenHash: randomUUID(),
        expiresAt: past(),
      });

      expect((await repository.findActiveByTokenHash(live.tokenHash))?.id).toBe(live.id);
      expect(await repository.findActiveByTokenHash(dead.tokenHash)).toBeNull();
      expect(await repository.consume(dead.id)).toBe(false);
      expect(await repository.consume(live.id)).toBe(true);
      expect(await repository.consume(live.id)).toBe(false);
      await repository.deleteAllForUser(user.id);
      expect(await repository.findActiveByTokenHash(live.tokenHash)).toBeNull();
    });
  });
});
