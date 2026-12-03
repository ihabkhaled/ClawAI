import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { createElement } from 'react';
import ts from 'typescript';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MessageSpeechJobStatus } from '@/enums/message-speech-job-status.enum';
import { useFeedbackAttachmentUrl } from '@/hooks/admin/feedback/use-feedback-attachment-url';
import { useAuthenticatedFileBlob } from '@/hooks/chat/use-authenticated-file-blob';
import { useAuthenticatedImage } from '@/hooks/chat/use-authenticated-image';
import { useAuthenticatedVideo } from '@/hooks/chat/use-authenticated-video';
import { useSpeechSegmentBlobs } from '@/hooks/chat/use-speech-segment-blobs';
import { useFilePreviewUrl } from '@/hooks/files/use-file-preview-url';
import { useFileThumbnailBlob } from '@/hooks/files/use-file-thumbnail-blob';
import { messageSpeechRepository } from '@/repositories/chat/message-speech.repository';
import { feedbackAdminRepository } from '@/repositories/feedback/feedback-admin.repository';
import { filesRepository } from '@/repositories/files/files.repository';
import { fetchWorkspaceObjectContent } from '@/repositories/workspace/workspace-object-content.repository';
import { saveBlobDownload } from '@/utilities/file-download.utility';

// A blob: URL belongs to OUR origin. A blob typed text/html or image/svg+xml that reaches a tab (window.open,
// "Open", a middle click on a download link, "open image in new tab") is rendered as a document of the app.
// Every place that turns third-party bytes into a URL must retype them first (`toSafePreviewBlob`).

const HOSTILE = [
  ['text/html', 'text/plain;charset=utf-8'],
  ['image/svg+xml', 'application/octet-stream'],
  ['application/xhtml+xml', 'application/octet-stream'],
] as const;

const made: Blob[] = [];

function hostileBlob(type: string): Blob {
  return new Blob(['<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'], { type });
}

function stubFetch(type: string, headers: Record<string, string> = {}): void {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: true,
      headers: new Headers({ 'content-type': type, ...headers }),
      blob: async () => hostileBlob(type),
    }),
  );
}

function madeTypes(): string[] {
  return made.map((blob) => blob.type);
}

beforeEach(() => {
  made.length = 0;
  vi.spyOn(URL, 'createObjectURL').mockImplementation((value) => {
    made.push(value as Blob);
    return `blob:sink-${String(made.length)}`;
  });
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe.each(HOSTILE)('a %s answer never becomes a same-origin document', (type, safeType) => {
  it('workspace object content (file viewer: download link and open in new tab)', async () => {
    stubFetch(type, { 'content-disposition': 'attachment; filename="notes.svg"' });

    const content = await fetchWorkspaceObjectContent('obj-1');

    expect(madeTypes()).toEqual([safeType]);
    expect(content.blob.type).toBe(safeType);
    // What the viewer draws and what the file is saved as still come from the provider.
    expect(content.mimeType).toBe(type);
    expect(content.filename).toBe('notes.svg');
  });

  it('admin feedback attachment (thumbnail and "open original")', async () => {
    vi.spyOn(feedbackAdminRepository, 'fetchAttachmentBlob').mockResolvedValue(hostileBlob(type));

    const { result } = renderHook(() => useFeedbackAttachmentUrl('ticket-1', 'file-1'));

    await waitFor(() => expect(result.current).not.toBeNull());
    expect(madeTypes()).toEqual([safeType]);
  });

  it('generated image (with its "Open" link)', async () => {
    stubFetch(type);

    const { result } = renderHook(() => useAuthenticatedImage('/api/v1/files/download/f1'));

    await waitFor(() => expect(result.current).not.toBeNull());
    expect(madeTypes()).toEqual([safeType]);
  });

  it('generated video and audio (with its "Open" link)', async () => {
    stubFetch(type);

    const { result } = renderHook(() => useAuthenticatedVideo('/api/v1/files/download/f1'));

    await waitFor(() => expect(result.current.blobUrl).not.toBeNull());
    expect(madeTypes()).toEqual([safeType]);
  });

  it('read-aloud segment audio', async () => {
    vi.spyOn(messageSpeechRepository, 'getSegmentAudio').mockResolvedValue(hostileBlob(type));
    const state = {
      status: MessageSpeechJobStatus.READY,
      segments: [{ index: 0, fileId: 'f1', mimeType: 'audio/mpeg', characters: 1 }],
      totalSegments: 1,
      truncated: false,
      errorCode: null,
    };

    renderHook(() => useSpeechSegmentBlobs(state, 0));

    await waitFor(() => expect(made).toHaveLength(1));
    expect(madeTypes()).toEqual([safeType]);
  });

  it('a file the user just picked (composer and library tile)', () => {
    // Only an image/* type reaches a preview URL; a picked HTML file never does.
    const file = new File(['<svg/>'], 'a.svg', { type: 'image/svg+xml' });

    renderHook(() => useFilePreviewUrl(file));

    expect(madeTypes()).toEqual(['application/octet-stream']);
  });

  it('stored file thumbnail (its link opens in a new tab)', async () => {
    vi.spyOn(filesRepository, 'downloadBlob').mockResolvedValue(hostileBlob(type));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    const { result } = renderHook(() => useFileThumbnailBlob('f1', true), {
      wrapper: ({ children }: { children: ReactNode }) =>
        createElement(QueryClientProvider, { client }, children),
    });

    await waitFor(() => expect(result.current.blobUrl).not.toBeNull());
    expect(madeTypes()).toEqual([safeType]);
  });

  it('attachment bytes for a player or a card, with no flag to remember', async () => {
    stubFetch(type);

    const { result } = renderHook(() =>
      useAuthenticatedFileBlob('/api/v1/files/download/f1', false),
    );
    await act(async () => {
      result.current.load();
    });

    await waitFor(() => expect(result.current.blobUrl).not.toBeNull());
    expect(madeTypes()).toEqual([safeType]);
    expect(result.current.blob?.type).toBe(safeType);
  });

  it('a saved download keeps its name', () => {
    let savedAs = '';
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      savedAs = this.download;
    });

    saveBlobDownload(hostileBlob(type), 'drawing.svg');

    expect(madeTypes()).toEqual([safeType]);
    expect(savedAs).toBe('drawing.svg');
  });
});

describe('what the app can show keeps working', () => {
  it.each([
    'image/png',
    'image/jpeg',
    'image/gif',
    'image/webp',
    'image/avif',
    'image/bmp',
    'application/pdf',
    'audio/mpeg',
    'audio/webm',
    'video/mp4',
    'video/quicktime',
  ])('leaves a %s blob as it is', async (type) => {
    stubFetch(type);

    const { result } = renderHook(() => useAuthenticatedVideo('/api/v1/files/download/f1'));

    await waitFor(() => expect(result.current.blobUrl).not.toBeNull());
    expect(madeTypes()).toEqual([type]);
  });

  it('a name without an extension still gets one from the real type', () => {
    let savedAs = '';
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      savedAs = this.download;
    });

    saveBlobDownload(new Blob(['a,b'], { type: 'text/csv' }), 'table');

    expect(savedAs).toBe('table.csv');
  });
});

// The guard: a new `createObjectURL` must retype, or be listed here with the reason its bytes are not third-party
// documents. The source is parsed, not matched line by line, so a comment cannot satisfy it and an alias, an optional
// call, a destructuring or `URL['createObjectURL']` is a finding.

// Text this app composes itself, saved straight through a detached or removed `<a download>`: the URL is never
// handed to the page, so it cannot be opened in a tab.
const SAVE_ONLY_COMPOSED_TEXT = [
  'utilities/answer-export.utility.ts',
  'utilities/markdown-export.utility.ts',
  'utilities/observability-csv.utility.ts',
  'utilities/thread-export-download.utility.ts',
  'utilities/thread-file-download.utility.ts',
];
// The only files that may pass a variable, and only one called `safeBlob` that they assign from the retype.
const SAFE_BLOB_VARIABLE_FILES = [
  'hooks/chat/use-authenticated-file-blob.ts',
  'repositories/workspace/workspace-object-content.repository.ts',
];
// The only file that may hand HTML to a frame; its sandbox is pinned below.
const SRCDOC_FILES = ['components/workspace/gmail/gmail-message-dialog.tsx'];

function isRetypedCall(name: ts.Node, entry: string, source: string): boolean {
  const access = name.parent;
  if (!ts.isPropertyAccessExpression(access) || access.name !== name || access.questionDotToken) {
    return false;
  }
  const call = access.parent;
  if (access.expression.getText() !== 'URL' || !ts.isCallExpression(call)) {
    return false;
  }
  const [argument] = call.arguments;
  if (call.expression !== access || call.questionDotToken || argument === undefined) {
    return false;
  }
  if (ts.isCallExpression(argument)) {
    return argument.expression.getText() === 'toSafePreviewBlob';
  }
  return (
    argument.getText() === 'safeBlob' &&
    SAFE_BLOB_VARIABLE_FILES.includes(entry) &&
    source.includes('const safeBlob = toSafePreviewBlob(')
  );
}

function inspectSource(entry: string, source: string): { urls: number; unsafe: string[] } {
  const found = { urls: 0, unsafe: [] as string[] };
  const kind = entry.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const visit = (node: ts.Node): void => {
    const word = ts.isIdentifier(node) || ts.isStringLiteralLike(node) ? node.text : '';
    if (word === 'createObjectURL') {
      found.urls += 1;
      if (!SAVE_ONLY_COMPOSED_TEXT.includes(entry) && !isRetypedCall(node, entry, source)) {
        found.unsafe.push(`${entry}: ${node.parent.parent.getText()}`);
      }
    }
    if (word.toLowerCase() === 'srcdoc' && !SRCDOC_FILES.includes(entry)) {
      found.unsafe.push(`${entry}: new srcDoc frame`);
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(entry, source, ts.ScriptTarget.Latest, true, kind));
  return found;
}

describe('the sink guard itself', () => {
  it.each([
    ['an alias', 'const make = URL.createObjectURL;\nmake(blob);'],
    ['an optional call', 'URL.createObjectURL?.(blob);'],
    ['a destructured alias', 'const { createObjectURL } = URL;'],
    ['a computed member', "URL['createObjectURL'](blob);"],
    [
      'a parameter that borrows the name safeBlob',
      'const safeBlob = toSafePreviewBlob(a);\nconst open = (safeBlob: Blob) => URL.createObjectURL(safeBlob);',
    ],
    [
      'the safe pattern in a trailing comment',
      'URL.createObjectURL(blob); // URL.createObjectURL(toSafePreviewBlob(blob))',
    ],
  ])('catches %s', (_label, source) => {
    expect(inspectSource('hooks/example.ts', source).unsafe).not.toEqual([]);
  });

  it('catches a new srcDoc frame', () => {
    const source = 'export const Frame = () => <iframe srcDoc={html} />;';

    expect(inspectSource('components/example.tsx', source).unsafe).toEqual([
      'components/example.tsx: new srcDoc frame',
    ]);
  });

  it('accepts a retyped call and ignores comments', () => {
    const source = '// URL.createObjectURL(blob)\nURL.createObjectURL(toSafePreviewBlob(blob));';

    expect(inspectSource('hooks/example.ts', source)).toEqual({ urls: 1, unsafe: [] });
  });
});

describe('every createObjectURL and srcDoc in the app', () => {
  const root = path.resolve(__dirname, '../../..');
  const read = (entry: string): string => readFileSync(path.join(root, entry), 'utf8');
  const findings = readdirSync(root, { recursive: true, encoding: 'utf8' })
    .map((entry) => entry.replaceAll('\\', '/'))
    .filter((entry) => /\.[jt]sx?$/u.test(entry) && !entry.includes('__tests__'))
    .map((entry) => ({ entry, source: read(entry) }))
    .filter(({ source }) => /createObjectURL|srcdoc/iu.test(source))
    .map(({ entry, source }) => inspectSource(entry, source));

  it('finds the callers it is guarding', () => {
    const urls = findings.reduce((total, found) => total + found.urls, 0);

    expect(urls).toBeGreaterThanOrEqual(SAVE_ONLY_COMPOSED_TEXT.length + 9);
  });

  it('retypes the bytes first, unless the file is a listed save-only export', () => {
    expect(findings.flatMap((found) => found.unsafe)).toEqual([]);
  });

  it('never gives the Gmail HTML frame the right to run script', () => {
    const dialog = read('components/workspace/gmail/gmail-message-dialog.tsx');

    expect(dialog.match(/srcDoc=/gu)).toHaveLength(1);
    expect(dialog).toContain('sandbox="allow-same-origin"');
    expect(dialog).not.toContain('allow-scripts');
  });
});
