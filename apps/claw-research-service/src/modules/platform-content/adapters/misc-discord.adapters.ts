import { z } from 'zod';

import { PLATFORM_CONTENT_ACCEPT_JSON } from '../constants/platform-content.constants';
import { PlatformContentBlockedReason } from '../enums/platform-content-blocked-reason.enum';
import { PlatformContentKind } from '../enums/platform-content-kind.enum';
import { PlatformContentProvenance } from '../enums/platform-content-provenance.enum';
import type {
  PlatformContentAdapter,
  PlatformContentContext,
  PlatformContentMatch,
  PlatformContentReadResult,
} from '../types/platform-content.types';
import { blocked, isBlocked } from '../utilities/blocked.utility';
import { bareHost, pathSegments } from '../utilities/url.utility';

const INVITE_CODE = /^[A-Za-z0-9-]{2,32}$/u;
export const DISCORD_INVITE_WARNING = 'invite metadata only';

const inviteSchema = z.object({
  guild: z.object({ name: z.string().nullish(), description: z.string().nullish() }).nullish(),
  approximate_member_count: z.number().nullish(),
  approximate_presence_count: z.number().nullish(),
});

function inviteCode(url: URL): string | undefined {
  const host = bareHost(url);
  const parts = pathSegments(url);
  if (host === 'discord.gg') {
    return parts[0] === 'invite' ? parts[1] : parts[0];
  }
  return host === 'discord.com' && parts[0] === 'invite' ? parts[1] : undefined;
}

function countsLine(members: number | null | undefined, online: number | null | undefined): string {
  const parts = [
    typeof members === 'number' ? `${members} members` : '',
    typeof online === 'number' ? `${online} online` : '',
  ].filter((part) => part !== '');
  return parts.length === 0 ? '' : `Approximate counts: ${parts.join(', ')}.`;
}

/** A public Discord invite: the server's name, description and counts, nothing from inside the server. */
export const DISCORD_INVITE_ADAPTER: PlatformContentAdapter = {
  id: 'misc-discord-invite',
  hosts: ['discord.com'],
  capabilities: { transcript: false, comments: false },
  match(url: URL): PlatformContentMatch | null {
    const code = inviteCode(url);
    return code === undefined || !INVITE_CODE.test(code)
      ? null
      : {
          platform: 'Discord',
          canonicalUrl: `https://discord.gg/${code}`,
          kind: PlatformContentKind.ARTICLE,
          params: { code },
        };
  },
  async read(
    match: PlatformContentMatch,
    ctx: PlatformContentContext,
  ): Promise<PlatformContentReadResult> {
    const code = match.params['code'] ?? '';
    const fetched = await ctx.fetchPublic(
      `https://discord.com/api/v9/invites/${encodeURIComponent(code)}?with_counts=true`,
      { accept: PLATFORM_CONTENT_ACCEPT_JSON },
    );
    if (isBlocked(fetched)) {
      return fetched;
    }
    let json: unknown;
    try {
      json = JSON.parse(fetched.text);
    } catch {
      json = null;
    }
    const parsed = inviteSchema.safeParse(json);
    const name = parsed.success ? parsed.data.guild?.name?.trim() : undefined;
    if (!parsed.success || name === undefined || name === '') {
      return blocked(
        PlatformContentBlockedReason.NOT_FOUND,
        'Discord returned no public server information for this invite.',
      );
    }
    const description = parsed.data.guild?.description?.trim() ?? '';
    const counts = countsLine(
      parsed.data.approximate_member_count,
      parsed.data.approximate_presence_count,
    );
    const caption = [description, counts].filter((part) => part !== '').join('\n');
    return {
      platform: match.platform,
      canonicalUrl: match.canonicalUrl,
      kind: match.kind,
      title: name,
      ...(caption === '' ? {} : { caption }),
      comments: [],
      provenance: PlatformContentProvenance.LIVE,
      warnings: [DISCORD_INVITE_WARNING],
    };
  },
};
