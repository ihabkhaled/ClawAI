// Links to platforms: every link, type and trim that was asked, or a word about what is left out
// (review chat-behaviour 12).

import { FileAction, FileOpType } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { FILE_TURN_REPLIES } from '../constants/file-turn-replies.constants';
import type { PlatformMediaAnswer } from '../types/platform-media.types';
import {
  buildHarness,
  file,
  type Harness,
  jobOf,
  madeNothing,
  reading,
  replyOf,
} from './support/file-turn.harness';

const links = (count: number): string[] =>
  Array.from(
    { length: count },
    (_, index) => `https://www.youtube.com/watch?v=video0000${String(index)}`,
  );
const [ONE = '', TWO = ''] = links(2);

const chatWith = (answer?: (call: number) => PlatformMediaAnswer): Harness => {
  const chat = buildHarness();
  let call = 0;
  chat.media.mockImplementation(async ({ format }) => {
    call += 1;
    const id = `media-${String(call)}`;
    chat.stored.set(id, file(id, `${id}.${format}`));
    return (
      answer?.(call) ?? {
        ok: true,
        fileId: id,
        format,
        durationSeconds: 20,
        bytes: 5,
        summarySource: null,
      }
    );
  });
  return chat;
};
const fetched = (chat: Harness): string[] =>
  chat.media.mock.calls.map(([{ url, format }]) => `${format} ${url}`);

describe('files from platform links', () => {
  it('asks about rights once and hands back every link in every type', async () => {
    const chat = chatWith();
    const wants = reading({
      action: FileAction.FETCH,
      sources: ['LINK1', 'LINK2'],
      outputFormats: ['mp3', 'mp4'],
    });
    const question = await chat.send(`${ONE} ${TWO} mp3 and mp4`, wants);
    expect(replyOf(question).response.content).toContain('MP3, MP4');
    expect(madeNothing(chat)).toBe(true);

    const outcome = await chat.send('yes', null);

    expect(fetched(chat).sort()).toEqual(
      [`mp3 ${ONE}`, `mp3 ${TWO}`, `mp4 ${ONE}`, `mp4 ${TWO}`].sort(),
    );
    expect(replyOf(outcome).metadata['deliveredFileIds']).toHaveLength(4);

    // Said once in this chat is enough.
    await chat.send(`${ONE} mp3`, { ...wants, sources: ['LINK1'], outputFormats: ['mp3'] });
    expect(chat.media).toHaveBeenCalledTimes(5);
  });

  it('cuts the part that was asked for', async () => {
    const chat = chatWith();
    const trim = { type: FileOpType.TRIM as const, startSec: 10, endSec: 20 };
    await chat.send(
      `${ONE} mp3 from 0:10 to 0:20`,
      reading({
        action: FileAction.FETCH,
        sources: ['LINK1'],
        outputFormats: ['mp3'],
        ops: [trim],
      }),
    );
    const outcome = await chat.send('yes', null);

    expect(fetched(chat)).toEqual([`mp3 ${ONE}`]);
    expect(jobOf(chat)).toMatchObject({
      sources: [{ fileId: 'media-1' }],
      ops: [trim],
      outputFormats: ['mp3'],
    });
    // The cut file, not the whole one.
    expect(replyOf(outcome).metadata['deliveredFileIds']).toEqual(['made-1']);
  });

  it('makes a type the platform step does not have from what it fetched', async () => {
    const chat = chatWith();
    await chat.send(
      `${ONE} as wav`,
      reading({ action: FileAction.CONVERT, sources: ['LINK1'], outputFormats: ['wav'] }),
    );
    await chat.send('yes', null);

    expect(fetched(chat)).toEqual([`mp3 ${ONE}`]);
    expect(jobOf(chat)).toMatchObject({ sources: [{ fileId: 'media-1' }], outputFormats: ['wav'] });
  });

  it('refuses what cannot be made before anything is asked or fetched', async () => {
    const chat = chatWith();
    const outcome = await chat.send(
      `${ONE} as stl`,
      reading({ action: FileAction.CONVERT, sources: ['LINK1'], outputFormats: ['stl'] }),
    );
    expect(replyOf(outcome).response.content).not.toContain(
      FILE_TURN_REPLIES.en.rightsAsk.replace('{format}', 'STL'),
    );
    expect(chat.media).not.toHaveBeenCalled();
  });

  it('names the links over the limit and the one that failed', async () => {
    const chat = chatWith((call) =>
      call === 2 ? { ok: false, code: 'TOO_LONG', message: 'That video is too long.' } : undefined!,
    );
    const many = links(6);
    await chat.send(
      `${many.join(' ')} mp3`,
      reading({
        action: FileAction.FETCH,
        sources: ['LINK1', 'LINK2', 'LINK3', 'LINK4', 'LINK5', 'LINK6'],
        outputFormats: ['mp3'],
      }),
    );
    const outcome = await chat.send('yes', null);
    const { response, metadata } = replyOf(outcome);

    expect(chat.media).toHaveBeenCalledTimes(4);
    expect(metadata['deliveredFileIds']).toHaveLength(3);
    expect(response.content).toContain('That video is too long.');
    const untouched = many.filter((url) => !fetched(chat).includes(`mp3 ${url}`));
    expect(untouched).toHaveLength(2);
    for (const url of untouched) {
      expect(response.content).toContain(url);
    }
  });
});
