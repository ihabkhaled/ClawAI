import { Logger } from '@nestjs/common';
import {
  type HighlightAdminSourceFetchUpdateRequest,
  HighlightErrorCode,
  HighlightSourceFetchTestStatus,
} from '@claw/shared-types';

import { HighlightError } from '../../contracts/errors/highlight.error';
import type { HighlightSourceFetchConfigRepository } from '../repositories/highlight-source-fetch-config.repository';
import { HighlightSourceFetchError } from '../errors/highlight-source-fetch.error';
import { HighlightSourceFetchConfigService } from '../services/highlight-source-fetch-config.service';
import type { HighlightStoredSourceFetchConfig } from '../types/highlight-source-fetch.types';
import { highlightSourceFetchTokenAad } from '../utilities/highlight-source-fetch-aad.utility';
import { highlightSourceFetchDay } from '../utilities/highlight-source-fetch-day.utility';

const TOKEN = 'fake-fetch-key-SECRET_TOKEN_VALUE';
const OTHER_TOKEN = 'fake-fetch-key-ANOTHER_TOKEN_VALUE';

type Write = Parameters<HighlightSourceFetchConfigRepository['save']>[0];

class FakeConfigs {
  row: HighlightStoredSourceFetchConfig | null = null;
  failFind = false;
  find = vi.fn(async () => {
    if (this.failFind) throw new Error('db down');
    return this.row;
  });
  save = vi.fn(async (write: Write) => {
    this.row = { ...write, updatedAt: new Date('2026-12-13T10:00:00.000Z') };
    return this.row;
  });
}

class FakeDays {
  counts = new Map<string, number>();
  failing = false;
  admit = vi.fn(async (day: string, _kind: string, max: number) => {
    if (this.failing) throw new Error('db down');
    const used = this.counts.get(day) ?? 0;
    if (used >= max) return false;
    this.counts.set(day, used + 1);
    return true;
  });
  count = vi.fn(async (day: string) => this.counts.get(day) ?? 0);
}

/** Seals as `sealed|aad|plaintext`, so an AAD that is not the row's own does not open. */
class FakeSealer {
  ready = true;
  isReady = () => this.ready;
  seal = (plain: string, aad: string): string => `sealed|${aad}|${plain}`;
  open = (cipher: string, aad: string): string | null => {
    if (!this.ready) return null;
    const [tag, boundTo, ...rest] = cipher.split('|');
    return tag === 'sealed' && boundTo === aad ? rest.join('|') : null;
  };
}

const request = (
  patch: Partial<HighlightAdminSourceFetchUpdateRequest> = {},
): HighlightAdminSourceFetchUpdateRequest => ({
  enabled: false,
  quality: 720,
  maxAttemptsPerJob: 2,
  maxCallsPerDay: 300,
  requestTimeoutSeconds: 120,
  ...patch,
});

let configs: FakeConfigs;
let days: FakeDays;
let sealer: FakeSealer;
let account: ReturnType<typeof vi.fn>;
let policy: { active: ReturnType<typeof vi.fn> };
let service: HighlightSourceFetchConfigService;
let logged: string[];
let pauses: { clear: ReturnType<typeof vi.fn> };

beforeEach(() => {
  configs = new FakeConfigs();
  days = new FakeDays();
  pauses = { clear: vi.fn() };
  sealer = new FakeSealer();
  account = vi.fn();
  policy = { active: vi.fn(async () => ({ version: 3, config: { maxSourceHeight: 1080 } })) };
  logged = [];
  const record = (...parts: unknown[]): void => {
    logged.push(parts.map(String).join(' '));
  };
  for (const level of ['log', 'warn', 'error', 'debug', 'verbose'] as const) {
    vi.spyOn(Logger.prototype, level).mockImplementation(record);
  }
  service = new HighlightSourceFetchConfigService(
    configs as never,
    days as never,
    sealer as never,
    { account } as never,
    policy as never,
    pauses as never,
  );
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function refusedWith(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error instanceof HighlightError ? error.code : error;
  }
  return null;
}

describe('view', () => {
  it('shows the defaults with no row: off, no token, nothing used', async () => {
    const view = await service.view();

    expect(view).toEqual({
      enabled: false,
      hasToken: false,
      encryptionReady: true,
      quality: 720,
      maxAttemptsPerJob: 2,
      maxCallsPerDay: 300,
      requestTimeoutSeconds: 120,
      callsToday: 0,
      maxSourceHeight: 1080,
      updatedAt: null,
    });
  });

  it('reports the calls of today and the policy height, and null when the policy cannot be read', async () => {
    days.counts.set(highlightSourceFetchDay(), 7);
    policy.active.mockRejectedValueOnce(new Error('no policy'));

    const view = await service.view();

    expect(view.callsToday).toBe(7);
    expect(view.maxSourceHeight).toBeNull();
  });

  it('says the key is missing when ENCRYPTION_KEY is not set', async () => {
    sealer.ready = false;

    expect((await service.view()).encryptionReady).toBe(false);
  });

  it('answers hasToken only, never the token or the sealed value', async () => {
    await service.update('admin-1', request({ apiToken: TOKEN }));

    const view = await service.view();

    expect(view.hasToken).toBe(true);
    expect(JSON.stringify(view)).not.toContain(TOKEN);
    expect(JSON.stringify(view)).not.toContain('sealed');
  });
});

describe('update', () => {
  it('seals a new token bound to the row and writes who changed it', async () => {
    const view = await service.update('admin-1', request({ apiToken: TOKEN }));

    expect(configs.row?.apiTokenCipher).toBe(`sealed|${highlightSourceFetchTokenAad()}|${TOKEN}`);
    expect(configs.row?.updatedBy).toBe('admin-1');
    expect(view.hasToken).toBe(true);
    expect(view.updatedAt).toBe('2026-12-13T10:00:00.000Z');
  });

  it('keeps the stored token when the request carries none', async () => {
    await service.update('admin-1', request({ apiToken: TOKEN }));

    await service.update('admin-2', request({ quality: 480 }));

    expect(configs.row?.apiTokenCipher).toBe(`sealed|${highlightSourceFetchTokenAad()}|${TOKEN}`);
    expect(configs.row?.quality).toBe(480);
  });

  it('replaces the stored token with a new one', async () => {
    await service.update('admin-1', request({ apiToken: TOKEN }));

    await service.update('admin-1', request({ apiToken: OTHER_TOKEN }));

    expect(configs.row?.apiTokenCipher).toContain(OTHER_TOKEN);
    expect(configs.row?.apiTokenCipher).not.toContain(TOKEN);
  });

  it('clears the token on request', async () => {
    await service.update('admin-1', request({ apiToken: TOKEN }));

    const view = await service.update('admin-1', request({ clearToken: true }));

    expect(configs.row?.apiTokenCipher).toBeNull();
    expect(view.hasToken).toBe(false);
  });

  it('refuses a new token and a clear together', async () => {
    const code = await refusedWith(
      service.update('admin-1', request({ apiToken: TOKEN, clearToken: true })),
    );

    expect(code).toBe(HighlightErrorCode.HIGHLIGHT_SETTINGS_INVALID);
    expect(configs.save).not.toHaveBeenCalled();
  });

  it('refuses switching on with no token', async () => {
    const code = await refusedWith(service.update('admin-1', request({ enabled: true })));

    expect(code).toBe(HighlightErrorCode.HIGHLIGHT_SETTINGS_INVALID);
    expect(configs.save).not.toHaveBeenCalled();
  });

  it('refuses switching on while clearing the only token', async () => {
    await service.update('admin-1', request({ apiToken: TOKEN }));

    const code = await refusedWith(
      service.update('admin-1', request({ enabled: true, clearToken: true })),
    );

    expect(code).toBe(HighlightErrorCode.HIGHLIGHT_SETTINGS_INVALID);
  });

  it('refuses switching on with a stored token that can no longer be opened', async () => {
    configs.row = {
      enabled: false,
      apiTokenCipher: 'sealed|some-other-row|x',
      quality: 720,
      maxAttemptsPerJob: 2,
      maxCallsPerDay: 300,
      requestTimeoutSeconds: 120,
      updatedBy: null,
      updatedAt: new Date(),
    };

    const code = await refusedWith(service.update('admin-1', request({ enabled: true })));

    expect(code).toBe(HighlightErrorCode.HIGHLIGHT_SETTINGS_INVALID);
  });

  it('refuses a new token when there is no ENCRYPTION_KEY', async () => {
    sealer.ready = false;

    const code = await refusedWith(service.update('admin-1', request({ apiToken: TOKEN })));

    expect(code).toBe(HighlightErrorCode.HIGHLIGHT_SETTINGS_INVALID);
    expect(configs.save).not.toHaveBeenCalled();
  });

  it('switches on with a token entered in the same request', async () => {
    const view = await service.update('admin-1', request({ enabled: true, apiToken: TOKEN }));

    expect(view.enabled).toBe(true);
  });

  it('logs one audit line with the settings and what happened to the token, never the token', async () => {
    await service.update('admin-7', request({ enabled: true, apiToken: TOKEN, quality: 1080 }));

    const audit = logged.filter((line) => line.includes('source fetch settings updated'));
    expect(audit).toEqual([
      'source fetch settings updated by admin admin-7: enabled=true tokenReplaced=true tokenCleared=false quality=1080 attempts=2 perDay=300 timeout=120',
    ]);
    expect(logged.join('\n')).not.toContain(TOKEN);
    expect(logged.join('\n')).not.toContain('sealed|');
  });
});

describe('settings', () => {
  const enabled = async (): Promise<void> => {
    await service.update(
      'admin-1',
      request({ enabled: true, apiToken: TOKEN, requestTimeoutSeconds: 90 }),
    );
  };

  it('is null with no row', async () => {
    expect(await service.settings()).toBeNull();
  });

  it('is null while switched off, even with a token', async () => {
    await service.update('admin-1', request({ apiToken: TOKEN }));

    expect(await service.settings()).toBeNull();
  });

  it('is null for a row that is on but holds no token', async () => {
    await enabled();
    configs.row = { ...(configs.row as HighlightStoredSourceFetchConfig), apiTokenCipher: null };

    expect(await service.settings()).toBeNull();
  });

  it('is null without ENCRYPTION_KEY', async () => {
    await enabled();
    sealer.ready = false;

    expect(await service.settings()).toBeNull();
  });

  it('is null when the token was sealed for another row', async () => {
    await enabled();
    configs.row = {
      ...(configs.row as HighlightStoredSourceFetchConfig),
      apiTokenCipher: 'sealed|elsewhere|x',
    };

    expect(await service.settings()).toBeNull();
  });

  it('is null, with a warning and no secret, when the row cannot be read', async () => {
    await enabled();
    configs.failFind = true;

    expect(await service.settings()).toBeNull();
    expect(logged.join('\n')).toContain('no paid call is made');
    expect(logged.join('\n')).not.toContain(TOKEN);
  });

  it('opens the token and turns the timeout into milliseconds', async () => {
    await enabled();

    expect(await service.settings()).toEqual({
      apiToken: TOKEN,
      quality: 720,
      maxAttemptsPerJob: 2,
      maxCallsPerDay: 300,
      requestTimeoutMs: 90_000,
    });
  });
});

describe('admitCall', () => {
  it('takes a call of today while the cap allows', async () => {
    expect(await service.admitCall('facts', 2)).toBe(true);
    expect(await service.admitCall('link', 2)).toBe(true);
    expect(await service.admitCall('facts', 2)).toBe(false);
    expect(days.admit).toHaveBeenCalledWith(highlightSourceFetchDay(), 'facts', 2);
  });

  it('is false, with a warning, when the counter cannot be read', async () => {
    days.failing = true;

    expect(await service.admitCall('link', 10)).toBe(false);
    expect(logged.join('\n')).toContain('no paid link call is made');
  });
});

describe('test', () => {
  it('says NO_TOKEN without a stored token and calls nothing', async () => {
    expect(await service.test()).toEqual({
      status: HighlightSourceFetchTestStatus.NO_TOKEN,
      plan: null,
      creditLeftUsd: null,
    });
    expect(account).not.toHaveBeenCalled();
  });

  it('says NO_TOKEN when the token cannot be opened', async () => {
    await service.update('admin-1', request({ apiToken: TOKEN }));
    sealer.ready = false;

    expect((await service.test()).status).toBe(HighlightSourceFetchTestStatus.NO_TOKEN);
  });

  it('answers OK with the plan and credit, using the stored timeout, even while switched off', async () => {
    await service.update('admin-1', request({ apiToken: TOKEN, requestTimeoutSeconds: 45 }));
    account.mockResolvedValue({ plan: 'FREE', creditLeftUsd: 4.5, secretNote: 'never shown' });

    const result = await service.test();

    expect(result).toEqual({
      status: HighlightSourceFetchTestStatus.OK,
      plan: 'FREE',
      creditLeftUsd: 4.5,
    });
    expect(account).toHaveBeenCalledWith(TOKEN, 45_000);
  });

  it('answers REJECTED when the service refused the key', async () => {
    await service.update('admin-1', request({ apiToken: TOKEN }));
    account.mockRejectedValue(new HighlightSourceFetchError('REJECTED'));

    expect((await service.test()).status).toBe(HighlightSourceFetchTestStatus.REJECTED);
  });

  it.each([
    ['an unreachable service', new HighlightSourceFetchError('UNREACHABLE')],
    ['an answer with nothing usable', new HighlightSourceFetchError('NO_RESULT')],
    ['an unexpected error carrying the token', new Error(`boom ${TOKEN}`)],
  ])('answers UNREACHABLE for %s, with nothing but the status', async (_name, error) => {
    await service.update('admin-1', request({ apiToken: TOKEN }));
    account.mockRejectedValue(error);

    const result = await service.test();

    expect(result).toEqual({
      status: HighlightSourceFetchTestStatus.UNREACHABLE,
      plan: null,
      creditLeftUsd: null,
    });
    expect(JSON.stringify(result)).not.toContain(TOKEN);
    expect(logged.join('\n')).not.toContain(TOKEN);
  });
});

describe('a paused paid call', () => {
  it('is asked again after an administrator saves the card', async () => {
    await service.update('admin-1', request());
    expect(pauses.clear).toHaveBeenCalledTimes(1);
  });
});
