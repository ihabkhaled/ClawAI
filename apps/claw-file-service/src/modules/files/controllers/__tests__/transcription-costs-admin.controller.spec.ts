// Real HTTP through the guards app.module.ts mounts (JWT, role, permission): only an admin may read
// what the platform paid, and the window is bounded.

import { type INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ENTITLEMENTS_ADAPTER, PermissionGuard } from '@claw/shared-entitlements';
import { Permission } from '@claw/shared-types';
import jwt from 'jsonwebtoken';
import { vi } from 'vitest';
import { AuthGuard } from '../../../../app/guards/auth.guard';
import { RolesGuard } from '../../../../app/guards/roles.guard';
import { TranscriptionCostReportService } from '../../services/transcription-cost-report.service';
import { TranscriptionCostsAdminController } from '../transcription-costs-admin.controller';

const SECRET = 'transcription-costs-spec-secret-0123456789';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ JWT_SECRET: 'transcription-costs-spec-secret-0123456789' }) },
}));

describe('TranscriptionCostsAdminController (HTTP, real guards)', () => {
  let app: INestApplication;
  let url: string;
  const service = { report: vi.fn().mockResolvedValue({ days: 30 }) };
  // A non-admin who was given every permission there is: the role gate still holds.
  const adapter = {
    getEntitlements: vi.fn().mockResolvedValue({ permissions: Object.values(Permission) }),
  };

  const get = (query: string, role?: string): Promise<Response> =>
    fetch(`${url}/api/v1/files/admin/transcription-costs${query}`, {
      headers:
        role === undefined
          ? {}
          : {
              authorization: `Bearer ${jwt.sign({ sub: 'u1', email: 'a@b.test', role }, SECRET, {
                expiresIn: 60,
              })}`,
            },
    });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [TranscriptionCostsAdminController],
      providers: [
        { provide: TranscriptionCostReportService, useValue: service },
        { provide: ENTITLEMENTS_ADAPTER, useValue: adapter },
        PermissionGuard,
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
        { provide: APP_GUARD, useExisting: PermissionGuard },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    await app.listen(0, '127.0.0.1');
    url = await app.getUrl();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => service.report.mockClear());

  it('refuses a caller with no token', async () => {
    expect((await get('')).status).toBe(401);
    expect(service.report).not.toHaveBeenCalled();
  });

  it.each(['USER', 'OPERATOR', 'VIEWER'])('refuses the %s role', async (role) => {
    expect((await get('', role)).status).toBe(403);
    expect(service.report).not.toHaveBeenCalled();
  });

  it('gives an admin the default 30 days, or the days asked for', async () => {
    expect((await get('', 'ADMIN')).status).toBe(200);
    expect((await get('?days=7', 'ADMIN')).status).toBe(200);
    expect(service.report.mock.calls).toEqual([[30], [7]]);
  });

  it.each(['?days=0', '?days=91', '?days=abc', '?days=1.5', '?days=7&userId=u2'])(
    'refuses %s',
    async (query) => {
      expect((await get(query, 'ADMIN')).status).toBe(400);
      expect(service.report).not.toHaveBeenCalled();
    },
  );
});
