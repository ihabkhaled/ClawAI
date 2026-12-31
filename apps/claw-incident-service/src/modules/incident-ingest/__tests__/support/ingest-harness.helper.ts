import { createHmac, generateKeyPairSync, type KeyObject, randomBytes, sign } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';

import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { AuthGuard } from '@claw/shared-auth';
import {
  API_PREFIX,
  USER_JWT_AUDIENCE,
  USER_JWT_ISSUER,
  USER_TOKEN_KIND,
} from '@claw/shared-constants';
import { CachedSettingsReader, type StoredSettingRow } from '@claw/shared-settings';
import { UserRole } from '@claw/shared-types';
import { type Mock, vi } from 'vitest';

import { IncidentErrorFilter } from '../../../../app/filters/incident-error.filter';
import { isIncidentEventsJson } from '../../../../app/utilities/incident-events-body.utility';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import {
  INCIDENT_BODY_CEILING_BYTES,
  INCIDENT_FORM_BODY_BYTES,
} from '../../../incidents/constants/incident-event-contract.constants';
import {
  INCIDENT_EVENTS_METHOD,
  INCIDENT_EVENTS_PATH,
} from '../../../incidents/constants/incident-routes.constants';
import {
  INCIDENT_KEY_ID_HEADER,
  INCIDENT_NONCE_HEADER,
  INCIDENT_SIGNATURE_HEADER,
  INCIDENT_TIMESTAMP_HEADER,
} from '../../../incidents/constants/incident-signature.constants';
import {
  INCIDENT_BUDGETS,
  INCIDENT_CONFIG,
  INCIDENT_KEYS,
  INCIDENT_METRICS,
  INCIDENT_NONCES,
  INCIDENT_QUEUE,
} from '../../../incidents/constants/incident-tokens.constants';
import {
  IncidentBudgetOutcome,
  IncidentNonceOutcome,
} from '../../../incidents/enums/incident-decision.enum';
import type {
  IncidentBudgetDecision,
  IncidentNonceInput,
} from '../../../incidents/types/incident-decision.types';
import type { IncidentSigningKey } from '../../../incidents/types/incident-key.types';
import {
  buildBatchSigningText,
  sha256Hex,
} from '../../../incidents/utilities/incident-signature.utility';
import { createLoadedSettingsReader } from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { IncidentIngestController } from '../../controllers/incident-ingest.controller';
import { IncidentAuthenticityManager } from '../../managers/incident-authenticity.manager';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';
import { IncidentBatchManager } from '../../managers/incident-batch.manager';
import { IncidentEventRepository } from '../../repositories/incident-event.repository';
import { IncidentIngestService } from '../../services/incident-ingest.service';
import { IncidentRefusalService } from '../../services/incident-refusal.service';
import { IncidentSanitizerService } from '../../services/incident-sanitizer.service';

export const USER_A = 'user-a';
export const USER_B = 'user-b';
export const INSTALLATION_A = '6f0c7a52-3f0e-4c6e-9d6a-0d3b1f5f7a01';
export const INSTALLATION_B = '6f0c7a52-3f0e-4c6e-9d6a-0d3b1f5f7a02';

type StoredRow = Record<string, unknown> & {
  eventId: string;
  userId: string;
  contentHash: string;
  mismatchCount: number;
};

/** Holds rows the way the table does: the first write of an id wins. */
export class FakeEventTable {
  readonly rows = new Map<string, StoredRow>();
  failure: Error | null = null;

  readonly incidentEvent = {
    createManyAndReturn: async ({ data }: { data: StoredRow[] }) => {
      if (this.failure !== null) throw this.failure;
      const fresh = data.filter((row) => !this.rows.has(row.eventId));
      for (const row of fresh) this.rows.set(row.eventId, { ...row, mismatchCount: 0 });
      return fresh.map((row) => ({ eventId: row.eventId }));
    },
    findMany: async ({ where }: { where: { eventId: { in: string[] } } }) =>
      where.eventId.in.flatMap((id) => {
        const row = this.rows.get(id);
        return row === undefined ? [] : [row];
      }),
    updateMany: async ({ where }: { where: { eventId: { in: string[] }; userId: string } }) => {
      for (const id of where.eventId.in) {
        const row = this.rows.get(id);
        if (row?.userId === where.userId) row.mismatchCount += 1;
      }
      return { count: where.eventId.in.length };
    },
  };
}

export class FakeKeys {
  readonly keys = new Map<string, IncidentSigningKey>();
  readonly deleteAllForUser = vi.fn(async () => 0);
  failure: Error | null = null;

  readonly findSigningKey = vi.fn(async (keyId: string, userId: string) => {
    if (this.failure !== null) throw this.failure;
    const key = this.keys.get(keyId);
    return key?.userId === userId ? key : null;
  });
}

export class FakeNonces {
  readonly seen = new Map<string, string>();
  readonly issueChallenge = vi.fn(async () => null);
  readonly consumeChallenge: Mock = vi.fn();
  isDown = false;

  readonly claim = vi.fn(async ({ keyId, nonce, bodySha256 }: IncidentNonceInput) => {
    if (this.isDown) return { outcome: IncidentNonceOutcome.UNAVAILABLE };
    const id = `${keyId}\n${nonce}`;
    const first = this.seen.get(id);
    if (first === undefined) {
      this.seen.set(id, bodySha256);
      return { outcome: IncidentNonceOutcome.CLAIMED };
    }
    return {
      outcome: first === bodySha256 ? IncidentNonceOutcome.SAME_BODY : IncidentNonceOutcome.REUSED,
    };
  });
}

const ALLOWED: IncidentBudgetDecision = { outcome: IncidentBudgetOutcome.ALLOWED };

export type Installation = { keyId: string; privateKey: KeyObject; key: IncidentSigningKey };

export type Reply = {
  status: number;
  body: Record<string, unknown>;
  text: string;
  retryAfter: string | undefined;
};

export type SignOverrides = {
  method?: string;
  path?: string;
  timestamp?: string;
  nonce?: string;
  installationId?: string;
  signedBody?: string | Buffer;
};

export type SendOptions = {
  headers?: Record<string, string>;
  token?: string | null;
  path?: string;
  method?: string;
  chunks?: Buffer[];
};

/** One event that the contract accepts. */
export function anEvent(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    event_id: crypto.randomUUID(),
    event_type: 'TOOL_CALL',
    observed_at: new Date().toISOString(),
    sequence: 1,
    extension_version: '1.4.0',
    os_family: 'WINDOWS',
    tool_name: 'run_command',
    error_code: 'TOOL_TIMEOUT',
    message: 'The tool did not answer in time',
    attempt_count: 1,
    outcome: 'FAILURE',
    retryable: true,
    consent_category: 'DIAGNOSTICS_WITH_LOG_TAIL',
    ...overrides,
  };
}

export function aBatch(
  events: unknown[] = [anEvent()],
  overrides: Record<string, unknown> = {},
): string {
  return JSON.stringify({
    schema_version: 1,
    installation_id: INSTALLATION_A,
    events,
    ...overrides,
  });
}

export function unixSeconds(offset = 0): string {
  return String(Math.floor(Date.now() / 1000) + offset);
}

/**
 * The intake over real HTTP: the parsers of `main.ts`, the real token guard, the real error filter and the real
 * module code. Only the stores are fakes, and they are also the recorders: a refusal must leave them empty.
 */
export class IngestHarness {
  readonly table = new FakeEventTable();
  readonly keys = new FakeKeys();
  readonly nonces = new FakeNonces();
  readonly budgets = {
    consumeLookup: vi.fn(async (_input: unknown) => ALLOWED),
    consumeRequest: vi.fn(async (_input: unknown) => ALLOWED),
    consumeEvents: vi.fn(async (_input: unknown) => ALLOWED),
    consumeRegistration: vi.fn(async (_input: unknown) => ALLOWED),
  };
  readonly config: Record<'isOn' | 'isEnrolled' | 'list' | 'update', Mock> = {
    isOn: vi.fn(async (_key: unknown) => true),
    isEnrolled: vi.fn(async (_userId: string) => true),
    list: vi.fn(async () => []),
    update: vi.fn(),
  };
  readonly queue = { announceStored: vi.fn(async (_ids: readonly string[]) => undefined) };
  readonly metrics: { increment: Mock } = { increment: vi.fn() };
  private readonly secret = randomBytes(32).toString('hex');
  private app: NestExpressApplication | null = null;
  private port = 0;

  async start(settings: StoredSettingRow[] = []): Promise<void> {
    process.env['JWT_SECRET'] = this.secret;
    const reader = await createLoadedSettingsReader(async () => settings);
    const moduleRef = await Test.createTestingModule({
      controllers: [IncidentIngestController],
      providers: [
        IncidentAuthenticityManager,
        IncidentBatchManager,
        IncidentEventRepository,
        IncidentIngestService,
        IncidentRefusalService,
        IncidentSanitizerService,
        { provide: CachedSettingsReader, useValue: reader },
        { provide: PrismaService, useValue: prismaDouble(this.table) },
        { provide: INCIDENT_BUDGETS, useValue: this.budgets },
        { provide: INCIDENT_CONFIG, useValue: this.config },
        { provide: INCIDENT_KEYS, useValue: this.keys },
        { provide: INCIDENT_METRICS, useValue: this.metrics },
        { provide: INCIDENT_NONCES, useValue: this.nonces },
        { provide: INCIDENT_QUEUE, useValue: this.queue },
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_FILTER, useClass: IncidentErrorFilter },
      ],
    }).compile();
    const app = moduleRef.createNestApplication<NestExpressApplication>({
      bodyParser: false,
      logger: false,
    });
    app.useBodyParser('raw', {
      limit: INCIDENT_BODY_CEILING_BYTES,
      inflate: false,
      type: isIncidentEventsJson,
    });
    app.useBodyParser('json', { limit: INCIDENT_FORM_BODY_BYTES, inflate: false });
    app.setGlobalPrefix(API_PREFIX);
    await app.listen(0, '127.0.0.1');
    this.app = app;
    this.port = (app.getHttpServer().address() as AddressInfo).port;
  }

  async stop(): Promise<void> {
    await this.app?.close();
  }

  /** Clean recorders and healthy stores, keeping the running server. */
  reset(): void {
    this.table.rows.clear();
    this.table.failure = null;
    this.keys.keys.clear();
    this.keys.failure = null;
    this.nonces.seen.clear();
    this.nonces.isDown = false;
    vi.clearAllMocks();
    this.budgets.consumeLookup.mockImplementation(async () => ALLOWED);
    this.budgets.consumeRequest.mockImplementation(async () => ALLOWED);
    this.budgets.consumeEvents.mockImplementation(async () => ALLOWED);
    this.config.isOn.mockImplementation(async () => true);
    this.config.isEnrolled.mockImplementation(async () => true);
  }

  register(userId = USER_A, installationId = INSTALLATION_A): Installation {
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    const keyId = `k${randomBytes(12).toString('hex')}`;
    const key: IncidentSigningKey = {
      id: keyId,
      userId,
      installationId,
      publicKey: String(publicKey.export({ format: 'jwk' })['x']),
      isNewAccount: false,
    };
    this.keys.keys.set(keyId, key);
    return { keyId, privateKey, key };
  }

  token(userId = USER_A, claims: Record<string, unknown> = {}, secret = this.secret): string {
    const now = Math.floor(Date.now() / 1000);
    const encode = (value: unknown): string =>
      Buffer.from(JSON.stringify(value)).toString('base64url');
    const payload = {
      sub: userId,
      email: `${userId}@example.test`,
      role: UserRole.USER,
      sessionId: `session-${userId}`,
      tokenKind: USER_TOKEN_KIND,
      iss: USER_JWT_ISSUER,
      aud: USER_JWT_AUDIENCE,
      iat: now,
      exp: now + 600,
      ...claims,
    };
    const signed = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(payload)}`;
    return `${signed}.${createHmac('sha256', secret).update(signed).digest('base64url')}`;
  }

  /** The four headers an honest client sends for `body`, unless an override says otherwise. */
  signHeaders(
    from: Installation,
    body: string | Buffer,
    overrides: SignOverrides = {},
  ): Record<string, string> {
    const timestamp = overrides.timestamp ?? unixSeconds();
    const nonce = overrides.nonce ?? randomBytes(24).toString('base64url');
    const text = buildBatchSigningText({
      method: overrides.method ?? INCIDENT_EVENTS_METHOD,
      path: overrides.path ?? INCIDENT_EVENTS_PATH,
      bodySha256: sha256Hex(overrides.signedBody ?? body),
      timestamp,
      nonce,
      installationId: overrides.installationId ?? from.key.installationId,
      keyId: from.keyId,
    });
    return {
      [INCIDENT_KEY_ID_HEADER]: from.keyId,
      [INCIDENT_TIMESTAMP_HEADER]: timestamp,
      [INCIDENT_NONCE_HEADER]: nonce,
      [INCIDENT_SIGNATURE_HEADER]: sign(null, Buffer.from(text), from.privateKey).toString(
        'base64url',
      ),
    };
  }

  /** `token: null` sends no Authorization header at all. */
  send(body: string | Buffer, options: SendOptions = {}): Promise<Reply> {
    const token = options.token === undefined ? this.token() : options.token;
    return new Promise((resolve, reject) => {
      const outgoing = httpRequest(
        {
          host: '127.0.0.1',
          port: this.port,
          path: options.path ?? INCIDENT_EVENTS_PATH,
          method: options.method ?? INCIDENT_EVENTS_METHOD,
          headers: {
            'content-type': 'application/json',
            ...(token === null ? {} : { authorization: `Bearer ${token}` }),
            ...options.headers,
          },
        },
        (incoming) => {
          const parts: Buffer[] = [];
          incoming.on('data', (part: Buffer) => parts.push(part));
          incoming.on('end', () => {
            const text = Buffer.concat(parts).toString('utf8');
            resolve({
              status: incoming.statusCode ?? 0,
              body: text === '' ? {} : (JSON.parse(text) as Record<string, unknown>),
              text,
              retryAfter: incoming.headers['retry-after'],
            });
          });
        },
      );
      outgoing.on('error', reject);
      if (options.chunks === undefined) {
        outgoing.end(body);
        return;
      }
      // No Content-Length: Node then sends the parts as a chunked body.
      for (const chunk of options.chunks) outgoing.write(chunk);
      outgoing.end();
    });
  }

  /** Signs and sends as an honest client of user A would. */
  post(from: Installation, body: string | Buffer, overrides: SignOverrides = {}): Promise<Reply> {
    return this.send(body, {
      token: this.token(from.key.userId),
      headers: this.signHeaders(from, body, overrides),
    });
  }

  /** What every refusal must leave behind: nothing stored and nothing queued. */
  sideEffects(): { rows: number; queued: number } {
    return { rows: this.table.rows.size, queued: this.queue.announceStored.mock.calls.length };
  }

  storedRow(eventId: unknown): StoredRow | undefined {
    return this.table.rows.get(String(eventId));
  }
}

export const NO_SIDE_EFFECTS = { rows: 0, queued: 0 };
