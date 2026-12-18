import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ComposerResearchPanel } from '@/components/chat/composer-research-panel';
import { DEEP_RESEARCH_SURFACE_SUPPORT } from '@/constants/deep-research-chat.constants';
import { ResearchMode } from '@/enums/research-mode.enum';
import { ResearchSurface } from '@/enums/research-surface.enum';
import type { DeepResearchEligibility } from '@/types/deep-research.types';

// Deep research is offered on EVERY screen that has the research dropdown: the chat, Compare, the in-thread
// Compare panel and the nine labs (Consensus, Escalation, Repair, Decompose, Best-of-N, Verify, Pipeline,
// Cost-Ensemble, Role Pack). A screen that has the dropdown and lacks the entry is the defect this file pins.

const repository = vi.hoisted(() => ({ eligibility: vi.fn() }));
vi.mock('@/repositories/research/deep-research.repository', () => ({
  deepResearchRepository: repository,
}));
vi.mock('@/components/research/deep/deep-research-composer-link', () => ({
  DeepResearchComposerLink: () => null,
}));
vi.mock('@/lib/i18n', async () =>
  (
    await import('@/components/research/deep/chat/__tests__/deep-chat-i18n.mock')
  ).deepChatI18nModule(),
);

const eligible: DeepResearchEligibility = {
  available: true,
  reason: null,
  caps: null,
  monthlyJobs: 5,
  jobsUsedThisMonth: 2,
  estimatedMaxCostMicroUsd: 0,
  pricesSet: true,
  allowance: {
    size: 'STANDARD',
    limit: 5,
    used: 2,
    remaining: 3,
    priceMicroUsd: 1_000_000,
    creditAvailableMicroUsd: 0,
    exempt: false,
    blockedBy: null,
  },
};

const SURFACES: ReadonlyArray<readonly [string, ResearchSurface]> = [
  ['Normal chat', ResearchSurface.CHAT],
  ['Compare', ResearchSurface.COMPARE],
  ['In-thread Compare', ResearchSurface.IN_THREAD_COMPARE],
  ['Consensus', ResearchSurface.LAB],
  ['Escalation', ResearchSurface.LAB],
  ['Repair', ResearchSurface.LAB],
  ['Decompose', ResearchSurface.LAB],
  ['Best-of-N', ResearchSurface.LAB],
  ['Verify', ResearchSurface.LAB],
  ['Pipeline', ResearchSurface.LAB],
  ['Cost-Ensemble', ResearchSurface.LAB],
  ['Role Pack', ResearchSurface.LAB],
];

const LAB_PAGES = [
  'consensus',
  'escalation',
  'repair',
  'decompose',
  'best-of-n',
  'verify',
  'pipeline',
  'cost-ensemble',
  'role-pack',
];

const SRC = resolve(__dirname, '../../..');

function source(relative: string): string {
  return readFileSync(join(SRC, relative), 'utf8');
}

function tsxFilesUnder(directory: string): string[] {
  return readdirSync(join(SRC, directory), { withFileTypes: true }).flatMap((entry) => {
    const relative = join(directory, entry.name);
    if (entry.isDirectory()) {
      return entry.name === '__tests__' ? [] : tsxFilesUnder(relative);
    }
    return entry.name.endsWith('.tsx') ? [relative] : [];
  });
}

describe('the research dropdown offers Deep research on every surface', () => {
  beforeEach(() => repository.eligibility.mockResolvedValue(eligible));

  it.each(SURFACES)('%s shows the Deep research entry', async (_name, surface) => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ComposerResearchPanel
          value={{ mode: ResearchMode.AUTO }}
          providers={[]}
          isProvidersLoading={false}
          onChange={vi.fn()}
          disabled={false}
          deepResearch={DEEP_RESEARCH_SURFACE_SUPPORT[surface]}
        />
      </QueryClientProvider>,
    );
    expect(await screen.findByTestId('deep-research-option')).toBeInTheDocument();
  });

  it.each(SURFACES)(
    '%s shows no entry when Deep research is not offered',
    async (_name, surface) => {
      repository.eligibility.mockResolvedValue({ ...eligible, reason: 'SWITCHED_OFF' });
      render(
        <QueryClientProvider client={new QueryClient()}>
          <ComposerResearchPanel
            value={{ mode: ResearchMode.AUTO }}
            providers={[]}
            isProvidersLoading={false}
            onChange={vi.fn()}
            disabled={false}
            deepResearch={DEEP_RESEARCH_SURFACE_SUPPORT[surface]}
          />
        </QueryClientProvider>,
      );
      await waitFor(() => expect(repository.eligibility).toHaveBeenCalled());
      expect(screen.queryByTestId('deep-research-option')).toBeNull();
    },
  );

  it('shows no entry and asks nothing when the surface does not offer it', () => {
    repository.eligibility.mockClear();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ComposerResearchPanel
          value={{ mode: ResearchMode.AUTO }}
          providers={[]}
          isProvidersLoading={false}
          onChange={vi.fn()}
          disabled={false}
          deepResearch={false}
        />
      </QueryClientProvider>,
    );
    expect(screen.queryByTestId('deep-research-option')).toBeNull();
    expect(repository.eligibility).not.toHaveBeenCalled();
  });

  it('is on for every surface in the support table', () => {
    expect(Object.values(ResearchSurface).map((s) => DEEP_RESEARCH_SURFACE_SUPPORT[s])).toEqual([
      true,
      true,
      true,
      true,
    ]);
  });
});

describe('no screen with the dropdown is left without the entry', () => {
  it.each(LAB_PAGES)(
    'the %s page hands its composer to the shell that hosts the dropdown',
    (page) => {
      const text = source(`app/(portal)/chat/${page}/page.tsx`);
      expect(text).toContain('<OrchestrationPageShell');
      expect(text).toContain('composer={composer}');
    },
  );

  it('the shell passes the lab flag to the menu and the chip', () => {
    const text = source('components/chat/orchestration/orchestration-page-shell.tsx');
    const flag = 'DEEP_RESEARCH_SURFACE_SUPPORT[ResearchSurface.LAB]';
    expect(text.split(flag)).toHaveLength(3);
  });

  it('Compare and in-thread Compare pass their own flags to the menu and the chip', () => {
    const page = source('app/(portal)/chat/compare/page.tsx');
    const panel = source('components/chat/in-thread-compare-panel.tsx');
    expect(page.split('DEEP_RESEARCH_SURFACE_SUPPORT[ResearchSurface.COMPARE]')).toHaveLength(3);
    expect(
      panel.split('DEEP_RESEARCH_SURFACE_SUPPORT[ResearchSurface.IN_THREAD_COMPARE]'),
    ).toHaveLength(3);
  });

  it('every component that draws the "+" menu or the research chip gives it a Deep research flag', () => {
    const offenders = ['components', 'app'].flatMap((directory) =>
      tsxFilesUnder(directory).filter((file) => {
        const text = source(file);
        const draws = /<ComposerPlusMenu\b|<ComposerResearchChip\b/u.test(text);
        return draws && !text.includes('DEEP_RESEARCH_SURFACE_SUPPORT[');
      }),
    );
    expect(offenders).toEqual([]);
  });
});
