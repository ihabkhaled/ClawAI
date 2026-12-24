import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { VideoCreditNotice } from '@/components/billing/video-credit-notice';
import { PlanVideoLine } from '@/components/feature-access/plan-video-line';
import { en } from '@/lib/i18n/locales/en';

const flag = vi.hoisted(() => ({ launched: false }));
vi.mock('@/constants/video-in-chat-marketing.constants', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  get VIDEO_IN_CHAT_PUBLIC_PAGE_LAUNCHED(): boolean {
    return flag.launched;
  },
}));

function t(key: string): string {
  let node: unknown = en;
  for (const part of key.split('.')) {
    node = typeof node === 'object' && node !== null ? Reflect.get(node, part) : undefined;
  }
  return typeof node === 'string' ? node : `MISSING:${key}`;
}

describe('plan video lines and the media billing notice', () => {
  beforeEach(() => {
    flag.launched = false;
  });

  it('draws nothing on a plan card while the launch key is off', () => {
    const { container } = render(<PlanVideoLine isFree={false} t={t} />);
    expect(container.textContent).toBe('');
  });

  it('says what media costs in the billing notice, whatever the video launch key says', () => {
    render(<VideoCreditNotice t={t} />);
    const text = screen.getByTestId('video-credit-notice').textContent ?? '';
    expect(text).toContain(en.videoProject.pricing.mediaNote);
    expect(text).toContain(en.videoProject.pricing.serviceFee);
    expect(text).toContain(en.videoProject.pricing.vendorSearchNote);
  });

  it('says a paid plan films from its monthly credit once launched', () => {
    flag.launched = true;
    render(<PlanVideoLine isFree={false} t={t} />);
    expect(screen.getByTestId('plan-video-line').textContent).toContain(
      'Filmed AI video, paid from your monthly credit',
    );
  });

  it('says Free gets a free drawn video each month, with no length or count promised', () => {
    flag.launched = true;
    render(<PlanVideoLine isFree t={t} />);
    expect(screen.getByTestId('plan-video-line').textContent).toContain(
      'A free drawn video each month',
    );
  });

  it('promises no price outcome the server does not guarantee', () => {
    flag.launched = true;
    render(<PlanVideoLine isFree={false} t={t} />);
    render(<VideoCreditNotice t={t} />);
    const text = [
      screen.getByTestId('plan-video-line').textContent,
      screen.getByTestId('video-credit-notice').textContent,
    ].join(' ');
    expect(text).toContain('Larger videos show the price and wait for you to press Start');
    expect(text).not.toMatch(/before you press Start/u);
    expect(text).not.toMatch(/price you (see|pay)/u);
    expect(text).not.toMatch(/\$\s?\d|\d+-second/u);
  });

  it('names the service fee without a percentage', () => {
    render(<VideoCreditNotice t={t} />);
    const text = screen.getByTestId('video-credit-notice').textContent ?? '';
    expect(text).toContain('already include our service fee');
    expect(text).not.toMatch(/\d\s?%/u);
  });
});
