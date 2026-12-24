import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { FileGenerationBubble } from '@/components/chat/file-generation-bubble';

const { useFileGenerationBubble } = vi.hoisted(() => ({ useFileGenerationBubble: vi.fn() }));
vi.mock('@/hooks/chat/use-file-generation-bubble', () => ({ useFileGenerationBubble }));
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, unknown>) =>
      params === undefined ? key : `${key} ${JSON.stringify(params)}`,
    locale: 'en',
    dir: 'ltr',
  }),
}));

const completed = {
  id: 'g1',
  status: 'COMPLETED',
  format: 'PDF',
  filename: 'Report.pdf',
  assets: [],
  errorMessage: null,
};

const view = (overrides: Record<string, unknown> = {}) => ({
  generation: completed,
  asset: {
    id: 'a1',
    downloadUrl: '/api/v1/file-generations/g1/assets/a1/download',
    sizeBytes: 2048,
  },
  expired: false,
  minutesLeft: 42,
  isRebuilding: false,
  isDownloading: false,
  downloadFailed: false,
  download: vi.fn(),
  rebuild: vi.fn(),
  retry: vi.fn(),
  checkAgain: vi.fn(),
  problem: null,
  isRetrying: false,
  actionErrorCode: null,
  actionErrorParams: null,
  ...overrides,
});

describe('FileGenerationBubble', () => {
  beforeEach(() => vi.clearAllMocks());

  it('offers the download with the minutes left, and downloads on click', () => {
    const state = view();
    useFileGenerationBubble.mockReturnValue(state);

    render(<FileGenerationBubble generationId="g1" />);

    expect(screen.getByText('Report.pdf')).toBeInTheDocument();
    expect(screen.getByText('chat.fileCard.minutesLeft.other {"count":42}')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('file-download'));
    expect(state.download).toHaveBeenCalled();
  });

  // After the hour: the file is gone, the chat offers both ways back.
  it('offers a free rebuild and an AI regenerate once the file expired', () => {
    const state = view({ expired: true, minutesLeft: null });
    const onRegenerate = vi.fn();
    useFileGenerationBubble.mockReturnValue(state);

    render(<FileGenerationBubble generationId="g1" onRegenerate={onRegenerate} />);

    expect(screen.queryByTestId('file-download')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('file-rebuild'));
    fireEvent.click(screen.getByTestId('file-regenerate-ai'));
    expect(state.rebuild).toHaveBeenCalled();
    expect(onRegenerate).toHaveBeenCalled();
  });

  it('hides the AI regenerate when the message cannot be regenerated', () => {
    useFileGenerationBubble.mockReturnValue(view({ expired: true }));

    render(<FileGenerationBubble generationId="g1" />);

    expect(screen.getByTestId('file-rebuild')).toBeInTheDocument();
    expect(screen.queryByTestId('file-regenerate-ai')).not.toBeInTheDocument();
  });

  it('shows the download error when a download fails', () => {
    useFileGenerationBubble.mockReturnValue(view({ downloadFailed: true }));

    render(<FileGenerationBubble generationId="g1" />);

    expect(screen.getByRole('alert')).toHaveTextContent('chat.fileDownloadFailed');
  });

  it('shows retry for a failed job', () => {
    useFileGenerationBubble.mockReturnValue(
      view({
        generation: { ...completed, status: 'FAILED', errorMessage: 'boom' },
        asset: undefined,
      }),
    );

    render(<FileGenerationBubble generationId="g1" />);

    expect(screen.queryByTestId('file-completed')).not.toBeInTheDocument();
    expect(screen.queryByTestId('file-expired')).not.toBeInTheDocument();
  });

  const failedView = (errorCode: string | null, extra: Record<string, unknown> = {}) =>
    view({
      generation: { ...completed, status: 'FAILED', errorCode, errorMessage: 'raw server text' },
      asset: undefined,
      ...extra,
    });

  it('retries through the hook and never prints the server message', () => {
    const state = failedView('SOMETHING_NEW');
    useFileGenerationBubble.mockReturnValue(state);

    render(<FileGenerationBubble generationId="g1" />);

    expect(screen.queryByText('raw server text')).not.toBeInTheDocument();
    expect(screen.getByText('chat.fileCard.unknownError {"id":"g1"}')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('file-retry'));
    expect(state.retry).toHaveBeenCalled();
  });

  it('lists what a project check found under the failure', () => {
    const resultInfo = { issues: [{ kind: 'missing', path: 'app.js' }] };
    const state = failedView('VERIFY_FAILED');
    useFileGenerationBubble.mockReturnValue({
      ...state,
      generation: { ...state.generation, resultInfo },
    });

    render(<FileGenerationBubble generationId="g1" />);

    expect(screen.getByTestId('file-result-notes')).toHaveTextContent(
      'chat.fileCard.issues.missing {"files":"app.js"}',
    );
  });

  it('offers no retry for a refusal', () => {
    useFileGenerationBubble.mockReturnValue(failedView('SCAN_REFUSED'));

    render(<FileGenerationBubble generationId="g1" />);

    expect(screen.getByText('chat.fileCard.errors.SCAN_REFUSED')).toBeInTheDocument();
    expect(screen.queryByTestId('file-retry')).not.toBeInTheDocument();
  });

  it('disables retry while it runs and shows why it was refused', () => {
    useFileGenerationBubble.mockReturnValue(
      failedView('BUSY', { isRetrying: true, actionErrorCode: 'PLAN_LIMIT' }),
    );

    render(<FileGenerationBubble generationId="g1" />);

    expect(screen.getByTestId('file-retry')).toBeDisabled();
    expect(screen.getByText('chat.fileCard.errors.PLAN_LIMIT')).toBeInTheDocument();
  });

  it.each([
    ['DAY', 'chat.fileCard.allowanceUsed {"used":15,"limit":15}'],
    ['HOUR', 'chat.fileCard.reasons.tooManyFailures {"limit":15}'],
  ])('says what a refused retry ran into (%s)', (window, sentence) => {
    const actionErrorParams = { used: 15, limit: 15, window };
    useFileGenerationBubble.mockReturnValue(
      failedView('BUSY', { actionErrorCode: 'FILE_ALLOWANCE_EXHAUSTED', actionErrorParams }),
    );

    render(<FileGenerationBubble generationId="g1" />);

    expect(screen.getByText(sentence)).toBeInTheDocument();
  });

  it('shows a failed rebuild and hides the dead rebuild button', () => {
    useFileGenerationBubble.mockReturnValue(
      view({ expired: true, actionErrorCode: 'FILE_CONTENT_UNAVAILABLE' }),
    );

    render(<FileGenerationBubble generationId="g1" />);

    expect(screen.getByRole('alert')).toHaveTextContent(
      'chat.fileCard.errors.FILE_CONTENT_UNAVAILABLE',
    );
    expect(screen.queryByTestId('file-rebuild')).not.toBeInTheDocument();
  });

  it('offers "check again" for a stuck job, and nothing for a removed one', () => {
    const state = view({ generation: null, asset: undefined, problem: 'stalled' });
    useFileGenerationBubble.mockReturnValue(state);
    const { unmount } = render(<FileGenerationBubble generationId="g1" />);
    fireEvent.click(screen.getByTestId('file-check-again'));
    expect(state.checkAgain).toHaveBeenCalled();
    unmount();

    useFileGenerationBubble.mockReturnValue(
      view({ generation: null, asset: undefined, problem: 'unavailable' }),
    );
    render(<FileGenerationBubble generationId="g1" />);
    expect(screen.getByTestId('file-stalled')).toHaveTextContent('chat.fileCard.unavailable');
    expect(screen.queryByTestId('file-check-again')).not.toBeInTheDocument();
  });

  it('lists what a conversion lost and strips bidi overrides from the name', () => {
    useFileGenerationBubble.mockReturnValue(
      view({
        generation: { ...completed, filename: 'photo\u202Egpj.exe', lossNotes: ['layout'] },
      }),
    );

    render(<FileGenerationBubble generationId="g1" />);

    expect(screen.getByText('photogpj.exe')).toBeInTheDocument();
    expect(screen.getByTestId('file-loss-notes')).toHaveTextContent(
      'chat.fileCard.lossNotes.layout',
    );
  });
});
