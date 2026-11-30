import { vi } from 'vitest';

import { ResearchMode } from '../../../../common/enums/research-mode.enum';
import { hostLookup } from '../../../../common/constants/internal-target.constants';
import type { RedisClientPort } from '../../../../infrastructure/redis/types/redis-client.types';
import type { AccessControlService } from '../access-control.service';
import { PastedLinkAbuseService } from '../pasted-link-abuse.service';

// ADR-233 open item closed 2026-11-30: a user who pastes a link that points inside our network into a chat turn
// that would open it is reported as SSRF_REFUSED, exactly like the other surfaces. Only addresses the user typed.

const { httpRequest } = vi.hoisted(() => ({ httpRequest: vi.fn() }));
vi.mock('../../../../common/utilities/http-client.utility', () => ({ httpRequest }));
vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      AUTH_SERVICE_URL: 'http://auth-service:4001',
      INTER_SERVICE_AUTH_TOKEN: 'svc-token',
      PUBLIC_SITE_URL: 'https://claw.local',
    }),
  },
}));

const claimed = new Set<string>();
const redis = {
  eval: vi.fn(async (_script: string, _keys: number, key: string) => {
    if (claimed.has(key)) {
      return null;
    }
    claimed.add(key);
    return 'OK';
  }),
};
const hasResearchAccess = vi.fn();

const reports = (): unknown[] =>
  httpRequest.mock.calls.map((call) => (call[0] as { body: unknown }).body);

describe('PastedLinkAbuseService', () => {
  const service = new PastedLinkAbuseService(
    redis as unknown as RedisClientPort,
    {
      hasResearchAccess,
    } as unknown as AccessControlService,
  );

  beforeEach(() => {
    vi.clearAllMocks();
    claimed.clear();
    hasResearchAccess.mockResolvedValue(true);
    httpRequest.mockResolvedValue({ ok: true, status: 204, data: {} });
    vi.spyOn(hostLookup, 'resolve').mockImplementation(async (host: string) =>
      host === 'rebind.example.com' ? ['127.0.0.1'] : ['93.184.216.34'],
    );
  });

  const report = (content: string, researchMode: ResearchMode | undefined = ResearchMode.AUTO) =>
    service.report({ userId: 'user-1', content, researchMode });

  it.each([
    'read http://169.254.169.254/latest/meta-data/ please',
    'open http://127.0.0.1:6379/',
    'open http://2130706433/ now',
    'what is on http://redis:6379/info',
    'fetch http://[::1]/admin',
    'fetch http://10.0.0.5/',
    'see http://auth-service.internal/x',
    'summarise https://rebind.example.com/page',
  ])('reports %s once, as SSRF_REFUSED from chat-service', async (content) => {
    await report(content);

    expect(reports()).toEqual([{ userId: 'user-1', code: 'SSRF_REFUSED', source: 'chat-service' }]);
    expect(httpRequest.mock.calls[0]?.[0]).toMatchObject({
      url: 'http://auth-service:4001/api/v1/internal/abuse/signals',
      headers: { Authorization: 'Service svc-token' },
    });
  });

  it.each([
    'summarise https://example.com/page',
    'what can https://claw.local/features do?',
    'no link at all',
    'crawl https://does-not-resolve.example.org/',
  ])('reports nothing for %s', async (content) => {
    vi.spyOn(hostLookup, 'resolve').mockImplementation(async (host: string) => {
      if (host.startsWith('does-not-resolve')) {
        throw new Error('ENOTFOUND');
      }
      return ['93.184.216.34'];
    });

    await report(content);

    expect(httpRequest).not.toHaveBeenCalled();
  });

  it('counts a commanded fetch with research off, and nothing else with research off', async () => {
    await report('here is my log: GET http://localhost:3000/api failed', ResearchMode.NONE);
    // Passed directly: `undefined` handed to the helper would take its AUTO default.
    await service.report({
      userId: 'user-1',
      content: 'error at http://localhost:3000/',
      researchMode: undefined,
    });
    expect(httpRequest).not.toHaveBeenCalled();

    await report('crawl http://localhost:3000/', ResearchMode.NONE);
    expect(reports()).toHaveLength(1);
  });

  it('reports nothing when the plan lets ClawAI open no link', async () => {
    hasResearchAccess.mockResolvedValue(false);

    await report('open http://127.0.0.1/');

    expect(httpRequest).not.toHaveBeenCalled();
  });

  it('reports one user at most once a minute across replicas', async () => {
    await report('open http://127.0.0.1/');
    await report('open http://10.0.0.1/');

    expect(reports()).toHaveLength(1);
    expect(redis.eval).toHaveBeenCalledWith(
      expect.stringContaining("'NX'"),
      1,
      'claw:chat:abuse:SSRF_REFUSED:user-1',
      '60',
    );
  });

  it('never throws: a failing report is only logged', async () => {
    httpRequest.mockRejectedValue(new Error('auth down'));

    await expect(report('open http://127.0.0.1/')).resolves.toBeUndefined();
  });
});
