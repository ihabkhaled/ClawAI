import {
  type DeliverFileRequest,
  type DeliverFileResponse,
  type FileErrorCode,
  type FileIntent,
  LinkFileResultCode,
  type TurnIntentKind,
} from '@claw/shared-types';
import { type Mock, vi } from 'vitest';

import { type ChatMessage, MessageRole } from '../../../../generated/prisma';
import type { PluginInvokePort } from '../../../chat-messages/clients/plugin-invoke.port';
import { ArchiveTurnManager } from '../../../chat-messages/managers/archive-turn.manager';
import { LinkFileTurnManager } from '../../../chat-messages/managers/link-file-turn.manager';
import type { PlatformFirstManager } from '../../../chat-messages/managers/platform-first.manager';
import type { FileRenderBody } from '../../../chat-messages/types/file-render.types';
import type { FileContentCandidate } from '../../../chat-messages/types/file-writer.types';
import type { WorkbookCells } from '../../../chat-messages/types/workbook-cells.types';
import type { LinkFileReply } from '../../../chat-messages/types/link-file-turn.types';
import { turnIntentField } from '../../../chat-messages/utilities/turn-intent.utility';
import { FileTurnOutcomeKind } from '../../enums/file-turn-outcome-kind.enum';
import { FileChainManager } from '../../managers/file-chain.manager';
import { FileDispatchManager } from '../../managers/file-dispatch.manager';
import { FileLibraryManager } from '../../managers/file-library.manager';
import { FileMakerManager } from '../../managers/file-maker.manager';
import { FileRefsManager } from '../../managers/file-refs.manager';
import { FileTurnManager } from '../../managers/file-turn.manager';
import { OfficeEditPlanManager } from '../../managers/office-edit-plan.manager';
import { PlatformFileManager } from '../../managers/platform-file.manager';
import type { FileHelperQuestion } from '../../types/file-helper-model.types';
import type { FileLibraryItem } from '../../types/file-library.types';
import type { FileTransformRequest, FileTransformResult } from '../../types/file-transform.types';
import type { FileTurnOutcome } from '../../types/file-turn.types';
import type { PlatformMediaAnswer, PlatformMediaRequest } from '../../types/platform-media.types';

/**
 * The real file turn with only the other services and the models scripted: every manager, the
 * capability matrix, the archive step and the link step are the production code.
 */
export const USER = 'user-1';
export const THREAD = 'thread-1';

export const WRITER: FileContentCandidate = { provider: 'GEMINI', model: 'writer-1' };

export type HarnessOptions = {
  /** The job file-generation-service finds for the slot of a repeated turn. */
  madeEarlier?: string;
  /** What file-service kept of a converter job whose answer was lost in a restart. */
  finishedEarlier?: FileTransformResult;
  /** Every converter job answers with this error. */
  jobError?: FileErrorCode;
  linkResult?: Partial<DeliverFileResponse>;
  media?: PlatformMediaAnswer | null;
  /** What the helper model writes when a step asks it something; null when it is down. */
  /** What the second look says about rows that are about to be deleted. */
  removal?: string;
  planner?: string | null;
  found?: FileLibraryItem[];
  allowed?: boolean;
  /** The allowance already saw this reservation key. */
  existing?: 'RESERVED' | 'CONSUMED';
  lockedArchive?: boolean;
  /** The engines file-service says are on; unknown when absent. */
  engines?: string[];
  /** The model that writes files; null when none is set up. */
  writer?: FileContentCandidate | null;
  /** What file-service read out of every stored file. */
  storedText?: string;
  /** What file-service says the workbook holds, by address. */
  cells?: WorkbookCells;
  /** Replaces the converter's answers, one per call. */
  jobs?: FileTransformResult[][];
  /** The step that hands a turn to a connected platform; absent when no platform is wired. */
  platformFirst?: PlatformFirstManager;
  /** The plugin-service port, for what the tools of an attached app are called. */
  plugins?: PluginInvokePort;
};

export function file(id: string, filename: string): FileLibraryItem {
  return { fileId: id, filename, mimeType: 'application/octet-stream', sizeBytes: 1_000 };
}

type AsyncMock<Args extends unknown[], Result = unknown> = Mock<(...call: Args) => Promise<Result>>;

export type Harness = {
  manager: FileTurnManager;
  refs: FileRefsManager;
  /** The chat so far, as stored. */
  rows: ChatMessage[];
  say: (role: MessageRole, content: string, metadata?: object | null) => ChatMessage;
  /** One user message, read by the scripted planner; the answer is stored as the chat stores it. */
  send: (
    content: string,
    intent: FileIntent | null,
    more?: { fileIds?: string[]; kind?: TurnIntentKind; metadata?: object },
  ) => Promise<FileTurnOutcome>;
  transform: AsyncMock<[FileTransformRequest], FileTransformResult[]>;
  generate: AsyncMock<[FileRenderBody], string>;
  deliver: AsyncMock<[DeliverFileRequest], DeliverFileResponse>;
  media: AsyncMock<[PlatformMediaRequest], PlatformMediaAnswer | null>;
  reserveFeature: AsyncMock<unknown[]>;
  settleFeature: AsyncMock<[string | null, string], void>;
  askPlanner: AsyncMock<[string, number, (raw: string) => unknown]>;
  archiveRun: AsyncMock<unknown[]>;
  library: Record<'info' | 'search' | 'preview' | 'confirm', AsyncMock<never[]>>;
  fileLibrary: FileLibraryManager;
  messages: Record<'findById' | 'updateMetadata' | 'closeFileDelete', AsyncMock<never[]>>;
  /** What file-service holds. */
  stored: Map<string, FileLibraryItem>;
  /** Drops every kept confirmation, as Redis does when its time is over. */
  expireDeletes: () => void;
};

export function buildHarness(
  files: readonly FileLibraryItem[] = [],
  options: HarnessOptions = {},
): Harness {
  const stored = new Map(files.map((item) => [item.fileId, item]));
  const rows: ChatMessage[] = [];
  let made = 0;

  const transform = vi.fn(async (request: FileTransformRequest): Promise<FileTransformResult[]> => {
    const scripted = options.jobs?.shift();
    if (scripted !== undefined) {
      return scripted;
    }
    return request.outputFormats.map((format) => {
      if (options.jobError !== undefined) {
        return { format, ok: false as const, errorCode: options.jobError };
      }
      made += 1;
      const item = file(`made-${String(made)}`, `made-${String(made)}.${format}`);
      stored.set(item.fileId, item);
      return {
        format,
        ok: true as const,
        outputs: [{ ...item, format }],
        lossNotes: [],
        missed: [],
      };
    });
  });
  const generate = vi.fn(async (_body: FileRenderBody) => 'generation-1');
  const findByReservation = vi.fn(async (..._call: unknown[]) => options.madeEarlier ?? null);
  const deliver = vi.fn(async (request: DeliverFileRequest): Promise<DeliverFileResponse> => {
    if (options.linkResult !== undefined) {
      return { code: LinkFileResultCode.FAILED, sourceName: '', ...options.linkResult };
    }
    made += 1;
    const named = /\.([a-z0-9]{2,5})(?:[?#]|$)/iu.exec(request.url ?? '')?.[1] ?? 'html';
    const ending = String(request.format) === 'original' ? named : String(request.format);
    const item = file(`linked-${String(made)}`, `linked-${String(made)}.${ending}`);
    stored.set(item.fileId, item);
    const { fileId, filename, mimeType, sizeBytes } = item;
    return {
      code: LinkFileResultCode.DELIVERED,
      sourceName: 'source',
      output: { fileId, filename, mimeType, sizeBytes },
    };
  });
  const media = vi.fn(
    async (_request: PlatformMediaRequest): Promise<PlatformMediaAnswer | null> =>
      options.media === undefined
        ? {
            ok: true,
            fileId: 'media-1',
            format: 'mp3',
            durationSeconds: 20,
            bytes: 5,
            summarySource: null,
          }
        : options.media,
  );
  const reserveFeature = vi.fn(async (..._call: unknown[]) => ({
    allowed: options.allowed ?? true,
    reservationId: 'slot-1',
    used: 3,
    limit: 3,
    window: 'DAY' as const,
    ...(options.existing === undefined ? {} : { existing: options.existing }),
  }));
  const settleFeature = vi.fn(async (_id: string | null, _outcome: string) => {});
  const askPlanner = vi.fn(
    async (prompt: string, _tokens: number, parse: (raw: string) => unknown) => {
      const said = prompt.includes('ABOUT TO GO:') ? options.removal : options.planner;
      return said === undefined || said === null ? null : parse(said);
    },
  );
  const archiveRun = vi.fn(async (call: unknown, ..._more: unknown[]) => ({
    // Opening one never makes a file.
    code: Reflect.get(Object(call), 'action') === 'UNLOCK' ? 'UNLOCKED' : 'DELIVERED',
    sourceFilename: 'mine.zip',
    fileCount: 2,
    skippedCount: 0,
    skipped: [],
    sourcePasswordIndex: 0,
    sourceLocked: false,
    output: { fileId: 'opened-1', filename: 'mine.zip', sizeBytes: 10, encrypted: false },
  }));
  const library = {
    info: vi.fn(async (fileId: string) => stored.get(fileId) ?? null),
    search: vi.fn(async () => ({ ok: true, data: { items: options.found ?? [], hasMore: false } })),
    preview: vi.fn(async (_user: string, target: { fileIds?: string[] }) => {
      const items = (target.fileIds ?? []).flatMap((id) => stored.get(id) ?? []);
      return items.length === 0
        ? { ok: true, data: { status: 'NOT_FOUND' } }
        : {
            ok: true,
            data: {
              status: 'NEEDS_CONFIRM',
              items: items.map((item) => ({ ...item, extractedFiles: 0 })),
              confirmationToken: 'confirm-me',
              expiresInSeconds: 60,
            },
          };
    }),
    confirm: vi.fn(async (_user: string, _token: string) => {
      const deleted = [...stored.values()].map(({ fileId, filename }) => ({ fileId, filename }));
      return { ok: true, data: { status: 'DELETED', deleted, alreadyGone: [], failed: [] } };
    }),
  };
  const kept = new Map<string, string>();
  const tokens = {
    keep: vi.fn(async (user: string, id: string, token: string) => {
      kept.set(`${user}:${id}`, token);
    }),
    claim: vi.fn(async (user: string, id: string) => {
      const token = kept.get(`${user}:${id}`) ?? null;
      kept.delete(`${user}:${id}`);
      return token;
    }),
  };
  const messages = {
    findById: vi.fn(async (id: string) => rows.find((row) => row.id === id) ?? null),
    updateMetadata: vi.fn(async (id: string, metadata: ChatMessage['metadata']) => {
      const row = rows.find((candidate) => candidate.id === id);
      if (row !== undefined) {
        row.metadata = metadata;
      }
    }),
    closeFileDelete: vi.fn(async (id: string, metadata: ChatMessage['metadata']) => {
      const row = rows.find((candidate) => candidate.id === id);
      const card = Reflect.get((row?.metadata ?? {}) as object, 'fileDelete') as
        { status?: string } | undefined;
      if (row === undefined || card?.status !== 'NEEDS_CONFIRM') {
        return false;
      }
      row.metadata = metadata;
      return true;
    }),
  };

  const planner = { askPlanner } as never;
  const access = { reserveFeature, settleFeature } as never;
  const generated = { fileIdOf: vi.fn(async (thing: { id: string }) => thing.id) } as never;
  const links = new LinkFileTurnManager(
    { deliver } as never,
    { generate, findByReservation } as never,
    planner,
    access,
    generated,
  );
  const archives = new ArchiveTurnManager(
    {
      state: vi.fn(async (fileId: string) => {
        const name = stored.get(fileId)?.filename ?? '';
        return {
          isArchive: /\.(?:zip|7z|rar|tar|tar\.gz)$/u.test(name),
          filename: name,
          ingestionStatus: 'COMPLETED',
          locked: options.lockedArchive ?? false,
        };
      }),
      run: archiveRun,
    } as never,
    planner,
  );
  const refs = new FileRefsManager(library as never, generated);
  const helper = {
    ask: async (_turn: unknown, question: FileHelperQuestion<unknown>) =>
      askPlanner(question.prompt, question.maxOutputTokens, question.parse),
    firstWriter: async () =>
      options.writer === undefined ? WRITER : (options.writer ?? undefined),
  } as never;
  const platform = new PlatformFileManager({ deliver: media } as never, helper);
  const edits = new OfficeEditPlanManager(
    {
      textOnly: vi.fn(async () => [{ extractedText: options.storedText ?? 'Total 400' }]),
      cells: vi.fn(async () => options.cells ?? null),
    } as never,
    helper,
  );
  const transforms = {
    run: transform,
    finished: async () => options.finishedEarlier ?? null,
    capabilities: async () => (options.engines === undefined ? null : { engines: options.engines }),
  } as never;
  const renderer = { generate, findByReservation } as never;
  // A file laid out on the way to another one, as file-generation-service answers for it.
  const rendered = {
    wait: vi.fn(async (_id: string) => {
      const format = generate.mock.calls.at(-1)?.at(0)?.format.toLowerCase() ?? 'bin';
      made += 1;
      const item = file(`laid-${String(made)}`, `laid-${String(made)}.${format}`);
      stored.set(item.fileId, item);
      return { ok: true, ...item };
    }),
  } as never;
  const chains = new FileChainManager(
    transforms,
    renderer,
    links,
    access,
    edits,
    helper,
    rendered,
    library as never,
  );
  const maker = new FileMakerManager(transforms, links, edits, chains);
  const dispatch = new FileDispatchManager(transforms, links, platform, maker, access);
  const fileLibrary = new FileLibraryManager(library as never, tokens as never, messages as never);
  const manager = new FileTurnManager(
    archives,
    links,
    refs,
    dispatch,
    fileLibrary,
    undefined,
    options.platformFirst,
    options.plugins,
  );

  const say = (role: MessageRole, content: string, metadata: object | null = null): ChatMessage => {
    const row = {
      id: `row-${String(rows.length + 1)}`,
      threadId: THREAD,
      role,
      content,
      metadata,
    } as unknown as ChatMessage;
    rows.push(row);
    return row;
  };
  /** One user message, read by the scripted planner; the answer is stored as the chat stores it. */
  const send = async (
    content: string,
    intent: FileIntent | null,
    more: { fileIds?: string[]; kind?: TurnIntentKind; metadata?: object } = {},
  ): Promise<FileTurnOutcome> => {
    say(MessageRole.USER, content, {
      ...(more.fileIds === undefined ? {} : { fileIds: more.fileIds }),
      ...more.metadata,
    });
    const kind =
      more.kind ?? (intent === null || !MAKES_FILES.has(intent.action) ? 'TEXT' : 'FILE');
    const outcome = await manager.handle({
      userId: USER,
      threadId: THREAD,
      messages: [...rows],
      // Through the same reader as `message.routed`, so a shape routing cannot send never passes.
      ...(intent === null
        ? {}
        : turnIntentField({ kind, confidence: 0.9, source: 'MODEL', file: intent })),
      isGenerationTurn: kind === 'FILE',
      isMediaTurn: false,
    });
    if (outcome.kind === FileTurnOutcomeKind.REPLY) {
      say(MessageRole.ASSISTANT, outcome.reply.response.content, outcome.reply.metadata);
    }
    return outcome;
  };

  return {
    manager,
    refs,
    rows,
    say,
    send,
    transform,
    generate,
    deliver,
    media,
    reserveFeature,
    settleFeature,
    askPlanner,
    archiveRun,
    library,
    fileLibrary,
    messages,
    stored,
    expireDeletes: (): void => kept.clear(),
  };
}

/** A chat where a file was sent earlier. */
export function after(name: string, options: HarnessOptions = {}): Harness {
  const harness = buildHarness([file('up-1', name)], options);
  harness.say(MessageRole.USER, 'here you go', { fileIds: ['up-1'] });
  harness.say(MessageRole.ASSISTANT, 'Got it.');
  return harness;
}

/** The nth job the converter was given. */
export function jobOf(harness: Harness, call = 0): FileTransformRequest | undefined {
  return harness.transform.mock.calls.at(call)?.at(0);
}

const MAKES_FILES: ReadonlySet<string> = new Set(['create', 'convert', 'edit', 'fetch', 'archive']);

export function reading(intent: Partial<FileIntent>): FileIntent {
  return {
    action: 'create' as FileIntent['action'],
    sources: [],
    outputFormats: [],
    ops: [],
    ambiguity: null,
    refusal: null,
    language: 'en',
    confidence: 0.9,
    ...intent,
  };
}

export function replyOf(outcome: FileTurnOutcome): LinkFileReply {
  if (outcome.kind !== FileTurnOutcomeKind.REPLY) {
    throw new Error(`expected a reply, got ${outcome.kind}`);
  }
  return outcome.reply;
}

/** Nothing was made, fetched, charged or handed to another service. */
export function madeNothing(harness: Harness): boolean {
  const { transform, generate, deliver, media, archiveRun, reserveFeature } = harness;
  return [transform, generate, deliver, media, archiveRun, reserveFeature].every(
    (call) => call.mock.calls.length === 0,
  );
}
