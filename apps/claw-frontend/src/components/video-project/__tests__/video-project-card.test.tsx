import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { VideoProjectCard } from '@/components/video-project/video-project-card';
import {
  VideoProjectErrorCode,
  VideoProjectKind,
  VideoProjectNotice,
  VideoProjectStatus,
  VideoProjectStepKey,
  VideoProjectStepStatus,
} from '@/enums/video-project.enum';
import { en } from '@/lib/i18n/locales/en';
import type { VideoProjectView } from '@/types/video-project.types';

function translate(key: string, params?: Record<string, string | number>): string {
  let node: unknown = en;
  for (const part of key.split('.')) {
    node = typeof node === 'object' && node !== null ? Reflect.get(node, part) : undefined;
  }
  if (typeof node !== 'string') {
    return `MISSING:${key}`;
  }
  return node.replaceAll(/\{(\w+)\}/gu, (_, name: string) => String(params?.[name] ?? ''));
}
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t: translate, locale: 'en', dir: 'ltr' }),
}));

const actions = {
  onStart: vi.fn(),
  onStop: vi.fn(),
  onRetry: vi.fn(),
  onRetryShot: vi.fn(),
};

const project = (overrides: Partial<VideoProjectView> = {}): VideoProjectView => ({
  id: 'vp-1',
  title: 'A day at the sea',
  kind: VideoProjectKind.FILMED,
  status: VideoProjectStatus.AWAITING_START,
  steps: [
    { key: VideoProjectStepKey.STORYBOARD, status: VideoProjectStepStatus.DONE },
    { key: VideoProjectStepKey.SHOTS, status: VideoProjectStepStatus.RUNNING, percent: 50 },
    { key: VideoProjectStepKey.ASSEMBLE, status: VideoProjectStepStatus.PENDING },
  ],
  shots: [
    { id: 's1', status: VideoProjectStepStatus.DONE, sourceHeight: 720, canRetry: false },
    { id: 's2', status: VideoProjectStepStatus.FAILED, canRetry: true },
  ],
  queuePosition: null,
  price: { micros: 1_500_000, isEstimate: false },
  errorCode: null,
  final: null,
  ...overrides,
});

describe('VideoProjectCard', () => {
  beforeEach(() => {
    for (const fn of Object.values(actions)) {
      fn.mockClear();
    }
  });

  it('shows the price and starts on click', () => {
    render(<VideoProjectCard project={project()} actions={actions} />);
    expect(screen.getByTestId('video-project-price').textContent).toContain('$1.50');
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect(actions.onStart).toHaveBeenCalledTimes(1);
  });

  it('marks an estimate and disables Start while busy', () => {
    render(
      <VideoProjectCard
        project={project({ price: { micros: 2_000_000, isEstimate: true } })}
        actions={actions}
        isBusy
      />,
    );
    expect(
      screen.getByTestId('video-project-price').textContent?.replaceAll(/[\u2066\u2069]/gu, ''),
    ).toContain('About $2.00');
    expect((screen.getByRole('button', { name: 'Start' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it('says the video is included when no price is given', () => {
    render(<VideoProjectCard project={project({ price: null })} actions={actions} />);
    expect(screen.getByTestId('video-project-price').textContent).toContain('Included');
  });

  it('shows the place in the queue and a Stop button', () => {
    render(
      <VideoProjectCard
        project={project({ status: VideoProjectStatus.QUEUED, queuePosition: 3 })}
        actions={actions}
      />,
    );
    expect(screen.getByTestId('video-project-queue').textContent).toBe('Place 3 in the queue');
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(actions.onStop).toHaveBeenCalledTimes(1);
  });

  it('says "next" for the first place', () => {
    render(
      <VideoProjectCard
        project={project({ status: VideoProjectStatus.QUEUED, queuePosition: 1 })}
        actions={actions}
      />,
    );
    expect(screen.getByTestId('video-project-queue').textContent).toBe('You are next in the queue');
  });

  it('shows progress while running and no retry-one-shot button', () => {
    render(
      <VideoProjectCard
        project={project({ status: VideoProjectStatus.RUNNING })}
        actions={actions}
      />,
    );
    const bar = screen.getByRole('progressbar');
    expect(bar.getAttribute('aria-valuenow')).toBe('50');
    expect(screen.queryByRole('button', { name: 'Try shot 2 again' })).toBeNull();
  });

  it('retries one shot after a failure', () => {
    render(
      <VideoProjectCard
        project={project({
          status: VideoProjectStatus.FAILED,
          errorCode: VideoProjectErrorCode.VENDOR_FAILED,
        })}
        actions={actions}
      />,
    );
    expect(screen.getByRole('alert').textContent).toContain('A shot could not be made');
    fireEvent.click(screen.getByRole('button', { name: 'Try shot 2 again' }));
    expect(actions.onRetryShot).toHaveBeenCalledWith('s2');
    fireEvent.click(screen.getByTestId('video-project-error').querySelector('button') as Element);
    expect(actions.onRetry).toHaveBeenCalledTimes(1);
  });

  it('offers no retry when the credit is missing', () => {
    render(
      <VideoProjectCard
        project={project({
          status: VideoProjectStatus.FAILED,
          errorCode: VideoProjectErrorCode.NO_CREDIT,
          shots: [],
        })}
        actions={actions}
      />,
    );
    expect(screen.getByRole('alert').textContent).toContain('Not enough credit');
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('never prints a raw server code it does not know', () => {
    render(
      <VideoProjectCard
        project={project({
          status: VideoProjectStatus.FAILED,
          errorCode: 'vendor-secret-42' as VideoProjectErrorCode,
          shots: [],
        })}
        actions={actions}
      />,
    );
    expect(screen.getByRole('alert').textContent).toContain('Something went wrong');
    expect(document.body.textContent).not.toContain('vendor-secret-42');
  });

  it('plays the finished video with captions and a download link', () => {
    render(
      <VideoProjectCard
        project={project({
          status: VideoProjectStatus.COMPLETED,
          final: { height: 720, seconds: 75 },
          captionsLanguage: 'ar',
        })}
        actions={actions}
        videoSrc="blob:video"
        captionsSrc="blob:captions"
      />,
    );
    const video = screen.getByTestId('video-project-player');
    expect(video.getAttribute('src')).toBe('blob:video');
    const track = video.querySelector('track');
    expect(track?.getAttribute('src')).toBe('blob:captions');
    expect(track?.getAttribute('srclang')).toBe('ar');
    const link = screen.getByRole('link', { name: 'Download' });
    expect(link.getAttribute('href')).toBe('blob:video');
    expect(screen.getByText('720p, 1:15')).toBeTruthy();
  });

  it('says the video could not be loaded when there is no source', () => {
    render(
      <VideoProjectCard
        project={project({ status: VideoProjectStatus.COMPLETED })}
        actions={actions}
      />,
    );
    expect(screen.getByRole('alert').textContent).toContain('could not be loaded');
  });

  it('keeps a right-to-left title readable and labels the video as made by AI', () => {
    render(<VideoProjectCard project={project({ title: 'يوم على البحر' })} actions={actions} />);
    expect(screen.getByRole('heading', { level: 3 }).getAttribute('dir')).toBe('auto');
    expect(screen.getByText(/Made by AI/u)).toBeTruthy();
  });

  it('says what was given back after a failure, in money and in the free place', () => {
    render(
      <VideoProjectCard
        project={project({
          status: VideoProjectStatus.FAILED,
          errorCode: VideoProjectErrorCode.ASSEMBLE_FAILED,
          refund: { micros: 1_200_000, placeGivenBack: true },
        })}
        actions={actions}
      />,
    );
    const refund = screen.getByTestId('video-project-refund').textContent ?? '';
    expect(refund.replaceAll(/[\u2066\u2069]/gu, '')).toContain(
      '$1.20 was given back to your credit.',
    );
    expect(refund).toContain('Your free video for this month was given back.');
  });

  it('says what came back when the user stopped the video', () => {
    render(
      <VideoProjectCard
        project={project({
          status: VideoProjectStatus.CANCELLED,
          refund: { micros: 500_000, placeGivenBack: false },
        })}
        actions={actions}
      />,
    );
    expect(screen.getByTestId('video-project-error').textContent).toContain('Stopped');
    expect(screen.getByTestId('video-project-refund').textContent).toContain('$0.50');
    expect(screen.queryByText('Your free video for this month was given back.')).toBeNull();
  });

  it('shows no refund line when nothing came back', () => {
    render(
      <VideoProjectCard
        project={project({
          status: VideoProjectStatus.FAILED,
          errorCode: VideoProjectErrorCode.TIMED_OUT,
          refund: null,
        })}
        actions={actions}
      />,
    );
    expect(screen.queryByTestId('video-project-refund')).toBeNull();
  });

  it('says the video is being fetched, not that it failed, while the file loads', () => {
    render(
      <VideoProjectCard
        project={project({ status: VideoProjectStatus.COMPLETED })}
        actions={actions}
        isVideoPending
      />,
    );
    expect(screen.getByRole('status').textContent).toContain('Getting your video ready');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('VideoProjectCard voice notice', () => {
  it.each(Object.values(VideoProjectNotice))(
    'says in words why there is no voice: %s',
    (notice) => {
      const done = project({ status: VideoProjectStatus.COMPLETED, notice });
      render(<VideoProjectCard project={done} actions={actions} />);
      const text = screen.getByTestId('video-project-notice').textContent;
      expect(text).toBe(translate(`videoProject.notices.${notice}`));
      expect(text).not.toContain('MISSING');
    },
  );

  it('shows no notice for a video that has what was asked', () => {
    render(<VideoProjectCard project={project()} actions={actions} />);
    expect(screen.queryByTestId('video-project-notice')).toBeNull();
  });
});
