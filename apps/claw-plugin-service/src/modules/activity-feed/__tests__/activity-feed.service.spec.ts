import { GUARDS_METADATA } from '@nestjs/common/constants';

import { ServiceTokenGuard } from '../../../app/guards/service-token.guard';
import { activityFeedQuerySchema } from '../dto/activity-feed.dto';
import { ActivityFeedController } from '../controllers/activity-feed.controller';
import { type ActivityFeedRepository } from '../repositories/activity-feed.repository';
import { ActivityFeedService } from '../services/activity-feed.service';
import { formatFeedCursor, parseFeedCursor } from '../utilities/feed-cursor.utility';

const AT = new Date('2026-12-06T10:00:00.000Z');

function build(): {
  service: ActivityFeedService;
  repository: Record<string, ReturnType<typeof vi.fn>>;
} {
  const repository = {
    listInvocations: vi.fn().mockResolvedValue([
      {
        id: 'inv-1',
        userId: 'user-secret-id',
        serverId: 'srv-1',
        toolName: 'search',
        riskLevel: 'READ',
        status: 'DENIED',
        errorCode: 'CONSENT_REQUIRED',
        durationMs: 12,
        createdAt: AT,
      },
    ]),
    listServers: vi.fn().mockResolvedValue([
      {
        id: 'srv-1',
        ownerUserId: 'user-secret-id',
        name: 'x'.repeat(200),
        urlHost: 'mcp.example.com',
        status: 'APPROVED',
        authKind: 'BEARER',
        createdAt: AT,
      },
    ]),
    findServers: vi
      .fn()
      .mockResolvedValue([{ id: 'srv-1', name: 'My server', urlHost: 'mcp.example.com' }]),
  };
  return {
    service: new ActivityFeedService(repository as unknown as ActivityFeedRepository),
    repository,
  };
}

describe('ActivityFeedService', () => {
  it('returns metadata only and hashes the user id', async () => {
    const { service } = build();
    const view = await service.read({ limit: 50 });
    const json = JSON.stringify(view);
    expect(json).not.toContain('user-secret-id');
    expect(view.invocations[0]).toMatchObject({
      serverName: 'My server',
      urlHost: 'mcp.example.com',
      outcome: 'DENIED',
      targetKind: 'SERVER',
    });
    expect(view.invocations[0]?.userHash).toMatch(/^[0-9a-f]{16}$/);
    expect(view.servers[0]?.name).toHaveLength(80);
    expect(Object.keys(view.invocations[0] ?? {})).not.toContain('args');
  });

  it('returns cursors that the next call can pass back', async () => {
    const { service, repository } = build();
    const view = await service.read({ limit: 50 });
    expect(view.invocationsCursor).toBe(`${AT.toISOString()}|inv-1`);
    await service.read({ limit: 50, invocationsAfter: view.invocationsCursor ?? undefined });
    expect(repository['listInvocations']).toHaveBeenLastCalledWith(
      { at: AT, id: 'inv-1' },
      null,
      50,
    );
  });

  it('keeps the old cursor shape empty when nothing is new', async () => {
    const { service, repository } = build();
    repository['listInvocations']?.mockResolvedValue([]);
    repository['listServers']?.mockResolvedValue([]);
    const view = await service.read({ limit: 10 });
    expect(view).toEqual({
      invocations: [],
      servers: [],
      invocationsCursor: null,
      serversCursor: null,
    });
  });
});

describe('feed cursor and query', () => {
  it('round-trips and refuses junk', () => {
    expect(parseFeedCursor(formatFeedCursor(AT, 'abc'))).toEqual({ at: AT, id: 'abc' });
    expect(parseFeedCursor('nope')).toBeNull();
    expect(activityFeedQuerySchema.safeParse({ invocationsAfter: "x'; DROP" }).success).toBe(false);
    expect(activityFeedQuerySchema.safeParse({ limit: 9999 }).success).toBe(false);
    expect(activityFeedQuerySchema.safeParse({ extra: 1 }).success).toBe(false);
    expect(activityFeedQuerySchema.parse({}).limit).toBe(200);
  });
});

describe('ActivityFeedController', () => {
  it('is guarded by the service token', () => {
    const guards = Reflect.getMetadata(GUARDS_METADATA, ActivityFeedController) as unknown[];
    expect(guards).toContain(ServiceTokenGuard);
  });
});
