import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MediaGenerationCards } from '@/components/chat/media-generation-cards';
import { VideoProjectBubble } from '@/components/video-project/video-project-bubble';
import { MediaGenerationKind } from '@/enums/media-generation-kind.enum';
import {
  VideoProjectActionFailure,
  VideoProjectKind,
  VideoProjectReadFailure,
  VideoProjectStatus,
} from '@/enums/video-project.enum';
import { en } from '@/lib/i18n/locales/en';
import type { UseVideoProjectResult, VideoProjectView } from '@/types/video-project.types';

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

const { useVideoProject } = vi.hoisted(() => ({ useVideoProject: vi.fn() }));
vi.mock('@/hooks/chat/use-video-project', () => ({ useVideoProject }));
vi.mock('@/components/chat/image-generation-bubble', () => ({ ImageGenerationBubble: () => null }));
vi.mock('@/components/chat/video-generation-bubble', () => ({ VideoGenerationBubble: () => null }));
vi.mock('@/components/chat/audio-generation-card', () => ({ AudioGenerationCard: () => null }));

const actions = { onStart: vi.fn(), onStop: vi.fn(), onRetry: vi.fn(), onRetryShot: vi.fn() };

const view = (overrides: Partial<VideoProjectView> = {}): VideoProjectView => ({
  id: 'vp-1',
  kind: VideoProjectKind.FILMED,
  status: VideoProjectStatus.AWAITING_START,
  steps: [],
  shots: [],
  queuePosition: null,
  price: { micros: 1_500_000, isEstimate: false },
  errorCode: null,
  final: null,
  ...overrides,
});

const state = (overrides: Partial<UseVideoProjectResult> = {}): UseVideoProjectResult => ({
  project: view(),
  isLoading: false,
  readFailure: null,
  refresh: vi.fn(),
  actionFailure: null,
  isBusy: false,
  videoSrc: null,
  captionsSrc: null,
  isVideoPending: false,
  actions,
  ...overrides,
});

describe('VideoProjectBubble', () => {
  beforeEach(() => {
    useVideoProject.mockReset();
    for (const fn of Object.values(actions)) {
      fn.mockClear();
    }
  });

  it('reads the project by the id the message stored', () => {
    useVideoProject.mockReturnValue(state());
    render(<VideoProjectBubble projectId="vp-1" />);
    expect(useVideoProject).toHaveBeenCalledWith({ projectId: 'vp-1' });
  });

  it('shows the price before Start and starts on click', () => {
    useVideoProject.mockReturnValue(state());
    render(<VideoProjectBubble projectId="vp-1" />);
    expect(screen.getByTestId('video-project-price').textContent).toContain('$1.50');
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect(actions.onStart).toHaveBeenCalledTimes(1);
  });

  it('says it is loading before the first read answers', () => {
    useVideoProject.mockReturnValue(state({ project: null, isLoading: true }));
    render(<VideoProjectBubble projectId="vp-1" />);
    expect(screen.getByRole('status').textContent).toContain('Loading your video');
    expect(screen.queryByTestId('video-project-card')).toBeNull();
  });

  it.each([
    [VideoProjectReadFailure.TEMPORARY, /could not be read just now/u, true],
    [VideoProjectReadFailure.OFF, /switched off for now/u, true],
    [VideoProjectReadFailure.GONE, /no longer available/u, false],
  ])(
    'says a %s read failure in its own words, without a reload or a spinner',
    (readFailure, line, canTryAgain) => {
      useVideoProject.mockReturnValue(state({ project: null, readFailure }));
      render(<VideoProjectBubble projectId="vp-1" />);
      const text = screen.getByRole('alert').textContent ?? '';
      expect(text).toMatch(line);
      expect(text).not.toMatch(/reload/iu);
      expect(screen.queryByRole('button', { name: 'Try again' }) !== null).toBe(canTryAgain);
    },
  );

  it('reads again when Try again is pressed', () => {
    const refresh = vi.fn();
    useVideoProject.mockReturnValue(
      state({ project: null, readFailure: VideoProjectReadFailure.TEMPORARY, refresh }),
    );
    render(<VideoProjectBubble projectId="vp-1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('keeps the last known card and adds the note when a later read of a running video fails', () => {
    useVideoProject.mockReturnValue(
      state({
        project: view({ status: VideoProjectStatus.RUNNING }),
        readFailure: VideoProjectReadFailure.TEMPORARY,
      }),
    );
    render(<VideoProjectBubble projectId="vp-1" />);
    expect(screen.getByTestId('video-project-card')).toBeTruthy();
    expect(screen.getByTestId('video-project-read-error')).toBeTruthy();
  });

  it('says nothing about a later failed read once the video is finished', () => {
    useVideoProject.mockReturnValue(
      state({
        project: view({ status: VideoProjectStatus.COMPLETED }),
        videoSrc: 'blob:video',
        readFailure: VideoProjectReadFailure.TEMPORARY,
      }),
    );
    render(<VideoProjectBubble projectId="vp-1" />);
    expect(screen.queryByTestId('video-project-read-error')).toBeNull();
  });

  it('says a Start that did not go through did not go through', () => {
    useVideoProject.mockReturnValue(state({ actionFailure: VideoProjectActionFailure.GENERIC }));
    render(<VideoProjectBubble projectId="vp-1" />);
    expect(screen.getByRole('alert').textContent).toContain('did not go through');
  });

  it.each([
    [VideoProjectActionFailure.QUOTE_EXPIRED, /price has expired/u],
    [VideoProjectActionFailure.NO_CREDIT, /not have enough credit/u],
    [VideoProjectActionFailure.ALREADY_RUNNING, /Another video of yours/u],
  ])('gives %s its own line, not the generic one', (actionFailure, line) => {
    useVideoProject.mockReturnValue(state({ actionFailure }));
    render(<VideoProjectBubble projectId="vp-1" />);
    const text = screen.getByRole('alert').textContent ?? '';
    expect(text).toMatch(line);
    expect(text).not.toContain('did not go through');
  });

  it('disables the buttons while a request is in flight', () => {
    useVideoProject.mockReturnValue(state({ isBusy: true }));
    render(<VideoProjectBubble projectId="vp-1" />);
    expect((screen.getByRole('button', { name: 'Start' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it('plays the finished video', () => {
    useVideoProject.mockReturnValue(
      state({
        project: view({
          status: VideoProjectStatus.COMPLETED,
          final: { height: 720, seconds: 15 },
        }),
        videoSrc: 'blob:video',
      }),
    );
    render(<VideoProjectBubble projectId="vp-1" />);
    expect(screen.getByTestId('video-project-player').getAttribute('src')).toBe('blob:video');
  });

  it('is what every chat surface draws for a stored videoProject entry', () => {
    useVideoProject.mockReturnValue(state());
    render(
      <MediaGenerationCards
        items={[
          { kind: MediaGenerationKind.VIDEO_PROJECT, id: 'vp-9', prompt: 'a day at the sea' },
        ]}
      />,
    );
    expect(useVideoProject).toHaveBeenCalledWith({ projectId: 'vp-9' });
    expect(screen.getByTestId('video-project-bubble')).toBeTruthy();
  });
});
