import { createHash } from 'node:crypto';

import { ResearchClient } from '../research.client';
import { AppConfig } from '../../../app/config/app.config';
import { stableJson } from '../../generation/utilities/stable-json.utility';

describe('ResearchClient', () => {
  beforeEach(() => {
    vi.stubEnv('THREAD_GENERATION_DATABASE_URL', 'postgresql://claw:secret@localhost:5432/db');
    vi.stubEnv('JWT_SECRET', 'x'.repeat(32));
    vi.stubEnv('INTER_SERVICE_AUTH_TOKEN', 't'.repeat(40));
    vi.stubEnv('RESEARCH_SERVICE_URL', 'http://research-service:4016');
    AppConfig.validate();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('returns a versioned hash of the persisted research bundle', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            id: 'run-1',
            status: 'COMPLETED',
            bundle: { metadata: { z: 1, a: 2 }, items: [] },
          }),
          {
            status: 200,
          },
        ),
      ),
    );

    const result = await new ResearchClient().run('owner-1', 'Explain this topic', 'corr-1');

    expect(result).toMatchObject({
      researchRunId: 'run-1',
      bundle: { metadata: { z: 1, a: 2 }, items: [] },
      version: 1,
    });
    expect(result.sha256).toBe(
      createHash('sha256').update(stableJson(result.bundle)).digest('hex'),
    );
  });

  describe('citation check (ADR-243 consumer)', () => {
    const citations = [{ url: 'https://a.example/one', quote: 'a quoted passage' }];

    it('posts the owner, the run and the citations with the service token', async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValue(
          new Response(
            JSON.stringify({ results: [{ url: citations[0]?.url, status: 'VERIFIED' }] }),
            { status: 200 },
          ),
        );
      vi.stubGlobal('fetch', fetchMock);

      await expect(
        new ResearchClient().verifyCitations('owner-1', 'run-1', citations, 'corr-1'),
      ).resolves.toEqual([{ url: 'https://a.example/one', status: 'VERIFIED' }]);

      const [url, options] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(url).toBe('http://research-service:4016/api/v1/internal/research/citations/verify');
      expect((options.headers as Record<string, string>)['Authorization']).toBe(
        `Service ${'t'.repeat(40)}`,
      );
      expect(JSON.parse(String(options.body))).toEqual({
        userId: 'owner-1',
        runId: 'run-1',
        citations,
      });
    });

    it.each([
      ['an older research-service without the route', () => new Response('{}', { status: 404 })],
      ['an error', () => new Response('{}', { status: 500 })],
      ['a reply that is not the contract', () => new Response('{"ok":true}', { status: 200 })],
      ['a reply that is not JSON', () => new Response('<html>', { status: 200 })],
    ])('answers null for %s', async (_label, reply) => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply()));

      await expect(
        new ResearchClient().verifyCitations('owner-1', 'run-1', citations, 'corr-1'),
      ).resolves.toBeNull();
    });

    it('answers null when research-service is unreachable', async () => {
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('down')));

      await expect(
        new ResearchClient().verifyCitations('owner-1', 'run-1', citations, 'corr-1'),
      ).resolves.toBeNull();
    });
  });

  it('does not accept an incomplete evidence response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 200 })));

    await expect(
      new ResearchClient().run('owner-1', 'Explain this topic', 'corr-1'),
    ).rejects.toThrow('Research evidence response is invalid');
  });
});
