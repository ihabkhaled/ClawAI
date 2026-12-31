import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { AnswerStoppedLine } from '@/components/chat/answer-stopped-line';

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

describe('AnswerStoppedLine', () => {
  it('says a stopped answer was stopped', () => {
    render(<AnswerStoppedLine metadata={{ answerStopped: true }} />);

    expect(screen.getByText('chat.stoppedNotice')).toBeInTheDocument();
  });

  it.each([null, {}])('says nothing under a finished answer', (metadata) => {
    const { container } = render(<AnswerStoppedLine metadata={metadata} />);

    expect(container).toBeEmptyDOMElement();
  });
});
