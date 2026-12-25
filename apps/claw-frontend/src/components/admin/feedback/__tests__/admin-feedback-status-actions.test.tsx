import { FeedbackStatus } from '@claw/shared-types';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { AdminFeedbackStatusActions } from '@/components/admin/feedback/admin-feedback-status-actions';

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

describe('AdminFeedbackStatusActions', () => {
  it('asks before archiving and only then changes the status', async () => {
    const onChange = vi.fn();
    render(
      <AdminFeedbackStatusActions
        status={FeedbackStatus.OPEN}
        isChanging={false}
        onChange={onChange}
      />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'feedback.admin.actions.archive' }));
    expect(onChange).not.toHaveBeenCalled();

    await userEvent.click(
      screen.getByRole('button', { name: 'feedback.admin.actions.confirmArchive' }),
    );
    expect(onChange).toHaveBeenCalledWith(FeedbackStatus.ARCHIVED);
  });

  it('names each move and sends it at once', async () => {
    const onChange = vi.fn();
    render(
      <AdminFeedbackStatusActions
        status={FeedbackStatus.OPEN}
        isChanging={false}
        onChange={onChange}
      />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'feedback.admin.actions.close' }));

    expect(onChange).toHaveBeenCalledWith(FeedbackStatus.CLOSED);
  });
});
