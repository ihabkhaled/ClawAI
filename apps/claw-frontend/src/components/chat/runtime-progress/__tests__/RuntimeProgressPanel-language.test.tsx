import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { RuntimeProgressPanel } from '@/components/chat/runtime-progress';
import { StreamEventType, VisibleProgressActorType, VisibleProgressStageStatus } from '@/enums';
import { Locale } from '@/enums/locale.enum';
import { getDictionary } from '@/lib/i18n/translations';
import type { VisibleProgressStage } from '@/types';

const { page } = vi.hoisted(() => ({ page: { locale: 'en' } }));

// The real dictionaries: the panel is checked in the language the page is shown in.
vi.mock('@/lib/i18n', async () => {
  const { resolveTranslation } = await import('@/lib/i18n/translation-resolver');
  const { getDictionary: dictionaryOf } = await import('@/lib/i18n/translations');
  return {
    useTranslation: () => ({
      t: (key: string, params?: Record<string, string | number>) =>
        resolveTranslation(dictionaryOf(page.locale as Locale), key, params),
      locale: page.locale,
      dir: 'ltr',
    }),
  };
});

function stage(
  partial: Partial<VisibleProgressStage> & Pick<VisibleProgressStage, 'id' | 'label'>,
): VisibleProgressStage {
  return {
    type: StreamEventType.RESPONSE_STREAMING,
    status: VisibleProgressStageStatus.COMPLETED,
    timestamp: 1,
    ...partial,
  };
}

const SERVER_STAGES: VisibleProgressStage[] = [
  stage({
    id: 'request:accepted',
    type: StreamEventType.REQUEST_ACCEPTED,
    label: 'Request accepted',
    description: 'Claw received your message and is preparing the run.',
    actorType: VisibleProgressActorType.REQUEST,
    actorName: 'Claw',
  }),
  stage({
    id: 'research:evidence',
    type: StreamEventType.RESEARCH_COMPLETED,
    label: 'Evidence ready',
    description: 'Collected 6 evidence items using search and scrape.',
    actorType: VisibleProgressActorType.TOOL,
    actorName: 'Research workflow',
  }),
  stage({
    id: 'consensus:candidate:2',
    label: 'Candidate 2/3 dispatched',
    description: 'OPENAI/gpt-5',
    status: VisibleProgressStageStatus.ACTIVE,
    actorName: 'Orchestration',
  }),
];

describe('RuntimeProgressPanel follows the app language', () => {
  afterEach(() => {
    page.locale = 'en';
  });

  it.each([Locale.AR, Locale.ZH, Locale.DE])(
    'words every server stage from the %s dictionary, not the server English',
    (locale) => {
      page.locale = locale;
      const words = getDictionary(locale);
      render(
        <RuntimeProgressPanel
          progressStages={SERVER_STAGES}
          currentStageLabel="Candidate 2/3 dispatched"
        />,
      );

      expect(screen.getByText(words.harnessStage.requestAcceptedLabel)).toBeInTheDocument();
      expect(screen.getByText(words.harnessStage.requestAcceptedDetail)).toBeInTheDocument();
      expect(screen.getByText(words.harnessStage.actorResearchWorkflow)).toBeInTheDocument();
      // The headline and the line it comes from carry the same words.
      const candidate = words.harnessStage.candidateDispatchedLabel
        .replace('{index}', '2')
        .replace('{total}', '3');
      expect(screen.getAllByText(candidate)).toHaveLength(2);
      // The status pill is a word of the dictionary too, never the raw "completed" / "active".
      expect(screen.getAllByText(words.orchestrationStage.status.done).length).toBeGreaterThan(0);

      expect(screen.queryByText('Request accepted')).not.toBeInTheDocument();
      expect(screen.queryByText('Research workflow')).not.toBeInTheDocument();
      expect(screen.queryByText('completed')).not.toBeInTheDocument();
      expect(screen.queryByText('active')).not.toBeInTheDocument();
    },
  );

  it('keeps the model name that is data inside the translated detail line', () => {
    page.locale = Locale.ZH;
    render(
      <RuntimeProgressPanel
        progressStages={[
          stage({
            id: 'model:OPENAI:gpt-5:selected',
            label: 'Model selected',
            description: 'OPENAI/gpt-5 is preparing the response.',
          }),
        ]}
      />,
    );
    expect(
      screen.getByText(
        getDictionary(Locale.ZH).harnessStage.modelSelectedDetail.replace(
          '{model}',
          'OPENAI/gpt-5',
        ),
      ),
    ).toBeInTheDocument();
  });

  it('shows the server text for a stage the page does not know', () => {
    page.locale = Locale.AR;
    render(
      <RuntimeProgressPanel
        progressStages={[
          stage({
            id: 'brand-new:stage',
            label: 'A brand new step',
            description: 'A new sentence',
          }),
        ]}
      />,
    );
    expect(screen.getAllByText('A brand new step').length).toBeGreaterThan(0);
    expect(screen.getByText('A new sentence')).toBeInTheDocument();
  });

  it('says "AI is thinking" in the app language before any stage arrives', () => {
    page.locale = Locale.AR;
    render(<RuntimeProgressPanel />);
    expect(screen.getByText(getDictionary(Locale.AR).chat.aiThinking)).toBeInTheDocument();
    expect(screen.queryByText('AI is thinking...')).not.toBeInTheDocument();
  });
});
