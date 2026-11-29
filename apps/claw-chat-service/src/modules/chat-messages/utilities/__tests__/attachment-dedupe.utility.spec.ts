import type { FileContentResponse } from '../../types/context.types';
import { dedupeAttachments } from '../attachment-dedupe.utility';

const file = (
  id: string,
  filename: string,
  content: string | null,
  text = '',
): FileContentResponse => ({
  id,
  filename,
  mimeType: 'video/mp4',
  content,
  extractedText: text,
});

describe('dedupeAttachments', () => {
  it('merges the same file attached twice and counts it for this turn', () => {
    const result = dedupeAttachments(
      [
        file('1', 'trial.mp4', 'AAAA'),
        file('2', 'trial.mp4', 'AAAA'),
        file('3', 'trial.mp4', 'BBBB'),
      ],
      [file('4', 'trial.mp4', 'AAAA'), file('5', 'other.mp4', 'AAAA')],
    );
    expect(result.current.map((f) => f.id)).toEqual(['1', '3']);
    // An earlier copy of a current file goes; the same bytes under another name stay.
    expect(result.earlier.map((f) => f.id)).toEqual(['5']);
    expect(result.currentDropped).toBe(1);
  });

  it('compares name and text without bytes, and never merges files it cannot compare', () => {
    const result = dedupeAttachments(
      [
        file('1', 'a.mp4', null, 'same words'),
        file('2', 'a.mp4', null, 'same words'),
        file('3', 'b.mp4', null, ''),
        file('4', 'b.mp4', null, ''),
      ],
      [],
    );
    expect(result.current.map((f) => f.id)).toEqual(['1', '3', '4']);
    expect(result.currentDropped).toBe(1);
  });
});
