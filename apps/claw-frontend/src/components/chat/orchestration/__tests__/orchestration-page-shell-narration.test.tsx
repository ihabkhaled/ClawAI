import { act, render, screen } from '@testing-library/react';
import { Sparkles } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';

import { OrchestrationPageShell } from '@/components/chat/orchestration/orchestration-page-shell';
import { NarrationKind } from '@/enums/narration-kind.enum';
import { useSurfaceLimitNoticeStore } from '@/stores/surface-limit-notice.store';
import type { NarrationEntry } from '@/types/narration.types';
import type { OrchestrationPageShellProps } from '@/types/orchestration.types';
import { resolveChatLimitNoticeFromCode } from '@/utilities/chat-limit-notice.utility';

// 2026-11-29: the lab pages show the same work log chat shows, so "Reading all 12 parts of x.txt"
// and "The answer is long - writing part 2" are visible while a lab runs (rules/59).

vi.mock('@/components/chat/chat-limit-notice-card', () => ({
  ChatLimitNoticeCard: ({ notice }: { notice: { titleKey: string } }) => (
    <div data-testid="limit-card">{notice.titleKey}</div>
  ),
}));
vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/components/chat/plugin-prompts-host', () => ({
  PluginPromptsHost: () => <div data-testid="plugin-prompts-host" />,
}));
vi.mock('@/components/chat/voice-video-recorder', () => ({
  VoiceVideoRecorder: () => <div data-testid="recorder" />,
}));
vi.mock('@/hooks/chat/use-model-media-capabilities', () => ({
  useModelMediaCapabilities: () => ({ canSendAudio: true, canSendVideo: true }),
}));
vi.mock('@/hooks/auth/use-plan-features', () => ({
  usePlanFeatures: () => ({ has: () => false, isAdmin: false, isLoading: false }),
}));
vi.mock('@/components/chat/composer-attachment-tray', () => ({
  ComposerAttachmentTray: () => <div data-testid="attachment-tray" />,
}));
vi.mock('@/components/chat/composer-dropzone', () => ({
  ComposerDropzone: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('@/components/chat/orchestration/orchestration-single-model-select', () => ({
  OrchestrationSingleModelSelect: () => <div data-testid="model-select" />,
}));

const t = (key: string, params?: Record<string, string | number>): string =>
  params === undefined ? key : `${key} ${JSON.stringify(params)}`;

const lines: NarrationEntry[] = [
  {
    id: 'a',
    kind: NarrationKind.LONG_INPUT,
    params: { name: 'big.txt', parts: 12, done: 0 },
    at: '2026-11-29T10:00:00.000Z',
  },
  {
    id: 'b',
    kind: NarrationKind.LONG_OUTPUT,
    params: { part: 2 },
    at: '2026-11-29T10:00:05.000Z',
  },
];

function renderShell(extra: Partial<OrchestrationPageShellProps>): void {
  const props: OrchestrationPageShellProps = {
    conversationId: 'thread-1',
    headerIcon: Sparkles,
    headerTitle: 'Lab',
    headerDescription: 'Lab description',
    selectedModel: null,
    onModelChange: vi.fn(),
    prompt: '',
    onPromptChange: vi.fn(),
    onSubmit: vi.fn(),
    submitLabel: 'Run',
    isPending: false,
    hasProgress: false,
    stages: [],
    t,
    ...extra,
  };
  render(<OrchestrationPageShell {...props} />);
}

describe('OrchestrationPageShell work log', () => {
  it('shows the reading and writing lines, open while the run is pending', () => {
    renderShell({ isPending: true, narration: lines });

    const log = screen.getByTestId('narration-log');
    expect(log).toHaveAttribute('open');
    expect(log).toHaveTextContent('narration.longInputReading');
    expect(log).toHaveTextContent('narration.longOutputPart');
    expect(screen.getByText('narration.liveTitle')).toBeInTheDocument();
  });

  it('keeps the log, collapsed, once the run is done', () => {
    renderShell({ isPending: false, narration: lines });

    const log = screen.getByTestId('narration-log');
    expect(log).not.toHaveAttribute('open');
    expect(screen.getByText('narration.title')).toBeInTheDocument();
  });

  it('draws nothing for a lab run with no work log lines, or a page that passes none', () => {
    renderShell({ isPending: true, narration: [] });
    expect(screen.queryByTestId('narration-log')).not.toBeInTheDocument();
  });

  it('every lab shows the connect and consent cards while its run waits, and only then', () => {
    renderShell({ isPending: true });
    expect(screen.getByTestId('plugin-prompts-host')).toBeInTheDocument();
  });

  it('draws no platform cards when the lab is idle', () => {
    renderShell({ isPending: false });
    expect(screen.queryByTestId('plugin-prompts-host')).not.toBeInTheDocument();
  });

  it('a page that passes no narration prop still renders', () => {
    renderShell({});
    expect(screen.queryByTestId('narration-log')).not.toBeInTheDocument();
  });
});

describe('OrchestrationPageShell limit notice', () => {
  it('shows the thread limit card instead of the generic error', () => {
    const notice = resolveChatLimitNoticeFromCode('QUOTA_DAILY_EXCEEDED');
    useSurfaceLimitNoticeStore.getState().setNotice(notice);

    renderShell({ errorMessage: 'failed' });

    expect(screen.getByTestId('limit-card')).toHaveTextContent('chat.limits.dailyTokensTitle');
    expect(screen.queryByText('failed')).toBeNull();
  });
});

describe('OrchestrationPageShell limit card is brought into view', () => {
  it('scrolls to the card and focuses it when a refusal arrives, without smooth motion', () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    useSurfaceLimitNoticeStore.getState().setNotice(null);
    renderShell({});
    expect(scrollIntoView).not.toHaveBeenCalled();

    act(() =>
      useSurfaceLimitNoticeStore
        .getState()
        .setNotice(resolveChatLimitNoticeFromCode('QUOTA_DAILY_EXCEEDED')),
    );

    const region = screen.getByRole('group', { name: 'chat.limits.dailyTokensTitle' });
    // No `behavior`: the jump is instant, so reduced motion is respected.
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
    expect(scrollIntoView.mock.contexts[0]).toBe(region);
    expect(region).toHaveFocus();
  });
});

// Live check 1.365.0: on labs with a tall input column the page was scrolled to the card while the
// run's skeleton still sat above it; the skeleton then left and the card moved above the screen.
describe('OrchestrationPageShell limit card after the run ends', () => {
  it('scrolls only once nothing above the card is still going to leave', () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    useSurfaceLimitNoticeStore.getState().setNotice(null);
    const props: OrchestrationPageShellProps = {
      conversationId: null,
      headerIcon: Sparkles,
      headerTitle: 'Lab',
      headerDescription: 'Lab description',
      selectedModel: null,
      onModelChange: vi.fn(),
      prompt: '',
      onPromptChange: vi.fn(),
      onSubmit: vi.fn(),
      submitLabel: 'Run',
      isPending: true,
      hasProgress: false,
      stages: [],
      t,
    };
    const { rerender } = render(<OrchestrationPageShell {...props} />);

    // The send's onError raises the notice while the mutation still reads as pending.
    act(() =>
      useSurfaceLimitNoticeStore
        .getState()
        .setNotice(resolveChatLimitNoticeFromCode('QUOTA_DAILY_EXCEEDED')),
    );
    expect(scrollIntoView).not.toHaveBeenCalled();

    rerender(<OrchestrationPageShell {...props} isPending={false} />);

    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('group', { name: 'chat.limits.dailyTokensTitle' })).toHaveFocus();
  });
});
