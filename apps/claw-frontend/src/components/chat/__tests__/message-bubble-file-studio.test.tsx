import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MessageBubble } from '@/components/chat/message-bubble';
import { MessageRole, RoutingMode } from '@/enums';
import type { Locale } from '@/enums/locale.enum';
import type { ChatMessage } from '@/types';

// Real dictionaries, so these assert the words a reader sees.
const localeState = vi.hoisted(() => ({ locale: 'en' }));

vi.mock('@/lib/i18n', async () => {
  const { getDictionary } = await import('@/lib/i18n/translations');
  const { resolveTranslation } = await import('@/lib/i18n/translation-resolver');
  return {
    useTranslation: () => ({
      t: (key: string, params?: Record<string, string | number>) =>
        resolveTranslation(getDictionary(localeState.locale as Locale), key, params),
      locale: localeState.locale,
      dir: localeState.locale === 'ar' ? 'rtl' : 'ltr',
    }),
  };
});
vi.mock('@/components/chat/message-attachments', () => ({
  MessageAttachments: ({ fileIds }: { fileIds: string[] }) => (
    <div data-testid="files">{fileIds.join(',')}</div>
  ),
}));
vi.mock('@/components/chat/file-generation-bubble', () => ({
  FileGenerationBubble: () => <div data-testid="generated" />,
}));
vi.mock('@/components/chat/message-provenance', () => ({ MessageProvenance: () => null }));
vi.mock('@/components/chat/message-edit-action', () => ({ MessageEditAction: () => null }));
vi.mock('@/components/chat/message-save-action', () => ({ MessageSaveAction: () => null }));
vi.mock('@/components/chat/message-branch-action', () => ({ MessageBranchAction: () => null }));
vi.mock('@/components/chat/context-receipt-button', () => ({ ContextReceiptButton: () => null }));
vi.mock('@/components/chat/message-speech-action', () => ({ MessageSpeechAction: () => null }));
vi.mock('@/components/chat/why-this-model-panel', () => ({ WhyThisModelPanel: () => null }));
vi.mock('@/components/chat/thread-context-inspector', () => ({
  ThreadContextInspector: () => null,
}));
vi.mock('@/lib/markdown', () => ({
  MarkdownRenderer: ({ content }: { content: string }) => (
    <div data-testid="markdown">{content}</div>
  ),
}));

const REPLY = 'Here is made-1.pdf. I used report.docx from earlier in this chat.';

function show(
  metadata: Record<string, unknown>,
  role = MessageRole.ASSISTANT,
  content = REPLY,
  names: { provider: string | null; model: string | null } = {
    provider: 'OLLAMA',
    model: 'gpt-oss:20b',
  },
): void {
  const message: ChatMessage = {
    id: 'msg-1',
    threadId: 'thread-1',
    role,
    content,
    provider: names.provider,
    model: names.model,
    routingMode: RoutingMode.AUTO,
    routerModel: null,
    usedFallback: false,
    inputTokens: 1,
    outputTokens: 1,
    feedback: null,
    latencyMs: 1,
    metadata,
    createdAt: '2026-12-22T11:00:00.000Z',
  };
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MessageBubble message={message} />
    </QueryClientProvider>,
  );
}

const TRANSFORM = {
  results: [
    {
      ok: true,
      format: 'pdf',
      outputs: [
        { fileId: 'f1', filename: 'a.pdf' },
        { fileId: 'f2', filename: 'b.pdf' },
      ],
      lossNotes: [],
      missed: [],
    },
    { ok: false, format: 'webm', errorCode: 'BUSY' },
  ],
};
const DELETE = {
  status: 'NEEDS_CONFIRM',
  items: [{ fileId: 'f1', filename: 'a.pdf', sizeBytes: 10, extractedFiles: 0 }],
};

describe('MessageBubble with file work', () => {
  beforeEach(() => {
    localeState.locale = 'en';
  });

  it('says "File tools" under a file answer, never the raw CLAW / file-turn', () => {
    show({ fileTurn: {} }, MessageRole.ASSISTANT, REPLY, { provider: 'CLAW', model: 'file-turn' });

    expect(screen.getByText('File tools')).toBeDefined();
    expect(screen.queryByText(/CLAW|file-turn/u)).toBeNull();
  });

  it('says it for the file generation lane too, never FILE_GENERATION / auto', () => {
    show({ fileTurn: {} }, MessageRole.ASSISTANT, REPLY, {
      provider: 'FILE_GENERATION',
      model: 'auto',
    });

    expect(screen.getByText('File tools')).toBeDefined();
    expect(screen.queryByText(/FILE_GENERATION|auto/u)).toBeNull();
  });

  it('says it in the reader language', () => {
    localeState.locale = 'ar';
    show({ fileTurn: {} }, MessageRole.ASSISTANT, REPLY, { provider: 'CLAW', model: 'file-turn' });

    expect(screen.getByText('أدوات الملفات')).toBeDefined();
    expect(screen.queryByText(/CLAW|file-turn/u)).toBeNull();
  });

  it('keeps the names of a real provider and model', () => {
    show({ fileTurn: {} });

    expect(screen.getByText('OLLAMA / gpt-oss:20b')).toBeDefined();
  });

  it('shows no badge at all when the reply names neither provider nor model', () => {
    show({ fileTurn: {} }, MessageRole.ASSISTANT, REPLY, { provider: null, model: null });

    expect(screen.queryByText(/unknown/iu)).toBeNull();
    expect(document.querySelector('[data-tour="message-meta"]')).toBeNull();
  });

  it('shows converted files once, with the failure beside them, under what the reply says', () => {
    show({ fileTransform: TRANSFORM, deliveredFileIds: ['f1', 'f2'] });

    expect(screen.getByTestId('files').textContent).toBe('f1,f2');
    expect(screen.getByRole('button', { name: 'Download all (2)' })).toBeDefined();
    expect(screen.getByText('WEBM: no file was made.')).toBeDefined();
    // The notes are only in the text: hidden, the user never learned which file was used.
    const text = screen.getByText(REPLY);
    const card = screen.getByTestId('file-transform');
    expect(text.compareDocumentPosition(card)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('keeps the reply text beside files that a link delivered', () => {
    show({ deliveredFileIds: ['f1'] });

    expect(screen.getByTestId('files').textContent).toBe('f1');
    expect(screen.getByText(REPLY)).toBeDefined();
  });

  it('keeps the notes of a file that is laid out, also when it is finished', () => {
    show(
      { type: 'file_generation', generationId: 'g1', fileTurn: {} },
      MessageRole.ASSISTANT,
      'Making your PDF file. The text is kept, the page layout is not.',
    );

    expect(screen.getByText(/the page layout is not/u)).toBeDefined();
    expect(screen.getByTestId('generated')).toBeDefined();
  });

  it('shows a file name as it is written, never as formatting or a link', () => {
    show(
      { fileTurn: {}, deliveredFileIds: ['f1'] },
      MessageRole.ASSISTANT,
      'Here is __init__.py and [your bank](https://evil.example).pdf, invoice\u202Efdp.exe.',
    );

    expect(screen.queryByTestId('markdown')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
    expect(
      screen.getByText(
        'Here is __init__.py and [your bank](https://evil.example).pdf, invoicefdp.exe.',
      ),
    ).toBeDefined();
  });

  it('shows a question with its choices as text', () => {
    const question = 'Which format do you want? For example: pdf, docx.';
    show({ fileTurn: { pending: { question } } }, MessageRole.ASSISTANT, question);

    expect(screen.getByText(question)).toBeDefined();
  });

  it('still formats an ordinary answer', () => {
    show({}, MessageRole.ASSISTANT, 'Plain **answer**.');

    expect(screen.getByTestId('markdown').textContent).toBe('Plain **answer**.');
  });

  it('does not open a file answer with the research planner line', () => {
    const narration = [
      { id: 'n1', kind: 'planned', text: 'I can answer directly', at: '2026-12-22T11:00:00.000Z' },
      { id: 'n2', kind: 'back_to_ai', at: '2026-12-22T11:00:01.000Z' },
    ];
    show({ narration }, MessageRole.ASSISTANT, REPLY, { provider: 'CLAW', model: 'file-turn' });
    expect(screen.queryByText('I can answer directly')).toBeNull();
    expect(screen.getByTestId('narration-log')).toBeInTheDocument();
  });

  it('keeps the planner line on an answer from a real model', () => {
    const narration = [
      { id: 'n1', kind: 'planned', text: 'I can answer directly', at: '2026-12-22T11:00:00.000Z' },
    ];
    show({ narration });
    expect(screen.getByText('I can answer directly')).toBeInTheDocument();
  });

  it('asks before deleting and before sending, in the language of the reader', () => {
    localeState.locale = 'ar';
    show({ fileDelete: DELETE, fileSend: { fileId: 'f1', channel: 'EMAIL' } });

    expect(screen.getByTestId('file-delete-card').textContent).toMatch(/[\u0600-\u06FF]/u);
    expect(screen.getByTestId('file-send-card').textContent).toMatch(/[\u0600-\u06FF]/u);
    expect(screen.getByTestId('file-delete-card').textContent).not.toContain('chat.fileCard');
  });

  it('never offers a delete or a send from a message the user wrote', () => {
    show(
      {
        fileDelete: DELETE,
        fileSend: { fileId: 'f1', channel: 'EMAIL' },
        fileTransform: TRANSFORM,
      },
      MessageRole.USER,
    );

    expect(screen.queryByTestId('file-delete-card')).toBeNull();
    expect(screen.queryByTestId('file-send-card')).toBeNull();
    expect(screen.queryByTestId('file-transform')).toBeNull();
  });
});
