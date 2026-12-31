import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ResearchMode, SseConnectionHealth } from '@/enums';
import { useThreadDetailPage } from '@/hooks/chat/use-thread-detail-page';

vi.mock('@/hooks/chat/use-local-model-availability', () => ({
  useLocalModelAvailability: () => ({ availability: null, isLoading: false }),
}));

vi.mock('@/hooks/feature-access/use-feature-access', async () => ({
  useFeatureAccess: (await import('@/test/fixtures/feature-access.fixture')).allowedFeatureAccess,
}));

vi.mock('next/navigation', () => ({
  useParams: vi.fn(() => ({ threadId: 'thread-123' })),
}));

vi.mock('@/lib/i18n/use-translation', () => ({
  useTranslation: (): { t: (k: string) => string } => ({ t: (k: string) => k }),
}));

const dataControllerMock = {
  thread: { id: 'thread-123', title: 'Test Thread', routingMode: 'AUTO', lastModel: 'gpt-4o' },
  messages: [],
  isThreadMissing: false,
  isLoadingThread: false,
  isLoadingMessages: false,
  isWaitingForResponse: false,
  connectionHealth: SseConnectionHealth.LIVE,
  fallbackAttempts: [],
  streamError: null,
  judgeEvaluating: false,
  executingModel: null,
  judgeModel: null,
  progressStages: [],
  currentStageLabel: null,
  streamLive: { content: '', reasoning: '', isStreaming: false },
  cancelStream: vi.fn(),
  isCancellingStream: false,
  isSending: false,
  isDeleting: false,
  virtualizedMessages: {
    messages: [],
    isLoading: false,
    isFetching: false,
    isFetchingPreviousPage: false,
    isFetchingNextPage: false,
    hasPreviousPage: false,
    hasNextPage: false,
    fetchPreviousPage: vi.fn(),
    fetchNextPage: vi.fn(),
    totalCount: 0,
    firstItemIndex: 0,
    isNewestMessageHidden: false,
  },
  virtualizedMessagesProps: {} as never,
  threadSettings: {
    systemPrompt: '',
    setSystemPrompt: vi.fn(),
    temperature: 0.7,
    setTemperature: vi.fn(),
    maxTokens: '',
    setMaxTokens: vi.fn(),
    selectedModel: null,
    setSelectedModel: vi.fn(),
    handleModelChange: vi.fn(),
    contextPackIds: [],
    setContextPackIds: vi.fn(),
    judgeEnabled: false,
    setJudgeEnabled: vi.fn(),
    judgeModel: null,
    setJudgeModel: vi.fn(),
    judgeModelOptions: [],
    judgeModelOptionsLoading: false,
    criticEnabled: false,
    setCriticEnabled: vi.fn(),
    criticModel: null,
    setCriticModel: vi.fn(),
    criticEnablementDisabled: false,
    qualityThreshold: 0.4,
    setQualityThreshold: vi.fn(),
    maxReRouteAttempts: 2,
    setMaxReRouteAttempts: vi.fn(),
    useMemory: true,
    setUseMemory: vi.fn(),
    useContext: true,
    useCrossThreadContext: false,
    setUseCrossThreadContext: vi.fn(),
    setUseContext: vi.fn(),
    handleSave: vi.fn(),
    isPending: false,
    maxTokensError: null,
    canSave: true,
  },
  handleAnswerQuestions: vi.fn(),
  handleSend: vi.fn(),
  handleDelete: vi.fn(),
  handleFeedback: vi.fn(),
  handleRegenerate: vi.fn(),
};

vi.mock('@/hooks/chat/use-thread-data-controller', () => ({
  useThreadDataController: vi.fn(() => dataControllerMock),
}));

const editableTitleMock = {
  isEditing: false,
  editValue: '',
  setEditValue: vi.fn(),
  isPending: false,
  startEditing: vi.fn(),
  cancelEditing: vi.fn(),
  saveTitle: vi.fn(),
  handleKeyDown: vi.fn(),
  editLabel: 'Edit',
  saveLabel: 'Save',
  cancelLabel: 'Cancel',
};

vi.mock('@/hooks/chat/use-editable-title', () => ({
  useEditableTitle: vi.fn(() => editableTitleMock),
}));

const planFeaturesMock = { has: vi.fn(() => true), isAdmin: true, isLoading: false };

vi.mock('@/hooks/auth/use-plan-features', () => ({
  usePlanFeatures: vi.fn(() => planFeaturesMock),
}));

const compareMock = {
  selectedModels: [],
  handleToggleModel: vi.fn(),
  prompt: '',
  setPrompt: vi.fn(),
  handleSend: vi.fn(),
  handleCompare: vi.fn(),
  result: undefined,
  isPending: false,
  isError: false,
  canSend: false,
  judgeEnabled: false,
  setJudgeEnabled: vi.fn(),
  judgeModel: null,
  setJudgeModel: vi.fn(),
  judgeModelOptions: [],
  isJudgeModelOptionsLoading: false,
  criticEnabled: false,
  setCriticEnabled: vi.fn(),
  criticModel: null,
  setCriticModel: vi.fn(),
  research: { mode: ResearchMode.AUTO },
  setResearch: vi.fn(),
  researchProviders: [],
  isResearchProvidersLoading: false,
  selectedFileIds: [],
  setSelectedFileIds: vi.fn(),
};

// Share management pulls a TanStack query; mocked here for the same reason every
// other composed hook is — this file tests the composition, not the data layer.
const shareControllerMock = {
  buttonProps: { label: 'chatShare.button.label', isShared: false, onClick: vi.fn() },
  dialogProps: {} as never,
};

// Both own a useQuery, and this suite renders the controller without a
// QueryClientProvider — it mocks every data-owning hook rather than standing up
// a client, so these follow the same pattern.
const mockLineageBarProps = {
  visible: false,
  parent: null,
  parentDeleted: false,
  branches: [],
  branchedFromLabel: 'chat.lineage.branchedFrom',
  sourceDeletedLabel: 'chat.lineage.sourceDeleted',
  branchesLabel: 'chat.lineage.branches',
};
const mockSelectionQuoteProps = { selection: null, onQuote: vi.fn(), label: 'chat.quote.action' };
vi.mock('@/hooks/chat/use-selection-quote', () => ({
  useSelectionQuote: () => mockSelectionQuoteProps,
}));
vi.mock('@/hooks/chat/use-thread-lineage-bar', () => ({
  useThreadLineageBar: () => mockLineageBarProps,
}));

vi.mock('@/hooks/chat/use-in-thread-search', () => ({
  useInThreadSearch: () => ({
    term: '',
    setTerm: vi.fn(),
    isOpen: false,
    open: vi.fn(),
    close: vi.fn(),
    matches: [],
    isSearching: false,
    isSearchable: false,
  }),
}));
vi.mock('@/hooks/chat/use-export-thread', () => ({
  useExportThread: () => ({ exportThread: vi.fn(), canExport: false }),
}));

vi.mock('@/hooks/chat-shares/use-share-chat-controller', () => ({
  useShareChatController: vi.fn(() => shareControllerMock),
}));
vi.mock('@/hooks/chat/use-in-thread-compare', () => ({
  useInThreadCompare: vi.fn(() => compareMock),
}));

describe('useThreadDetailPage — composes every page-level hook', () => {
  it('returns a single shellProps bag wired from every composed hook', () => {
    const { result } = renderHook(() => useThreadDetailPage());

    expect(result.current.shellProps.threadId).toBe('thread-123');
    expect(result.current.shellProps.title).toBe('Test Thread');
    expect(result.current.shellProps.canCompare).toBe(true);
    expect(result.current.shellProps.contextSaveProposalProps).toMatchObject({
      threadId: 'thread-123',
      isReady: true,
      // From the messages query, so the dialog host never baselines a stale cache.
      isFetching: false,
    });
    expect(Array.isArray(result.current.shellProps.contextSaveProposalProps.messages)).toBe(true);
    expect(result.current.shellProps.canUseQualityControls).toBe(true);
    // The composer no longer carries a height: it sizes itself to its content
    // (ADR-088). What the shell needs from this hook instead is the overflow
    // menu's wiring, which is the only home the export/settings/delete actions
    // have now.
    expect(result.current.shellProps.headerMenuProps.canExport).toBe(false);
    expect(result.current.shellProps.headerMenuProps.isDeleting).toBe(false);
    expect(result.current.shellProps.editableTitle).toBe(editableTitleMock);
    expect(result.current.shellProps.composerProps.threadId).toBe('thread-123');
    expect(result.current.shellProps.threadSettingsProps.systemPrompt).toBe('');
    expect(result.current.shellProps.threadQualityPanelProps.judgeEnabled).toBe(false);
    expect(result.current.shellProps.inThreadComparePanelProps.allowJudgeMode).toBe(true);
    expect(result.current.shellProps.backToThreadsHref).toBe('/chat');
  });

  it('tells the shell when the chat is gone', () => {
    dataControllerMock.isThreadMissing = true;
    const { result } = renderHook(() => useThreadDetailPage());
    dataControllerMock.isThreadMissing = false;
    expect(result.current.shellProps.isThreadMissing).toBe(true);
    expect(result.current.shellProps.threadMissingTitle).toBe('chat.threadMissingTitle');
  });

  it('wires the side rail with the same actions the header row used to carry', () => {
    const { result } = renderHook(() => useThreadDetailPage());
    const rail = result.current.shellProps.actionRailProps;

    expect(rail.canCompare).toBe(true);
    expect(rail.canUseQualityControls).toBe(true);
    expect(rail.compareLabel).toBe('compare.title');
    expect(rail.qualityLabel).toBe('chat.judgeReferee');
    expect(rail.searchLabel).toBe('chat.search.action');
    expect(rail.shareButtonProps).toBe(shareControllerMock.buttonProps);
    // One menu bag, two hosts. The rail renders it only where
    // showInlineActions is true, which is where it must NOT repeat the four
    // buttons standing above it.
    expect(rail.menuProps).toBe(result.current.shellProps.headerMenuProps);
  });

  it('keeps the rail in step with which panel is open', () => {
    const { result } = renderHook(() => useThreadDetailPage());

    expect(result.current.shellProps.actionRailProps.compareIsOpen).toBe(false);
    act(() => result.current.shellProps.actionRailProps.onCompare());
    expect(result.current.shellProps.actionRailProps.compareIsOpen).toBe(true);

    act(() => result.current.shellProps.actionRailProps.onQuality());
    expect(result.current.shellProps.actionRailProps.compareIsOpen).toBe(false);
    expect(result.current.shellProps.actionRailProps.qualityIsOpen).toBe(true);
  });

  it('passes the branch lineage strip through to the shell', () => {
    const { result } = renderHook(() => useThreadDetailPage());

    expect(result.current.shellProps.lineageBarProps).toBe(mockLineageBarProps);
    expect(result.current.shellProps.selectionQuoteProps).toBe(mockSelectionQuoteProps);
  });

  it('falls back to chat.untitled when the thread has no title', async () => {
    const mod = await import('@/hooks/chat/use-thread-data-controller');
    vi.mocked(mod.useThreadDataController).mockReturnValueOnce({
      ...dataControllerMock,
      thread: null,
    });
    const { result } = renderHook(() => useThreadDetailPage());
    expect(result.current.shellProps.title).toBe('chat.untitled');
  });

  it('marks isLoadingPlaceholder true when threadId is missing', async () => {
    const nav = await import('next/navigation');
    vi.mocked(nav.useParams).mockReturnValueOnce({});
    const { result } = renderHook(() => useThreadDetailPage());
    expect(result.current.shellProps.isLoadingPlaceholder).toBe(true);
    expect(result.current.shellProps.threadId).toBe('');
  });
});

describe('useThreadDetailPage — header dialogs are mutually exclusive', () => {
  it('opening Judge & Referee while Compare is open closes Compare', () => {
    const { result } = renderHook(() => useThreadDetailPage());

    act(() => result.current.shellProps.compareToggleOpen());
    expect(result.current.shellProps.compareIsOpen).toBe(true);

    act(() => result.current.shellProps.qualityControlsToggleOpen());
    expect(result.current.shellProps.compareIsOpen).toBe(false);
    expect(result.current.shellProps.qualityControlsOpen).toBe(true);
    expect(result.current.shellProps.threadSettingsOpen).toBe(false);
  });

  it('opening Thread Settings while Judge & Referee is open closes Judge & Referee', () => {
    const { result } = renderHook(() => useThreadDetailPage());

    act(() => result.current.shellProps.qualityControlsToggleOpen());
    act(() => result.current.shellProps.threadSettingsToggleOpen());

    expect(result.current.shellProps.qualityControlsOpen).toBe(false);
    expect(result.current.shellProps.threadSettingsOpen).toBe(true);
  });

  it('toggling the same panel twice closes it (open/close, not just switch)', () => {
    const { result } = renderHook(() => useThreadDetailPage());

    act(() => result.current.shellProps.compareToggleOpen());
    expect(result.current.shellProps.compareIsOpen).toBe(true);

    act(() => result.current.shellProps.compareToggleOpen());
    expect(result.current.shellProps.compareIsOpen).toBe(false);
  });

  it('the Dialog onOpenChange(false) handlers close whichever panel is open', () => {
    const { result } = renderHook(() => useThreadDetailPage());

    act(() => result.current.shellProps.threadSettingsToggleOpen());
    expect(result.current.shellProps.threadSettingsOpen).toBe(true);

    act(() => result.current.shellProps.threadSettingsOnOpenChange(false));
    expect(result.current.shellProps.threadSettingsOpen).toBe(false);
  });

  it('closes the active panel when the thread-settings save succeeds (fixes Judge & Referee not closing on Save)', async () => {
    const { result } = renderHook(() => useThreadDetailPage());
    act(() => result.current.shellProps.qualityControlsToggleOpen());
    expect(result.current.shellProps.qualityControlsOpen).toBe(true);

    const mod = await import('@/hooks/chat/use-thread-data-controller');
    const lastCall = vi.mocked(mod.useThreadDataController).mock.calls.at(-1);
    const onSettingsSaved = lastCall?.[0].onSettingsSaved;
    act(() => onSettingsSaved?.());

    expect(result.current.shellProps.qualityControlsOpen).toBe(false);
  });

  it('closes the active panel when a compare send succeeds (fixes Compare not disappearing on send)', async () => {
    const { result } = renderHook(() => useThreadDetailPage());
    act(() => result.current.shellProps.compareToggleOpen());
    expect(result.current.shellProps.compareIsOpen).toBe(true);

    const mod = await import('@/hooks/chat/use-in-thread-compare');
    const lastCall = vi.mocked(mod.useInThreadCompare).mock.calls.at(-1);
    const onSendSuccess = lastCall?.[0].onSendSuccess;
    act(() => onSendSuccess?.());

    expect(result.current.shellProps.compareIsOpen).toBe(false);
  });
});
