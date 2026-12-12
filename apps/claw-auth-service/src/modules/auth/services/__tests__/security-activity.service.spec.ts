import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AppConfig } from '../../../../app/config/app.config';
import {
  createLoadedSettingsReader,
  storedRow,
} from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { authSettingsRegistry } from '../../../tunable-settings/settings/auth.settings';
import { SecurityActivityType } from '../../enums/security-activity-type.enum';
import { SecurityActivityService } from '../security-activity.service';
import { toActivityPage } from '../../utilities/security-activity.utility';
import * as jwtUtility from '../../../../common/utilities';

const evalScript = vi.fn();
const findSessionById = vi.fn();
const findUserById = vi.fn();
const buildService = (
  settings: Awaited<ReturnType<typeof createLoadedSettingsReader>>,
): SecurityActivityService =>
  new SecurityActivityService(
    { getClient: () => ({ eval: evalScript }) } as never,
    { findSessionById, findUserById } as never,
    settings,
  );
let service: SecurityActivityService;
const headers = { 'user-agent': 'Mozilla/5.0 Chrome/140.0' };
const stored = (): Record<string, unknown> =>
  JSON.parse(String(evalScript.mock.calls[0]?.[4])) as Record<string, unknown>;

describe('SecurityActivityService', () => {
  beforeEach(async () => {
    service = buildService(await createLoadedSettingsReader());
    vi.restoreAllMocks();
    evalScript.mockReset().mockResolvedValue(1);
    findSessionById.mockReset();
    findUserById.mockReset();
    vi.spyOn(AppConfig, 'get').mockReturnValue({ JWT_SECRET: 'x'.repeat(40) } as never);
  });

  it('stores a failed sign-in with the address masked and hashed, never whole', async () => {
    await service.recordSignIn('Jane.Doe@Example.test', false, headers, '203.0.113.7');

    expect(stored()).toMatchObject({
      type: SecurityActivityType.SIGN_IN_FAILED,
      account: 'ja***@example.test',
      ipAddress: '203.0.113.7',
      sessionId: null,
    });
    expect(String(evalScript.mock.calls[0]?.[4])).not.toContain('jane.doe');
  });

  it('passes the default cap and lifetime to the script as strings', async () => {
    await service.recordSignIn('jane@example.test', true, headers, undefined);

    expect(evalScript.mock.calls[0]?.slice(5)).toEqual(['5000', '604800']);
  });

  it('passes the stored cap and lifetime to the script', async () => {
    const tuned = buildService(
      await createLoadedSettingsReader(async () => [
        storedRow(authSettingsRegistry.settings.securityActivityMaxEntries.key, '1500'),
        storedRow(authSettingsRegistry.settings.securityActivityTtlSeconds.key, '172800'),
      ]),
    );

    await tuned.recordSignIn('jane@example.test', true, headers, undefined);

    expect(evalScript.mock.calls[0]?.slice(5)).toEqual(['1500', '172800']);
  });

  it('gives one account one key however the address is typed', async () => {
    await service.recordSignIn('jane@example.test', true, headers, undefined);
    await service.recordSignIn(' JANE@example.test ', true, headers, undefined);

    const keys = evalScript.mock.calls.map(
      (call) => (JSON.parse(String(call[4])) as { accountKey: string }).accountKey,
    );
    expect(keys[0]).toBe(keys[1]);
  });

  it('stores a refresh under its login, with where that login started', async () => {
    vi.spyOn(jwtUtility, 'verifyAccessToken').mockReturnValue({ sessionId: 's2' } as never);
    findSessionById.mockResolvedValue({
      userId: 'u1',
      familyId: 'family-1',
      clientKind: 'WEB',
      ipAddress: '198.51.100.4',
      countryCode: 'EG',
      userAgent: 'old agent',
      os: 'Windows',
      browser: 'Chrome',
      deviceKind: 'desktop',
    });
    findUserById.mockResolvedValue({ email: 'jane@example.test' });

    await service.recordRefresh('token', headers, '203.0.113.7');

    expect(findSessionById).toHaveBeenCalledWith('s2');
    expect(stored()).toMatchObject({
      type: SecurityActivityType.SESSION_REFRESH,
      sessionId: 'family-1',
      ipAddress: '203.0.113.7',
      start: { ipAddress: '198.51.100.4', countryCode: 'EG' },
    });
  });

  it('records nothing for a session that is gone', async () => {
    vi.spyOn(jwtUtility, 'verifyAccessToken').mockReturnValue({ sessionId: 's2' } as never);
    findSessionById.mockResolvedValue(null);

    await service.recordRefresh('token', headers, undefined);

    expect(evalScript).not.toHaveBeenCalled();
  });

  it('never throws, so a sign-in cannot fail because of it', async () => {
    evalScript.mockRejectedValue(new Error('redis down'));

    await expect(
      service.recordSignIn('jane@example.test', true, headers, undefined),
    ).resolves.toBeUndefined();
    await expect(service.recordRefresh('not a token', headers, undefined)).resolves.toBeUndefined();
  });

  it('reads a page oldest first', async () => {
    evalScript.mockResolvedValue([3, ['3|{"account":"b"}', '2|{"account":"a"}']]);

    await expect(service.read(1)).resolves.toMatchObject({
      head: 3,
      entries: [{ seq: 2 }, { seq: 3 }],
    });
    expect(evalScript.mock.calls[0]?.[4]).toBe('1');
  });

  it('refuses a reply it cannot read', () => {
    expect(() => toActivityPage('nope')).toThrow();
  });
});
