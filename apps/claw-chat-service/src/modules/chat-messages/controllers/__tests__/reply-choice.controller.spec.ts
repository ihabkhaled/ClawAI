import { CachedSettingsReader } from '@claw/shared-settings';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NextFunction, Request, Response } from 'express';
import { afterEach, describe, expect, it } from 'vitest';

import type { ChatMessage } from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { ChatThreadsRepository } from '../../../chat-threads/repositories/chat-threads.repository';
import {
  createLoadedSettingsReader,
  storedRow,
} from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { ChatMessagesRepository } from '../../repositories/chat-messages.repository';
import { ReplyChoiceRepository } from '../../repositories/reply-choice.repository';
import { ReplyChoiceService } from '../../services/reply-choice.service';
import { ReplyChoiceController } from '../reply-choice.controller';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

type Row = Pick<ChatMessage, 'id' | 'threadId' | 'role' | 'createdAt'> & {
  metadata: Record<string, unknown> | null;
};
type Where = {
  id?: string | { notIn: string[] };
  threadId?: string | { in: string[] };
  thread?: { userId: string };
  createdAt?: { gt: Date };
  /** A `metadataTextIs` condition: the column, the path as `{key}` and the wanted text. */
  values?: [string, string, string];
};

const OWNERS: Record<string, string> = { 'thread-1': 'owner', 'thread-2': 'owner', other: 'eve' };

function row(id: string, threadId: string, second: number, metadata: Row['metadata']): Row {
  const role = metadata === null ? 'USER' : 'ASSISTANT';
  return { id, threadId, role, createdAt: new Date(second * 1_000), metadata };
}

function lane(id: string, threadId: string, second: number, status = 'completed'): Row {
  const metadata = { parallelExecution: true, parallelGroupId: 'q-1', status, keep: id };
  return row(id, threadId, second, metadata);
}

/** A small stand-in for the table: the reads are filtered as asked, the one UPDATE is replayed from its values. */
function fakePrisma(rows: Row[]) {
  const matches = (item: Row, where: Where): boolean =>
    (typeof where.id !== 'string' || item.id === where.id) &&
    (typeof where.id !== 'object' || !where.id.notIn.includes(item.id)) &&
    (where.threadId === undefined ||
      (typeof where.threadId === 'string'
        ? item.threadId === where.threadId
        : where.threadId.in.includes(item.threadId))) &&
    (where.thread === undefined || OWNERS[item.threadId] === where.thread.userId) &&
    (where.createdAt === undefined || item.createdAt > where.createdAt.gt) &&
    (where.values === undefined ||
      item.metadata?.[where.values[1].slice(1, -1)] === where.values[2]);
  const find = (where: Where): Row[] => rows.filter((item) => matches(item, where));
  const client = {
    chatThread: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        OWNERS[where.id] === undefined ? null : { id: where.id, userId: OWNERS[where.id] },
    },
    chatMessage: {
      findFirst: async ({ where }: { where: Where }) => find(where)[0] ?? null,
      findMany: async ({ where }: { where: Where }) => find(where),
    },
    $executeRaw: async (sql: TemplateStringsArray, ...values: unknown[]) => {
      if (!sql.join('').includes('UPDATE')) return 0;
      const [key, chosenId, chosen, notChosen, list] = values as [
        string,
        string,
        string,
        string,
        { value: string[] },
      ];
      for (const item of rows.filter(({ id }) => list.value.includes(id))) {
        item.metadata = { ...item.metadata, [key]: item.id === chosenId ? chosen : notChosen };
      }
      return list.value.length;
    },
    $transaction: async (run: (transaction: unknown) => Promise<unknown>) => run(client),
  };
  return client;
}

describe('POST /chat-messages/thread/:threadId/reply-choice', () => {
  let app: INestApplication;
  let rows: Row[];
  let messages: ChatMessagesRepository;

  async function start(seed: Row[], enabled = true, userId = 'owner'): Promise<void> {
    rows = seed;
    const reader = await createLoadedSettingsReader(async () =>
      enabled ? [storedRow('chat.replyChoiceEnabled', 'true')] : [],
    );
    const module = await Test.createTestingModule({
      controllers: [ReplyChoiceController],
      providers: [
        ReplyChoiceService,
        ReplyChoiceRepository,
        ChatThreadsRepository,
        ChatMessagesRepository,
        { provide: CachedSettingsReader, useValue: reader },
        { provide: PrismaService, useValue: prismaDouble(fakePrisma(rows)) },
      ],
    }).compile();
    messages = module.get(ChatMessagesRepository);
    app = module.createNestApplication();
    app.use((req: Request, _res: Response, next: NextFunction) => {
      Object.assign(req, { user: { id: userId } });
      next();
    });
    await app.listen(0, '127.0.0.1');
  }

  const send = async (threadId: string, body: unknown) => {
    const response = await fetch(
      `${await app.getUrl()}/chat-messages/thread/${threadId}/reply-choice`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      },
    );
    return { status: response.status, body: (await response.json()) as Record<string, unknown> };
  };
  const pick = async (threadId: string, messageId: string) => send(threadId, { messageId });
  const read = async (): Promise<string[]> =>
    (await messages.findRecentByThreadId('thread-1', 50)).map(({ id }) => id);
  const comparison = (): Row[] => [
    row('q-1', 'thread-1', 1, null),
    lane('a', 'thread-1', 2),
    lane('b', 'thread-1', 2),
  ];

  afterEach(async () => {
    await app.close();
  });

  it('keeps only the chosen reply in the history, and lets the user change it', async () => {
    await start(comparison());
    expect(await read()).toEqual(['q-1', 'a', 'b']);

    expect(await pick('thread-1', 'a')).toEqual({
      status: 200,
      body: { threadId: 'thread-1', chosenMessageId: 'a' },
    });
    expect(await read()).toEqual(['q-1', 'a']);
    expect((await messages.findAllByThreadIdAscending('thread-1', 9)).map(({ id }) => id)).toEqual([
      'q-1',
      'a',
    ]);

    expect((await pick('thread-1', 'b')).status).toBe(200);
    expect(await read()).toEqual(['q-1', 'b']);
    // The user's own transcript still has both, with what they stored before.
    expect((await messages.findByThreadId('thread-1', undefined, 50)).length).toBe(3);
    expect(rows[1]?.metadata).toMatchObject({ replyChoice: 'NOT_CHOSEN', keep: 'a' });
  });

  it('answers 404 to another user, for a missing thread and for a message of another thread', async () => {
    await start([...comparison(), lane('c', 'thread-2', 2), lane('d', 'thread-2', 2)]);
    expect((await pick('other', 'a')).status).toBe(404);
    expect((await pick('nowhere', 'a')).status).toBe(404);
    expect((await pick('thread-1', 'c')).status).toBe(404);
    expect((await pick('thread-1', 'missing')).status).toBe(404);
    expect(rows.every(({ metadata }) => metadata?.['replyChoice'] === undefined)).toBe(true);
  });

  it('answers 404 when the caller does not own the thread', async () => {
    await start(comparison(), true, 'eve');
    expect((await pick('thread-1', 'a')).status).toBe(404);
    expect(await read()).toEqual(['q-1', 'a', 'b']);
  });

  it('leaves a branch copy of the same comparison alone', async () => {
    await start([...comparison(), lane('c', 'thread-2', 2), lane('d', 'thread-2', 2)]);
    expect((await pick('thread-1', 'a')).status).toBe(200);
    expect(rows.filter(({ threadId }) => threadId === 'thread-2')).toEqual([
      lane('c', 'thread-2', 2),
      lane('d', 'thread-2', 2),
    ]);
  });

  it('refuses once a later message exists', async () => {
    await start([...comparison(), row('q-2', 'thread-1', 5, null)]);
    expect(await pick('thread-1', 'a')).toMatchObject({
      status: 409,
      body: { code: 'REPLY_CHOICE_CLOSED' },
    });
  });

  it('refuses a question, a failed lane and a lane alone', async () => {
    await start([
      row('q-1', 'thread-1', 1, null),
      lane('a', 'thread-1', 2),
      lane('bad', 'thread-1', 2, 'failed'),
      lane('alone', 'thread-2', 2),
    ]);
    for (const [threadId, id] of [
      ['thread-1', 'q-1'],
      ['thread-1', 'bad'],
      ['thread-2', 'alone'],
    ] as const) {
      expect(await pick(threadId, id)).toMatchObject({
        status: 409,
        body: { code: 'REPLY_NOT_PICKABLE' },
      });
    }
  });

  it('refuses a body that is not exactly one message id', async () => {
    await start(comparison());
    expect((await pick('thread-1', '')).status).toBe(400);
    expect((await send('thread-1', { messageId: 'a', userId: 'eve' })).status).toBe(400);
  });

  it('switched off: refuses a pick and reads every reply again, also after an earlier pick', async () => {
    const [question, a, b] = comparison();
    await start(
      [
        question!,
        { ...a!, metadata: { ...a!.metadata, replyChoice: 'CHOSEN' } },
        { ...b!, metadata: { ...b!.metadata, replyChoice: 'NOT_CHOSEN' } },
      ],
      false,
    );
    expect(await pick('thread-1', 'a')).toMatchObject({
      status: 403,
      body: { code: 'REPLY_CHOICE_OFF' },
    });
    expect(await read()).toEqual(['q-1', 'a', 'b']);
  });
});
