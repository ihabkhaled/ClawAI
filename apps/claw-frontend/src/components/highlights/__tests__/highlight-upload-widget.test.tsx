import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { HighlightResumePrompt } from '@/components/highlights/highlight-resume-prompt';
import { HighlightUploadWidget } from '@/components/highlights/highlight-upload-widget';
import { ROUTES } from '@/constants/routes.constants';
import { HighlightUploadPhase, HighlightUploadProblemKind } from '@/enums/highlight.enum';
import { highlightUploadManager as manager } from '@/services/highlights/highlight-upload-manager';
import { useAuthStore } from '@/stores/auth.store';
import { useHighlightUploadStore } from '@/stores/highlight-upload.store';
import type { HighlightUploadState } from '@/types/highlight-upload.types';
import { englishT } from '@/utilities/__tests__/highlight-ui.fixture';

const navigation = vi.hoisted(() => ({ path: '/chat', push: vi.fn() }));
vi.mock('next/navigation', () => ({
  usePathname: () => navigation.path,
  useRouter: () => ({ push: navigation.push }),
}));
vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: englishT, locale: 'en' }) }));
vi.mock('@/lib/i18n/use-translation', () => ({
  useTranslation: () => ({ t: englishT, locale: 'en' }),
}));

function show(change: Partial<HighlightUploadState>): void {
  useHighlightUploadStore.getState().patch({
    ownerUserId: 'u1',
    fileName: 'holiday.mp4',
    fileBytes: 100,
    ...change,
  });
}

const button = (name: string) => screen.getByRole('button', { name });

beforeEach(() => {
  vi.restoreAllMocks();
  navigation.path = '/chat';
  window.localStorage.clear();
  useHighlightUploadStore.getState().clear();
  useAuthStore.setState({ user: { id: 'u1' } as never });
});

describe('the floating upload widget', () => {
  it('is absent without an upload', () => {
    render(<HighlightUploadWidget />);
    expect(screen.queryByTestId('highlight-upload-widget')).not.toBeInTheDocument();
  });

  it('shows name and percent, links to the new highlight, and pauses', () => {
    const pause = vi.spyOn(manager, 'pause').mockImplementation(() => undefined);
    show({
      phase: HighlightUploadPhase.UPLOADING,
      progress: {
        percent: 43,
        bytesUploaded: 43,
        totalBytes: 100,
        bytesPerSecond: 10,
        etaSeconds: 6,
        elapsedSeconds: 4,
      },
    });
    render(<HighlightUploadWidget />);
    const widget = screen.getByRole('region', { name: 'Video upload' });
    expect(widget).toHaveTextContent('holiday.mp4');
    expect(widget).toHaveTextContent('Uploading 43%');
    expect(within(widget).getByRole('link')).toHaveAttribute('href', ROUTES.HIGHLIGHT_NEW);
    fireEvent.click(button('Pause'));
    expect(pause).toHaveBeenCalledTimes(1);
  });

  it('stops only after a confirmation', () => {
    const dispose = vi.spyOn(manager, 'dispose').mockImplementation(() => undefined);
    show({ phase: HighlightUploadPhase.PAUSED });
    render(<HighlightUploadWidget />);
    expect(button('Resume')).toBeInTheDocument();
    fireEvent.click(button('Stop'));
    expect(dispose).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Stop' }));
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it('offers Start again and Dispose when the server no longer has it', () => {
    const dispose = vi.spyOn(manager, 'dispose').mockImplementation(() => undefined);
    show({
      phase: HighlightUploadPhase.FAILED,
      problem: { kind: HighlightUploadProblemKind.SERVER_GONE },
    });
    render(<HighlightUploadWidget />);
    expect(screen.getByRole('alert')).toHaveTextContent('no longer has this upload');
    fireEvent.click(button('Start again'));
    expect(navigation.push).toHaveBeenCalledWith(ROUTES.HIGHLIGHT_NEW);
    fireEvent.click(button('Dispose'));
    expect(dispose).toHaveBeenCalledTimes(2);
  });

  // The real address carries the locale (/en/highlights/new); found in the browser.
  it('hides on the localised new-highlight address too', () => {
    show({ phase: HighlightUploadPhase.PAUSED });
    navigation.path = `/ar${ROUTES.HIGHLIGHT_NEW}`;
    render(<HighlightUploadWidget />);
    expect(screen.queryByTestId('highlight-upload-widget')).not.toBeInTheDocument();
  });

  it('hides on the new-highlight page and from another user', () => {
    show({ phase: HighlightUploadPhase.PAUSED });
    navigation.path = ROUTES.HIGHLIGHT_NEW;
    const first = render(<HighlightUploadWidget />);
    expect(screen.queryByTestId('highlight-upload-widget')).not.toBeInTheDocument();
    first.unmount();
    navigation.path = '/chat';
    useAuthStore.setState({ user: { id: 'u2' } as never });
    vi.spyOn(manager, 'restore').mockResolvedValue();
    render(<HighlightUploadWidget />);
    expect(screen.queryByText('holiday.mp4')).not.toBeInTheDocument();
  });

  it("asks the manager to restore the signed-in user's upload", () => {
    const restore = vi.spyOn(manager, 'restore').mockResolvedValue();
    render(<HighlightUploadWidget />);
    expect(restore).toHaveBeenCalledWith('u1');
  });
});

describe('moving and shrinking the widget', () => {
  const widget = () => screen.getByTestId('highlight-upload-widget');
  const drag = (from: Element, dx: number, dy: number) => {
    fireEvent.pointerDown(from, { pointerId: 1, button: 0, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 100 + dx, clientY: 100 + dy });
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 100 + dx, clientY: 100 + dy });
  };
  const open = () => {
    show({ phase: HighlightUploadPhase.PAUSED, percent: 43 });
    return render(<HighlightUploadWidget />);
  };

  it('moves when dragged by its body, and remembers the place', () => {
    const first = open();
    drag(widget(), 120, 60);
    expect(widget().style.left).toBe('120px');
    expect(widget().style.top).toBe('60px');
    first.unmount();
    render(<HighlightUploadWidget />);
    expect(widget().style.left).toBe('120px');
  });

  it('moves by the move button, by pointer and by arrow keys', () => {
    open();
    const handle = button('Move the upload window');
    drag(handle, 200, 100);
    expect(widget().style.left).toBe('200px');
    fireEvent.keyDown(handle, { key: 'ArrowRight' });
    fireEvent.keyDown(handle, { key: 'ArrowDown' });
    expect(widget().style.left).toBe('216px');
    expect(widget().style.top).toBe('116px');
  });

  it('never leaves the screen', () => {
    open();
    drag(widget(), 5000, -5000);
    expect(widget().style.left).toBe(`${String(window.innerWidth - 8)}px`);
    expect(widget().style.top).toBe('8px');
  });

  it('does not move from an ordinary button or a tiny jitter', () => {
    open();
    drag(button('Stop'), 100, 100);
    expect(widget().style.left).toBe('');
    drag(widget(), 2, 2);
    expect(widget().style.left).toBe('');
  });

  it('does not follow a link after a drag, only after a plain press', () => {
    open();
    const link = screen.getByRole('link');
    drag(link, 80, 80);
    expect(fireEvent.click(link)).toBe(false);
    fireEvent.pointerDown(link, { pointerId: 2, button: 0, clientX: 0, clientY: 0 });
    fireEvent.pointerUp(window, { pointerId: 2, clientX: 0, clientY: 0 });
    const followed = vi.fn((event: Event) => event.preventDefault());
    link.addEventListener('click', followed);
    fireEvent.click(link);
    expect(followed).toHaveBeenCalledTimes(1);
  });

  it('shrinks to a small bubble, stays small, drags, and opens again', () => {
    const first = open();
    fireEvent.click(button('Minimize'));
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    first.unmount();
    render(<HighlightUploadWidget />);
    const bubble = button('Show the upload: holiday.mp4');
    expect(bubble).toHaveTextContent('43%');
    drag(bubble, 90, 40);
    fireEvent.click(bubble);
    expect(widget().style.left).toBe('90px');
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    fireEvent.pointerDown(bubble, { pointerId: 3, button: 0, clientX: 0, clientY: 0 });
    fireEvent.pointerUp(window, { pointerId: 3, clientX: 0, clientY: 0 });
    fireEvent.click(bubble);
    expect(screen.getByRole('link')).toBeInTheDocument();
  });
});

describe('the resume prompt', () => {
  const ask = (hasHandle: boolean) => {
    show({
      phase: HighlightUploadPhase.NEEDS_FILE,
      isResumePrompt: true,
      percent: 43,
      hasHandle,
      expiresAt: '2026-12-08T12:00:00.000Z',
    });
    render(<HighlightResumePrompt />);
  };

  it('names the file and how far it got, and until when it is kept', () => {
    ask(false);
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('Continue uploading holiday.mp4? 43% done.');
    expect(dialog).toHaveTextContent('Kept on our server until');
  });

  it('Continue uses the kept handle', () => {
    const resume = vi.spyOn(manager, 'continueWithHandle').mockResolvedValue();
    ask(true);
    fireEvent.click(button('Continue'));
    expect(resume).toHaveBeenCalledTimes(1);
  });

  it('Continue opens the file picker where there is no handle', () => {
    const resume = vi.spyOn(manager, 'resumeWith').mockImplementation(() => undefined);
    ask(false);
    const input = screen.getByTestId<HTMLInputElement>('highlight-resume-input');
    const click = vi.spyOn(input, 'click').mockImplementation(() => undefined);
    fireEvent.click(button('Continue'));
    expect(click).toHaveBeenCalledTimes(1);
    const file = new File(['x'], 'holiday.mp4');
    fireEvent.change(input, { target: { files: [file] } });
    expect(resume).toHaveBeenCalledWith(file, null);
  });

  it('Later closes the question and keeps the upload', () => {
    const dispose = vi.spyOn(manager, 'dispose').mockImplementation(() => undefined);
    ask(false);
    fireEvent.click(button('Later'));
    expect(useHighlightUploadStore.getState().isResumePrompt).toBe(false);
    expect(useHighlightUploadStore.getState().phase).toBe(HighlightUploadPhase.NEEDS_FILE);
    expect(dispose).not.toHaveBeenCalled();
  });

  it('Discard removes the upload', () => {
    const dispose = vi.spyOn(manager, 'dispose').mockImplementation(() => undefined);
    ask(false);
    fireEvent.click(button('Discard'));
    expect(dispose).toHaveBeenCalledTimes(1);
  });
});
