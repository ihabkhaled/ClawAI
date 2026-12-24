import { setImmediate as nextTurn } from 'node:timers/promises';

const SLICE = 65_536; // invariant(math): work done in one turn of the host's event loop
const SPACE_SEARCH = 1_024; // invariant(math): how far past a slice a space is looked for

/** Lets the host serve requests and timers between two pieces of work; throws once the time is up. */
export async function yieldTurn(signal: AbortSignal | undefined): Promise<void> {
  await nextTurn();
  signal?.throwIfAborted();
}

/** Ends on a space when one is near, so no word or character is read in two halves. */
function sliceEnd(text: string, from: number): number {
  const end = from + SLICE;
  if (end >= text.length) {
    return text.length;
  }
  const space = text.slice(end, end + SPACE_SEARCH).search(/\s/u);
  if (space !== -1) {
    return end + space;
  }
  // Never between the two halves of one character.
  return (text.codePointAt(end - 1) ?? 0) > 0xff_ff ? end + 1 : end;
}

/** The text piece by piece, one turn of the event loop each. */
export async function* textSlices(
  text: string,
  signal: AbortSignal | undefined,
): AsyncGenerator<string> {
  for (let from = 0; from < text.length;) {
    await yieldTurn(signal);
    const end = sliceEnd(text, from);
    yield text.slice(from, end);
    from = end;
  }
}

/** The bytes piece by piece, one turn of the event loop each. */
export async function* byteSlices(
  bytes: Buffer,
  signal: AbortSignal | undefined,
): AsyncGenerator<Buffer> {
  for (let from = 0; from < bytes.length; from += SLICE) {
    await yieldTurn(signal);
    yield bytes.subarray(from, from + SLICE);
  }
}
