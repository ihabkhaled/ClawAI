import { vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { type RabbitMQService } from '@claw/shared-rabbitmq';

import { UserRole, UserStatus } from '../../../common/enums';
import { type DeviceTrustService } from '../../anti-abuse/services/device-trust.service';
import { LoginScreeningService } from '../../anti-abuse/services/login-screening.service';
import type { DeviceInput, HashedDevice } from '../../anti-abuse/types/device.types';
import { AuthManager } from '../../auth/managers/auth.manager';
import { AuthService } from '../../auth/services/auth.service';
import { DeviceMarkReason } from '../enums/device-mark-reason.enum';
import type { DevicelessOrigin, DeviceMarkInput } from '../types/abuse-defense.types';
import { AttackBlockService } from '../services/attack-block.service';
import { BannedDeviceService } from '../services/banned-device.service';

vi.mock('@common/utilities', () => ({
  verifyPassword: vi.fn(async (_hash: string, password: string) =>
    Promise.resolve(password === 'right'),
  ),
  hashPassword: vi.fn(),
  burnPasswordVerification: vi.fn().mockResolvedValue(false),
}));

const ATTACK_IP = '45.77.1.1';
const OTHER_IP = '45.77.1.2';
const SHARED: DeviceInput = { fingerprint: 'shared', deviceId: 'shared-id' };
const REQUEST = { ip: ATTACK_IP, attackKind: 'ATTACK_SERVED', blockDays: 7, lookbackDays: 30 };

const hashed = (device: DeviceInput): HashedDevice => ({
  fingerprintHash: device.fingerprint,
  deviceIdHash: device.deviceId,
});

type Person = { id: string; role: UserRole; isSuperAdmin: boolean; device: DeviceInput };

/** The real sign-in and block code over in-memory rows: only the tables and the password hash are fakes. */
function build(people: Person[]) {
  const marks: DeviceMarkInput[] = [];
  const blocked = (value: string): boolean =>
    marks.some((mark) => mark.reason === DeviceMarkReason.ATTACK_BLOCK && mark.value === value);
  const uses = (person: Person): boolean =>
    blocked(person.device.fingerprint) || blocked(person.device.deviceId);
  const byId = (id: string): Person | null => people.find((person) => person.id === id) ?? null;
  const banned = new BannedDeviceService(
    {
      markMany: async (added: DeviceMarkInput[]) => {
        marks.push(...added);
        return Promise.resolve();
      },
      countActiveAttackBlocks: async (device: HashedDevice) =>
        Promise.resolve(
          Number(blocked(device.fingerprintHash)) + Number(blocked(device.deviceIdHash)),
        ),
      // Every device in this world was last seen on the attacking address.
      hasAttackBlockBehind: async ({ userId, ip }: DevicelessOrigin) =>
        Promise.resolve(
          people.some((person) => (person.id === userId || ip === ATTACK_IP) && uses(person)),
        ),
      countActiveFor: async () => Promise.resolve(0),
    } as never,
    {
      findLinkingSignals: async (id: string) => {
        const device = byId(id)?.device ?? SHARED;
        return Promise.resolve({
          fingerprintHashes: [device.fingerprint],
          deviceIdHashes: [device.deviceId],
          registrationNetwork: null,
        });
      },
    } as never,
    { deviceMarked: vi.fn() } as never,
  );
  const attack = new AttackBlockService(
    { findUserIdsByIp: async () => Promise.resolve(people.map((person) => person.id)) } as never,
    { findById: async (id: string) => Promise.resolve(byId(id)) } as never,
    { apply: vi.fn().mockResolvedValue({ id: 's1' }) } as never,
    { closeAccess: vi.fn(), publishUpdated: vi.fn() } as never,
    banned,
    { suspended: vi.fn() } as never,
  );
  const hit = vi.fn();
  const screening = new LoginScreeningService(
    {} as never,
    { read: async () => Promise.resolve(0), hit, reset: vi.fn() } as never,
    {
      hash: (device?: DeviceInput) => (device === undefined ? null : hashed(device)),
      record: vi.fn(),
    } as unknown as DeviceTrustService,
    { record: vi.fn() } as never,
    banned,
    { record: vi.fn() } as never,
    { get: () => 5 } as never,
  );
  const issue = vi.fn().mockResolvedValue({ accessToken: 'a' });
  const manager = new AuthManager(
    {
      findUserByEmail: async (email: string) => {
        const person = byId(email.split('@')[0] ?? '');
        return Promise.resolve(
          person === null ? null : { ...person, email, status: UserStatus.ACTIVE },
        );
      },
    } as never,
    { resolvePermissionsForUser: vi.fn().mockResolvedValue([]) } as never,
    {} as never,
    { issue } as never,
  );
  const auth = new AuthService(
    manager,
    { publish: vi.fn().mockResolvedValue(undefined) } as unknown as RabbitMQService,
    {} as never,
    {} as never,
    screening,
  );
  const signIn = async (
    id: string,
    device: DeviceInput | undefined,
    { password = 'right', ip = OTHER_IP } = {},
  ): Promise<string> =>
    auth
      .login(`${id}@example.test`, password, { kind: 'WEB', origin: { ip } } as never, { device })
      .then(
        () => 'allowed',
        (error: { code?: string }) => String(error.code),
      );
  return { attack, signIn, issue, hit };
}

const person = (id: string, overrides: Partial<Person> = {}): Person => ({
  id,
  role: UserRole.USER,
  isSuperAdmin: false,
  device: SHARED,
  ...overrides,
});

describe('signing in after an attack block', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    ['an administrator', { role: UserRole.ADMIN }],
    ['the super administrator', { isSuperAdmin: true }],
  ])('lets %s in on the browser of a blocked account', async (_name, admin) => {
    const world = build([person('mallory'), person('boss', admin)]);
    await world.attack.blockByIp(REQUEST);
    await expect(world.signIn('boss', SHARED)).resolves.toBe('allowed');
    await expect(world.signIn('boss', undefined, { ip: ATTACK_IP })).resolves.toBe('allowed');
  });

  it('lets an administrator in when only the browser traits match', async () => {
    const world = build([person('mallory'), person('boss', { role: UserRole.ADMIN })]);
    await world.attack.blockByIp(REQUEST);
    await expect(
      world.signIn('boss', { fingerprint: 'shared', deviceId: 'another' }),
    ).resolves.toBe('allowed');
  });

  it('refuses everyone else on that device, before a session exists', async () => {
    const world = build([person('mallory')]);
    await world.attack.blockByIp(REQUEST);
    await expect(world.signIn('mallory', SHARED)).resolves.toBe('SIGNUP_UNAVAILABLE');
    expect(world.issue).not.toHaveBeenCalled();
  });

  it('tells a blocked device nothing about who is an administrator without the password', async () => {
    const world = build([person('mallory'), person('boss', { role: UserRole.ADMIN })]);
    await world.attack.blockByIp(REQUEST);
    const wrong = { password: 'wrong' };
    await expect(world.signIn('boss', SHARED, wrong)).resolves.toBe('INVALID_CREDENTIALS');
    await expect(world.signIn('mallory', SHARED, wrong)).resolves.toBe('INVALID_CREDENTIALS');
    await expect(world.signIn('nobody', SHARED, wrong)).resolves.toBe('INVALID_CREDENTIALS');
    expect(world.hit).toHaveBeenCalled();
  });

  it('does not let a request skip the block by leaving out the device', async () => {
    const world = build([person('mallory')]);
    await world.attack.blockByIp(REQUEST);
    // The account's own known device is blocked, whatever address it comes from.
    await expect(world.signIn('mallory', undefined)).resolves.toBe('SIGNUP_UNAVAILABLE');
  });

  it('refuses a device-less sign-in of another account from the address of a blocked device', async () => {
    const fresh = build([
      person('mallory'),
      person('fresh', { device: { fingerprint: 'own', deviceId: 'own-id' } }),
    ]);
    await fresh.attack.blockByIp(REQUEST);
    await expect(fresh.signIn('fresh', undefined, { ip: ATTACK_IP })).resolves.toBe(
      'SIGNUP_UNAVAILABLE',
    );
  });

  it('keeps device-less clients working when nothing they are tied to is blocked', async () => {
    const world = build([
      person('mallory'),
      person('cli', { device: { fingerprint: 'own', deviceId: 'own-id' } }),
    ]);
    await expect(world.signIn('cli', undefined, { ip: ATTACK_IP })).resolves.toBe('allowed');
  });
});
