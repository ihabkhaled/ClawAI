import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FileViewerRenderKind } from '@/enums/file-viewer-render-kind.enum';
import { useFileViewer } from '@/hooks/file-viewer/use-file-viewer';
import type { WorkspaceObjectContent } from '@/types/file-viewer.types';

const mockFetchContent = vi.fn<(objectId: string) => Promise<WorkspaceObjectContent>>();

vi.mock('@/repositories/workspace/workspace-object-content.repository', () => ({
  fetchWorkspaceObjectContent: (objectId: string) => mockFetchContent(objectId),
}));

function contentOf(text: string, mimeType: string): WorkspaceObjectContent {
  const blob = new Blob([text], { type: mimeType });
  return {
    blob,
    blobUrl: 'blob:mock-object',
    mimeType,
    filename: 'notes.txt',
    sizeBytes: blob.size,
  };
}

describe('useFileViewer', () => {
  beforeEach(() => {
    mockFetchContent.mockReset();
    vi.stubGlobal('URL', { ...URL, revokeObjectURL: vi.fn() });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('builds the text preview from the Blob, never by fetching its own blob: URL', async () => {
    // fetch(blob:) is a connect-src request; the CSP has no blob: there, so
    // the old path threw and the viewer showed an error for every text file.
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    mockFetchContent.mockResolvedValue(contentOf('hello from the workspace', 'text/plain'));

    const { result } = renderHook(() => useFileViewer());
    act(() => {
      result.current.open('obj-1', 'notes.txt');
    });

    await waitFor(() => expect(result.current.textPreview).toBe('hello from the workspace'));
    expect(result.current.renderKind).toBe(FileViewerRenderKind.TEXT);
    expect(result.current.error).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows an SVG as its source, never as a drawing from its retyped blob', async () => {
    mockFetchContent.mockResolvedValue(contentOf('<svg onload="x()"/>', 'image/svg+xml'));

    const { result } = renderHook(() => useFileViewer());
    act(() => {
      result.current.open('obj-svg', 'drawing.svg');
    });

    await waitFor(() => expect(result.current.textPreview).toBe('<svg onload="x()"/>'));
    expect(result.current.renderKind).toBe(FileViewerRenderKind.TEXT);
  });

  it('does not read a text preview for a PDF', async () => {
    mockFetchContent.mockResolvedValue(contentOf('%PDF-1.4', 'application/pdf'));

    const { result } = renderHook(() => useFileViewer());
    act(() => {
      result.current.open('obj-2', 'report.pdf');
    });

    await waitFor(() => expect(result.current.content).not.toBeNull());
    expect(result.current.textPreview).toBeNull();
    expect(result.current.renderKind).toBe(FileViewerRenderKind.PDF);
  });

  it('opens a PDF in a new tab instead of framing it — the CSP has no blob: in frame-src', async () => {
    const openMock = vi.fn();
    vi.stubGlobal('open', openMock);
    mockFetchContent.mockResolvedValue(contentOf('%PDF-1.4', 'application/pdf'));

    const { result } = renderHook(() => useFileViewer());
    act(() => {
      result.current.open('obj-3', 'report.pdf');
    });
    await waitFor(() => expect(result.current.content).not.toBeNull());

    act(() => {
      result.current.openInNewTab();
    });

    expect(openMock).toHaveBeenCalledWith('blob:mock-object', '_blank', 'noopener');
  });

  it('does nothing when asked to open a tab before any file is loaded', () => {
    const openMock = vi.fn();
    vi.stubGlobal('open', openMock);

    const { result } = renderHook(() => useFileViewer());
    act(() => {
      result.current.openInNewTab();
    });

    expect(openMock).not.toHaveBeenCalled();
  });
});
