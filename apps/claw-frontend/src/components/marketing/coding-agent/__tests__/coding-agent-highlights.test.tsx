import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { CodingAgentOverviewPage } from '@/components/marketing/coding-agent/coding-agent-overview-page';
import { CODING_AGENT_CONTENT_BY_LOCALE } from '@/constants/coding-agent-content.constants';
import { CODING_AGENT_SCREENSHOTS } from '@/constants/coding-agent.constants';
import { Locale } from '@/enums/locale.enum';

vi.mock('next/headers', () => ({ headers: async () => new Headers() }));

const english = CODING_AGENT_CONTENT_BY_LOCALE[Locale.EN].overview;

describe('coding agent highlights', () => {
  it('renders one h1 and both screenshots with alt and size', async () => {
    render(await CodingAgentOverviewPage());

    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    const images = screen.getAllByRole('img');
    expect(images.map((image) => image.getAttribute('alt'))).toEqual([
      english.highlights[1]?.title,
      english.highlights[2]?.title,
    ]);
    for (const image of images) {
      expect(image.getAttribute('width')).toBe('1280');
      expect(image.getAttribute('height')).toBe('1600');
    }
  });

  it('ships screenshot files whose size matches the declared one', () => {
    for (const shot of Object.values(CODING_AGENT_SCREENSHOTS)) {
      const file = join(process.cwd(), 'public', shot.src);
      expect(existsSync(file)).toBe(true);
      const png = readFileSync(file);
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([shot.width, shot.height]);
    }
  });

  it.each(Object.values(Locale).filter((locale) => locale !== Locale.EN))(
    'translates the new copy in %s',
    (locale) => {
      const { overview } = CODING_AGENT_CONTENT_BY_LOCALE[locale];
      expect(overview.highlightsTitle).not.toBe(english.highlightsTitle);
      expect(overview.highlights).toHaveLength(english.highlights.length);
      for (const [index, highlight] of overview.highlights.entries()) {
        expect(highlight.body).not.toBe(english.highlights[index]?.body);
      }
      expect(overview.capabilities[3]?.body).not.toBe(english.capabilities[3]?.body);
    },
  );
});
