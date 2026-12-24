import { FileAction, FileFormat, type FileIntent } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { type ChatMessage, MessageRole } from '../../../generated/prisma';
import { earlierSources } from '../../chat-messages/utilities/link-file-source.utility';
import { FileTurnOutcomeKind } from '../enums/file-turn-outcome-kind.enum';
import { buildHarness } from './support/file-turn.harness';

const convertTo = (format: FileFormat): FileIntent => ({
  action: FileAction.CONVERT,
  sources: [],
  outputFormats: [format],
  ops: [],
  ambiguity: null,
  refusal: null,
  language: 'en',
  confidence: 0.9,
});

/** What the chat stores with media it made, by a picked model or by a tool of the chat model. */
const MADE: readonly [string, object][] = [
  ['a video of a video model', { type: 'video_generation', generationId: 'media-1' }],
  [
    'a video card under a reply',
    { mediaGenerations: [{ kind: 'video', id: 'media-1', status: 'completed', prompt: 'waves' }] },
  ],
  [
    'a sound card under a reply',
    { mediaGenerations: [{ kind: 'audio', id: 'media-1', status: 'completed', prompt: 'hello' }] },
  ],
];

describe('media this chat made is a file the next message can work on', () => {
  it.each(MADE)('"make that an mp3" after %s', async (_name, metadata) => {
    const chat = buildHarness([
      { fileId: 'media-1', filename: 'clip.mp4', mimeType: 'video/mp4', sizeBytes: 1_000 },
    ]);
    chat.say(MessageRole.USER, 'make a short clip of waves');
    chat.say(MessageRole.ASSISTANT, 'Here it is.', metadata);

    const outcome = await chat.send('make that an mp3', convertTo(FileFormat.MP3));

    expect(outcome.kind).toBe(FileTurnOutcomeKind.REPLY);
    expect(chat.transform).toHaveBeenCalledTimes(1);
    expect(chat.transform.mock.calls[0]?.[0]).toMatchObject({
      sources: [{ fileId: 'media-1' }],
      outputFormats: [FileFormat.MP3],
    });
  });

  it('is found by the step that runs without a reading too', () => {
    const row = (role: MessageRole, metadata: object | null): ChatMessage =>
      ({ role, content: '', metadata }) as unknown as ChatMessage;
    const latest = row(MessageRole.USER, null);
    const made = row(MessageRole.ASSISTANT, { type: 'video_generation', generationId: 'v1' });

    expect(earlierSources([made, latest], latest)).toEqual({
      generation: { kind: 'video', id: 'v1' },
      fromEarlier: true,
    });
  });
});
