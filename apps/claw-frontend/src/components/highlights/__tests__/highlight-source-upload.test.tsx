import {
  HighlightErrorCode,
  HighlightSourceKind,
  HighlightYoutubeAvailability,
} from '@claw/shared-types';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { HighlightJobRow } from '@/components/highlights/highlight-job-row';
import { HighlightSourceStep } from '@/components/highlights/highlight-source-step';
import { HighlightUploadPanel } from '@/components/highlights/highlight-upload-panel';
import { HighlightSourceTab, HighlightUploadPhase } from '@/enums/highlight.enum';
import type { HighlightWizardStepProps } from '@/types/highlight-component.types';
import type { UseHighlightUploadResult } from '@/types/highlight-upload.types';
import {
  englishT,
  highlightConfig,
  highlightJob,
} from '@/utilities/__tests__/highlight-ui.fixture';
import { createHighlightForm } from '@/utilities/highlight-wizard.utility';

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: englishT, locale: 'en' }) }));
vi.mock('@/lib/i18n/use-translation', () => ({
  useTranslation: () => ({ t: englishT, locale: 'en' }),
}));
// The plan comparison under the step is another feature's component with its own data.
vi.mock('@/components/highlights/highlight-plan-limits', () => ({
  HighlightPlanLimits: () => null,
}));
vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

function upload(overrides: Partial<UseHighlightUploadResult> = {}): UseHighlightUploadResult {
  return {
    phase: HighlightUploadPhase.IDLE,
    probe: null,
    fileName: null,
    fileBytes: null,
    progress: null,
    error: null,
    canRetry: false,
    lengthUnchecked: false,
    keptUntil: null,
    hasHandle: false,
    continueUpload: vi.fn(),
    pause: vi.fn(),
    resume: vi.fn(),
    maxSourceSeconds: 1800,
    maxUploadBytes: 4 * 1024 ** 3,
    choose: vi.fn(),
    adopt: vi.fn(),
    retry: vi.fn(),
    reset: vi.fn(),
    markUsed: vi.fn(),
    ...overrides,
  };
}

function wizard(
  overrides: Partial<HighlightWizardStepProps['wizard']['source']> = {},
): HighlightWizardStepProps['wizard'] {
  const config = highlightConfig();
  return {
    t: englishT,
    locale: 'en',
    config: { config, isLoading: false, isError: false },
    form: createHighlightForm(config, 'en'),
    youtube: { accounts: [] },
    source: {
      probe: null,
      isChecking: false,
      error: null,
      canCheck: false,
      setUrl: vi.fn(),
      check: vi.fn(),
      tab: HighlightSourceTab.LINK,
      setTab: vi.fn(),
      fileSourceAvailable: true,
      upload: upload(),
      canUploadInstead: false,
      uploadInstead: vi.fn(),
      pickVideo: vi.fn(),
      ...overrides,
    },
  } as unknown as HighlightWizardStepProps['wizard'];
}

describe('the source step with two ways in', () => {
  it('offers a video link and a file upload', () => {
    render(<HighlightSourceStep wizard={wizard()} />);
    expect(screen.getByRole('tab', { name: 'Video link' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Upload a file' })).toBeInTheDocument();
    expect(screen.getByLabelText('Video link', { selector: 'input' })).toBeInTheDocument();
  });

  it('shows only the link when an administrator switched file uploads off', () => {
    render(<HighlightSourceStep wizard={wizard({ fileSourceAvailable: false })} />);
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Video link', { selector: 'input' })).toBeInTheDocument();
  });

  it('shows the picker, the accepted types and the limits on the upload tab', () => {
    render(
      <HighlightSourceStep
        wizard={wizard({
          tab: HighlightSourceTab.FILE,
          upload: upload({ maxSourceSeconds: 1800 }),
        })}
      />,
    );
    expect(screen.getByTestId('highlight-upload-panel')).toBeInTheDocument();
    expect(screen.getByText('MP4, MOV, WebM or MKV.')).toBeInTheDocument();
    expect(screen.getByText('Videos up to 30 minutes on your plan.')).toBeInTheDocument();
    expect(screen.getByText('Files up to 4.0 GB.')).toBeInTheDocument();
    const input = screen.getByTestId<HTMLInputElement>('highlight-upload-input');
    expect(input.accept).toContain('.mkv');
    expect(input.accept).toContain('video/mp4');
  });

  it('offers "Upload the file instead" when the video site blocks our server', () => {
    const uploadInstead = vi.fn();
    render(
      <HighlightSourceStep
        wizard={wizard({
          canUploadInstead: true,
          uploadInstead,
          error: englishT('highlights.errors.sourceBlocked'),
        })}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Upload the file instead' }));
    expect(uploadInstead).toHaveBeenCalledTimes(1);
  });

  it('does not offer it when the link check did not fail for that reason', () => {
    render(<HighlightSourceStep wizard={wizard({ error: 'x', canUploadInstead: false })} />);
    expect(screen.queryByTestId('highlight-upload-instead')).not.toBeInTheDocument();
  });

  it('shows a checked file like a checked link, with "Uploaded file" as its platform', () => {
    render(
      <HighlightSourceStep
        wizard={wizard({
          tab: HighlightSourceTab.FILE,
          probe: {
            probeToken: 't',
            expiresAt: '2026-12-02T12:00:00.000Z',
            platform: 'UPLOAD',
            watchUrl: '',
            title: null,
            durationMs: 125_000,
            width: 1920,
            height: 1080,
            youtubeUpload: HighlightYoutubeAvailability.AVAILABLE,
          },
        })}
      />,
    );
    const preview = screen.getByTestId('highlight-source-preview');
    expect(preview).toHaveTextContent('Uploaded file');
    expect(preview).toHaveTextContent('2:05');
    expect(preview).not.toHaveTextContent('UPLOAD');
  });

  it('names a checked link by its platform brand, never the platform code', () => {
    render(
      <HighlightSourceStep
        wizard={wizard({
          probe: {
            probeToken: 't',
            expiresAt: '2026-12-02T12:00:00.000Z',
            platform: 'YOUTUBE',
            watchUrl: 'https://www.youtube.com/watch?v=abcdefghijk',
            title: null,
            durationMs: 125_000,
            width: null,
            height: null,
            youtubeUpload: HighlightYoutubeAvailability.AVAILABLE,
          },
        })}
      />,
    );
    const preview = screen.getByTestId('highlight-source-preview');
    expect(preview).toHaveTextContent('YouTube');
    expect(preview).not.toHaveTextContent('YOUTUBE');
  });
});

describe('the upload panel', () => {
  const panel = (value: UseHighlightUploadResult) =>
    render(
      <HighlightUploadPanel upload={value} t={englishT} maxSeconds={1800} maxBytes={1024 ** 3} />,
    );

  it('hands a dropped file to the upload, and ignores a drop with no file', () => {
    const value = upload();
    panel(value);
    const zone = screen.getByTestId('highlight-upload-drop');
    const file = new File(['x'], 'clip.mov', { type: 'video/quicktime' });
    fireEvent.drop(zone, { dataTransfer: { files: [file] } });
    expect(value.choose).toHaveBeenCalledWith(file);
    fireEvent.drop(zone, { dataTransfer: { files: [] } });
    expect(value.choose).toHaveBeenCalledTimes(1);
  });

  it('hands a picked file to the upload', () => {
    const value = upload();
    panel(value);
    const file = new File(['x'], 'clip.webm', { type: 'video/webm' });
    fireEvent.change(screen.getByTestId('highlight-upload-input'), { target: { files: [file] } });
    expect(value.choose).toHaveBeenCalledWith(file);
  });

  it('shows the size cap before a file is chosen and the file after', () => {
    const { rerender } = panel(upload());
    expect(screen.getByText('Files up to 1.0 GB.')).toBeInTheDocument();
    rerender(
      <HighlightUploadPanel
        upload={upload({
          phase: HighlightUploadPhase.STARTING,
          fileName: 'holiday.mp4',
          fileBytes: 300 * 1024 * 1024,
        })}
        t={englishT}
        maxSeconds={1800}
        maxBytes={1024 ** 3}
      />,
    );
    expect(screen.getByTestId('highlight-upload-file')).toHaveTextContent('holiday.mp4');
    expect(screen.getByTestId('highlight-upload-file')).toHaveTextContent('300 MB');
    expect(screen.getByText('Files up to 1.0 GB.')).toBeInTheDocument();
  });

  it('shows progress while sending, pauses, and stops only after a confirmation', () => {
    const value = upload({
      phase: HighlightUploadPhase.UPLOADING,
      fileName: 'a.mp4',
      fileBytes: 100,
      progress: {
        percent: 40,
        bytesUploaded: 40,
        totalBytes: 100,
        bytesPerSecond: 10,
        etaSeconds: 6,
        elapsedSeconds: 4,
      },
    });
    panel(value);
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '40');
    expect(screen.queryByTestId('highlight-upload-drop')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(value.pause).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(value.reset).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Stop' }));
    expect(value.reset).toHaveBeenCalledTimes(1);
  });

  it('says until when a paused upload is kept, and that the length is checked later', () => {
    const value = upload({
      phase: HighlightUploadPhase.PAUSED,
      fileName: 'a.mp4',
      lengthUnchecked: true,
      keptUntil: '2026-12-08T12:00:00.000Z',
    });
    panel(value);
    expect(screen.getByTestId('highlight-upload-kept-until')).toHaveTextContent(
      'Kept on our server until',
    );
    expect(screen.getByText(englishT('highlights.upload.lengthUnchecked'))).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
    expect(value.resume).toHaveBeenCalledTimes(1);
  });

  it('asks for the same file after a reload, with Continue only when a handle was kept', () => {
    const value = upload({
      phase: HighlightUploadPhase.NEEDS_FILE,
      fileName: 'a.mp4',
      hasHandle: true,
    });
    panel(value);
    expect(screen.getByRole('button', { name: 'Choose the same file' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(value.continueUpload).toHaveBeenCalledTimes(1);
  });

  it('says the check is running', () => {
    panel(upload({ phase: HighlightUploadPhase.CHECKING, fileName: 'a.mp4' }));
    expect(screen.getByRole('status')).toHaveTextContent('Checking the file for safety');
  });

  it('shows a failure with Try again, only when sending again can help', () => {
    const retry = vi.fn();
    const { unmount } = panel(
      upload({
        phase: HighlightUploadPhase.FAILED,
        fileName: 'a.mp4',
        error: englishT('highlights.upload.errors.connection'),
        canRetry: true,
        retry,
      }),
    );
    expect(screen.getByRole('alert')).toHaveTextContent('The connection was lost');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledTimes(1);
    unmount();
    panel(
      upload({
        phase: HighlightUploadPhase.FAILED,
        fileName: 'a.txt',
        error: englishT('highlights.upload.errors.unsupported'),
        canRetry: false,
      }),
    );
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Choose another file' })).toBeInTheDocument();
  });

  it('lets a checked file be replaced', () => {
    const value = upload({ phase: HighlightUploadPhase.READY, fileName: 'a.mp4', fileBytes: 5 });
    panel(value);
    fireEvent.click(screen.getByRole('button', { name: 'Choose another file' }));
    expect(value.reset).toHaveBeenCalledTimes(1);
  });
});

describe('a job from an uploaded file in the list', () => {
  it('says "Uploaded file", never the placeholder platform, and has no link to watch it', () => {
    const job = {
      ...highlightJob(),
      platform: 'UPLOAD',
      watchUrl: '',
      sourceKind: HighlightSourceKind.UPLOAD,
    };
    const { container } = render(
      <HighlightJobRow job={job} t={englishT} locale="en" canRetry={false} onDelete={vi.fn()} />,
    );
    const row = screen.getByTestId('highlight-job-row');
    expect(row).toHaveTextContent('Uploaded file');
    expect(row).not.toHaveTextContent('UPLOAD');
    for (const link of container.querySelectorAll('a')) {
      expect(link.getAttribute('href')).not.toMatch(/^(https?:|upload:)/u);
    }
  });

  it('keeps the platform of a link job', () => {
    render(
      <HighlightJobRow
        job={{ ...highlightJob(), platform: 'vimeo', sourceKind: HighlightSourceKind.LINK }}
        t={englishT}
        locale="en"
        canRetry={false}
        onDelete={vi.fn()}
      />,
    );
    expect(screen.getByTestId('highlight-job-row')).toHaveTextContent('vimeo');
  });
});

describe('the new error codes', () => {
  it('have a sentence in the English dictionary', () => {
    for (const key of [
      'highlights.errors.fileSourceDisabled',
      'highlights.errors.dailyUploadLimit',
      'highlights.errors.uploadFailed',
    ]) {
      expect(englishT(key)).not.toBe(key);
    }
    expect(HighlightErrorCode.HIGHLIGHT_DAILY_UPLOAD_LIMIT).toBe('HIGHLIGHT_DAILY_UPLOAD_LIMIT');
  });
});
