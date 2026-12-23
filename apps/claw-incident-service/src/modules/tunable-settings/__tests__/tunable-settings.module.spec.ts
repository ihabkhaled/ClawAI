import 'reflect-metadata';

import { Global, type INestApplication, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { RolesGuard } from '@claw/shared-auth';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { CachedSettingsReader } from '@claw/shared-settings';
import { UserRole } from '@claw/shared-types';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { IncidentMetricsService } from '../../metrics/services/incident-metrics.service';
import { TUNABLE_SETTINGS_ROUTE_PREFIX } from '../constants/tunable-settings.constants';
import { incidentSettingsRegistry } from '../settings/incident.settings';
import { TunableSettingsModule } from '../tunable-settings.module';
import { InMemorySettingsPrisma } from './support/in-memory-settings-prisma.helper';

const prisma = new InMemorySettingsPrisma();

@Global()
@Module({
  providers: [
    { provide: PrismaService, useValue: prisma },
    { provide: RabbitMQService, useValue: { publish: async (): Promise<void> => undefined } },
  ],
  exports: [PrismaService, RabbitMQService],
})
class FakeInfrastructureModule {}

describe('incident TunableSettingsModule (the shared module wired to this service)', () => {
  let app: INestApplication;
  let url: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [FakeInfrastructureModule, TunableSettingsModule],
      providers: [{ provide: APP_GUARD, useClass: RolesGuard }],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    app.use(
      (
        request: { headers: Record<string, string>; user?: unknown },
        _response: unknown,
        next: () => void,
      ) => {
        request.user = { id: 'admin-1', role: request.headers['x-role'] };
        next();
      },
    );
    await app.listen(0, '127.0.0.1');
    url = `${await app.getUrl()}/${TUNABLE_SETTINGS_ROUTE_PREFIX}`;
  });

  afterAll(async () => {
    await app.close();
  });

  it('seeds every default on boot and serves it through the reader', () => {
    expect([...prisma.settings.keys()].sort()).toEqual([...incidentSettingsRegistry.keys()].sort());
    expect(
      app.get(CachedSettingsReader).get(incidentSettingsRegistry.settings.requestsPerAccount),
    ).toBe(60);
  });

  it('adds its series to the one metrics scrape', () => {
    expect(app.get(IncidentMetricsService).render()).toContain(
      'claw_incident_settings_loaded_rows',
    );
  });

  it('lists for an admin and refuses anyone else', async () => {
    const list = async (role: UserRole): Promise<number> =>
      (await fetch(url, { headers: { 'x-role': role } })).status;

    await expect(list(UserRole.ADMIN)).resolves.toBe(200);
    await expect(list(UserRole.USER)).resolves.toBe(403);
  });

  it('refuses a body cap above the ceiling and keeps the stored value', async () => {
    const response = await fetch(`${url}/incident.maxBodyBytes`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-role': UserRole.ADMIN },
      body: JSON.stringify({ value: 262_145, reason: 'try to move the guard', expectedVersion: 1 }),
    });

    expect(response.status).toBe(400);
    expect(prisma.settings.get('incident.maxBodyBytes')?.value).toBe('262144');
  });
});
