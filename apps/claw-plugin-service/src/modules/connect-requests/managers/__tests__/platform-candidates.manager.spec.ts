import { ForbiddenException } from '@nestjs/common';

import { AuthKind } from '../../../../common/enums/auth-kind.enum';
import { KEYED_MANIFEST } from '../../../installs/__tests__/install-record.fixture';
import { WEATHER_MANIFEST } from '../../../seeding/constants/manifests/weather.manifest';
import {
  entryOf,
  GIT_ENTRY,
  installOf,
  KEYED_ENTRY,
  NO_APP_ENTRY,
  PUBLIC_ENTRY,
  SETTINGS,
  USER,
} from '../../__tests__/connect-fixtures';
import { PlatformCandidatesManager } from '../platform-candidates.manager';

void KEYED_MANIFEST;
void WEATHER_MANIFEST;

function build() {
  const platforms = {
    listAvailable: vi.fn().mockResolvedValue([GIT_ENTRY, KEYED_ENTRY, PUBLIC_ENTRY, NO_APP_ENTRY]),
    findAvailable: vi.fn().mockResolvedValue(null),
    installsOf: vi.fn().mockResolvedValue([]),
    slugsWithOAuthApp: vi.fn().mockResolvedValue(new Set<string>()),
  };
  const requests = { suppressedSlugs: vi.fn().mockResolvedValue(new Set<string>()) };
  const settings = {
    load: vi.fn().mockResolvedValue(SETTINGS),
  };
  const planGate = { resolveInstallCap: vi.fn().mockResolvedValue(null) };
  const manager = new PlatformCandidatesManager(
    platforms as never,
    requests as never,
    settings as never,
    planGate as never,
  );
  return { manager, platforms, requests, settings, planGate };
}

describe('PlatformCandidatesManager', () => {
  it('offers platforms that can be connected now, never a public one and never one nobody set up', async () => {
    const { manager } = build();

    const view = await manager.list(USER, 'thread-1');

    const slugs = view.candidates.map((candidate) => candidate.slug);
    expect(slugs).toContain('git-host');
    expect(slugs).toContain('keyed-notes');
    expect(slugs).not.toContain('weather');
    expect(slugs).not.toContain('needs-app');
    expect(view.maxPerTurn).toBe(3);
    expect(view.requestTtlMs).toBe(600_000);
  });

  it('offers an OAuth platform once an admin registered its app', async () => {
    const { manager, platforms } = build();
    platforms.slugsWithOAuthApp.mockResolvedValue(new Set(['needs-app']));

    const view = await manager.list(USER);

    expect(view.candidates.map((candidate) => candidate.slug)).toContain('needs-app');
  });

  describe('a platform that needs an admin app but was seeded with discovery and no written addresses', () => {
    // The seed says this one needs a registered app (it has no sign-in addresses of its own); the manifest it
    // is stored with says `discovery`, which alone would read as "no app needed".
    const SEEDED_NEEDS_APP = entryOf({
      ...(NO_APP_ENTRY.manifest as Record<string, unknown>),
      slug: 'figma',
      auth: { kind: AuthKind.OAUTH2_PKCE, oauth: { discovery: true, scopes: [], pkce: true } },
    } as never);

    it('is not suggested to a user while no admin app exists for it', async () => {
      const { manager, platforms } = build();
      platforms.listAvailable.mockResolvedValue([SEEDED_NEEDS_APP]);

      const view = await manager.list(USER);

      expect(view.candidates.map((candidate) => candidate.slug)).not.toContain('figma');
    });

    it('is suggested once an admin registered the app', async () => {
      const { manager, platforms } = build();
      platforms.listAvailable.mockResolvedValue([SEEDED_NEEDS_APP]);
      platforms.slugsWithOAuthApp.mockResolvedValue(new Set(['figma']));

      const view = await manager.list(USER);

      expect(view.candidates.map((candidate) => candidate.slug)).toContain('figma');
    });
  });

  it('lists connected platforms first, with their install, and a public one once installed', async () => {
    const { manager, platforms } = build();
    platforms.installsOf.mockResolvedValue([
      installOf('keyed-notes', { id: 'install-keyed', hasCredential: true }),
      installOf('weather', { id: 'install-weather' }),
    ]);

    const view = await manager.list(USER);

    expect(
      view.candidates
        .slice(0, 2)
        .map((candidate) => candidate.slug)
        .sort(),
    ).toEqual(['keyed-notes', 'weather']);
    expect(view.candidates.find((candidate) => candidate.slug === 'keyed-notes')).toMatchObject({
      connected: true,
      installId: 'install-keyed',
    });
    expect(view.candidates.find((candidate) => candidate.slug === 'git-host')?.connected).toBe(
      false,
    );
  });

  it('an installed OAuth platform with no sign-in yet is not connected', async () => {
    const { manager, platforms } = build();
    platforms.installsOf.mockResolvedValue([installOf('git-host')]);

    const view = await manager.list(USER);

    expect(view.candidates.find((candidate) => candidate.slug === 'git-host')?.connected).toBe(
      false,
    );
  });

  it('leaves out what the user said no to, for this conversation or for good', async () => {
    const { manager, requests } = build();
    requests.suppressedSlugs.mockResolvedValue(new Set(['git-host']));

    const view = await manager.list(USER, 'thread-1');

    expect(requests.suppressedSlugs).toHaveBeenCalledWith(USER, 'thread-1');
    expect(view.candidates.map((candidate) => candidate.slug)).not.toContain('git-host');
  });

  it('suggests nothing when the master switch is off', async () => {
    const { manager, settings, platforms } = build();
    settings.load.mockResolvedValue({ ...SETTINGS, autoSuggest: false });

    await expect(manager.list(USER)).resolves.toMatchObject({ candidates: [] });
    expect(platforms.installsOf).not.toHaveBeenCalled();
  });

  it('suggests nothing, and does not fail, when the plan blocks plugins or cannot be read', async () => {
    const { manager, planGate } = build();
    planGate.resolveInstallCap.mockRejectedValue(new ForbiddenException());

    await expect(manager.list(USER)).resolves.toMatchObject({ candidates: [] });
  });

  it('caps the list at the admin setting', async () => {
    const { manager, settings } = build();
    settings.load.mockResolvedValue({ ...SETTINGS, maxCandidates: 1 });

    expect((await manager.list(USER)).candidates).toHaveLength(1);
  });

  it('keeps the catalog part for the admin connections.catalogCacheMs and no longer', async () => {
    vi.useFakeTimers();
    try {
      const { manager, platforms, settings } = build();
      settings.load.mockResolvedValue({ ...SETTINGS, catalogCacheMs: 5_000 });

      await manager.list(USER);
      vi.advanceTimersByTime(4_000);
      await manager.list(USER);
      expect(platforms.listAvailable).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(2_000);
      await manager.list(USER);
      expect(platforms.listAvailable).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the catalog part in a short cache across users', async () => {
    const { manager, platforms } = build();

    await manager.list(USER);
    await manager.list('user-2');

    expect(platforms.listAvailable).toHaveBeenCalledTimes(1);
  });
});
