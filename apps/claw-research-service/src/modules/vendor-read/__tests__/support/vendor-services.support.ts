import { type Mock, vi } from 'vitest';

import { VendorReadService } from '../../services/vendor-read.service';
import { VendorSpendService } from '../../services/vendor-spend.service';
import { PLATFORM_READ_TEMPLATE_SEEDS } from '../../templates/platform-read-templates';
import {
  FAKE_KEY,
  FakeRedis,
  providerRow,
  settingsServiceOf,
  switchesOn,
} from './vendor-read.support';
import { ACTOR_REPLIES, SERPENT_REPLIES } from '../fixtures/vendor-replies.fixture';
import type { VendorPlatform } from '../../enums/platform-read-kind.enum';

/** A provider row made from a template slug, as the seeder would make it (but ON, with a key). */
export function rowOfTemplate(
  slug: string,
  over: Record<string, unknown> = {},
): Record<string, unknown> {
  const template = PLATFORM_READ_TEMPLATE_SEEDS.find((t) => t.slug === slug);
  if (template === undefined) {
    throw new Error(`no template ${slug}`);
  }
  return providerRow({
    id: `id-${slug}`,
    name: template.label,
    kind: template.kind,
    baseUrl: template.baseUrl,
    publicConfig: template.config.publicConfig,
    costMicroUsdPerCall: template.costMicroUsdPerCall,
    ...over,
  });
}

export type Harness = {
  service: VendorReadService;
  redis: FakeRedis;
  spend: VendorSpendService;
  repository: { findEnabledVendorRows: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn> };
  credit: { markExhausted: Mock };
  actors: {
    run: Mock<
      (
        key: string,
        actor: { actorId: string },
        query: string,
      ) => Promise<{ items: unknown; costMicroUsd: number }>
    >;
  };
  mapped: { read: Mock<(...args: unknown[]) => Promise<unknown>> };
};

/**
 * A `VendorReadService` over fakes: the rows the repository returns, the replies the vendors give (the recorded
 * fixtures by default), and real money counters over an in-memory Redis.
 */
export async function harnessOf(
  slugs: readonly string[],
  platforms: readonly VendorPlatform[],
  caps: Record<string, string> = {},
): Promise<Harness> {
  const redis = new FakeRedis();
  const settings = await settingsServiceOf(switchesOn(platforms, caps));
  const spend = new VendorSpendService(redis.asService(), settings);
  const rows = slugs.map((slug) => rowOfTemplate(slug));
  const repository = {
    findEnabledVendorRows: vi.fn(async () => rows),
    update: vi.fn(async () => ({})),
  };
  const providers = {
    buildContext: vi.fn(
      async (provider: { baseUrl: string; publicConfig: unknown; timeoutMs: number }) => ({
        baseUrl: provider.baseUrl,
        publicConfig: provider.publicConfig,
        timeoutMs: provider.timeoutMs,
        credentials: { apiKey: FAKE_KEY },
      }),
    ),
  };
  const actors = {
    run: vi.fn(async (_key: string, actor: { actorId: string }) => {
      const slug = PLATFORM_READ_TEMPLATE_SEEDS.find(
        (t) =>
          (t.config.publicConfig['actor'] as { actorId?: string } | undefined)?.actorId ===
          actor.actorId,
      )?.slug;
      return { items: ACTOR_REPLIES[slug ?? ''] ?? [], costMicroUsd: 25_000 };
    }),
  };
  const mapped = {
    read: vi.fn(async (publicConfig: unknown) => {
      const slug = PLATFORM_READ_TEMPLATE_SEEDS.find(
        (t) => t.config.publicConfig === publicConfig,
      )?.slug;
      return SERPENT_REPLIES[slug ?? ''] ?? {};
    }),
  };
  const credit = { markExhausted: vi.fn(async () => {}) };
  const service = new VendorReadService(
    repository as never,
    providers as never,
    settings,
    spend,
    actors as never,
    mapped as never,
    credit as never,
  );
  return { service, redis, spend, repository, actors, mapped, credit };
}
