import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { CopyrightNotice } from '@/components/common/copyright-notice';
import { APP_VERSION } from '@/constants';
import { CopyrightNoticeVariant } from '@/enums/copyright-notice-variant.enum';

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

describe('CopyrightNotice', () => {
  it('shows the whole line, translated, linking to claw-ai.co', () => {
    render(<CopyrightNotice />);
    const link = screen.getByRole('link');

    expect(link).toHaveAttribute('href', 'https://claw-ai.co');
    expect(link).toHaveTextContent('© 2026 ClawAI (claw-ai.co). common.allRightsReserved');
    expect(link).toHaveAttribute('data-copyright-notice', CopyrightNoticeVariant.FULL);
  });

  it('keeps the compact form on one line and still names the whole sentence', () => {
    render(<CopyrightNotice variant={CopyrightNoticeVariant.COMPACT} />);
    const link = screen.getByRole('link');

    expect(link).toHaveTextContent('© claw-ai.co');
    expect(link).toHaveClass('truncate-fixed', 'max-w-full');
    // 24px is the smallest link the accessibility gate accepts beside another link.
    expect(link).toHaveClass('min-h-6');
    expect(link).toHaveAttribute('title', '© 2026 ClawAI (claw-ai.co). common.allRightsReserved');
  });

  it.each(Object.values(CopyrightNoticeVariant))(
    'shows the released version beside the %s notice, left to right and never cut',
    (variant) => {
      render(<CopyrightNotice variant={variant} />);
      const version = screen.getByTestId('app-version');

      expect(version).toHaveTextContent(`v${APP_VERSION}`);
      expect(version).toHaveAttribute('dir', 'ltr');
      expect(version.previousElementSibling).toBe(screen.getByRole('link'));
      expect(version.className).not.toMatch(/hidden|truncate/);
      expect(version.parentElement).toHaveClass('flex-wrap', 'max-w-full');
    },
  );

  it('reads the holder line left to right in a right-to-left page', () => {
    const { container } = render(
      <div dir="rtl">
        <CopyrightNotice />
      </div>,
    );

    expect(container.querySelector('bdi')).toHaveAttribute('dir', 'ltr');
  });

  // The page may be served from anywhere; the holder's address never follows it.
  it('never takes the address from the site it is served on', () => {
    vi.stubEnv('NEXT_PUBLIC_API_URL', 'https://somebody-elses-copy.example');
    render(<CopyrightNotice />);

    expect(screen.getByRole('link')).toHaveAttribute('href', 'https://claw-ai.co');
    vi.unstubAllEnvs();
  });
});
