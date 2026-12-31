import { randomUUID } from 'node:crypto';
import type { RetrievalBundle } from '@claw/shared-types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { inputJsonToBundle } from '../../../../common/utilities/context-receipt-json.utility';
import { specDatabaseUrl } from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { openSpecPrismaService } from '../../../../infrastructure/database/prisma/__tests__/support/spec-prisma-service.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { ContextReceiptRepository } from '../../../context-receipts/repositories/context-receipt.repository';
import { AnswerPicturesState } from '../../enums/answer-pictures-state.enum';
import type { FileDeliveryRecordInput } from '../../types/file-delivery-record.types';
import { AnswerPicturesRepository } from '../answer-pictures.repository';
import { FileDeliveryRecordRepository } from '../file-delivery-record.repository';
import { TurnChargeRepository } from '../turn-charge.repository';

describe.skipIf(!specDatabaseUrl)('chat record repositories on PostgreSQL', () => {
  let prisma: PrismaService;

  beforeAll(async () => {
    prisma = await openSpecPrismaService();
  });

  afterAll(async () => prisma.onModuleDestroy());

  const message = async (metadata?: Record<string, string>): Promise<string> => {
    const thread = await prisma.orm.public.ChatThread.create({ userId: randomUUID() });
    const row = await prisma.orm.public.ChatMessage.create({
      threadId: thread.id,
      role: 'ASSISTANT',
      content: 'a',
      metadata,
    });
    return row.id;
  };
  const stored = async (id: string): Promise<unknown> =>
    (await prisma.orm.public.ChatMessage.where({ id }).first())?.metadata;

  it('claims answer pictures once, takes over a dead run and accepts only its holder', async () => {
    const repository = new AnswerPicturesRepository(prisma);
    const id = await message({ keep: 'yes' });
    const claims = await Promise.all(
      ['a', 'b', 'c'].map(async (token) => repository.claim(id, token, 1000, 0)),
    );
    expect(claims.filter(Boolean)).toHaveLength(1);
    expect(await repository.claim(id, 'late', 5000, 2000)).toBe(true);
    const done = { state: AnswerPicturesState.READY, token: 'late' } as never;

    expect(await repository.finish(id, 'a-stale', done)).toBe(false);
    expect(await repository.finish(id, 'late', done)).toBe(true);
    expect(await repository.claim(id, 'again', 9000, 8000)).toBe(false);
    expect(await stored(id)).toMatchObject({ keep: 'yes' });
    expect(await repository.claim(await message(), 't', 1, 0)).toBe(false);
  });

  it('keeps one context receipt per message, newest thread ones first', async () => {
    const repository = new ContextReceiptRepository(prisma);
    const threadId = randomUUID();
    const messageId = randomUUID();
    const bundle = (n: number): RetrievalBundle => ({ n }) as unknown as RetrievalBundle;
    const write = (id: string, n: number): ReturnType<ContextReceiptRepository['upsert']> =>
      repository.upsert({ messageId: id, threadId, userId: 'u', bundle: bundle(n) });
    const first = await write(messageId, 1);
    const again = await write(messageId, 2);
    const second = await write(randomUUID(), 3);

    expect(again.id).toBe(first.id);
    const read = await repository.findByMessageId(messageId);
    expect(inputJsonToBundle(read?.payloadJson ?? null)).toEqual(bundle(2));
    expect((await repository.findByThreadId(threadId)).map((row) => row.id)).toEqual([
      second.id,
      first.id,
    ]);
    expect(await repository.findByThreadId(threadId, 1)).toHaveLength(1);
  });

  it('records, lists and deletes file deliveries', async () => {
    const repository = new FileDeliveryRecordRepository(prisma);
    const messageId = await message();
    const threadId = randomUUID();
    const record: FileDeliveryRecordInput = {
      messageId,
      threadId,
      userId: 'u',
      fileId: 'f',
      filename: 'a.pdf',
      mimeType: 'application/pdf',
      provider: 'p',
      model: 'm',
      mode: 'TEXT' as FileDeliveryRecordInput['mode'],
      supportsVision: false,
    };
    await repository.createMany([]);
    await repository.createMany([record, { ...record, fileId: 'g' }]);

    expect(await repository.findByMessageId(messageId)).toHaveLength(2);
    expect(await repository.findByThreadId(threadId, 1)).toHaveLength(1);
    await repository.deleteByMessageId(messageId);
    expect(await repository.findByMessageId(messageId)).toEqual([]);
  });

  it('bills a turn slot once per run and forgets old claims', async () => {
    const repository = new TurnChargeRepository(prisma);
    const turnKey = randomUUID();
    const claim = (runId: string): Promise<boolean> =>
      repository.claim({ turnKey, slot: 'answer', runId });

    expect(await claim('run-1')).toBe(true);
    expect(await claim('run-1')).toBe(true);
    expect(await claim('run-2')).toBe(false);
    // Only this row is old enough; every other spec writes rows stamped now.
    await prisma.orm.public.TurnCharge.where({ turnKey }).updateAndCount({
      createdAt: new Date('1990-01-01T00:00:00Z'),
    });
    await repository.removeOlderThan(new Date('1990-06-01T00:00:00Z'));
    expect(await claim('run-2')).toBe(true);
  });
});
