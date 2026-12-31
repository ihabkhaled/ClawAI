import { HttpStatus } from '@nestjs/common';
import { Locale } from '@claw/shared-types';

import { AppConfig } from '../../../app/config/app.config';
import { BusinessException } from '../../../common/errors/business.exception';
import type { FileDeliveryReceipt } from '../../../generated/prisma';
import { DeliveryMailAdapter } from '../adapters/delivery-mail.adapter';
import { DeliveryDriveClient } from '../clients/delivery-drive.client';
import { DeliveryFileClient } from '../clients/delivery-file.client';
import { DELIVERY_TRANSLATIONS } from '../delivery-translations';
import { confirmDeliverySchema, prepareDeliverySchema } from '../dto/delivery.dto';
import { DeliveryChannel } from '../enums/delivery-channel.enum';
import { DeliveryErrorCode } from '../enums/delivery-error-code.enum';
import { DeliveryReceiptRepository } from '../repositories/delivery-receipt.repository';
import { prismaDouble } from '../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';
import { DeliveryRepository } from '../repositories/delivery.repository';
import { DeliveryAuditService } from '../services/delivery-audit.service';
import { DeliveryDriveService } from '../services/delivery-drive.service';
import { DeliveryScanService } from '../services/delivery-scan.service';
import { DeliveryService } from '../services/delivery.service';
import { safeDeliveryFilename } from '../utilities/delivery-text.utility';

const sent = vi.hoisted(() => ({
  mails: [] as Array<Record<string, unknown>>,
  /** What the SMTP server does with a message: accept it, refuse it, or never answer. */
  behaviour: 'accept' as 'accept' | 'refuse' | 'stall',
}));

vi.mock('@claw/shared-utilities/email', () => ({
  createSmtpEmailTransport: () => ({
    send: async (message: Record<string, unknown>): Promise<void> => {
      sent.mails.push(message);
      if (sent.behaviour === 'refuse') throw new Error('550 owner@example.test');
      if (sent.behaviour === 'stall') await new Promise(() => {});
    },
  }),
}));

const OWNER = { id: 'user-1', email: 'owner@example.test' };
const STRANGER = { id: 'user-2', email: 'stranger@example.test' };
const PDF = Buffer.from('%PDF-1.7 made-up');

type Settings = ConstructorParameters<typeof DeliveryService>[7];

class FakeRedis {
  readonly values = new Map<string, string>();
  async set(key: string, value: string): Promise<void> {
    this.values.set(key, value);
  }
  async getdel(key: string): Promise<string | null> {
    const value = this.values.get(key) ?? null;
    this.values.delete(key);
    return value;
  }
  async del(key: string): Promise<void> {
    this.values.delete(key);
  }
  async incr(key: string): Promise<number> {
    const total = Number(this.values.get(key) ?? 0) + 1;
    this.values.set(key, String(total));
    return total;
  }
  async expire(): Promise<void> {}
}

/** The unique key on user and request, and an update that only lands on the row it was read as. */
class FakeReceipts {
  rows: FileDeliveryReceipt[] = [];
  private tick = Date.now();

  private at(): Date {
    this.tick = Math.max(this.tick + 1, Date.now());
    return new Date(this.tick);
  }
  private matches(row: FileDeliveryReceipt, where: Partial<FileDeliveryReceipt>): boolean {
    return Object.entries(where).every(
      ([key, value]) => String(Reflect.get(row, key)) === String(value),
    );
  }
  async createMany(args: { data: Partial<FileDeliveryReceipt>[] }): Promise<{ count: number }> {
    const fresh = args.data.filter(
      ({ userId, requestId }) =>
        !this.rows.some((row) => row.userId === userId && row.requestId === requestId),
    );
    for (const data of fresh) {
      const row = { id: `r${String(this.rows.length)}`, url: null, updatedAt: this.at(), ...data };
      this.rows.push(row as FileDeliveryReceipt);
    }
    return { count: fresh.length };
  }
  async findFirst({ where }: { where: Partial<FileDeliveryReceipt> }) {
    const found = this.rows.find((row) => this.matches(row, where));
    return found === undefined ? null : { ...found };
  }
  async updateMany(args: { where: object; data: object }): Promise<{ count: number }> {
    const hit = this.rows.filter((row) => this.matches(row, args.where));
    for (const row of hit) Object.assign(row, args.data, { updatedAt: this.at() });
    return { count: hit.length };
  }
  async deleteMany({ where }: { where: object }): Promise<void> {
    this.rows = this.rows.filter((row) => !this.matches(row, where));
  }
}

const world = {
  scanStatus: 200,
  scanBody: { clean: true } as unknown,
  owner: OWNER.id,
  filename: 'report.pdf',
  sizeBytes: PDF.length,
  content: PDF,
  retentionExpiresAt: null as string | null,
  provenance: undefined as unknown,
  driveStatus: 200,
  driveError: null as Error | null,
  calls: [] as Array<{ url: string; init: RequestInit }>,
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

function fakeFetch(url: string | URL | Request, init: RequestInit = {}): Promise<Response> {
  const target = String(url);
  world.calls.push({ url: target, init });
  if (target.includes('/metadata-internal/')) {
    return Promise.resolve(
      json({
        id: 'file-1',
        userId: world.owner,
        filename: world.filename,
        mimeType: 'application/pdf',
        sizeBytes: world.sizeBytes,
        retentionExpiresAt: world.retentionExpiresAt,
        provenance: world.provenance,
      }),
    );
  }
  if (target.includes('/content?')) {
    return Promise.resolve(
      json({
        filename: world.filename,
        mimeType: 'application/pdf',
        content: world.content.toString('base64'),
      }),
    );
  }
  if (target.includes('/internal/files/scan')) {
    return Promise.resolve(json(world.scanBody, world.scanStatus));
  }
  if (world.driveError !== null) return Promise.reject(world.driveError);
  return Promise.resolve(
    json({ id: 'drive-1', webViewLink: 'https://drive.google.com/file/d/1' }, world.driveStatus),
  );
}

const redis = new FakeRedis();
const receipts = new FakeReceipts();
const publish = vi.fn(async () => {});
const connector = { id: 'c1', userId: OWNER.id, name: 'My Drive', permissionLevel: 'WRITE' };
const findConnectors = vi.fn(async () => [connector]);

const DEFAULTS: Settings = { get: (definition) => definition.default };

function build(settings: Settings = DEFAULTS): DeliveryService {
  return new DeliveryService(
    new DeliveryFileClient(),
    new DeliveryScanService(),
    new DeliveryMailAdapter(),
    new DeliveryDriveService(
      { findUsableByUserAndProviders: findConnectors } as never,
      { getValidAccessToken: async () => 'token-value' } as never,
    ),
    new DeliveryDriveClient(),
    new DeliveryRepository(redis as never),
    new DeliveryAuditService({ publish } as never),
    settings,
    new DeliveryReceiptRepository(prismaDouble({ fileDeliveryReceipt: receipts })),
  );
}

function overridden(key: string, value: number | boolean): Settings {
  return {
    get: (definition) =>
      (definition.key === key ? value : definition.default) as typeof definition.default,
  };
}

const emailAsk = prepareDeliverySchema.parse({ fileId: 'file-1', channel: 'EMAIL' });
const driveAsk = prepareDeliverySchema.parse({ fileId: 'file-1', channel: 'DRIVE' });

function codeOf(code: DeliveryErrorCode): object {
  return expect.objectContaining({ code });
}

const driveUploads = (): number =>
  world.calls.filter((call) => call.url.includes('upload/drive')).length;

beforeEach(() => {
  Object.assign(process.env, {
    CONTACT_EMAIL_ENABLED: 'true',
    CONTACT_EMAIL_PROVIDER: 'smtp',
    CONTACT_EMAIL_FROM: 'noreply@example.test',
    CONTACT_SMTP_HOST: 'smtp.example.test',
    CONTACT_SMTP_USER: 'mailer',
    CONTACT_SMTP_PASS: 'x'.repeat(8),
  });
  Object.assign(world, {
    scanStatus: 200,
    scanBody: { clean: true },
    owner: OWNER.id,
    filename: 'report.pdf',
    sizeBytes: PDF.length,
    content: PDF,
    retentionExpiresAt: null,
    provenance: null,
    driveStatus: 200,
    driveError: null,
    calls: [],
  });
  sent.mails.length = 0;
  sent.behaviour = 'accept';
  redis.values.clear();
  receipts.rows = [];
  publish.mockClear();
  findConnectors.mockResolvedValue([connector]);
  AppConfig.validate();
  vi.stubGlobal('fetch', vi.fn(fakeFetch));
});

afterEach(() => vi.unstubAllGlobals());

describe('delivery needs an explicit confirmation', () => {
  it('sends nothing on prepare and once on confirm', async () => {
    const service = build();
    const preview = await service.prepare(OWNER, emailAsk);
    expect(preview).toMatchObject({ requiresConfirmation: true, destination: OWNER.email });
    expect(sent.mails).toHaveLength(0);

    await service.confirm(OWNER, preview.deliveryId);
    expect(sent.mails).toHaveLength(1);
    expect(sent.mails[0]).toMatchObject({ to: OWNER.email, subject: 'Your file: report.pdf' });

    await expect(service.confirm(OWNER, preview.deliveryId)).rejects.toEqual(
      codeOf(DeliveryErrorCode.CONFIRMATION_EXPIRED),
    );
    expect(sent.mails).toHaveLength(1);
  });

  it('sends once when two confirmations race', async () => {
    const service = build();
    const { deliveryId } = await service.prepare(OWNER, emailAsk);
    const results = await Promise.allSettled([
      service.confirm(OWNER, deliveryId),
      service.confirm(OWNER, deliveryId),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(sent.mails).toHaveLength(1);
  });

  it('cannot be confirmed by another user, or after cancel', async () => {
    const service = build();
    const { deliveryId } = await service.prepare(OWNER, emailAsk);
    await expect(service.confirm(STRANGER, deliveryId)).rejects.toThrow(BusinessException);
    await service.cancel(OWNER, deliveryId);
    await expect(service.confirm(OWNER, deliveryId)).rejects.toThrow(BusinessException);
    expect(sent.mails).toHaveLength(0);
  });
});

describe('one request of the chat is sent once, however often its card is used', () => {
  const ask = (channel: 'EMAIL' | 'DRIVE') =>
    prepareDeliverySchema.parse({ fileId: 'file-1', channel, requestId: 'message-1' });

  it.each(['EMAIL', 'DRIVE'] as const)(
    'answers a second %s confirm with the first result after a reload',
    async (channel) => {
      const service = build();
      const first = await service.prepare(OWNER, ask(channel));
      const sentOnce = await service.confirm(OWNER, first.deliveryId);

      const afterReload = await service.prepare(OWNER, ask(channel));

      expect(await service.confirm(OWNER, afterReload.deliveryId)).toEqual(sentOnce);
      expect(sent.mails.length + driveUploads()).toBe(1);
      expect(await service.receipt(OWNER, 'message-1')).toEqual({
        state: 'SENT',
        destination: sentOnce.destination,
        url: sentOnce.url,
      });
    },
  );

  it('sends once when two open tabs confirm together', async () => {
    const service = build();
    const tabs = [
      await service.prepare(OWNER, ask('EMAIL')),
      await service.prepare(OWNER, ask('EMAIL')),
    ];
    const results = await Promise.allSettled(
      tabs.map(({ deliveryId }) => service.confirm(OWNER, deliveryId)),
    );
    expect(results.some((result) => result.status === 'fulfilled')).toBe(true);
    expect(sent.mails).toHaveLength(1);
  });

  it('is asked again after a plain failure', async () => {
    const service = build();
    sent.behaviour = 'refuse';
    const failed = await service.prepare(OWNER, ask('EMAIL'));
    await expect(service.confirm(OWNER, failed.deliveryId)).rejects.toThrow(BusinessException);
    expect(await service.receipt(OWNER, 'message-1')).toMatchObject({ state: null });

    sent.behaviour = 'accept';
    const again = await service.prepare(OWNER, ask('EMAIL'));
    await expect(service.confirm(OWNER, again.deliveryId)).resolves.toMatchObject({
      delivered: true,
    });
  });

  it('that may have arrived goes out again only when the user asks after being told', async () => {
    const service = build();
    const [first, otherTab] = [
      await service.prepare(OWNER, ask('DRIVE')),
      await service.prepare(OWNER, ask('DRIVE')),
    ];
    world.driveError = Object.assign(new Error('late'), { name: 'TimeoutError' });
    const uncertain = codeOf(DeliveryErrorCode.UNCERTAIN);
    await expect(service.confirm(OWNER, first.deliveryId)).rejects.toEqual(uncertain);
    expect(await service.receipt(OWNER, 'message-1')).toMatchObject({ state: 'UNCERTAIN' });

    world.driveError = null;
    await expect(service.confirm(OWNER, otherTab.deliveryId)).rejects.toEqual(uncertain);
    expect(driveUploads()).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 20));
    const asked = await service.prepare(OWNER, ask('DRIVE'));
    await service.confirm(OWNER, asked.deliveryId);
    expect(driveUploads()).toBe(2);
  });

  it('is not sent again while the first is still on its way or its server died', async () => {
    const service = build();
    const first = await service.prepare(OWNER, ask('EMAIL'));
    await service.confirm(OWNER, first.deliveryId);
    const [row] = receipts.rows;
    Object.assign(row ?? {}, { state: 'SENDING' });
    const second = await service.prepare(OWNER, ask('EMAIL'));
    await expect(service.confirm(OWNER, second.deliveryId)).rejects.toEqual(
      codeOf(DeliveryErrorCode.UNCERTAIN),
    );
    Object.assign(row ?? {}, { updatedAt: new Date(Date.now() - 3_600_000) });
    expect(await service.receipt(OWNER, 'message-1')).toMatchObject({ state: 'UNCERTAIN' });
    expect(sent.mails).toHaveLength(1);
  });

  it("says nothing about another user's request", async () => {
    const service = build();
    const { deliveryId } = await service.prepare(OWNER, ask('EMAIL'));
    await service.confirm(OWNER, deliveryId);
    expect(await service.receipt(STRANGER, 'message-1')).toEqual({
      state: null,
      destination: null,
      url: null,
    });
  });
});

describe('only the signed-in user, only their own file', () => {
  it('refuses any recipient field and a confirmation that is not true', () => {
    for (const extra of [{ to: 'x@y.test' }, { recipient: 'x@y.test' }, { userId: 'user-2' }]) {
      expect(prepareDeliverySchema.safeParse({ ...emailAsk, ...extra }).success).toBe(false);
    }
    expect(prepareDeliverySchema.safeParse({ ...emailAsk, fileId: '../../etc' }).success).toBe(
      false,
    );
    for (const body of [
      {},
      { confirm: false },
      { confirm: 'true' },
      { confirm: true, to: 'a@b' },
    ]) {
      expect(confirmDeliverySchema.safeParse(body).success).toBe(false);
    }
  });

  it("answers 'missing' for someone else's file and never reads its bytes", async () => {
    world.owner = STRANGER.id;
    await expect(build().prepare(OWNER, emailAsk)).rejects.toEqual(
      codeOf(DeliveryErrorCode.SOURCE_MISSING),
    );
    expect(world.calls.some((call) => call.url.includes('/content?'))).toBe(false);
  });

  it('does not offer or send a file that expired or was deleted and is not swept yet', async () => {
    const service = build();
    const { deliveryId } = await service.prepare(OWNER, emailAsk);
    world.retentionExpiresAt = new Date(Date.now() - 1000).toISOString();
    await expect(service.prepare(OWNER, emailAsk)).rejects.toEqual(
      codeOf(DeliveryErrorCode.SOURCE_MISSING),
    );
    await expect(service.confirm(OWNER, deliveryId)).rejects.toEqual(
      codeOf(DeliveryErrorCode.SOURCE_MISSING),
    );
    expect(sent.mails).toHaveLength(0);
    world.retentionExpiresAt = new Date(Date.now() + 60_000).toISOString();
    await expect(service.prepare(OWNER, emailAsk)).resolves.toMatchObject({ channel: 'EMAIL' });
  });

  it('refuses a token address that could name a second recipient', async () => {
    await expect(
      build().prepare({ id: OWNER.id, email: 'a@b.test, c@d.test' }, emailAsk),
    ).rejects.toEqual(codeOf(DeliveryErrorCode.NO_EMAIL_ADDRESS));
  });

  it("never uses a colleague's or a read-only Drive connection", async () => {
    findConnectors.mockResolvedValue([
      { ...connector, userId: STRANGER.id },
      { ...connector, permissionLevel: 'READ' },
    ]);
    await expect(build().prepare(OWNER, driveAsk)).rejects.toEqual(
      codeOf(DeliveryErrorCode.DRIVE_NOT_CONNECTED),
    );
  });
});

describe('only scanned bytes leave', () => {
  it.each([
    ['infected', 422, { clean: false }, DeliveryErrorCode.SCAN_REFUSED],
    ['scanner down', 503, {}, DeliveryErrorCode.SCANNER_UNAVAILABLE],
    ['unreadable verdict', 200, {}, DeliveryErrorCode.SCANNER_UNAVAILABLE],
  ])('refuses both channels when %s', async (_name, status, body, code) => {
    Object.assign(world, { scanStatus: status, scanBody: body });
    const service = build();
    for (const ask of [emailAsk, driveAsk]) {
      const { deliveryId } = await service.prepare(OWNER, ask);
      await expect(service.confirm(OWNER, deliveryId)).rejects.toEqual(codeOf(code));
    }
    expect(sent.mails).toHaveLength(0);
    expect(driveUploads()).toBe(0);
  });

  it('uploads the exact bytes to Drive, binary safe, after the scan', async () => {
    world.content = Buffer.from([0, 255, 13, 10, 128, 0]);
    const service = build();
    const { deliveryId, destination } = await service.prepare(OWNER, driveAsk);
    expect(destination).toBe('My Drive');
    const outcome = await service.confirm(OWNER, deliveryId);
    expect(outcome.url).toBe('https://drive.google.com/file/d/1');
    const upload = world.calls.at(-1);
    expect(upload?.url).toContain('upload/drive/v3/files');
    expect((upload?.init.body as Buffer).includes(world.content)).toBe(true);
    expect(world.calls.at(-2)?.url).toContain('/internal/files/scan');
  });

  it('reports a Drive failure and audits it without the address or the name', async () => {
    world.driveStatus = 500;
    const service = build();
    const { deliveryId } = await service.prepare(OWNER, driveAsk);
    await expect(service.confirm(OWNER, deliveryId)).rejects.toEqual(
      codeOf(DeliveryErrorCode.SEND_FAILED),
    );
    expect(publish).toHaveBeenCalledTimes(1);
    const audit = JSON.stringify(publish.mock.calls[0]);
    expect(audit).toContain(DeliveryErrorCode.SEND_FAILED);
    expect(audit).not.toContain(OWNER.email);
    expect(audit).not.toContain('report.pdf');
  });
});

describe('a file that came from a media platform', () => {
  const PLATFORM = { origin: 'platform', platform: 'YOUTUBE' };
  const switchedOff = overridden('delivery.platform_media_enabled', false);
  const driveMetadata = (): Record<string, unknown> => {
    const upload = world.calls.find((call) => call.url.includes('upload/drive'));
    const metadata = /\{.*\}/u.exec(String(upload?.init.body))?.[0] ?? '{}';
    return JSON.parse(metadata) as Record<string, unknown>;
  };

  it('keeps its origin on the Drive copy and tells the user it is for them alone', async () => {
    world.provenance = PLATFORM;
    const service = build();
    const preview = await service.prepare(OWNER, driveAsk);
    expect(preview.platformMedia).toBe(true);

    await service.confirm(OWNER, preview.deliveryId);

    expect(driveMetadata()).toEqual({
      name: 'report.pdf',
      mimeType: 'application/pdf',
      description: DELIVERY_TRANSLATIONS.en.platformNote,
      appProperties: { clawaiOrigin: 'platform', clawaiPlatform: 'YOUTUBE' },
    });
    expect(JSON.stringify(publish.mock.calls[0])).toContain('"origin":"platform"');
  });

  it('says so in the mail, in the language of the user', async () => {
    world.provenance = PLATFORM;
    const service = build();
    const { deliveryId } = await service.prepare(OWNER, { ...emailAsk, language: Locale.DE });

    await service.confirm(OWNER, deliveryId);

    expect(sent.mails[0]?.['text']).toContain(DELIVERY_TRANSLATIONS.de.platformNote);
    expect(sent.mails[0]?.['html']).toContain(DELIVERY_TRANSLATIONS.de.platformNote);
  });

  it.each([null, undefined, { origin: 'upload' }, { origin: 'generated' }, { origin: 'link' }])(
    'adds nothing to any other file, and sends it with the switch off: %j',
    async (provenance) => {
      world.provenance = provenance;
      const service = build(switchedOff);
      const mail = await service.prepare(OWNER, emailAsk);
      expect(mail.platformMedia).toBe(false);
      await service.confirm(OWNER, mail.deliveryId);
      expect(sent.mails[0]?.['text']).toBe(
        DELIVERY_TRANSLATIONS.en.emailBody.replace('{filename}', 'report.pdf'),
      );
      const drive = await service.prepare(OWNER, driveAsk);
      await service.confirm(OWNER, drive.deliveryId);
      expect(driveMetadata()).toEqual({ name: 'report.pdf', mimeType: 'application/pdf' });
    },
  );

  it.each([PLATFORM, { origin: 'nonsense' }, 'damaged'])(
    'is refused when the admin switched it off, and so is an origin nobody can read: %j',
    async (provenance) => {
      world.provenance = provenance;
      for (const ask of [emailAsk, driveAsk]) {
        await expect(build(switchedOff).prepare(OWNER, ask)).rejects.toEqual(
          codeOf(DeliveryErrorCode.CHANNEL_DISABLED),
        );
      }
    },
  );

  it('is stopped when the switch goes off between the question and the yes', async () => {
    world.provenance = PLATFORM;
    const { deliveryId } = await build().prepare(OWNER, emailAsk);

    await expect(build(switchedOff).confirm(OWNER, deliveryId)).rejects.toEqual(
      codeOf(DeliveryErrorCode.CHANNEL_DISABLED),
    );
    expect(sent.mails).toHaveLength(0);
    expect(world.calls.some((call) => call.url.includes('/content?'))).toBe(false);
  });
});

describe('a send with no answer', () => {
  it('stops waiting for a stalled mail server at the time limit and says it is not sure', async () => {
    sent.behaviour = 'stall';
    const service = build(overridden('delivery.timeout_seconds', 0.05));
    const { deliveryId } = await service.prepare(OWNER, emailAsk);
    await expect(service.confirm(OWNER, deliveryId)).rejects.toMatchObject({
      code: DeliveryErrorCode.UNCERTAIN,
      status: HttpStatus.GATEWAY_TIMEOUT,
    });
  });

  it('reports a refused mail as not sent', async () => {
    sent.behaviour = 'refuse';
    const service = build();
    const { deliveryId } = await service.prepare(OWNER, emailAsk);
    await expect(service.confirm(OWNER, deliveryId)).rejects.toEqual(
      codeOf(DeliveryErrorCode.SEND_FAILED),
    );
  });

  it.each([
    ['TimeoutError', DeliveryErrorCode.UNCERTAIN],
    ['TypeError', DeliveryErrorCode.SEND_FAILED],
  ])('reads a Drive upload that ends in %s as %s', async (name, code) => {
    world.driveError = Object.assign(new Error('x'), { name });
    const service = build();
    const { deliveryId } = await service.prepare(OWNER, driveAsk);
    await expect(service.confirm(OWNER, deliveryId)).rejects.toEqual(codeOf(code));
  });
});

describe('limits and switches', () => {
  it('refuses an oversize file with the number, before and after the declared size', async () => {
    world.sizeBytes = 10_000_001;
    await expect(build().prepare(OWNER, emailAsk)).rejects.toMatchObject({
      code: DeliveryErrorCode.LIMIT_EXCEEDED,
      status: HttpStatus.PAYLOAD_TOO_LARGE,
      details: { limit: 10 },
    });
    world.sizeBytes = 1;
    const service = build(overridden('delivery.email_max_bytes', 4));
    const { deliveryId } = await service.prepare(OWNER, emailAsk);
    await expect(service.confirm(OWNER, deliveryId)).rejects.toEqual(
      codeOf(DeliveryErrorCode.LIMIT_EXCEEDED),
    );
    expect(sent.mails).toHaveLength(0);
  });

  it('rate limits per user', async () => {
    const service = build(overridden('delivery.max_per_hour', 1));
    const first = await service.prepare(OWNER, emailAsk);
    const second = await service.prepare(OWNER, emailAsk);
    await service.confirm(OWNER, first.deliveryId);
    await expect(service.confirm(OWNER, second.deliveryId)).rejects.toEqual(
      codeOf(DeliveryErrorCode.RATE_LIMITED),
    );
    expect(sent.mails).toHaveLength(1);
  });

  it('honours the off switch and missing SMTP settings', async () => {
    await expect(
      build(overridden('delivery.email_enabled', false)).prepare(OWNER, emailAsk),
    ).rejects.toEqual(codeOf(DeliveryErrorCode.CHANNEL_DISABLED));
    delete process.env['CONTACT_SMTP_PASS'];
    await expect(build().prepare(OWNER, emailAsk)).rejects.toEqual(
      codeOf(DeliveryErrorCode.EMAIL_UNAVAILABLE),
    );
  });
});

describe('text', () => {
  it('cleans hostile file names', () => {
    expect(safeDeliveryFilename('../../a\r\nBcc: x@y.pdf')).toBe('aBcc: x@y.pdf');
    expect(safeDeliveryFilename('photo‮gpj.exe')).toBe('photogpj.exe');
    expect(safeDeliveryFilename('..')).toBe('file');
  });

  it('keeps the extension of a very long name', () => {
    for (const stem of ['a'.repeat(251), 'تقرير '.repeat(40), '📄'.repeat(210)]) {
      const name = safeDeliveryFilename(`${stem}.pdf`);
      expect(name.endsWith('.pdf')).toBe(true);
      expect([...name]).toHaveLength(200);
      expect(name).not.toMatch(/\p{Cs}/u);
    }
    expect(safeDeliveryFilename('b'.repeat(300))).toBe('b'.repeat(200));
  });

  it('has every message in all 13 locales and escapes the name in HTML', async () => {
    const keys = Object.keys(DELIVERY_TRANSLATIONS.en.errors);
    for (const locale of Object.values(Locale)) {
      expect(Object.keys(DELIVERY_TRANSLATIONS[locale].errors)).toEqual(keys);
      expect(DELIVERY_TRANSLATIONS[locale].emailBody).toContain('{filename}');
      expect(DELIVERY_TRANSLATIONS[locale].platformNote.length).toBeGreaterThan(20);
    }
    for (const code of Object.values(DeliveryErrorCode)) expect(keys).toContain(code);
    world.filename = '<img src=x>$&.pdf';
    const service = build();
    const { deliveryId } = await service.prepare(OWNER, {
      ...emailAsk,
      channel: DeliveryChannel.EMAIL,
      language: Locale.AR,
    });
    await service.confirm(OWNER, deliveryId);
    expect(sent.mails[0]?.['html']).toContain('&lt;img src=x&gt;$&amp;.pdf');
    expect(sent.mails[0]?.['html']).toContain('dir="rtl"');
  });
});
