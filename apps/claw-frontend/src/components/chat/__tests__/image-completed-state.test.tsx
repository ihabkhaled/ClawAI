import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ImageCompletedState } from '@/components/chat/image-completed-state';

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key, locale: 'en', dir: 'ltr' }),
}));

describe('ImageCompletedState', () => {
  it('offers "Edit a region" and calls it', () => {
    const onEditRegion = vi.fn();
    render(<ImageCompletedState blobUrl="blob:x" prompt="a cat" onEditRegion={onEditRegion} />);

    fireEvent.click(screen.getByRole('button', { name: 'chat.maskEdit.editRegion' }));

    expect(onEditRegion).toHaveBeenCalledTimes(1);
  });

  it('shows no such button where nothing can send a masked edit', () => {
    render(<ImageCompletedState blobUrl="blob:x" prompt="a cat" />);

    expect(screen.queryByRole('button', { name: 'chat.maskEdit.editRegion' })).toBeNull();
    expect(screen.getByRole('link', { name: 'common.download' })).toBeInTheDocument();
  });
});
