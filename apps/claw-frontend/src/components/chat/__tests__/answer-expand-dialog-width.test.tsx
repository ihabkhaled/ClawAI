import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { AnswerExpandDialog } from '@/components/chat/answer-expand-dialog';

describe('AnswerExpandDialog width', () => {
  it('keeps its own width on a desktop instead of the dialog default', () => {
    render(<AnswerExpandDialog content="Hi" citations={[]} t={(key) => key} />);
    fireEvent.click(screen.getByTestId('answer-expand-trigger'));
    const classes = screen.getByRole('dialog').className.split(' ');
    expect(classes).toContain('sm:w-[min(64rem,95vw)]');
    expect(classes).not.toContain('sm:w-full');
  });
});
