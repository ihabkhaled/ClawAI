import { vi } from 'vitest';
import { constantTimeTokenHashEquals, hashBearerToken } from '@claw/shared-utilities';
import { AppConfig } from '../../../../app/config/app.config';
import { BusinessException } from '../../../../common/errors';
import { verifyPassword } from '../../../../common/utilities';
import {
  createLoadedSettingsReader,
  storedRow,
} from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { authSettingsRegistry } from '../../../tunable-settings/settings/auth.settings';
import { EmailChangeStage } from '../../enums/email-change-stage.enum';
import { EmailChangeManager } from '../email-change.manager';

vi.mock('@claw/shared-utilities', () => ({
  constantTimeTokenHashEquals: vi.fn(),
  hashBearerToken: vi.fn(),
}));
vi.mock('../../../../common/utilities', () => ({ verifyPassword: vi.fn() }));

describe('EmailChangeManager', () => {
  const defaultDailyLimit = authSettingsRegistry.settings.emailChangeMaxRequestsPerDay.default;
  const users = {
    findByEmail: vi.fn(),
    findById: vi.fn(),
  };
  const repository = {
    cancel: vi.fn(),
    consumeAndApplyEmailChange: vi.fn(),
    countRecentForUser: vi.fn(),
    createRequest: vi.fn(),
    findActiveById: vi.fn(),
    findActiveByUserId: vi.fn(),
    markOldEmailVerified: vi.fn(),
    recordOldEmailFailure: vi.fn(),
    updateOldEmailOtp: vi.fn(),
  };
  let manager: EmailChangeManager;
  const currentUser = {
    id: 'user-1',
    email: 'current@example.com',
    passwordHash: 'password-hash',
  };
  const activeRequest = {
    id: 'request-1',
    userId: 'user-1',
    newEmail: 'new@example.com',
    stage: EmailChangeStage.OLD_EMAIL_PENDING,
    oldEmailOtpHash: 'stored-hash',
    oldEmailOtpExpiresAt: new Date(Date.now() + 60_000),
    oldEmailAttempts: 0,
    lastSentAt: null,
  };

  beforeEach(async () => {
    vi.resetAllMocks();
    manager = new EmailChangeManager(
      users as never,
      repository as never,
      await createLoadedSettingsReader(),
    );
    vi.spyOn(AppConfig, 'get').mockReturnValue({ JWT_SECRET: 'test-secret' } as never);
    users.findById.mockResolvedValue(currentUser);
    users.findByEmail.mockResolvedValue(null);
    repository.countRecentForUser.mockResolvedValue(0);
    vi.mocked(verifyPassword).mockResolvedValue(true);
    vi.mocked(hashBearerToken).mockReturnValue('hashed-value');
    vi.mocked(constantTimeTokenHashEquals).mockReturnValue(true);
  });

  it('rejects an incorrect current password', async () => {
    vi.mocked(verifyPassword).mockResolvedValue(false);
    await expect(manager.request('user-1', 'wrong', 'new@example.com')).rejects.toThrow(
      BusinessException,
    );
    expect(repository.createRequest).not.toHaveBeenCalled();
  });

  it('rejects the normalized current email', async () => {
    await expect(manager.request('user-1', 'correct', ' CURRENT@EXAMPLE.COM ')).rejects.toThrow(
      BusinessException,
    );
  });

  it('rejects an email owned by another user', async () => {
    users.findByEmail.mockResolvedValue({ id: 'user-2' });
    await expect(manager.request('user-1', 'correct', 'taken@example.com')).rejects.toThrow();
  });

  it('enforces the daily request cap', async () => {
    repository.countRecentForUser.mockResolvedValue(defaultDailyLimit);
    await expect(manager.request('user-1', 'correct', 'new@example.com')).rejects.toThrow(
      BusinessException,
    );
  });

  it('reads the daily cap from the setting: a limit of 1 refuses the second request', async () => {
    const limitOfOne = new EmailChangeManager(
      users as never,
      repository as never,
      await createLoadedSettingsReader(async () => [
        storedRow(authSettingsRegistry.settings.emailChangeMaxRequestsPerDay.key, '1'),
      ]),
    );
    repository.createRequest.mockResolvedValue({ id: 'request-1' });
    repository.countRecentForUser.mockResolvedValueOnce(0).mockResolvedValueOnce(1);

    await expect(limitOfOne.request('user-1', 'correct', 'new@example.com')).resolves.toMatchObject(
      { oldEmail: 'current@example.com' },
    );
    await expect(limitOfOne.request('user-1', 'correct', 'new@example.com')).rejects.toThrow(
      BusinessException,
    );
    expect(repository.createRequest).toHaveBeenCalledTimes(1);
  });

  it('increments attempts for a wrong OTP', async () => {
    repository.findActiveById.mockResolvedValue(activeRequest);
    vi.mocked(constantTimeTokenHashEquals).mockReturnValue(false);
    repository.recordOldEmailFailure.mockResolvedValue({
      ...activeRequest,
      oldEmailAttempts: 1,
    });
    await expect(manager.verifyOldEmail('user-1', 'request-1', '000000')).resolves.toEqual({
      success: false,
      remainingAttempts: 4,
      isCancelled: false,
    });
    expect(repository.recordOldEmailFailure).toHaveBeenCalledWith('request-1');
  });

  it('reports cancellation on the fifth wrong OTP', async () => {
    repository.findActiveById.mockResolvedValue(activeRequest);
    vi.mocked(constantTimeTokenHashEquals).mockReturnValue(false);
    repository.recordOldEmailFailure.mockResolvedValue({
      ...activeRequest,
      oldEmailAttempts: 5,
      stage: EmailChangeStage.CANCELLED,
    });
    await expect(manager.verifyOldEmail('user-1', 'request-1', '000000')).resolves.toEqual({
      success: false,
      remainingAttempts: 0,
      isCancelled: true,
    });
  });

  it('rejects an expired OTP without advancing the request', async () => {
    repository.findActiveById.mockResolvedValue({
      ...activeRequest,
      oldEmailOtpExpiresAt: new Date(Date.now() - 1),
    });
    await expect(manager.verifyOldEmail('user-1', 'request-1', '123456')).resolves.toEqual({
      success: false,
    });
    expect(repository.markOldEmailVerified).not.toHaveBeenCalled();
  });

  it('rejects a requestId owned by another user', async () => {
    repository.findActiveById.mockResolvedValue({ ...activeRequest, userId: 'user-2' });
    await expect(manager.verifyOldEmail('user-1', 'request-1', '123456')).resolves.toEqual({
      success: false,
    });
    expect(repository.recordOldEmailFailure).not.toHaveBeenCalled();
  });

  it('persists only a token hash and returns the raw token', async () => {
    repository.findActiveById.mockResolvedValue(activeRequest);
    repository.markOldEmailVerified.mockResolvedValue(true);
    const result = await manager.verifyOldEmail('user-1', 'request-1', '123456');
    expect(result.success).toBe(true);
    expect(result.newEmailToken).toMatch(/^[a-f0-9]{64}$/);
    expect(repository.markOldEmailVerified).toHaveBeenCalledWith(
      'request-1',
      'hashed-value',
      expect.any(Date),
    );
    expect(result.newEmailToken).not.toBe('hashed-value');
  });

  it('enforces the resend cooldown', async () => {
    repository.findActiveById.mockResolvedValue({ ...activeRequest, lastSentAt: new Date() });
    await expect(manager.resendOldEmailOtp('user-1', 'request-1')).rejects.toThrow(
      BusinessException,
    );
    expect(repository.updateOldEmailOtp).not.toHaveBeenCalled();
  });

  it('cancels only a request owned by the current user', async () => {
    repository.findActiveById.mockResolvedValueOnce({ ...activeRequest, userId: 'user-2' });
    await expect(manager.cancel('user-1', 'request-1')).resolves.toBe(false);
    expect(repository.cancel).not.toHaveBeenCalled();
    repository.findActiveById.mockResolvedValueOnce(activeRequest);
    repository.cancel.mockResolvedValue(true);
    await expect(manager.cancel('user-1', 'request-1')).resolves.toBe(true);
  });
});
