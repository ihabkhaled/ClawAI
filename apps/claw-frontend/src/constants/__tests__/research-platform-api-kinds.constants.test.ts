import { describe, expect, it } from 'vitest';

import { ResearchPlatformApiKind } from '@/enums/research-platform-api-kind.enum';

import {
  RESEARCH_PLATFORM_API_KIND_LABELS,
  RESEARCH_PLATFORM_API_KINDS,
  RESEARCH_PLATFORM_DISPLAY_NAMES,
} from '../research-platform.constants';

describe('research platform API kinds', () => {
  it('lists and labels every kind the research service knows, so an admin can add an instance row', () => {
    const all = Object.values(ResearchPlatformApiKind);
    expect([...RESEARCH_PLATFORM_API_KINDS].sort()).toEqual([...all].sort());
    for (const kind of all) {
      expect(RESEARCH_PLATFORM_API_KIND_LABELS[kind].length).toBeGreaterThan(0);
    }
    expect(all).toEqual(expect.arrayContaining(['BLUESKY_SEARCH', 'MASTODON_TAG', 'LEMMY_SEARCH']));
  });

  it('names the seeded open social rows', () => {
    for (const slug of ['bluesky', 'mastodon-social', 'lemmy-world', 'telegram']) {
      expect(RESEARCH_PLATFORM_DISPLAY_NAMES[slug]).toBeDefined();
    }
  });
});
