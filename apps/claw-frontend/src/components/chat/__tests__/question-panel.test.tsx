import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { AnswerBody } from '@/components/chat/answer-body/answer-body';
import { QuestionPanel } from '@/components/chat/questions/question-panel';
import { StreamLiveAnswer } from '@/components/chat/stream/stream-live-answer';
import type { ChatMessage } from '@/types';
import { findOpenQuestionSet } from '@/utilities/question-set.utility';

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ locale: 'en', t: (key: string) => key }),
}));

const metadata = {
  blocks: {
    v: 1,
    items: [
      { id: 'b1', kind: 'text', markdown: 'Two things first.' },
      {
        id: 'b2',
        kind: 'questions',
        setId: 'qs_1',
        status: 'open',
        limits: { otherMaxChars: 50 },
        items: [
          {
            id: 'q1',
            question: 'Which language?',
            allowOther: true,
            multi: false,
            options: [
              { id: 'q1o1', label: 'TypeScript', recommended: true },
              { id: 'q1o2', label: 'بايثون' },
            ],
          },
          {
            id: 'q2',
            question: 'Which databases?',
            allowOther: false,
            multi: true,
            options: [
              { id: 'q2o1', label: 'Postgres' },
              { id: 'q2o2', label: 'Mongo' },
            ],
          },
        ],
      },
    ],
  },
};

const message = (id: string, role: string, extra: Record<string, unknown> = {}): ChatMessage =>
  ({ id, role, threadId: 't', content: '', metadata: null, ...extra }) as ChatMessage;

const openSet = findOpenQuestionSet([message('a1', 'ASSISTANT', { metadata })]);

describe('findOpenQuestionSet', () => {
  it('is open only while the set is the last thing said', () => {
    expect(openSet?.messageId).toBe('a1');
    expect(
      findOpenQuestionSet([message('a1', 'ASSISTANT', { metadata }), message('u2', 'USER')]),
    ).toBeNull();
    expect(
      findOpenQuestionSet([message('a1', 'ASSISTANT', { metadata: { blocks: 1 } })]),
    ).toBeNull();
  });
});

describe('QuestionPanel', () => {
  it('sends picked options and a typed note, one choice replacing the other', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<QuestionPanel openSet={openSet} isBusy={false} onSubmit={onSubmit} />);
    const send = screen.getByRole('button', { name: 'chatQuestions.send' });
    expect(send).toBeDisabled();
    expect(screen.getByText('chatQuestions.recommended')).toBeInTheDocument();
    expect(screen.getByText('بايثون')).toHaveAttribute('dir', 'auto');

    const typescript = screen.getByRole('button', { name: /TypeScript/ });
    await user.click(typescript);
    await user.click(screen.getByRole('button', { name: /بايثون/ }));
    expect(typescript).toHaveAttribute('aria-pressed', 'false');
    // Keyboard alone picks both databases.
    screen.getByRole('button', { name: 'Postgres' }).focus();
    await user.keyboard('{Enter}');
    screen.getByRole('button', { name: 'Mongo' }).focus();
    await user.keyboard(' ');
    fireEvent.change(screen.getByLabelText('chatQuestions.noteLabel'), {
      target: { value: ' keep it small ' },
    });
    await user.click(send);

    expect(onSubmit).toHaveBeenCalledWith({
      sourceMessageId: 'a1',
      answers: [
        { questionId: 'q1', optionIds: ['q1o2'] },
        { questionId: 'q2', optionIds: ['q2o1', 'q2o2'] },
      ],
      note: 'keep it small',
    });
  });

  it('takes a typed answer in place of the picked option', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<QuestionPanel openSet={openSet} isBusy={false} onSubmit={onSubmit} />);
    await user.click(screen.getByRole('button', { name: /TypeScript/ }));
    await user.type(
      screen.getByLabelText('chatQuestions.otherLabel: Which language?'),
      'Go{Enter}',
    );

    expect(onSubmit).toHaveBeenCalledWith({
      sourceMessageId: 'a1',
      answers: [{ questionId: 'q1', optionIds: [], otherText: 'Go' }],
    });
  });

  it('draws nothing without an open set and locks while a turn runs', () => {
    const { container, rerender } = render(
      <QuestionPanel openSet={null} isBusy={false} onSubmit={vi.fn()} />,
    );
    expect(container).toBeEmptyDOMElement();
    rerender(<QuestionPanel openSet={openSet} isBusy onSubmit={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'chatQuestions.send' })).toBeDisabled();
  });
});

describe('questions in the transcript', () => {
  it('draws the block once, in place of its plain-text copy', () => {
    render(<AnswerBody content="1. Which language?" metadata={metadata} />);
    expect(screen.getByTestId('questions-block')).toBeInTheDocument();
    expect(screen.getAllByText(/Which language\?/)).toHaveLength(1);
    expect(screen.getByText('Two things first.')).toBeInTheDocument();
  });

  it('never shows the raw block while the answer streams', () => {
    render(<StreamLiveAnswer content={'Intro\n```claw-questions\n{"questions":['} isStreaming />);
    expect(screen.getByRole('status')).toHaveTextContent('chatQuestions.preparing');
    expect(screen.queryByText(/questions":/)).toBeNull();
  });
});
