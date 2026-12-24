import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { OrchestrationStageTimeline } from '@/components/chat/orchestration/orchestration-stage-timeline';
import { Locale } from '@/enums/locale.enum';
import { OrchestrationStageStatus } from '@/enums/orchestration-stage-status.enum';
import { resolveTranslation } from '@/lib/i18n/translation-resolver';
import { getDictionary } from '@/lib/i18n/translations';
import type { OrchestrationStage } from '@/types/orchestration.types';

const STAGES: OrchestrationStage[] = [
  {
    id: 'escalation:tier:2',
    label: 'Tier 2/3 dispatched',
    detail: 'OPENAI/gpt-5',
    status: OrchestrationStageStatus.Active,
    actorName: 'Orchestration',
  },
  {
    id: 'escalation:escalate:2',
    label: 'Escalating',
    detail: 'Tier 2 below threshold; escalating to tier 3',
    status: OrchestrationStageStatus.Done,
  },
];

describe('OrchestrationStageTimeline follows the app language', () => {
  it.each([Locale.AR, Locale.ZH, Locale.RU])(
    'words the server stages from the %s dictionary',
    (locale) => {
      const dictionary = getDictionary(locale);
      const t = (key: string, params?: Record<string, string | number>): string =>
        resolveTranslation(dictionary, key, params);
      render(<OrchestrationStageTimeline stages={STAGES} t={t} />);

      const tier = dictionary.harnessStage.tierDispatchedLabel
        .replace('{index}', '2')
        .replace('{total}', '3');
      expect(screen.getByText(tier)).toBeInTheDocument();
      expect(screen.getByText(dictionary.harnessStage.escalatingLabel)).toBeInTheDocument();
      expect(
        screen.getByText(
          dictionary.harnessStage.escalatingDetail.replace('{from}', '2').replace('{to}', '3'),
        ),
      ).toBeInTheDocument();
      expect(screen.getByText(dictionary.harnessStage.actorOrchestration)).toBeInTheDocument();
      expect(screen.getByText('OPENAI/gpt-5')).toBeInTheDocument();
      expect(screen.queryByText('Escalating')).not.toBeInTheDocument();
    },
  );
});
