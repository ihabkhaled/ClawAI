import { FileAction, FileDestination, FileErrorCode, FileInputFamily } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { DAY_FORMAT } from '../constants/file-list-label.constants';
import { FILE_TURN_REPLIES } from '../constants/file-turn-replies.constants';
import { buildHarness, file, reading, replyOf } from './support/file-turn.harness';

const send = (library?: object) =>
  reading({
    action: FileAction.SEND_FILE,
    destination: FileDestination.EMAIL,
    ...(library === undefined ? {} : { library }),
  });

describe('"email me my pdf" in a new chat', () => {
  it.each([
    ['a kind', { kind: FileInputFamily.PDF }],
    ['a day', { createdAfter: '2026-12-21', createdBefore: '2026-12-21' }],
  ])('finds the file by %s when no name is given', async (_name, library) => {
    const harness = buildHarness([], { found: [file('old-1', 'rent.pdf')] });

    const answer = replyOf(await harness.send('email me my pdf', send(library)));

    expect(answer.metadata['fileSend']).toMatchObject({ fileId: 'old-1', filename: 'rent.pdf' });
  });

  it('asks which one when several fit', async () => {
    const found = [file('old-1', 'rent.pdf'), file('old-2', 'tax.pdf')];
    const harness = buildHarness([], { found });

    const { response, metadata } = replyOf(
      await harness.send('email me my pdf', send({ kind: FileInputFamily.PDF })),
    );

    expect(metadata).not.toHaveProperty('fileSend');
    expect(response.content).toContain('1. rent.pdf, 2. tax.pdf');
  });

  it('tells two files of one name apart by the day they came, and sends the one picked', async () => {
    const found = [
      { ...file('old-1', 'images.pdf'), createdAt: '2026-12-05T10:00:00Z' },
      { ...file('old-2', 'images.pdf'), createdAt: '2026-12-21T10:00:00Z' },
    ];
    const harness = buildHarness(found, { found });
    const ask = send({ kind: FileInputFamily.PDF });

    const { response } = replyOf(
      await harness.send('ابعتلي ال pdf بتاعي ايميل', { ...ask, language: 'ar' }),
    );
    const days = found.map(({ createdAt }) =>
      new Intl.DateTimeFormat('ar', DAY_FORMAT).format(new Date(createdAt)),
    );

    expect(response.content).toContain(
      `1. images.pdf (${String(days[0])}), 2. images.pdf (${String(days[1])})`,
    );
    const picked = replyOf(await harness.send('2', null));
    expect(picked.metadata['fileSend']).toMatchObject({ fileId: 'old-2' });
  });

  it('asks which of two files of one name to delete, and deletes nothing yet', async () => {
    const harness = buildHarness();
    const items = [
      { ...file('old-1', 'rent.pdf'), createdAt: '2026-12-05T10:00:00Z' },
      { ...file('old-2', 'rent.pdf'), createdAt: '2026-12-21T10:00:00Z' },
    ];
    harness.library.preview.mockResolvedValueOnce({
      ok: true,
      data: { status: 'CHOOSE', items, hasMore: false },
    } as never);
    const intent = reading({ action: FileAction.DELETE_FILES, library: { name: 'rent' } });

    const { response } = replyOf(await harness.send('delete my rent file', intent));

    expect(response.content).toBe(
      'Which one should I delete? 1. rent.pdf (Dec 5, 2026), 2. rent.pdf (Dec 21, 2026).',
    );
    expect(harness.library.confirm).not.toHaveBeenCalled();
  });

  it('does not say there is no such file when the search itself failed', async () => {
    const harness = buildHarness();
    harness.library.search.mockResolvedValueOnce({
      ok: false,
      code: FileErrorCode.ENGINE_UNAVAILABLE,
    } as never);

    const answer = replyOf(
      await harness.send('email me my pdf', send({ kind: FileInputFamily.PDF })),
    );

    expect(answer.response.content).toBe(FILE_TURN_REPLIES.en.unavailable);
  });

  it('never picks one when nothing says which', async () => {
    const harness = buildHarness([], { found: [file('old-1', 'rent.pdf')] });

    const answer = replyOf(await harness.send('email me the file', send()));

    expect(harness.library.search).not.toHaveBeenCalled();
    expect(answer.response.content).toBe(FILE_TURN_REPLIES.en.askSource);
  });
});
