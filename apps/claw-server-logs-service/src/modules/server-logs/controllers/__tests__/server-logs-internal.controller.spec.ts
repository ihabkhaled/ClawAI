import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { type Mock, vi } from 'vitest';

import { AppConfig } from '../../../../app/config/app.config';
import { ServerLogsRepository } from '../../repositories/server-logs.repository';
import { ServerLogsService } from '../../services/server-logs.service';
import { ServerLogsInternalController } from '../server-logs-internal.controller';

describe('internal log window', () => {
  const token = 'unit-test-service-token';
  const findWindow: Mock = vi.fn();
  let app: INestApplication;
  let base: string;

  const good = 'from=2026-12-29T10:00:00Z&to=2026-12-29T10:02:00Z&services=nginx,auth-service';
  const read = (query: string, authorization = `Service ${token}`): Promise<Response> =>
    fetch(`${base}/internal/server-logs/window?${query}`, { headers: { authorization } });

  beforeAll(async () => {
    vi.spyOn(AppConfig, 'get').mockReturnValue({ INTER_SERVICE_AUTH_TOKEN: token } as never);
    const module = await Test.createTestingModule({
      controllers: [ServerLogsInternalController],
      providers: [ServerLogsService, { provide: ServerLogsRepository, useValue: { findWindow } }],
    }).compile();
    app = module.createNestApplication();
    await app.listen(0, '127.0.0.1');
    base = await app.getUrl();
  });

  afterAll(async () => {
    await app.close();
    vi.restoreAllMocks();
  });

  beforeEach(() => {
    findWindow.mockReset().mockResolvedValue([]);
  });

  const row = (message: string, serviceName = 'auth-service') => ({
    at: new Date('2026-12-29T10:00:01Z'),
    serviceName,
    level: 'ERROR',
    message,
  });

  it('returns only safe parts to a service', async () => {
    findWindow.mockResolvedValue([row('login failed for jane@example.com password="hunter2"')]);
    const response = await read(`${good}&requestId=abc123`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      rows: [
        {
          time: '2026-12-29T10:00:01.000Z',
          service: 'auth-service',
          level: 'ERROR',
        },
      ],
      truncated: false,
    });
    expect(findWindow).toHaveBeenCalledWith({
      from: new Date('2026-12-29T10:00:00Z'),
      to: new Date('2026-12-29T10:02:00Z'),
      services: ['nginx', 'auth-service'],
      requestId: 'abc123',
    });
  });

  it('caps the rows and says so', async () => {
    findWindow.mockResolvedValue(Array.from({ length: 201 }, () => row('x')));
    const body = (await (await read(good)).json()) as { rows: unknown[]; truncated: boolean };
    expect(body.rows).toHaveLength(200);
    expect(body.truncated).toBe(true);
  });

  it.each(['', 'Bearer some.user.jwt', 'Service wrong'])('refuses "%s"', async (authorization) => {
    expect((await read(good, authorization)).status).toBe(401);
    expect(findWindow).not.toHaveBeenCalled();
  });

  it.each([
    'from=2026-12-29T10:00:00Z&to=2026-12-29T10:11:00Z&services=nginx',
    'from=2026-12-29T10:02:00Z&to=2026-12-29T10:00:00Z&services=nginx',
    'from=yesterday&to=2026-12-29T10:00:00Z&services=nginx',
    'from=2026-12-29T10:00:00Z&to=2026-12-29T10:01:00Z',
    'from=2026-12-29T10:00:00Z&to=2026-12-29T10:01:00Z&services=log-shipper',
    `${good}&requestId[$ne]=x`,
    `${good}&limit=100000`,
  ])('rejects %s', async (query) => {
    expect((await read(query)).status).toBe(400);
    expect(findWindow).not.toHaveBeenCalled();
  });
});
