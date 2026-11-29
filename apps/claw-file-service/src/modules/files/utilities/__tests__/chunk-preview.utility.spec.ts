import { CHUNK_PREVIEW_MAX_CHARS } from '../../constants/chunk-preview.constants';
import { toChunkPreview } from '../chunk-preview.utility';

const chunk = (chunkIndex: number, chars: number) => ({
  id: `c-${String(chunkIndex)}`,
  fileId: 'f',
  chunkIndex,
  content: 'x'.repeat(chars),
  createdAt: new Date(0),
});

describe('toChunkPreview', () => {
  it('passes small files through unchanged', () => {
    const chunks = [chunk(0, 10), chunk(1, 20)];
    expect(toChunkPreview(chunks)).toEqual(chunks);
  });

  // A 50 MB text file is one 50 MB chunk: the viewer would freeze a phone.
  it('cuts at the cap, marks the cut piece and drops the rest', () => {
    const shown = toChunkPreview([
      chunk(0, CHUNK_PREVIEW_MAX_CHARS - 5),
      chunk(1, 100),
      chunk(2, 100),
    ]);
    expect(shown.map((piece) => [piece.chunkIndex, piece.content.length, piece.truncated])).toEqual(
      [
        [0, CHUNK_PREVIEW_MAX_CHARS - 5, undefined],
        [1, 5, true],
      ],
    );
  });

  it('marks the last kept piece when later pieces are dropped on an exact boundary', () => {
    const shown = toChunkPreview([chunk(0, CHUNK_PREVIEW_MAX_CHARS), chunk(1, 1)]);
    expect(shown).toHaveLength(1);
    expect(shown[0]?.truncated).toBe(true);
  });
});
