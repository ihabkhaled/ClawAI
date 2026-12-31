import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { PublicSharedMessage } from '@/components/chat-shares/public-shared-message';
import { MessageRole } from '@/enums/message-role.enum';
import type { PublicSharedMessageProps } from '@/types';

const message: PublicSharedMessageProps['message'] = {
  id: 'p1',
  sequence: 1,
  role: MessageRole.ASSISTANT,
  content: 'Half an ans',
  providerLabel: null,
  modelLabel: null,
  createdAt: '2026-12-31T00:00:00.000Z',
  assets: [],
  answerStopped: false,
  answerTruncated: false,
};

function show(flags: Partial<PublicSharedMessageProps['message']>): void {
  render(
    <PublicSharedMessage
      message={{ ...message, ...flags }}
      publicShareId="share"
      imageLabel="image"
      roleLabel="Assistant"
      timestampLabel="2026-12-31"
      modelLabel={null}
      truncatedLabel="cap"
      stoppedLabel="stopped"
      cutOffLabel="cut off"
      tableLabels={{ shortened: '', hidden: '', download: '' }}
    />,
  );
}

describe('PublicSharedMessage: an answer that did not finish', () => {
  it('says the answer was stopped', () => {
    show({ answerStopped: true });
    expect(screen.getByText('stopped')).toBeInTheDocument();
    expect(screen.queryByText('cut off')).not.toBeInTheDocument();
  });

  it('says the answer was cut off', () => {
    show({ answerTruncated: true });
    expect(screen.getByText('cut off')).toBeInTheDocument();
  });

  it('says nothing for a finished answer, or when an older server sends no flags', () => {
    show({ answerStopped: undefined, answerTruncated: undefined });
    expect(screen.queryByText('stopped')).not.toBeInTheDocument();
    expect(screen.queryByText('cut off')).not.toBeInTheDocument();
  });
});
