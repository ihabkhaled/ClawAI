import { render, screen } from '@testing-library/react';
import { Sparkles } from 'lucide-react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { OrchestrationPageShell } from '@/components/chat/orchestration/orchestration-page-shell';
import { PlanFeature } from '@/enums/plan-feature.enum';
import { ResearchMode } from '@/enums/research-mode.enum';
import type { UseOrchestrationComposerReturn } from '@/types/hook.types';
import type { OrchestrationPageShellProps } from '@/types/orchestration.types';

// The shell is the one place all nine labs (Consensus, Escalation, Repair, Decompose, Best-of-N, Verify,
// Pipeline, Cost-Ensemble, Role Pack) get their research dropdown and the Deep research box from (rules/59).
vi.mock('@/components/chat/composer-plus-menu', () => ({
  ComposerPlusMenu: ({ deepResearch }: { deepResearch?: boolean }) => (
    <div data-testid="composer-plus-menu" data-deep-research={String(deepResearch)} />
  ),
}));
vi.mock('@/components/chat/composer-research-chip', () => ({
  ComposerResearchChip: ({ deepResearch }: { deepResearch?: boolean }) => (
    <div data-testid="research-chip" data-deep-research={String(deepResearch)} />
  ),
}));
vi.mock('@/components/research/deep/chat/deep-research-gate-dialog.lazy', () => ({
  DeepResearchGateDialogLazy: ({ open, onConfirm }: { open: boolean; onConfirm: () => void }) => (
    <button
      type="button"
      data-testid="deep-research-gate"
      data-open={String(open)}
      onClick={onConfirm}
    >
      gate
    </button>
  ),
}));
vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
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
vi.mock('@/hooks/chat/use-model-media-capabilities', () => ({
  useModelMediaCapabilities: () => ({ canSendAudio: true, canSendVideo: true }),
}));
vi.mock('@/hooks/auth/use-plan-features', () => ({
  usePlanFeatures: () => ({
    has: (feature: PlanFeature) => feature === PlanFeature.ALLOW_RESEARCH_MODE,
    isAdmin: false,
    isLoading: false,
  }),
}));

function buildComposer(open: boolean, onConfirm = vi.fn()): UseOrchestrationComposerReturn {
  return {
    selectedFileIds: [],
    setSelectedFileIds: vi.fn(),
    ingestFiles: vi.fn(),
    isUploading: false,
    pendingCount: 0,
    progress: null,
    attachmentTray: { fileIds: [], pendingUploads: [], progress: null, onRemove: vi.fn() },
    attachmentChips: { chips: [], listLabel: 'Attachments', onRemove: vi.fn() },
    research: { mode: ResearchMode.DEEP },
    setResearch: vi.fn(),
    researchProviders: [],
    isResearchProvidersLoading: false,
    researchPayload: { researchMode: ResearchMode.DEEP },
    contextPackIds: [],
    setContextPackIds: vi.fn(),
    contextPackPayload: {},
    sharedPayload: { researchMode: ResearchMode.DEEP },
    deepResearchGate: { gate: null, open, onConfirm, onClose: vi.fn() },
    guardedSend: vi.fn(),
    clear: vi.fn(),
  };
}

function renderShell(composer: UseOrchestrationComposerReturn | undefined): void {
  const props: OrchestrationPageShellProps = {
    conversationId: 'thread-1',
    headerIcon: Sparkles,
    headerTitle: 'Lab',
    headerDescription: 'Lab description',
    selectedModel: null,
    onModelChange: vi.fn(),
    composer,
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

describe('OrchestrationPageShell — Deep research (every lab)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('offers Deep research from the "+" menu and from the chip', () => {
    renderShell(buildComposer(false));
    expect(screen.getByTestId('composer-plus-menu')).toHaveAttribute('data-deep-research', 'true');
    expect(screen.getByTestId('research-chip')).toHaveAttribute('data-deep-research', 'true');
  });

  it('draws no guard box while nothing is waiting for the user', () => {
    renderShell(buildComposer(false));
    expect(screen.queryByTestId('deep-research-gate')).not.toBeInTheDocument();
  });

  it('draws the guard box exactly once, wired to the composer, while a send waits', () => {
    const onConfirm = vi.fn();
    renderShell(buildComposer(true, onConfirm));
    const boxes = screen.getAllByTestId('deep-research-gate');
    expect(boxes).toHaveLength(1);
    boxes[0]?.click();
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('draws no guard box on a page that passes no composer', () => {
    renderShell(undefined);
    expect(screen.queryByTestId('deep-research-gate')).not.toBeInTheDocument();
  });
});
