import type { AssembledContext } from '../../types/context.types';
import { readRunCarriers } from '../runtime-v2-run-carriers.utility';
import {
  runtimeLinkText,
  runtimeOutsideMetaPart,
  withRuntimeFileNotes,
} from '../runtime-v2-outside-reading.utility';

const LINK = 'summarise https://youtu.be/abc';

describe('outside reading of an agent run', () => {
  const stored = { readOnly: true, outsideReading: true, clientIntent: LINK };
  const textOf = (metadata: Record<string, unknown>): string | undefined =>
    runtimeLinkText(metadata, readRunCarriers({ metadata }));

  it('reads the typed link of a read-only run whose client asks before changes', () => {
    expect(textOf(stored)).toBe(LINK);
  });

  it.each([
    ['a run that can write', { outsideReading: true, clientIntent: LINK }],
    ['a client that did not declare it', { readOnly: true, clientIntent: LINK }],
    ['a sub-agent, whose task a model wrote', { ...stored, parentThreadId: 'thread-1' }],
    ['a composed prompt with no typed words', { readOnly: true, outsideReading: true }],
    ['a file name that looks like a domain', { ...stored, clientIntent: 'open index.ts' }],
  ])('reads nothing for %s', (_name, metadata) => {
    expect(textOf(metadata)).toBeUndefined();
  });

  const context = {
    fileContents: [{ id: 'f1', extractedText: 'cut' }],
    oversizedFiles: [{ fileId: 'f1' }],
  } as unknown as AssembledContext;

  it('puts the notes in the place of the file and marks the answer', () => {
    const noted = withRuntimeFileNotes(
      context,
      readRunCarriers({
        metadata: { runtimeFileNotes: { f1: 'notes', f2: 7 } },
      }).fileNotes,
    );

    expect(noted.fileContents[0]?.extractedText).toBe('notes');
    expect(noted.oversizedFiles).toEqual([]);
    expect(runtimeOutsideMetaPart(noted)).toEqual({ outsideTextUsed: true });
  });

  it('leaves a context with no notes and no link unmarked and untouched', () => {
    expect(withRuntimeFileNotes(context, undefined)).toBe(context);
    expect(runtimeOutsideMetaPart(context)).toEqual({});
  });

  it('marks an answer built with a link the conversation carries', () => {
    expect(runtimeOutsideMetaPart({ ...context, mediaLinkEvidence: 'transcript' })).toEqual({
      outsideTextUsed: true,
    });
  });
});
