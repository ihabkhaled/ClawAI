/**
 * Right-to-left answers that open with a Latin word, and Latin values inside them. `dir="auto"` only
 * reads the first letter, so it laid these out left to right.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { AnswerBody } from '@/components/chat/answer-body/answer-body';
import { QuestionPanel } from '@/components/chat/questions/question-panel';
import { MessageRole } from '@/enums';
import { Locale } from '@/enums/locale.enum';
import { LocaleProvider } from '@/lib/i18n/locale-context';
import { getDictionary } from '@/lib/i18n/translations';
import type { ChatMessage } from '@/types';
import { findOpenQuestionSet } from '@/utilities/question-set.utility';

const ARABIC = 'Python أم لغة أخرى للمشروع؟';
const PERSIAN = 'React گزینهٔ بهتری برای این پروژه است';

const draw = (node: React.ReactElement): ReturnType<typeof render> =>
  render(
    <LocaleProvider initialLocale={Locale.AR} initialDictionary={getDictionary(Locale.AR)}>
      {node}
    </LocaleProvider>,
  );

describe('rich answers: mixed direction', () => {
  it('lays out questions that open with a Latin word right to left', () => {
    const metadata = {
      blocks: {
        v: 1,
        items: [
          {
            id: 'b1',
            kind: 'questions',
            setId: 'qs_1',
            limits: { otherMaxChars: 200 },
            items: [
              {
                id: 'q0',
                question: ARABIC,
                allowOther: false,
                multi: false,
                options: [
                  { id: 'a', label: PERSIAN, description: ARABIC },
                  { id: 'b', label: 'Go' },
                ],
              },
            ],
          },
        ],
      },
    };
    const message = {
      id: 'm1',
      role: MessageRole.ASSISTANT,
      content: 'x',
      metadata,
    } as unknown as ChatMessage;
    draw(
      <>
        <AnswerBody content="x" metadata={metadata} />
        <QuestionPanel openSet={findOpenQuestionSet([message])} isBusy={false} onSubmit={vi.fn()} />
      </>,
    );
    for (const text of [ARABIC, PERSIAN]) {
      const drawn = screen.getAllByText(text);
      expect(drawn.length).toBeGreaterThan(1);
      for (const element of drawn) {
        expect(element).toHaveAttribute('dir', 'rtl');
      }
    }
    for (const element of screen.getAllByText('Go')) {
      expect(element).toHaveAttribute('dir', 'ltr');
    }
  });

  it('keeps a chart value with its unit, in either script', async () => {
    const fence = (chartType: string, unit: string): string =>
      `\`\`\`chart\n${JSON.stringify({
        chartType,
        unit,
        note: PERSIAN,
        series: [
          { label: ARABIC, value: 25.5 },
          { label: 'Go', value: 9 },
        ],
      })}\n\`\`\``;
    draw(<AnswerBody content={['hbar', 'donut', 'bar'].map((t) => fence(t, 'ms')).join('\n\n')} />);
    await waitFor(() => expect(screen.getAllByTestId('answer-chart')).toHaveLength(3), {
      timeout: 30_000,
    });
    for (const figure of screen.getAllByTestId('answer-chart')) {
      // The value is its own isolate with no forced side, so "25.5 ms" never reads "ms 25.5".
      for (const value of within(figure).getAllByText('25.5 ms', { selector: 'bdi' })) {
        expect(value).not.toHaveAttribute('dir');
      }
      expect(within(figure).getByText(PERSIAN)).toHaveAttribute('dir', 'rtl');
      for (const label of within(figure).getAllByText(ARABIC)) {
        expect(label).toHaveAttribute('dir', 'rtl');
      }
    }
  }, 60_000);
});
