import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { ABUSE_SETTING_FIELDS } from '@/constants/admin-abuse-settings.constants';
import { ROUTE_PERMISSIONS } from '@/constants/route-permissions.constants';
import { ROUTES } from '@/constants/routes.constants';
import { Permission } from '@/enums';
import { AbuseSettingKey } from '@/enums/abuse-setting-key.enum';
import { AbuseSettingKind } from '@/enums/abuse-setting-kind.enum';
import { AbuseSignalCode } from '@/enums/abuse-signal-code.enum';
import { AbuseSuspensionState } from '@/enums/abuse-suspension-state.enum';
import {
  buildAbuseSettingValues,
  collectAbuseSettingChanges,
  isAbuseSwitchOn,
  validateAbuseSettings,
} from '@/utilities/admin-abuse-settings.utility';
import {
  isAbuseHistoryEmpty,
  listAbuseEvidence,
  resolveAbuseSignalLabelKey,
  resolveAbuseSuspensionState,
} from '@/utilities/admin-user-abuse.utility';

const BACKEND_ROOT = resolve(process.cwd(), '../claw-auth-service/src/modules/abuse-defense');
const BACKEND_CONSTANTS = resolve(BACKEND_ROOT, 'constants/abuse-defense.constants.ts');

/** `export const NAME = <number expression | boolean | 'text'>;` lines of the service constants. */
function readBackendConstants(): Map<string, string> {
  const source = readFileSync(BACKEND_CONSTANTS, 'utf8');
  const found = new Map<string, string>();
  for (const match of source.matchAll(/^export const (\w+) = ([^;\r\n]+);/gmu)) {
    found.set(match[1] ?? '', (match[2] ?? '').trim());
  }
  return found;
}

/** `24 * 60`, `1_000_000` and plain numbers; nothing else is evaluated. */
function toNumber(expression: string): number {
  return expression
    .split('*')
    .reduce((product, part) => product * Number(part.trim().replaceAll('_', '')), 1);
}

/** Which service constants hold each field's default, minimum and maximum. */
const BACKEND_NAMES: Record<AbuseSettingKey, [string, string, string]> = {
  [AbuseSettingKey.AUTO_SUSPEND_ENABLED]: ['DEFAULT_AUTO_SUSPEND_ENABLED', '', ''],
  [AbuseSettingKey.WINDOW_MINUTES]: [
    'DEFAULT_WINDOW_MINUTES',
    'WINDOW_MINUTES_MIN',
    'WINDOW_MINUTES_MAX',
  ],
  [AbuseSettingKey.RATE_LIMIT_TRIPS]: [
    'DEFAULT_RATE_LIMIT_TRIPS',
    'THRESHOLD_MIN',
    'THRESHOLD_MAX',
  ],
  [AbuseSettingKey.FORBIDDEN_PROBES]: [
    'DEFAULT_FORBIDDEN_PROBES',
    'THRESHOLD_MIN',
    'THRESHOLD_MAX',
  ],
  [AbuseSettingKey.SSRF_REFUSALS]: ['DEFAULT_SSRF_REFUSALS', 'THRESHOLD_MIN', 'THRESHOLD_MAX'],
  [AbuseSettingKey.FIRST_SUSPENSION_MINUTES]: [
    'DEFAULT_FIRST_SUSPENSION_MINUTES',
    'SUSPENSION_MINUTES_MIN',
    'SUSPENSION_MINUTES_MAX',
  ],
  [AbuseSettingKey.SECOND_SUSPENSION_MINUTES]: [
    'DEFAULT_SECOND_SUSPENSION_MINUTES',
    'SUSPENSION_MINUTES_MIN',
    'SUSPENSION_MINUTES_MAX',
  ],
  [AbuseSettingKey.THIRD_SUSPENSION_MINUTES]: [
    'DEFAULT_THIRD_SUSPENSION_MINUTES',
    'SUSPENSION_MINUTES_MIN',
    'SUSPENSION_MINUTES_MAX',
  ],
  [AbuseSettingKey.ESCALATION_WINDOW_DAYS]: [
    'DEFAULT_ESCALATION_DAYS',
    'ESCALATION_DAYS_MIN',
    'ESCALATION_DAYS_MAX',
  ],
  [AbuseSettingKey.SIGNAL_RETENTION_DAYS]: [
    'DEFAULT_SIGNAL_RETENTION_DAYS',
    'SIGNAL_RETENTION_DAYS_MIN',
    'SIGNAL_RETENTION_DAYS_MAX',
  ],
};

describe.skipIf(!existsSync(BACKEND_CONSTANTS))(
  'the form matches what auth-service accepts',
  () => {
    const backend = readBackendConstants();

    it('edits every security.abuse.* key the service reads, and no other', () => {
      const keys = [...backend]
        .filter(([name]) => name.startsWith('ABUSE_SETTING_'))
        .map(([, value]) => value.replaceAll("'", ''))
        .sort();
      expect(ABUSE_SETTING_FIELDS.map((field) => field.key).sort()).toEqual(keys);
      expect(Object.values<string>(AbuseSettingKey).sort()).toEqual(keys);
    });

    it.each(ABUSE_SETTING_FIELDS.map((field) => [field.key, field] as const))(
      '%s has the service default and bounds',
      (key, field) => {
        const [defaultName, minName, maxName] = BACKEND_NAMES[key];
        const read = (name: string): string => {
          const value = backend.get(name);
          expect(value, name).toBeDefined();
          return value ?? '';
        };
        if (field.kind === AbuseSettingKind.SWITCH) {
          expect(field.defaultValue).toBe(read(defaultName));
          return;
        }
        // Suspension defaults are written as products (24 * 60) in the service.
        expect(Number(field.defaultValue)).toBe(toNumber(read(defaultName)));
        expect(field.min).toBe(toNumber(read(minName)));
        expect(field.max).toBe(toNumber(read(maxName)));
      },
    );
  },
);

describe('abuse setting values', () => {
  const baseline = buildAbuseSettingValues([]);

  it('shows an absent switch as ON and absent numbers as empty', () => {
    expect(baseline[AbuseSettingKey.AUTO_SUSPEND_ENABLED]).toBe('true');
    expect(baseline[AbuseSettingKey.WINDOW_MINUTES]).toBe('');
    expect(validateAbuseSettings(baseline)).toEqual({});
    expect(collectAbuseSettingChanges(baseline, baseline)).toEqual([]);
  });

  it.each([
    ['', true],
    [' TRUE ', true],
    ['false', false],
    ['off', false],
    ['1', false],
  ])('reads the switch word %j like the service does', (word, expected) => {
    expect(isAbuseSwitchOn(word)).toBe(expected);
  });

  it('sends no change for the same number typed with leading zeros', () => {
    const stored = { ...baseline, [AbuseSettingKey.WINDOW_MINUTES]: '15' };
    expect(
      collectAbuseSettingChanges(stored, { ...stored, [AbuseSettingKey.WINDOW_MINUTES]: '015' }),
    ).toEqual([]);
  });
});

describe('abuse history helpers', () => {
  it('derives running, lifted and served from the row', () => {
    expect(resolveAbuseSuspensionState({ active: true, liftedAt: null })).toBe(
      AbuseSuspensionState.ACTIVE,
    );
    expect(resolveAbuseSuspensionState({ active: false, liftedAt: '2026-11-28T00:00:00Z' })).toBe(
      AbuseSuspensionState.LIFTED,
    );
    expect(resolveAbuseSuspensionState({ active: false, liftedAt: null })).toBe(
      AbuseSuspensionState.SERVED,
    );
  });

  it('names every known signal code and no unknown one', () => {
    for (const code of Object.values(AbuseSignalCode)) {
      expect(resolveAbuseSignalLabelKey(code)).toBe(`adminAbuse.history.codes.${code}`);
    }
    expect(resolveAbuseSignalLabelKey('constructor')).toBeNull();
    expect(resolveAbuseSignalLabelKey('SOMETHING_NEW')).toBeNull();
  });

  it('lists evidence in a stable order and survives missing or odd values', () => {
    expect(
      listAbuseEvidence({ NEW_CODE: 1, SSRF_REFUSED: 2, RATE_LIMIT_TRIPPED: 3 }).map(
        (item) => item.code,
      ),
    ).toEqual(['RATE_LIMIT_TRIPPED', 'SSRF_REFUSED', 'NEW_CODE']);
    expect(listAbuseEvidence(null)).toEqual([]);
    expect(listAbuseEvidence({ SSRF_REFUSED: Number.NaN })).toEqual([]);
  });

  it('is empty only when there is no suspension, signal or flag', () => {
    const nothing = {
      autoSuspendEnabled: true,
      suspensions: [],
      signals: [],
      bannedDeviceSignins: 0,
      tokenReuseEvents: 0,
    };
    expect(isAbuseHistoryEmpty(nothing)).toBe(true);
    expect(isAbuseHistoryEmpty({ ...nothing, tokenReuseEvents: 1 })).toBe(false);
  });
});

describe('the Abuse protection route', () => {
  it('is gated like Sign-up protection: ADMIN_SYSTEM_VIEW to read', () => {
    const gate = (prefix: string): unknown =>
      ROUTE_PERMISSIONS.find((entry) => entry.prefix === prefix)?.permission;
    expect(gate(ROUTES.ADMIN_SECURITY_ABUSE)).toBe(Permission.ADMIN_SYSTEM_VIEW);
    expect(gate(ROUTES.ADMIN_SECURITY_ABUSE)).toBe(gate(ROUTES.ADMIN_SECURITY_SIGNUP));
  });

  it('comes before the /admin catch-all, so it is not gated on ADMIN_USERS_MANAGE', () => {
    const prefixes = ROUTE_PERMISSIONS.map((entry) => entry.prefix);
    expect(prefixes.indexOf(ROUTES.ADMIN_SECURITY_ABUSE)).toBeLessThan(
      prefixes.indexOf(ROUTES.ADMIN),
    );
  });
});
