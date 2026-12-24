import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { ENTITLEMENTS_ADAPTER } from '@claw/shared-entitlements';
import { CachedSettingsReader, type StoredSettingRow } from '@claw/shared-settings';
import { Permission } from '@claw/shared-types';
import { assertSafeRequestUrl, declaredHost } from '@claw/shared-utilities';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';

import { GlobalExceptionFilter } from '../../../../app/filters/global-exception.filter';
import { saveFile } from '../../../../common/utilities';
import { ClamavClient } from '../../../../infrastructure/clamav/clamav.client';
import { RedisService } from '../../../../infrastructure/redis/redis.service';
import { FileRemovalManager } from '../../../files/managers/file-removal.manager';
import { FileSecurityManager } from '../../../files/managers/file-security.manager';
import { FileSlotManager } from '../../../files/managers/file-slot.manager';
import { FileReplayRepository } from '../../../files/repositories/file-replay.repository';
import { FilesRepository } from '../../../files/repositories/files.repository';
import { FilesService } from '../../../files/services/files.service';
import {
  createLoadedSettingsReader,
  storedRow,
} from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { FileTransformInternalController } from '../../controllers/file-transform-internal.controller';
import type { FileTransformResponse } from '../../types/file-transform.types';
import { TransformAllowanceManager } from '../../managers/transform-allowance.manager';
import { TransformJobManager } from '../../managers/transform-job.manager';
import { TransformSlotsManager } from '../../managers/transform-slots.manager';
import { TransformSourceManager } from '../../managers/transform-source.manager';
import { FileTransformService } from '../../services/file-transform.service';

export type StoredRow = {
  id: string;
  userId: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  storagePath: string;
  retentionExpiresAt: Date | null;
  provenance?: unknown;
} & Record<string, unknown>;

type HoldState = 'RESERVED' | 'CONSUMED' | 'RELEASED';

/** auth-service as far as this feature sees it: one hold per request id, counted or given back. */
export class FakeEntitlements {
  holds = new Map<string, HoldState>();
  reserved: string[] = [];
  /** Why each hold was settled; undefined for a counted or a failed file. */
  reasons: Array<string | undefined> = [];
  permissions: string[] = [Permission.FILES_USE];
  denied: Record<string, unknown> | null = null;
  isDown = false;
  cannotReserve = false;

  getEntitlements = async (): Promise<unknown> => {
    if (this.isDown) {
      throw new Error('auth-service is down');
    }
    return { isAdmin: false, permissions: this.permissions };
  };

  reserveFeatureUsage = async ({ requestId }: { requestId: string }): Promise<unknown> => {
    if (this.cannotReserve) {
      throw new Error('auth-service is down');
    }
    if (this.denied !== null) {
      return { allowed: false, ...this.denied };
    }
    this.reserved.push(requestId);
    const existing = this.holds.get(requestId);
    if (existing === 'RESERVED' || existing === 'CONSUMED') {
      return { allowed: true, reservationId: requestId, existing };
    }
    this.holds.set(requestId, 'RESERVED');
    return { allowed: true, reservationId: requestId, existing: null };
  };

  settleFeatureUsage = async (
    id: string,
    outcome: string,
    details: { reason?: string } = {},
  ): Promise<unknown> => {
    this.reasons.push(details.reason);
    this.holds.set(id, outcome === 'CONSUME' ? 'CONSUMED' : 'RELEASED');
    return { settled: true };
  };
}

export type TransformApp = {
  app: NestExpressApplication;
  url: string;
  rows: Map<string, StoredRow>;
  auth: FakeEntitlements;
  redis: Map<string, string>;
  published: unknown[];
  /** Stores a file as an upload would have. */
  put: (patch: Partial<StoredRow> & { filename: string; bytes: Buffer | string }) => StoredRow;
  set: (values: Record<string, string>) => Promise<void>;
  call: (
    body: unknown,
    init?: { signal?: AbortSignal; headers?: Record<string, string> },
  ) => Promise<{ status: number; body: FileTransformResponse }>;
};

export async function createTransformApp(serviceToken: string): Promise<TransformApp> {
  const rows = new Map<string, StoredRow>();
  const redis = new Map<string, string>();
  const auth = new FakeEntitlements();
  const published: unknown[] = [];
  const security = new FileSecurityManager(new ClamavClient());
  const repository = {
    create: async (data: Omit<StoredRow, 'id'>) => {
      const row = { ...data, id: `file-${String(rows.size + 1)}` } as StoredRow;
      rows.set(row.id, row);
      return row;
    },
    findById: async (id: string) => rows.get(id) ?? null,
    saveExtractionResult: () => Promise.resolve(),
    markForRemoval: () => Promise.resolve(),
    findChildrenForRemoval: async () => [],
    deleteIfPresent: async (id: string) => rows.delete(id),
  };
  const files = new FilesService(
    repository as never,
    {} as never,
    { publish: async (pattern: string) => void published.push(pattern) } as never,
    security,
    {} as never,
    { processFile: () => Promise.resolve() } as never,
    new FileRemovalManager(
      repository as never,
      {
        deleteByFileId: () => Promise.resolve(),
      } as never,
    ),
  );
  let settingRows: StoredSettingRow[] = [];
  const settings = await createLoadedSettingsReader(async () => settingRows);

  const moduleRef = await Test.createTestingModule({
    controllers: [FileTransformInternalController],
    providers: [
      FileTransformService,
      TransformAllowanceManager,
      TransformJobManager,
      FileReplayRepository,
      FileSlotManager,
      TransformSlotsManager,
      TransformSourceManager,
      { provide: FilesService, useValue: files },
      { provide: FilesRepository, useValue: repository },
      { provide: FileSecurityManager, useValue: security },
      { provide: CachedSettingsReader, useValue: settings },
      { provide: ENTITLEMENTS_ADAPTER, useValue: auth },
      {
        provide: RedisService,
        useValue: {
          get: async (key: string) => redis.get(key) ?? null,
          set: async (key: string, value: string) => void redis.set(key, value),
        },
      },
    ],
  }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>();
  app.setGlobalPrefix('api/v1');
  app.useGlobalFilters(new GlobalExceptionFilter());
  await app.listen(0, '127.0.0.1');
  const { port } = (app.getHttpServer() as Server).address() as AddressInfo;
  const url = `http://127.0.0.1:${String(port)}/api/v1/internal/files/transform`;

  return {
    app,
    url,
    rows,
    auth,
    redis,
    published,
    put: ({ bytes, ...patch }) => {
      const content = Buffer.from(bytes);
      const id = patch.id ?? `source-${String(rows.size + 1)}`;
      const row: StoredRow = {
        id,
        userId: 'user-1',
        mimeType: 'text/csv',
        sizeBytes: content.length,
        storagePath: saveFile(`${id}-${patch.filename}`, content),
        retentionExpiresAt: null,
        provenance: null,
        ...patch,
      };
      rows.set(id, row);
      return row;
    },
    set: async (values) => {
      settingRows = Object.entries(values).map(([key, value]) => storedRow(key, value));
      await settings.refresh();
    },
    call: async (body, { signal, headers } = {}) => {
      const response = await fetch(assertSafeRequestUrl(url, declaredHost(url)), {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          Authorization: `Service ${serviceToken}`,
          ...headers,
        },
        body: JSON.stringify(body),
        signal,
      });
      return { status: response.status, body: (await response.json()) as FileTransformResponse };
    },
  };
}
