import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import ConsensusPage from '@/app/(portal)/chat/consensus/page';
import { ResearchMode } from '@/enums/research-mode.enum';
import type { UseOrchestrationComposerReturn } from '@/types/hook.types';

// Review K, H6: a Consensus run goes on in the background once the send has returned, so the
// shell's "run is active" flag must follow the poll, not only the send. The shell mounts the
// connect and approval cards while it is active; with the send's flag alone a run that needed a
// platform waited ten minutes with nothing on screen. The real page hook and the real shell run;
// only the network edges (send, poll, stage stream) and heavy children are replaced.

const sendState = vi.hoisted(() => ({
  isPending: false,
  result: null as { threadId: string } | null,
}));
const pollState = vi.hoisted(() => ({ isPolling: false, ready: false, failed: false }));

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/components/chat/plugin-prompts-host', () => ({
  PluginPromptsHost: ({ conversationId }: { conversationId: string | null }) => (
    <div data-testid="plugin-prompts-host" data-conversation={conversationId ?? ''} />
  ),
}));
vi.mock('@/hooks/chat/use-send-consensus', () => ({
  useSendConsensus: () => ({
    send: vi.fn(),
    result: sendState.result,
    isPending: sendState.isPending,
    isError: false,
  }),
}));
vi.mock('@/hooks/chat/use-consensus-poll', () => ({
  useConsensusPoll: () => ({
    synthesisMessage: pollState.ready
      ? {
          content: 'The answer.',
          metadata: { agreements: [], disagreements: [], contradictions: [], modelBreakdown: [] },
        }
      : null,
    isPolling: pollState.isPolling,
    isSynthesisReady: pollState.ready,
    isConsensusError: pollState.failed,
    handleViewInThread: vi.fn(),
  }),
}));
vi.mock('@/hooks/chat/use-orchestration-stages', () => ({
  useOrchestrationStages: () => ({
    stages: [],
    hasProgress: false,
    errorMessage: null,
    narration: [],
    reset: vi.fn(),
  }),
}));
vi.mock('@/hooks/chat/use-orchestration-composer', () => ({
  useOrchestrationComposer: (): UseOrchestrationComposerReturn => ({
    selectedFileIds: [],
    setSelectedFileIds: vi.fn(),
    ingestFiles: vi.fn(),
    isUploading: false,
    pendingCount: 0,
    progress: null,
    attachmentTray: { fileIds: [], pendingUploads: [], progress: null, onRemove: vi.fn() },
    attachmentChips: { chips: [], listLabel: 'Attachments', onRemove: vi.fn() },
    research: { mode: ResearchMode.NONE },
    setResearch: vi.fn(),
    researchProviders: [],
    isResearchProvidersLoading: false,
    researchPayload: {},
    contextPackIds: [],
    setContextPackIds: vi.fn(),
    contextPackPayload: {},
    sharedPayload: {},
    deepResearchGate: { gate: null, open: false, onConfirm: vi.fn(), onClose: vi.fn() },
    guardedSend: vi.fn(),
    clear: vi.fn(),
  }),
}));
vi.mock('@/components/chat/parallel-model-selector', () => ({
  ParallelModelSelector: () => <div data-testid="fleet" />,
}));
vi.mock('@/components/chat/composer-plus-menu', () => ({
  ComposerPlusMenu: () => <div data-testid="plus-menu" />,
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
vi.mock('@/components/chat/voice-video-recorder', () => ({
  VoiceVideoRecorder: () => <div data-testid="recorder" />,
}));
vi.mock('@/components/chat/consensus-synthesis-card', () => ({
  ConsensusSynthesisCard: () => <div data-testid="synthesis" />,
}));
vi.mock('@/components/chat/consensus-model-breakdown', () => ({
  ConsensusModelBreakdown: () => <div data-testid="breakdown" />,
}));
vi.mock('@/hooks/chat/use-model-media-capabilities', () => ({
  useModelMediaCapabilities: () => ({ canSendAudio: true, canSendVideo: true }),
}));
vi.mock('@/hooks/auth/use-plan-features', () => ({
  usePlanFeatures: () => ({ has: () => false, isAdmin: false, isLoading: false }),
}));

describe('Consensus page: the connect and approval cards stay mounted while the run goes on', () => {
  beforeEach(() => {
    sendState.isPending = false;
    sendState.result = null;
    pollState.isPolling = false;
    pollState.ready = false;
    pollState.failed = false;
  });

  it('mounts no card host before anything is sent', () => {
    render(<ConsensusPage />);
    expect(screen.queryByTestId('plugin-prompts-host')).not.toBeInTheDocument();
  });

  it('mounts the card host while the send is in flight', () => {
    sendState.isPending = true;
    render(<ConsensusPage />);
    expect(screen.getByTestId('plugin-prompts-host')).toBeInTheDocument();
  });

  it('keeps the card host after the send has resolved and the background run is still polling', () => {
    sendState.result = { threadId: 'thread-1' };
    pollState.isPolling = true;
    render(<ConsensusPage />);
    expect(screen.getByTestId('plugin-prompts-host')).toHaveAttribute(
      'data-conversation',
      'thread-1',
    );
    expect(screen.getByText('consensus.running')).toBeInTheDocument();
  });

  it('removes the card host once the synthesis has arrived', () => {
    sendState.result = { threadId: 'thread-1' };
    pollState.isPolling = false;
    pollState.ready = true;
    render(<ConsensusPage />);
    expect(screen.queryByTestId('plugin-prompts-host')).not.toBeInTheDocument();
    expect(screen.getByTestId('synthesis')).toBeInTheDocument();
  });

  it('removes the card host when the run failed', () => {
    sendState.result = { threadId: 'thread-1' };
    pollState.failed = true;
    render(<ConsensusPage />);
    expect(screen.queryByTestId('plugin-prompts-host')).not.toBeInTheDocument();
  });
});
