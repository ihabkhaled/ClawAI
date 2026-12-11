import {
  IMAGE_OBSERVATION_STORED_MAX_CHARS,
  IMAGE_OBSERVATIONS_STORED_MAX_IMAGES,
  VIDEO_OBSERVATIONS_STORED_MAX_FRAMES,
} from '../../constants/attachment-awareness.constants';
import type { StoredImageObservation } from '../../types/attachment-memory.types';
import {
  attachmentMemoryContextFields,
  attachmentMemoryMetaPart,
  laneAttachmentMemory,
  rememberedImageObservations,
  responseAttachmentMemory,
} from '../attachment-memory.utility';

const image = (fileId: string, text = 'a red square'): StoredImageObservation => ({
  fileId,
  filename: `${fileId}.png`,
  helperProvider: 'GEMINI',
  helperModel: 'gemini-2.5-flash',
  text,
});

const frames = (count: number): { timestampMs: number; text: string }[] =>
  Array.from({ length: count }, (_value, index) => ({ timestampMs: index, text: 'a street' }));

const answer = (images: unknown, role = 'ASSISTANT'): { role: string; metadata: unknown } => ({
  role,
  metadata: { imageObservations: images },
});

describe('laneAttachmentMemory', () => {
  it("saves this turn's descriptions, never a file carried from an earlier turn", () => {
    expect(laneAttachmentMemory({ derivedImages: [image('new'), image('old')] }, ['old'])).toEqual({
      imageObservations: [image('new')],
    });
  });

  it('bounds the number of images and the length of each', () => {
    const many = Array.from({ length: IMAGE_OBSERVATIONS_STORED_MAX_IMAGES + 3 }, (_v, index) =>
      image(`i${String(index)}`, 'y'.repeat(IMAGE_OBSERVATION_STORED_MAX_CHARS + 100)),
    );

    const stored = laneAttachmentMemory({ derivedImages: many }).imageObservations;

    expect(stored).toHaveLength(IMAGE_OBSERVATIONS_STORED_MAX_IMAGES);
    expect(stored?.[0]?.text).toHaveLength(IMAGE_OBSERVATION_STORED_MAX_CHARS);
  });

  it('is empty when the helper described nothing, or the window fit emptied the text', () => {
    expect(laneAttachmentMemory({})).toEqual({});
    expect(laneAttachmentMemory({ derivedImages: [image('a', '  ')] })).toEqual({});
  });
});

describe('attachmentMemoryMetaPart', () => {
  it('merges every call of a turn, keeping the fullest copy of each file', () => {
    const merged = attachmentMemoryMetaPart([
      { imageObservations: [image('a', 'short')] },
      {},
      {
        imageObservations: [image('a', 'short and then much more'), image('b')],
        videoObservations: [{ fileId: 'v', frames: frames(2) }],
      },
      { videoObservations: [{ fileId: 'v', frames: frames(1) }] },
    ]);

    expect(merged.imageObservations).toEqual([image('a', 'short and then much more'), image('b')]);
    expect(merged.videoObservations).toEqual([{ fileId: 'v', frames: frames(2) }]);
  });

  it('keeps the frame cap across videos described by different calls', () => {
    const merged = attachmentMemoryMetaPart([
      { videoObservations: [{ fileId: 'a', frames: frames(8) }] },
      { videoObservations: [{ fileId: 'b', frames: frames(8) }] },
    ]);

    expect(merged.videoObservations?.map((video) => video.frames.length)).toEqual([
      8,
      VIDEO_OBSERVATIONS_STORED_MAX_FRAMES - 8,
    ]);
  });

  it('stores nothing for a turn with no attachment', () => {
    expect(attachmentMemoryMetaPart(undefined)).toEqual({});
    expect(attachmentMemoryMetaPart([])).toEqual({});
  });
});

describe('responseAttachmentMemory', () => {
  it('copies only the two memory fields', () => {
    const response = { content: 'x', imageObservations: [image('a')] };

    expect(responseAttachmentMemory(response)).toEqual({ imageObservations: [image('a')] });
  });
});

describe('rememberedImageObservations', () => {
  it('reads the newest saved description of the files asked for', () => {
    const messages = [
      answer([image('a', 'old words'), image('b')]),
      answer([image('a', 'new words')]),
    ];

    const remembered = rememberedImageObservations(messages, ['a', 'b']);

    expect(remembered.find((found) => found.fileId === 'a')?.text).toBe('new words');
    expect(remembered).toHaveLength(2);
  });

  it('ignores files not asked for, user rows and any other shape', () => {
    const messages = [
      answer([image('a')], 'USER'),
      answer('not a list'),
      answer([null, 4, { fileId: 'a' }, { ...image('a'), text: '' }]),
      { role: 'ASSISTANT', metadata: null },
      answer([image('other')]),
    ];

    expect(rememberedImageObservations(messages, ['a'])).toEqual([]);
  });

  it('cuts an over-long stored text', () => {
    const long = image('a', 'z'.repeat(IMAGE_OBSERVATION_STORED_MAX_CHARS * 3));

    expect(rememberedImageObservations([answer([long])], ['a'])[0]?.text).toHaveLength(
      IMAGE_OBSERVATION_STORED_MAX_CHARS,
    );
  });
});

describe('attachmentMemoryContextFields', () => {
  it('adds nothing to a turn without files', () => {
    expect(attachmentMemoryContextFields([answer([image('a')])], 0, [])).toEqual({});
  });

  it('opens an empty log and carries what was saved for the earlier files', () => {
    expect(attachmentMemoryContextFields([answer([image('a')])], 1, ['a'])).toEqual({
      attachmentMemory: [],
      rememberedImages: [image('a')],
    });
    expect(attachmentMemoryContextFields([], 1, [])).toEqual({ attachmentMemory: [] });
  });
});

describe('a cut that would split an emoji', () => {
  const split = `${'a'.repeat(IMAGE_OBSERVATION_STORED_MAX_CHARS - 1)}\u{1F600} tail`;

  it('drops the half character, so Postgres can save the answer', () => {
    const stored = laneAttachmentMemory({ derivedImages: [image('a', split)] }).imageObservations;

    expect(stored?.[0]?.text).toBe('a'.repeat(IMAGE_OBSERVATION_STORED_MAX_CHARS - 1));
  });

  it('does the same when reading a stored text back', () => {
    expect(rememberedImageObservations([answer([image('a', split)])], ['a'])[0]?.text).toBe(
      'a'.repeat(IMAGE_OBSERVATION_STORED_MAX_CHARS - 1),
    );
  });
});
