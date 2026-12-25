import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Sparkles } from 'lucide-react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { OrchestrationPageShell } from '@/components/chat/orchestration/orchestration-page-shell';
import { ResearchMode } from '@/enums/research-mode.enum';
import type { OrchestrationPageShellProps } from '@/types/orchestration.types';

// The grouped "+" menu and the research chip are the shared chat components; their own tests
// cover them. This file only needs to know the shell mounts them with the right values.
vi.mock('@/components/chat/composer-plus-menu', () => ({
  ComposerPlusMenu: ({
    canResearch,
    threadId,
  }: {
    canResearch: boolean;
    threadId: string | null;
  }) => (
    <div
      data-testid="composer-plus-menu"
      data-can-research={String(canResearch)}
      data-thread-id={String(threadId)}
    />
  ),
}));
vi.mock('@/components/chat/composer-research-chip', () => ({
  ComposerResearchChip: ({ value }: { value: { mode: string } }) => (
    <div data-testid="research-chip" data-mode={value.mode} />
  ),
}));

// The shell's other children pull react-query and the file catalog; this test is
// about one wire: a recorded note reaching the composer's ingestFiles.
vi.mock('@/components/chat/composer-attachment-tray', () => ({
  ComposerAttachmentTray: () => <div data-testid="attachment-tray" />,
}));
vi.mock('@/components/chat/composer-dropzone', () => ({
  ComposerDropzone: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('@/components/chat/orchestration/orchestration-single-model-select', () => ({
  OrchestrationSingleModelSelect: () => <div data-testid="model-select" />,
}));
vi.mock('@/hooks/chat/use-model-media-capabilities', () => ({
  useModelMediaCapabilities: () => ({ canSendAudio: true, canSendVideo: true }),
}));
// The shell gates its research control on the plan; this test is about the
// recorder, so keep research off and out of the tree.
vi.mock('@/hooks/auth/use-plan-features', () => ({
  usePlanFeatures: () => ({ has: () => false, isAdmin: false, isLoading: false }),
}));
vi.mock('@/lib/i18n/use-translation', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

class MockMediaRecorder {
  state = 'inactive';
  mimeType = 'audio/webm';
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(public stream: unknown) {}
  start(): void {
    this.state = 'recording';
  }
  stop(): void {
    this.state = 'inactive';
    this.ondataavailable?.({ data: new Blob(['bytes'], { type: 'audio/webm' }) });
    this.onstop?.();
  }
}

beforeEach(() => {
  Object.defineProperty(globalThis.navigator, 'mediaDevices', {
    configurable: true,
    value: {
      getUserMedia: vi.fn(async () => {
        const tracks = [{ stop: vi.fn() }];
        return {
          getTracks: () => tracks,
          getAudioTracks: () => tracks,
          getVideoTracks: () => tracks,
        } as unknown as MediaStream;
      }),
    },
  });
  (globalThis as unknown as { MediaRecorder: unknown }).MediaRecorder = MockMediaRecorder;
});

function renderShell(ingestFiles: (files: File[] | FileList) => void): void {
  const props: OrchestrationPageShellProps = {
    conversationId: 'thread-1',
    headerIcon: Sparkles,
    headerTitle: 'Lab',
    headerDescription: 'Lab description',
    selectedModel: null,
    onModelChange: vi.fn(),
    composer: {
      selectedFileIds: [],
      setSelectedFileIds: vi.fn(),
      ingestFiles,
      isUploading: false,
      pendingCount: 0,
      progress: null,
      attachmentTray: { fileIds: [], pendingUploads: [], progress: null, onRemove: vi.fn() },
      attachmentChips: { chips: [], listLabel: 'Attachments', onRemove: vi.fn() },
      research: { mode: ResearchMode.AUTO },
      setResearch: vi.fn(),
      researchProviders: [],
      isResearchProvidersLoading: false,
      researchPayload: { researchMode: ResearchMode.AUTO },
      contextPackIds: [],
      setContextPackIds: vi.fn(),
      contextPackPayload: {},
      sharedPayload: { researchMode: ResearchMode.AUTO },
      deepResearchGate: { gate: null, open: false, onConfirm: vi.fn(), onClose: vi.fn() },
      guardedSend: vi.fn(),
      clear: vi.fn(),
    },
    prompt: '',
    onPromptChange: vi.fn(),
    onSubmit: vi.fn(),
    submitLabel: 'Run',
    isPending: false,
    hasProgress: false,
    stages: [],
    t: (key: string) => key,
  };
  render(<OrchestrationPageShell {...props} />);
}

describe('OrchestrationPageShell — voice/video notes', () => {
  it('renders the recorder beside the attachment picker for every lab page', () => {
    renderShell(vi.fn());
    expect(screen.getByTestId('orchestration-attachments')).toBeInTheDocument();
    expect(screen.getByTestId('voice-video-recorder-audio')).toBeInTheDocument();
    expect(screen.getByTestId('voice-video-recorder-video')).toBeInTheDocument();
  });

  it('gives every lab the same grouped "+" menu as chat, not loose buttons (rules/59)', () => {
    renderShell(vi.fn());
    const menu = screen.getByTestId('composer-plus-menu');
    expect(menu).toBeInTheDocument();
    // A lab has no thread until it runs.
    expect(menu).toHaveAttribute('data-thread-id', 'null');
    expect(screen.queryByTestId('orchestration-context-button')).not.toBeInTheDocument();
    expect(screen.queryByTestId('prompt-library-button')).not.toBeInTheDocument();
  });

  it('sends a finished recording through the composer ingestFiles pipeline', async () => {
    const ingestFiles = vi.fn();
    renderShell(ingestFiles);

    fireEvent.click(screen.getByTestId('voice-video-recorder-audio'));
    // Recording is consent-gated now: the dialog comes first, getUserMedia second.
    fireEvent.click(await screen.findByTestId('media-recording-consent-confirm'));
    await waitFor(() => {
      expect(screen.getByTestId('recording-surface-stop')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId('recording-surface-stop'));

    await waitFor(() => {
      expect(ingestFiles).toHaveBeenCalledTimes(1);
    });
    const [files] = ingestFiles.mock.calls[0] as [File[]];
    expect(files).toHaveLength(1);
    expect(files[0]).toBeInstanceOf(File);
    expect(files[0]?.name).toMatch(/^voice-note-/);
  });
});
