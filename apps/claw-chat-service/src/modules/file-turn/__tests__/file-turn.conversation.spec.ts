// Answers to an open question, passwords and pasted text through the real file turn (review
// chat-behaviour 8, 9, 10, 13, 14 and security 3). Every password is made up.

import {
  FileAction,
  FileErrorCode,
  FileFormat,
  type FileIntent,
  FileMissing,
  type FileOp,
  FileOpType,
  FilePasswordMode,
} from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { MessageRole } from '../../../generated/prisma';
import { redactArchiveHistory } from '../../chat-messages/utilities/archive-history.utility';
import { FILE_TURN_REPLIES } from '../constants/file-turn-replies.constants';
import { FileTurnOutcomeKind } from '../enums/file-turn-outcome-kind.enum';
import type { FileTurnOutcome } from '../types/file-turn.types';
import { writerMessages } from '../utilities/writer-brief.utility';
import {
  after,
  buildHarness,
  file,
  type Harness,
  jobOf,
  madeNothing,
  reading,
  replyOf,
} from './support/file-turn.harness';

const VIDEO = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
const said = (outcome: FileTurnOutcome): string => replyOf(outcome).response.content;
const requestOf = (outcome: FileTurnOutcome): string => {
  if (outcome.kind !== FileTurnOutcomeKind.WORK) {
    throw new Error(`expected work, got ${outcome.kind}`);
  }
  return outcome.work.request;
};
const lock = (passwordRef = 'SECRET_1', mode = FilePasswordMode.ADD): FileOp => ({
  type: FileOpType.PASSWORD,
  mode,
  passwordRef,
});
const locked = (format = 'pdf', ...ops: FileOp[]): FileIntent =>
  reading({
    action: FileAction.EDIT,
    outputFormats: [format],
    ops: ops.length > 0 ? ops : [lock()],
  });

describe('the right to copy a video is confirmed by a plain yes only', () => {
  const asked = async (): Promise<Harness> => {
    const chat = buildHarness();
    const fetch = reading({
      action: FileAction.FETCH,
      sources: ['LINK1'],
      outputFormats: ['mp3'],
    });
    const outcome = await chat.send(`${VIDEO} mp3`, fetch);
    expect(said(outcome)).toContain('MP3');
    expect(chat.media).not.toHaveBeenCalled();
    return chat;
  };

  it.each(['yes', 'ok', 'أيوه', 'yes mp3', 'it is mine', 'はい'])(
    '"%s" copies it',
    async (words) => {
      const chat = await asked();
      await chat.send(words, null);
      expect(chat.media).toHaveBeenCalledTimes(1);
      expect(chat.media.mock.calls[0]?.[0]).toMatchObject({ url: VIDEO, rightsConfirmed: true });
    },
  );

  it.each([
    'yes but it is not mine',
    'نعم بس مش ملكي',
    'ok never mind',
    'ok, just summarize it instead',
    'ok what is the capital of France?',
    'yes if it is legal',
  ])('"%s" copies nothing and leaves no confirmed right', async (words) => {
    const chat = await asked();
    await chat.send(words, null);
    expect(chat.media).not.toHaveBeenCalled();
    expect(JSON.stringify(chat.rows.at(-1)?.metadata ?? {})).not.toContain('rightsFor');
  });
});

describe('a question is answered only by an answer', () => {
  const which = async (): Promise<Harness> => {
    const chat = buildHarness([file('dog', 'dog.jpg'), file('report', 'report.docx')]);
    const outcome = await chat.send(
      'turn it into a pdf',
      reading({ action: FileAction.CONVERT, outputFormats: ['pdf'] }),
    );
    expect(outcome.kind).toBe(FileTurnOutcomeKind.REPLY);
    expect(madeNothing(chat)).toBe(true);
    return chat;
  };

  it('a photo with a question of its own is not the file that was asked for', async () => {
    const chat = await which();
    await chat.send('what breed is this dog?', reading({ action: FileAction.ANSWER_ONLY }), {
      fileIds: ['dog'],
    });
    expect(chat.transform).not.toHaveBeenCalled();
  });

  it('a file sent alone is', async () => {
    const chat = await which();
    await chat.send('', null, { fileIds: ['report'] });
    expect(chat.deliver.mock.calls[0]?.[0]).toMatchObject({ fileId: 'report', format: 'pdf' });
  });

  it.each(['not pdf', 'anything but pdf', 'what is pdf?'])('"%s" makes no PDF', async (words) => {
    const chat = after('photo.jpg');
    await chat.send(
      'convert it',
      reading({
        action: FileAction.ASK,
        sources: ['FILE1'],
        ambiguity: { missing: FileMissing.FORMAT, choices: ['PDF', 'PNG'] },
      }),
    );
    await chat.send(words, reading({ action: FileAction.ANSWER_ONLY }));
    expect(chat.transform).not.toHaveBeenCalled();
  });

  const topic = (format: string): FileIntent =>
    reading({
      action: FileAction.CREATE,
      outputFormats: [format],
      ambiguity: { missing: FileMissing.CONTENT, choices: [] },
    });

  it('a new request replaces the open one, and an answer goes on with it', async () => {
    const chat = buildHarness();
    chat.say(MessageRole.USER, 'make me a report');
    await chat.send('a presentation please', { ...topic('pptx'), action: FileAction.ASK });

    const other = await chat.send(
      'forget it, write a rental contract as word',
      reading({ action: FileAction.CREATE, outputFormats: ['docx'] }),
    );
    expect(requestOf(other)).toContain('rental contract');

    const again = buildHarness();
    await again.send('a presentation please', { ...topic('pptx'), action: FileAction.ASK });
    const answer = await again.send(
      'about whales',
      reading({ action: FileAction.CREATE, outputFormats: ['pptx'] }),
    );
    expect(requestOf(answer)).toContain('a presentation please');
    expect(requestOf(answer)).toContain('about whales');
  });
});

describe('a password that locks a file', () => {
  it.each([
    ['put password 4821 on this pdf', '4821'],
    ['protect my pdf with password summer', 'summer'],
    ['اقفل ملف الـ PDF ده بباسورد نور', 'نور'],
  ])('"%s" locks with it and tells no one', async (words, password) => {
    const chat = after('mine.pdf');
    const outcome = await chat.send(words, locked());
    expect(jobOf(chat)).toMatchObject({ ops: [lock()], secrets: { SECRET_1: password } });
    expect(said(outcome)).not.toContain(password);
  });

  it('is added when routing missed it, never made unprotected', async () => {
    const chat = after('mine.docx');
    await chat.send(
      'convert it to pdf and lock it with password 4821',
      reading({ action: FileAction.CONVERT, outputFormats: ['pdf'] }),
    );
    expect(jobOf(chat)).toMatchObject({
      ops: [expect.objectContaining(lock())],
      secrets: { SECRET_1: '4821' },
    });
  });

  it('stays hidden from the writer of the file', async () => {
    const chat = buildHarness();
    const outcome = await chat.send(
      'Write a rental contract as a PDF and protect it with the password Tiger#2024',
      reading({ action: FileAction.CREATE, outputFormats: ['pdf'], ops: [lock()] }),
    );
    expect(requestOf(outcome)).toContain('SECRET_1');
    expect(requestOf(outcome)).not.toContain('Tiger#2024');
  });

  it('is asked for in quotes when the answer could be a remark', async () => {
    const chat = after('mine.pdf');
    await chat.send('lock it', locked());
    const again = await chat.send('correct horse battery staple', null);
    expect(said(again)).toBe(FILE_TURN_REPLIES.en.quotePassword);
    expect(chat.transform).not.toHaveBeenCalled();

    await chat.send('"correct horse battery staple"', null);
    expect(jobOf(chat)).toMatchObject({ secrets: { SECRET_1: 'correct horse battery staple' } });
  });

  it('given first is still known after a question about the other one', async () => {
    const chat = after('mine.pdf');
    const both = locked('pdf', lock('SECRET_1'), lock('SECRET_2', FilePasswordMode.REMOVE));
    await chat.send('this pdf is locked, open it and lock it again with password 4821', both);
    expect(chat.transform).not.toHaveBeenCalled();
    expect(JSON.stringify(chat.rows.at(-1))).not.toContain('4821');

    await chat.send('Old#pass9', null);
    const { secrets = {}, ops = [] } = jobOf(chat) ?? {};
    const valueFor = (mode: FilePasswordMode): string | undefined =>
      ops.flatMap((op) =>
        op.type === FileOpType.PASSWORD && op.mode === mode ? [secrets[op.passwordRef]] : [],
      )[0];
    expect(valueFor(FilePasswordMode.REMOVE)).toBe('Old#pass9');
    expect(valueFor(FilePasswordMode.ADD)).toBe('4821');
  });
});

describe('a password that was wrong', () => {
  it('is asked for again and never becomes the new one', async () => {
    const wrong = {
      format: FileFormat.PDF,
      ok: false as const,
      errorCode: FileErrorCode.WRONG_PASSWORD,
    };
    const chat = after('mine.pdf', { jobs: [[wrong]] });
    const both = locked('pdf', lock('SECRET_1'), lock('SECRET_2', FilePasswordMode.REMOVE));
    await chat.send('this pdf is locked, open it and lock it again with password 4821', both);
    const answers = { metadata: { answersArchivePassword: true } };
    const again = await chat.send('Wrong#pass1', null, answers);
    expect(said(again)).toBe(FILE_TURN_REPLIES.en.wrongPassword);

    await chat.send('Right#pass2', null, answers);
    expect(Object.values(jobOf(chat, 1)?.secrets ?? {}).sort()).toEqual(['4821', 'Right#pass2']);
  });
});

describe('a password the user wants to read in the file', () => {
  it.each([
    ['make a wifi sign pdf, the wifi password is Sunny#2024', 'Sunny#2024'],
    ['اعمل لافتة pdf فيها باسورد الواي فاي 88112233', '88112233'],
  ])('"%s" is printed as written', async (words, password) => {
    const chat = buildHarness();
    const outcome = await chat.send(
      words,
      reading({ action: FileAction.CREATE, outputFormats: ['pdf'] }),
    );
    expect(requestOf(outcome)).toContain(password);
    expect(requestOf(outcome)).not.toContain('SECRET_');
  });

  it('and one that locks it stay apart', async () => {
    const chat = buildHarness();
    const outcome = await chat.send(
      'make a sign pdf with the wifi password Sunny#2024 and lock the file with password Tiger#77',
      reading({ action: FileAction.CREATE, outputFormats: ['pdf'], ops: [lock('SECRET_2')] }),
    );
    const request = requestOf(outcome);
    expect(request).toContain('Sunny#2024');
    expect(request).not.toContain('Tiger#77');
    expect(request).toContain('SECRET_');

    // The writer model reads the chat with exactly that request as the last message.
    const work = outcome.kind === FileTurnOutcomeKind.WORK ? outcome.work : undefined;
    const read = writerMessages(redactArchiveHistory([...chat.rows]), work);
    expect(read.at(-1)?.content).toBe(request);
    expect(JSON.stringify(read)).not.toContain('Tiger#77');
  });

  it('is drawn on the pages as written', async () => {
    const chat = after('mine.pdf');
    await chat.send(
      'add the watermark "wifi password: Sunny#2024" to this pdf',
      locked('pdf', { type: FileOpType.WATERMARK, text: 'wifi password: SECRET_1' }),
    );
    expect(jobOf(chat)).toMatchObject({
      ops: [{ type: FileOpType.WATERMARK, text: 'wifi password: Sunny#2024' }],
    });
  });
});

describe('pasted text', () => {
  const asPdf = reading({ action: FileAction.CONVERT, sources: ['PASTE'], outputFormats: ['pdf'] });
  const letter = 'Dear team:\nthe office moves on 3 May.\n\nTotal: 400\nBye';

  it.each([
    ['first', `Put this in a pdf:\n${letter}`],
    ['last', `${letter}\nmake it a pdf`],
  ])('goes in whole with the request %s', async (_place, words) => {
    const chat = buildHarness();
    const outcome = await chat.send(words, asPdf);
    expect(chat.generate.mock.calls[0]?.[0].content).toBe(letter);
    expect(outcome.kind).toBe(FileTurnOutcomeKind.REPLY);
  });

  it('is found in the message before a bare "as yaml"', async () => {
    const chat = buildHarness();
    chat.say(MessageRole.USER, '{\n"name": "Sara"\n}');
    chat.say(MessageRole.ASSISTANT, 'What should I do with it?');
    await chat.send(
      'as yaml',
      reading({ action: FileAction.CONVERT, sources: ['PASTE'], outputFormats: ['yaml'] }),
    );
    expect(JSON.stringify(chat.transform.mock.calls)).toContain('Sara');
  });

  it('is asked for when there is none', async () => {
    const chat = buildHarness();
    const outcome = await chat.send('make this a pdf', asPdf);
    expect(said(outcome)).toContain(FILE_TURN_REPLIES.en.askContent);
    expect(madeNothing(chat)).toBe(true);
  });
});
