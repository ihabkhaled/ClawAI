import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { FileAction } from '@claw/shared-types';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { GlobalExceptionFilter } from '../../../app/filters/global-exception.filter';
import { ChatMessagesRepository } from '../../chat-messages/repositories/chat-messages.repository';
import { ChatThreadsRepository } from '../../chat-threads/repositories/chat-threads.repository';
import { FileTurnController } from '../controllers/file-turn.controller';
import { FileLibraryManager } from '../managers/file-library.manager';
import { FileDeleteAnswerService } from '../services/file-delete-answer.service';
import { after, type Harness, reading, THREAD, USER } from './support/file-turn.harness';

/** The button of a delete card, over real HTTP, on a card the real file turn wrote. */
describe('POST chat-messages/:messageId/file-delete', () => {
  let app: NestExpressApplication;
  let harness: Harness;
  let caller: string;

  beforeEach(async () => {
    caller = USER;
    harness = after('photo.jpg');
    await harness.send(
      'delete it',
      reading({ action: FileAction.DELETE_FILES, sources: ['FILE1'] }),
    );
    const module = await Test.createTestingModule({
      controllers: [FileTurnController],
      providers: [
        FileDeleteAnswerService,
        { provide: ChatMessagesRepository, useValue: harness.messages },
        {
          provide: ChatThreadsRepository,
          useValue: {
            findById: async (id: string) => (id === THREAD ? { id, userId: USER } : null),
          },
        },
        { provide: FileLibraryManager, useValue: harness.fileLibrary },
      ],
    }).compile();
    app = module.createNestApplication<NestExpressApplication>();
    app.useGlobalFilters(new GlobalExceptionFilter());
    // Stands in for the global auth guard, which sets the caller.
    app.use((request: object, _response: unknown, next: () => void) => {
      Reflect.set(request, 'user', { id: caller });
      next();
    });
    await app.listen(0, '127.0.0.1');
  });

  afterEach(async () => {
    await app.close();
  });

  async function click(
    body: object,
    id = harness.rows.at(-1)?.id ?? '',
  ): Promise<{ status: number; data: Record<string, unknown> }> {
    const response = await fetch(`${await app.getUrl()}/chat-messages/${id}/file-delete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { status: response.status, data: (await response.json()) as Record<string, unknown> };
  }

  it('deletes on a yes, once, and shows the same answer to a second click', async () => {
    const first = await click({ confirm: true });
    const second = await click({ confirm: false });

    expect(first).toMatchObject({ status: 200, data: { status: 'DELETED' } });
    expect(second).toEqual(first);
    expect(harness.library.confirm).toHaveBeenCalledOnce();
  });

  it('two clicks at the same moment delete once', async () => {
    const answers = await Promise.all([click({ confirm: true }), click({ confirm: true })]);

    expect(answers.map((answer) => answer.status)).toEqual([200, 200]);
    expect(harness.library.confirm).toHaveBeenCalledOnce();
  });

  it.each([
    [{ ok: true, data: { status: 'FAILED', deleted: [], alreadyGone: [], failed: [] } }, 'FAILED'],
    [
      { ok: true, data: { status: 'PARTIAL', deleted: [], alreadyGone: [], failed: [] } },
      'PARTIAL',
    ],
    [{ ok: false, code: 'EXPIRED' }, 'EXPIRED'],
    [{ ok: false, code: 'ENGINE_UNAVAILABLE' }, 'FAILED'],
  ])('shows what file-service really did: %j', async (result, status) => {
    harness.library.confirm.mockResolvedValue(result);

    expect(await click({ confirm: true })).toMatchObject({ status: 200, data: { status } });
  });

  it('keeps the files on a no', async () => {
    expect(await click({ confirm: false })).toMatchObject({
      status: 200,
      data: { status: 'CANCELLED' },
    });
    expect(harness.library.confirm).not.toHaveBeenCalled();
  });

  it('says the question has expired instead of failing', async () => {
    harness.expireDeletes();

    expect(await click({ confirm: true })).toMatchObject({
      status: 200,
      data: { status: 'EXPIRED' },
    });
    expect(harness.library.confirm).not.toHaveBeenCalled();
  });

  it('is a 404 for another user, the same as for no message at all', async () => {
    caller = 'user-2';
    const other = await click({ confirm: true });
    const none = await click({ confirm: true }, 'row-404');

    expect([other.status, none.status]).toEqual([404, 404]);
    expect(harness.library.confirm).not.toHaveBeenCalled();
  });

  it('is a 409 on a message that asked for nothing', async () => {
    expect(await click({ confirm: true }, 'row-1')).toMatchObject({ status: 409 });
  });

  it.each([[{}], [{ confirm: 'yes' }], [{ confirm: true, fileIds: ['x'] }]])(
    'refuses the body %j',
    async (body) => {
      expect((await click(body)).status).toBe(400);
      expect(harness.library.confirm).not.toHaveBeenCalled();
    },
  );

  it('never puts the confirmation token in the answer or the message', async () => {
    const stored = JSON.stringify(harness.rows);
    const answer = JSON.stringify(await click({ confirm: true }));

    expect(`${stored}${answer}`).not.toContain('confirm-me');
  });
});
