import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { BestOfNResultCard } from '@/components/chat/best-of-n-result-card';
import { DecompositionResultCard } from '@/components/chat/decomposition-result-card';
import { PipelineResultCard } from '@/components/chat/pipeline-result-card';
import { RolePackResultCard } from '@/components/chat/role-pack-result-card';
import { RolePackName } from '@/enums';

// Source number links in the parts a lab card draws under its answer (ADR-348): each part was
// written from the same numbered sources, stored once on the run's message.

const t = (key: string): string => key;
const onViewInThread = (): void => undefined;

// Spread into each card's metadata: the stored list is read off the message, not typed per lab.
const run = {
  citations: [{ index: 1, title: 'Source', url: 'https://example.com/a', snippet: 's' }],
};
const PART = 'The part says so [1].';

function expectBothLinked(): void {
  const links = screen.getAllByRole('link', { name: /example\.com/ });
  expect(links).toHaveLength(2);
  for (const link of links) {
    expect(link).toHaveAttribute('href', 'https://example.com/a');
  }
}

describe('lab card parts link [n] to the run sources', () => {
  it('Best of N candidates', () => {
    render(
      <BestOfNResultCard
        result={{
          content: 'Answer [1].',
          metadata: {
            bestOfN: true,
            bestRank: 1,
            ...run,
            candidates: [
              {
                content: PART,
                provider: 'GEMINI',
                model: 'gemini-x',
                latencyMs: 10,
                qualityScore: 0.9,
                qualityReasons: [],
                rank: 1,
              },
            ],
          },
        }}
        onViewInThread={onViewInThread}
        t={t}
      />,
    );
    expectBothLinked();
  });

  it('Decompose sub-tasks', () => {
    render(
      <DecompositionResultCard
        result={{
          content: 'Answer [1].',
          metadata: {
            decomposed: true,
            ...run,
            subTasks: [
              {
                title: 'One',
                instruction: 'do',
                category: 'c',
                result: PART,
                provider: 'GEMINI',
                model: 'gemini-x',
                latencyMs: 10,
              },
            ],
          },
        }}
        onViewInThread={onViewInThread}
        t={t}
      />,
    );
    expectBothLinked();
  });

  it('Pipeline stages', () => {
    render(
      <PipelineResultCard
        result={{
          content: 'Answer [1].',
          metadata: {
            pipeline: true,
            template: 'analyze-reason-format',
            stageCount: 1,
            ...run,
            stages: [
              {
                stageName: 'analyze',
                model: 'gemini-x',
                output: PART,
                latencyMs: 10,
              },
            ],
          },
        }}
        onViewInThread={onViewInThread}
        t={t}
      />,
    );
    expectBothLinked();
  });

  it('Role pack members', () => {
    render(
      <RolePackResultCard
        result={{
          content: 'Answer [1].',
          metadata: {
            rolePack: true,
            pack: RolePackName.CodingTeam,
            ...run,
            members: [
              {
                role: 'Reviewer',
                model: 'gemini-x',
                output: PART,
                latencyMs: 10,
              },
            ],
          },
        }}
        onViewInThread={onViewInThread}
        t={t}
      />,
    );
    expectBothLinked();
  });
});
