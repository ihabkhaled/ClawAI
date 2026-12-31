import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { vi } from 'vitest';

import {
  ABUSE_SETTING_AUTO_SUSPEND_ENABLED,
  ABUSE_SETTING_ESCALATION_DAYS,
  ABUSE_SETTING_FIRST_SUSPENSION_MINUTES,
  ABUSE_SETTING_FORBIDDEN_PROBES,
  ABUSE_SETTING_RATE_LIMIT_TRIPS,
  ABUSE_SETTING_SECOND_SUSPENSION_MINUTES,
  ABUSE_SETTING_SIGNAL_RETENTION_DAYS,
  ABUSE_SETTING_SSRF_REFUSALS,
  ABUSE_SETTING_THIRD_SUSPENSION_MINUTES,
  ABUSE_SETTING_WINDOW_MINUTES,
  DEFAULT_AUTO_SUSPEND_ENABLED,
  DEFAULT_ESCALATION_DAYS,
  DEFAULT_FIRST_SUSPENSION_MINUTES,
  DEFAULT_FORBIDDEN_PROBES,
  DEFAULT_RATE_LIMIT_TRIPS,
  DEFAULT_SECOND_SUSPENSION_MINUTES,
  DEFAULT_SIGNAL_RETENTION_DAYS,
  DEFAULT_SSRF_REFUSALS,
  DEFAULT_THIRD_SUSPENSION_MINUTES,
  DEFAULT_WINDOW_MINUTES,
} from '../../../src/modules/abuse-defense/constants/abuse-defense.constants';

import { prismaDouble } from '../../../src/infrastructure/database/prisma/__tests__/support/prisma-double.helper';
const seeder = require('../abuse-defense.seeder.cjs');

describe('abuse-defense seeder', () => {
  it('seeds exactly the numbers the code reads as its defaults (a drift here silently changes behaviour)', () => {
    expect(seeder.SETTING_DEFAULTS).toEqual({
      [ABUSE_SETTING_AUTO_SUSPEND_ENABLED]: String(DEFAULT_AUTO_SUSPEND_ENABLED),
      [ABUSE_SETTING_WINDOW_MINUTES]: String(DEFAULT_WINDOW_MINUTES),
      [ABUSE_SETTING_RATE_LIMIT_TRIPS]: String(DEFAULT_RATE_LIMIT_TRIPS),
      [ABUSE_SETTING_FORBIDDEN_PROBES]: String(DEFAULT_FORBIDDEN_PROBES),
      [ABUSE_SETTING_SSRF_REFUSALS]: String(DEFAULT_SSRF_REFUSALS),
      [ABUSE_SETTING_FIRST_SUSPENSION_MINUTES]: String(DEFAULT_FIRST_SUSPENSION_MINUTES),
      [ABUSE_SETTING_SECOND_SUSPENSION_MINUTES]: String(DEFAULT_SECOND_SUSPENSION_MINUTES),
      [ABUSE_SETTING_THIRD_SUSPENSION_MINUTES]: String(DEFAULT_THIRD_SUSPENSION_MINUTES),
      [ABUSE_SETTING_ESCALATION_DAYS]: String(DEFAULT_ESCALATION_DAYS),
      [ABUSE_SETTING_SIGNAL_RETENTION_DAYS]: String(DEFAULT_SIGNAL_RETENTION_DAYS),
    });
  });

  it('creates only rows that are missing, so an edited value survives every restart', async () => {
    const createMany = vi.fn().mockResolvedValue({ count: 10 });
    const executeRaw = vi.fn().mockResolvedValue(0);
    const result = await seeder.run(
      prismaDouble({ systemSetting: { createMany }, $executeRaw: executeRaw }),
    );
    expect(createMany).toHaveBeenCalledWith({
      data: expect.arrayContaining([{ key: 'security.abuse.autoSuspendEnabled', value: 'true' }]),
      skipDuplicates: true,
    });
    expect(createMany.mock.calls[0]?.[0].data).toHaveLength(10);
    expect(result).toEqual({ settings: 10, fingerprintMarks: 0, deviceIdMarks: 0 });
  });

  it('backfills device marks for accounts banned for life only, idempotently', async () => {
    const executeRaw = vi.fn().mockResolvedValueOnce(4).mockResolvedValueOnce(2);
    const result = await seeder.run(
      prismaDouble({
        systemSetting: { createMany: vi.fn().mockResolvedValue({ count: 0 }) },
        $executeRaw: executeRaw,
      }),
    );
    expect(result).toEqual({ settings: 0, fingerprintMarks: 4, deviceIdMarks: 2 });
    const statements = executeRaw.mock.calls.map(([strings]) => String(strings[0]));
    for (const sql of statements) {
      expect(sql).toContain('"banned_at" IS NOT NULL AND u."banned_until" IS NULL');
      expect(sql).toContain(
        'ON CONFLICT ("hash_kind", "hash_value", "source_user_id", "reason_code") DO NOTHING',
      );
      expect(sql).toContain("'BACKFILL_LIFETIME_BAN'");
    }
    expect(statements[0]).toContain("'FINGERPRINT'");
    expect(statements[1]).toContain("'DEVICE_ID'");
  });

  // Postgres refuses an ON CONFLICT list that no unique index matches, even over zero rows, and that
  // stopped every later seeder (and the first administrator) on a fresh install.
  it('names exactly the columns of the unique key the table has', async () => {
    const contract = readFileSync(join(__dirname, '../../contract.prisma'), 'utf8');
    const model = contract.slice(contract.indexOf('model BannedDeviceMark {'));
    const fields = /@@index\(\[([^\]]+)\][^)]*unique: true/u.exec(model)?.[1]?.split(',') ?? [];
    const columns = fields.map((field) =>
      field.trim().replace(/[A-Z]/gu, (letter) => `_${letter.toLowerCase()}`),
    );
    const executeRaw = vi.fn().mockResolvedValue(0);
    await seeder.run(
      prismaDouble({
        systemSetting: { createMany: vi.fn().mockResolvedValue({ count: 0 }) },
        $executeRaw: executeRaw,
      }),
    );
    const target = columns.map((column) => `"${column}"`).join(', ');
    expect(columns).not.toHaveLength(0);
    expect(String(executeRaw.mock.calls[0]?.[0]?.[0])).toContain(
      `ON CONFLICT (${target}) DO NOTHING`,
    );
  });

  it('is versioned and carries a payload for the run-once checksum', () => {
    expect(seeder.name).toBe('abuse-defense');
    // v2 added the signal retention row; v1 had already run on existing installs.
    expect(seeder.version).toBe(2);
    expect(seeder.payload.settings).toEqual(seeder.SETTING_DEFAULTS);
  });
});
