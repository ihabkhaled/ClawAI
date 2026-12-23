import {
  FileAction,
  FileErrorCode,
  FileMissing,
  FileOpType,
  FileQuality,
  FileRefusal,
} from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { MessageRole } from '../../../generated/prisma';
import { FileStillRunningError } from '../../../common/errors';
import { FILE_TURN_REPLIES } from '../constants/file-turn-replies.constants';
import { FileTurnOutcomeKind } from '../enums/file-turn-outcome-kind.enum';
import {
  after,
  buildHarness,
  file,
  jobOf,
  madeNothing,
  reading,
  replyOf,
  USER,
} from './support/file-turn.harness';

/** Whole conversations through the real file turn: short requests, questions, defaults, limits. */

describe('tiny messages work from the conversation', () => {
  it.each([
    ['png', 'photo.jpg', 'png', 'en'],
    ['as pdf pls', 'scan.jpg', 'pdf', 'en'],
    ['هاتها mp3', 'clip.mp4', 'mp3', 'ar'],
    ['mets-la en jpg', 'photo.png', 'jpg', 'fr'],
    ['转成 xlsx', 'data.csv', 'xlsx', 'zh'],
    ['gif बना दो', 'clip.mp4', 'gif', 'hi'],
    ['сделай webp', 'photo.png', 'webp', 'ru'],
  ] as const)('%s', async (words, name, format, language) => {
    const harness = after(name);

    const outcome = await harness.send(
      words,
      reading({ action: FileAction.CONVERT, outputFormats: [format], language }),
    );

    expect(jobOf(harness)).toMatchObject({
      sources: [{ fileId: 'up-1' }],
      outputFormats: [format],
      locale: language,
    });
    const { response, metadata } = replyOf(outcome);
    expect(metadata['deliveredFileIds']).toEqual(['made-1']);
    expect(response.content).toContain(
      FILE_TURN_REPLIES[language].usedEarlier.replace('{name}', name),
    );
  });

  it.each([
    ['صغرها', 'ar'],
    ['make it smaller', 'en'],
    ['もっと小さく', 'ja'],
    ['hazla más pequeña', 'es'],
  ] as const)('%s picks a middle quality and says so', async (words, language) => {
    const harness = after('photo.jpg');

    const outcome = await harness.send(
      words,
      reading({
        action: FileAction.EDIT,
        outputFormats: ['same'],
        ops: [{ type: FileOpType.COMPRESS }],
        language,
      }),
    );

    expect(jobOf(harness)).toMatchObject({
      outputFormats: ['jpg'],
      ops: [{ type: FileOpType.COMPRESS, quality: FileQuality.MEDIUM }],
    });
    expect(replyOf(outcome).response.content).toContain(FILE_TURN_REPLIES[language].mediumQuality);
  });

  it('answers a message that is only a type in the language of the chat', async () => {
    const harness = buildHarness([file('up-1', 'photo.jpg')]);
    harness.say(MessageRole.USER, 'هذه صورة من الرحلة', { fileIds: ['up-1'] });

    await harness.send('png', reading({ action: FileAction.CONVERT, outputFormats: ['png'] }));

    expect(jobOf(harness)?.locale).toBe('ar');
  });

  it('takes the file of this message before any older one', async () => {
    const harness = after('old.jpg');
    harness.stored.set('up-2', file('up-2', 'new.jpg'));

    await harness.send('png', reading({ action: FileAction.CONVERT, outputFormats: ['png'] }), {
      fileIds: ['up-2'],
    });

    expect(jobOf(harness)?.sources).toEqual([{ fileId: 'up-2' }]);
  });

  it('takes the last answer when the chat has no file: laid out as it is, with no writer', async () => {
    const harness = buildHarness();
    harness.say(MessageRole.ASSISTANT, '# Plan\n\nBuy bread.');

    const outcome = await harness.send(
      'pdf',
      reading({ action: FileAction.CONVERT, outputFormats: ['pdf'] }),
    );

    expect(harness.generate.mock.calls.at(0)?.at(0)).toMatchObject({
      content: '# Plan\n\nBuy bread.',
      format: 'PDF',
      reservationId: 'slot-1',
    });
    expect(replyOf(outcome).response.fileGenerationId).toBe('generation-1');
    expect(harness.settleFeature).not.toHaveBeenCalled();
  });

  it('never takes a file notice for the answer the user wants', async () => {
    const harness = after('photo.jpg');
    await harness.send('png', reading({ action: FileAction.CONVERT, outputFormats: ['png'] }));

    await harness.send(
      'docx',
      reading({ action: FileAction.CONVERT, sources: ['THREAD'], outputFormats: ['docx'] }),
    );

    // The only real answer is "Got it."; the notice about the PNG is not content.
    expect(harness.generate.mock.calls.at(0)?.at(0)).toMatchObject({ content: 'Got it.' });
  });
});

describe('one short question, and going on from its answer', () => {
  it('asks for the type, then finishes with the typed type and no second reading', async () => {
    const harness = after('scan.jpg');
    const asked = await harness.send('convert it', reading({ action: FileAction.CONVERT }));
    expect(replyOf(asked).response.content).toBe(FILE_TURN_REPLIES.en.askFormat);
    expect(harness.transform).not.toHaveBeenCalled();

    await harness.send('pdf', null);

    expect(jobOf(harness)).toMatchObject({
      sources: [{ fileId: 'up-1' }],
      outputFormats: ['pdf'],
    });
  });

  it('keeps the file it found when the second one is asked for', async () => {
    const harness = after('old.docx');
    const asked = await harness.send(
      'compare it',
      reading({ action: FileAction.CONVERT, ops: [{ type: FileOpType.COMPARE }] }),
    );
    expect(replyOf(asked).response.content).toBe(FILE_TURN_REPLIES.en.askTwo);
    harness.stored.set('up-2', file('up-2', 'new.docx'));

    await harness.send('here', null, { fileIds: ['up-2'] });

    expect(jobOf(harness)?.sources).toEqual([{ fileId: 'up-1' }, { fileId: 'up-2' }]);
  });

  it('takes the number of an offered type', async () => {
    const harness = after('photo.png');
    await harness.send(
      'change the type',
      reading({
        action: FileAction.ASK,
        sources: ['FILE1'],
        ambiguity: { missing: FileMissing.FORMAT, choices: ['jpg', 'webp'] },
      }),
    );

    await harness.send('2', null);

    expect(jobOf(harness)?.outputFormats).toEqual(['webp']);
  });

  it('asks which file when there is none, then takes the one that is sent', async () => {
    const harness = buildHarness();
    const intent = reading({ action: FileAction.CONVERT, outputFormats: ['png'] });
    const asked = await harness.send('turn it into png', intent);
    expect(replyOf(asked).response.content).toBe(FILE_TURN_REPLIES.en.askSource);

    harness.stored.set('up-9', file('up-9', 'cat.jpg'));
    await harness.send('this one', null, { fileIds: ['up-9'] });

    expect(jobOf(harness)).toMatchObject({ sources: [{ fileId: 'up-9' }], outputFormats: ['png'] });
  });

  it('keeps the first request when the answer is a sentence routing has to read', async () => {
    const harness = buildHarness();
    await harness.send(
      'make me a file',
      reading({
        action: FileAction.ASK,
        ambiguity: { missing: FileMissing.CONTENT, choices: [] },
      }),
    );

    const outcome = await harness.send(
      'a packing list for the beach',
      reading({ action: FileAction.CREATE, outputFormats: ['docx'] }),
    );

    expect(outcome).toMatchObject({
      kind: FileTurnOutcomeKind.WORK,
      work: { format: 'DOCX', request: 'make me a file\na packing list for the beach' },
    });
  });

  it('does not ask what to change twice', async () => {
    const harness = after('clip.mp4');
    const vague = reading({ action: FileAction.EDIT, outputFormats: ['same'] });

    const first = await harness.send('fix the video', vague);
    const second = await harness.send('just make it better', vague);

    expect(replyOf(first).response.content).toBe(FILE_TURN_REPLIES.en.askValue);
    expect(replyOf(second).response.content).toBe(FILE_TURN_REPLIES.en.badEdit);
    expect(madeNothing(harness)).toBe(true);
  });

  it('shows routing the question that is open, with names and never ids or keys', async () => {
    const harness = after('letter.docx');
    await harness.send('convert it', reading({ action: FileAction.CONVERT }));
    harness.say(MessageRole.USER, 'https://example.com/a.pdf?token=hidden');

    const manifest = await harness.refs.manifest(USER, harness.rows);

    expect(manifest.items.map(({ handle, name }) => [handle, name])).toEqual([
      ['LINK1', 'example.com/a.pdf'],
      ['FILE1', 'letter.docx'],
    ]);
    expect(manifest.pendingQuestion).toContain('convert it');
    expect(JSON.stringify(manifest)).not.toMatch(/up-1|hidden/u);
  });
});

describe('defaults are chosen and said', () => {
  it('writes a PDF when a new file has no type', async () => {
    const harness = buildHarness();

    const outcome = await harness.send(
      'make a file about sleep',
      reading({ action: FileAction.CREATE }),
    );

    expect(outcome).toMatchObject({
      kind: FileTurnOutcomeKind.WORK,
      work: {
        format: 'PDF',
        notes: [FILE_TURN_REPLIES.en.defaultFormat.replace('{format}', 'PDF')],
      },
    });
  });

  it('joins several photos into one PDF and says so', async () => {
    const harness = buildHarness([file('a', 'a.jpg'), file('b', 'b.jpg')]);

    const outcome = await harness.send(
      'pdf',
      reading({ action: FileAction.CONVERT, outputFormats: ['pdf'] }),
      { fileIds: ['a', 'b'] },
    );

    expect(jobOf(harness)?.ops).toEqual([{ type: FileOpType.MERGE }]);
    expect(replyOf(outcome).response.content).toContain(FILE_TURN_REPLIES.en.oneFile);
  });

  it('makes several types in one go', async () => {
    const harness = after('photo.png');

    await harness.send(
      'jpg and webp',
      reading({ action: FileAction.CONVERT, outputFormats: ['jpg', 'webp'] }),
    );

    expect(harness.transform).toHaveBeenCalledOnce();
    expect(jobOf(harness)?.outputFormats).toEqual(['jpg', 'webp']);
  });

  it('says what it could not make and offers the nearest type first', async () => {
    const harness = buildHarness();

    const outcome = await harness.send(
      'an odp about recycling',
      reading({ action: FileAction.CREATE, outputFormats: ['odp'] }),
    );

    const { content } = replyOf(outcome).response;
    expect(content).toContain(FILE_TURN_REPLIES.en.unsupportedNew.replace('{format}', 'ODP'));
    expect(content).toContain('I can make: PPTX');
    expect(madeNothing(harness)).toBe(true);
  });
});

describe('nothing is claimed or charged without a file', () => {
  it.each([
    [FileErrorCode.PLAN_LIMIT, 'planLimit'],
    [FileErrorCode.BUSY, 'busy'],
    [FileErrorCode.TIMEOUT, 'timeout'],
    [FileErrorCode.ENGINE_UNAVAILABLE, 'unavailable'],
  ] as const)('%s is said in words', async (jobError, key) => {
    const harness = after('photo.jpg', { jobError });

    const outcome = await harness.send(
      'صورة png',
      reading({ action: FileAction.CONVERT, outputFormats: ['png'], language: 'ar' }),
    );

    const { response, metadata } = replyOf(outcome);
    expect(response.content).toBe(FILE_TURN_REPLIES.ar[key]);
    expect(metadata['deliveredFileIds']).toBeUndefined();
    expect(metadata['fileTransform']).toMatchObject({ results: [{ ok: false }] });
    // file-service holds this allowance; chat neither takes nor gives it back.
    expect(harness.reserveFeature).not.toHaveBeenCalled();
  });

  it('names a slot by the message and the run, so a repeat cannot take two', async () => {
    const harness = after('notes.md');
    const epub = reading({ action: FileAction.CONVERT, outputFormats: ['epub'] });

    await harness.send('epub', epub, { metadata: { fileRunCounter: 2 } });

    const row = harness.rows.at(-2)?.id ?? 'none';
    const [user, feature, key] = harness.reserveFeature.mock.calls.at(0) ?? [];
    expect([user, feature]).toEqual([USER, 'FILE_TRANSFORM']);
    expect(String(key)).toContain(row);
    expect(String(key)).toMatch(/2$/u);
  });

  it.each(['RESERVED', 'CONSUMED'] as const)(
    'answers a repeat of a %s slot with the file it already has',
    async (existing) => {
      const harness = after('notes.md', { existing, madeEarlier: 'gen-before' });

      const outcome = await harness.send(
        'epub',
        reading({ action: FileAction.CONVERT, outputFormats: ['epub'] }),
      );

      expect(harness.generate).not.toHaveBeenCalled();
      expect(harness.settleFeature).not.toHaveBeenCalled();
      expect(replyOf(outcome).response.fileGenerationId).toBe('gen-before');
    },
  );

  it('waits for a run that is still at it, and says so when its counted file is gone', async () => {
    const epub = reading({ action: FileAction.CONVERT, outputFormats: ['epub'] });
    const running = after('notes.md', { existing: 'RESERVED' });
    const gone = after('notes.md', { existing: 'CONSUMED' });

    await expect(running.send('epub', epub)).rejects.toBeInstanceOf(FileStillRunningError);
    const outcome = await gone.send('epub', epub);

    expect(running.generate).not.toHaveBeenCalled();
    expect(gone.generate).not.toHaveBeenCalled();
    expect(replyOf(outcome).response.content).toBe(FILE_TURN_REPLIES.en.notFinished);
  });

  it('stops at the plan limit before any work', async () => {
    const harness = after('notes.md', { allowed: false });

    const outcome = await harness.send(
      'epub',
      reading({ action: FileAction.CONVERT, outputFormats: ['epub'] }),
    );

    expect(harness.generate).not.toHaveBeenCalled();
    expect(replyOf(outcome).response.fileLimit).toMatchObject({ used: 3, limit: 3 });
  });

  it('says a refusal in the user language and starts nothing', async () => {
    const harness = buildHarness();

    const outcome = await harness.send(
      'einen gefälschten Ausweis bitte',
      reading({ action: FileAction.REFUSE, refusal: FileRefusal.FRAUD, language: 'de' }),
    );

    expect(replyOf(outcome).response.content).toBe(FILE_TURN_REPLIES.de.refused);
    expect(madeNothing(harness)).toBe(true);
  });

  it.each([
    ['uk', 'перетвори це'],
    ['ur', 'اسے تبدیل کریں'],
  ])('answers %s, which it has no sentences for, in English', async (language, words) => {
    const harness = after('letter.docx');

    const outcome = await harness.send(words, reading({ action: FileAction.CONVERT, language }));

    // Never in a neighbouring language that shares its letters.
    expect(replyOf(outcome).response.content).toBe(FILE_TURN_REPLIES.en.askFormat);
  });
});
