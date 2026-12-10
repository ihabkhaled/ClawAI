/**
 * The whole alert path with the real tracker, manager and adapters: only Redis,
 * SMTP and the health snapshot are faked. Proves the abuse cases of ADR-268:
 * once per incident, a recovery notice, no spam across restarts, no alert lost
 * to a Redis or mail failure.
 */
import { ServiceStatus } from '@claw/shared-types';

import { AppConfig } from '../../../../app/config/app.config';
import { AlertMailAdapter } from '../../adapters/alert-mail.adapter';
import { AlertStateAdapter } from '../../adapters/alert-state.adapter';
import { SCANNER_ALERT_MAX_ATTEMPTS } from '../../constants/scanner-alert.constants';
import { ScannerNoticeManager } from '../../managers/scanner-notice.manager';
import { type HealthSnapshotService } from '../health-snapshot.service';
import { ScannerAlertService } from '../scanner-alert.service';

const fake = vi.hoisted(() => ({
  store: new Map<string, string>(),
  redisDown: false,
  mails: [] as Array<{ to: string; subject: string; text: string }>,
  smtpFails: false,
  smtpAttempts: 0,
}));

vi.mock('ioredis', () => ({
  default: class FakeRedis {
    on(): void {}

    async set(key: string, value: string, ...rest: unknown[]): Promise<string | null> {
      this.assertUp();
      if (rest.includes('NX') && fake.store.has(key)) {
        return null;
      }
      fake.store.set(key, value);
      return 'OK';
    }

    async get(key: string): Promise<string | null> {
      this.assertUp();
      return fake.store.get(key) ?? null;
    }

    async del(key: string): Promise<number> {
      this.assertUp();
      return fake.store.delete(key) ? 1 : 0;
    }

    async quit(): Promise<string> {
      return 'OK';
    }

    private assertUp(): void {
      if (fake.redisDown) {
        throw new Error('connect ECONNREFUSED redis://secret@redis:6379');
      }
    }
  },
}));

vi.mock('@claw/shared-utilities/email', () => ({
  createSmtpEmailTransport: () => ({
    send: async (message: { to: string; subject: string; text: string }): Promise<void> => {
      fake.smtpAttempts += 1;
      if (fake.smtpFails) {
        throw Object.assign(new Error('535 bad login'), { code: 'EAUTH' });
      }
      fake.mails.push(message);
    },
  }),
}));

const STEP_MS = 30_000;
const MINUTE = 60_000;
const ENV = {
  REDIS_URL: 'redis://redis:6379',
  CONTACT_EMAIL_ENABLED: 'true',
  CONTACT_EMAIL_PROVIDER: 'smtp',
  CONTACT_EMAIL_TO: 'operator@example.test',
  CONTACT_SMTP_HOST: 'smtp.example.test',
  CONTACT_SMTP_USER: 'mailer',
  CONTACT_SMTP_PASS: 'not-a-real-password',
};

let clamavUp: boolean | null = true;
let clock = 0;

function boot(): ScannerAlertService {
  const snapshots = {
    current: async () => ({
      takenAtMs: clock,
      health: {
        services:
          clamavUp === null
            ? []
            : [
                {
                  name: 'clamav',
                  status: clamavUp ? ServiceStatus.UP : ServiceStatus.DOWN,
                  responseTimeMs: null,
                  error: null,
                },
              ],
      },
    }),
  } as unknown as HealthSnapshotService;
  return new ScannerAlertService(
    snapshots,
    new ScannerNoticeManager(new AlertMailAdapter(), new AlertStateAdapter()),
  );
}

async function watch(
  service: ScannerAlertService,
  up: boolean | null,
  forMs: number,
): Promise<void> {
  clamavUp = up;
  for (let elapsed = 0; elapsed < forMs; elapsed += STEP_MS) {
    clock += STEP_MS;
    await service.tick(clock);
  }
}

const subjects = (): string[] => fake.mails.map((mail) => mail.subject.split(':')[0] ?? '');

describe('ScannerAlertService', () => {
  beforeEach(() => {
    fake.store.clear();
    fake.mails.length = 0;
    fake.redisDown = false;
    fake.smtpFails = false;
    fake.smtpAttempts = 0;
    clock = Date.parse('2026-12-03T00:00:00.000Z');
    for (const [name, value] of Object.entries(ENV)) {
      vi.stubEnv(name, value);
    }
    AppConfig.reset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    AppConfig.reset();
  });

  it('stays silent for a healthy scanner and for the daily blip', async () => {
    const service = boot();
    await watch(service, true, 30 * MINUTE);
    await watch(service, false, STEP_MS);
    await watch(service, true, 30 * MINUTE);
    expect(fake.mails).toHaveLength(0);
  });

  it('mails the operator once for a long outage and once on recovery', async () => {
    const service = boot();
    await watch(service, false, 120 * MINUTE);
    expect(subjects()).toEqual(['ClawAI ALERT']);
    expect(fake.mails[0]?.to).toBe('operator@example.test');
    await watch(service, true, 30 * MINUTE);
    expect(subjects()).toEqual(['ClawAI ALERT', 'ClawAI recovered']);
    expect(fake.mails[1]?.text).toContain('Since: 2026-12-03T00:00:30.000Z');
    // The 10 minutes of waiting to be sure it stayed up are not part of the outage.
    expect(fake.mails[1]?.text).toContain('Outage lasted about: 120 minutes');
    expect(fake.store.size).toBe(0);
  });

  it('treats a second outage as a new incident', async () => {
    const service = boot();
    await watch(service, false, 15 * MINUTE);
    await watch(service, true, 15 * MINUTE);
    await watch(service, false, 15 * MINUTE);
    expect(subjects()).toEqual(['ClawAI ALERT', 'ClawAI recovered', 'ClawAI ALERT']);
  });

  it('does not mail the same outage again after a restart', async () => {
    await watch(boot(), false, 15 * MINUTE);
    await watch(boot(), false, 60 * MINUTE);
    await watch(boot(), false, 60 * MINUTE);
    expect(subjects()).toEqual(['ClawAI ALERT']);
  });

  it('sends the recovery notice for an incident opened before a restart', async () => {
    await watch(boot(), false, 15 * MINUTE);
    const restarted = boot();
    await watch(restarted, true, 30 * MINUTE);
    expect(subjects()).toEqual(['ClawAI ALERT', 'ClawAI recovered']);
  });

  it('says nothing after a restart when no incident is open', async () => {
    await watch(boot(), true, 60 * MINUTE);
    expect(fake.mails).toHaveLength(0);
  });

  it('does not count an unmeasured scanner as down', async () => {
    await watch(boot(), null, 60 * MINUTE);
    expect(fake.mails).toHaveLength(0);
  });

  it('still alerts, once, when Redis is unreachable', async () => {
    fake.redisDown = true;
    const service = boot();
    await watch(service, false, 60 * MINUTE);
    await watch(service, true, 30 * MINUTE);
    expect(subjects()).toEqual(['ClawAI ALERT', 'ClawAI recovered']);
  });

  it('retries a failed send every 5 minutes and delivers once mail is back', async () => {
    fake.smtpFails = true;
    const service = boot();
    await watch(service, false, 25 * MINUTE);
    expect(fake.smtpAttempts).toBe(3);
    expect(fake.store.size).toBe(0);
    fake.smtpFails = false;
    await watch(service, false, 30 * MINUTE);
    expect(subjects()).toEqual(['ClawAI ALERT']);
  });

  it('stops retrying after the cap', async () => {
    fake.smtpFails = true;
    await watch(boot(), false, 24 * 60 * MINUTE);
    expect(fake.smtpAttempts).toBe(SCANNER_ALERT_MAX_ATTEMPTS);
  });

  it('does not claim the incident when mail is not configured', async () => {
    vi.stubEnv('CONTACT_EMAIL_ENABLED', 'false');
    AppConfig.reset();
    await watch(boot(), false, 30 * MINUTE);
    expect(fake.smtpAttempts).toBe(0);
    expect(fake.store.size).toBe(0);
  });

  it('waits out an unconfirmed claim left by a crash, then sends', async () => {
    fake.store.set('claw:health:scanner-alert:clamav', 'pending|2026-12-03T00:00:00.000Z');
    const service = boot();
    await watch(service, false, 15 * MINUTE);
    expect(fake.mails).toHaveLength(0);
    // The claim expires in Redis (TTL), then the next retry takes it.
    fake.store.clear();
    await watch(service, false, 10 * MINUTE);
    expect(subjects()).toEqual(['ClawAI ALERT']);
  });
});
