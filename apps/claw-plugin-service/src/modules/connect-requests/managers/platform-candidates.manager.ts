import { Injectable } from '@nestjs/common';

import { AuthKind } from '../../../common/enums/auth-kind.enum';
import { InstallPlanGateManager } from '../../installs/managers/install-plan-gate.manager';
import { CONNECT_CANDIDATES_HARD_MAX } from '../constants/connect-requests.constants';
import { ConnectRequestsRepository } from '../repositories/connect-requests.repository';
import { PlatformsRepository } from '../repositories/platforms.repository';
import type {
  ConnectSettings,
  EntryFacts,
  PlatformCandidate,
  PlatformCandidatesView,
  PlatformEntryRecord,
  PlatformInstallRecord,
} from '../types/connect-request.types';
import { isConnected } from '../utilities/is-connected.utility';
import { entryFacts } from '../utilities/platform-readiness.utility';
import { ConnectSettingsManager } from './connect-settings.manager';

/**
 * The platforms chat-service may weigh for one message: every platform the user has connected, plus the
 * ones they could connect now (public, or signed in with an app an admin already set up), minus the ones
 * they said no to. Names and one line only. The user comes from chat-service's body and every lookup is
 * scoped by it.
 */
@Injectable()
export class PlatformCandidatesManager {
  private cache: { at: number; entries: PlatformEntryRecord[] } | null = null;

  constructor(
    private readonly platforms: PlatformsRepository,
    private readonly requests: ConnectRequestsRepository,
    private readonly settings: ConnectSettingsManager,
    private readonly planGate: InstallPlanGateManager,
  ) {}

  async list(userId: string, conversationId?: string): Promise<PlatformCandidatesView> {
    const settings = await this.settings.load();
    const empty: PlatformCandidatesView = {
      candidates: [],
      maxPerTurn: settings.maxPlatformsPerTurn,
      requestTtlMs: settings.requestTtlMs,
    };
    if (!settings.autoSuggest || !(await this.planAllows(userId))) return empty;
    const [entries, installs, suppressed] = await Promise.all([
      this.entries(settings),
      this.platforms.installsOf(userId),
      this.requests.suppressedSlugs(userId, conversationId),
    ]);
    const factsBySlug = new Map<string, EntryFacts>();
    for (const entry of entries) {
      const facts = entryFacts(entry);
      if (facts !== null) factsBySlug.set(entry.slug, facts);
    }
    const apps = await this.platforms.slugsWithOAuthApp(
      [...factsBySlug.entries()]
        .filter(([, facts]) => facts.authKind === AuthKind.OAUTH2_PKCE && !facts.selfServe)
        .map(([slug]) => slug),
    );
    const bySlug = new Map(installs.map((install) => [install.slug, install]));
    const connected: PlatformCandidate[] = [];
    const offered: PlatformCandidate[] = [];
    for (const entry of entries) {
      const facts = factsBySlug.get(entry.slug);
      if (facts === undefined) continue;
      const install = bySlug.get(entry.slug);
      const isOn = isConnected(facts.authKind, install);
      const candidate = this.toCandidate(entry, facts, isOn, install);
      if (isOn) {
        connected.push(candidate);
      } else if (this.mayBeOffered(entry.slug, facts, suppressed, apps)) {
        offered.push(candidate);
      }
    }
    const cap = Math.min(settings.maxCandidates, CONNECT_CANDIDATES_HARD_MAX);
    return { ...empty, candidates: [...connected, ...offered].slice(0, cap) };
  }

  /** One available entry, from the short cache when it is warm. */
  async entry(slug: string): Promise<PlatformEntryRecord | null> {
    return (
      (await this.entries()).find((entry) => entry.slug === slug) ??
      this.platforms.findAvailable(slug)
    );
  }

  private mayBeOffered(
    slug: string,
    facts: EntryFacts,
    suppressed: ReadonlySet<string>,
    apps: ReadonlySet<string>,
  ): boolean {
    if (suppressed.has(slug)) return false;
    // A public platform needs no account: it is offered once installed, never through a card.
    if (facts.authKind === AuthKind.NONE) return false;
    // An OAuth platform nobody set up is "needs admin setup" for an admin and is not suggested to a user.
    return facts.selfServe || apps.has(slug);
  }

  private toCandidate(
    entry: PlatformEntryRecord,
    facts: EntryFacts,
    connected: boolean,
    install: PlatformInstallRecord | undefined,
  ): PlatformCandidate {
    return {
      slug: entry.slug,
      name: facts.name,
      summary: facts.summary,
      iconKey: entry.iconKey,
      category: entry.category,
      authKind: facts.authKind,
      connected,
      ...(connected && install !== undefined ? { installId: install.id } : {}),
    };
  }

  private async entries(known?: ConnectSettings): Promise<PlatformEntryRecord[]> {
    const now = Date.now();
    const { catalogCacheMs } = known ?? (await this.settings.load());
    if (this.cache !== null && now - this.cache.at < catalogCacheMs) {
      return this.cache.entries;
    }
    const entries = await this.platforms.listAvailable(CONNECT_CANDIDATES_HARD_MAX);
    this.cache = { at: now, entries };
    return entries;
  }

  private async planAllows(userId: string): Promise<boolean> {
    try {
      const cap = await this.planGate.resolveInstallCap(userId);
      return cap !== 0;
    } catch {
      // Plugins off on the plan, or the plan could not be read: suggest nothing, never fail the message.
      return false;
    }
  }
}
