import { trimChars } from '../../../../common/utilities/trim-chars.utility';
import { LOCAL_TOOL_NAME_MAX } from '../../constants/mcp.constants';
import { toLocalToolName } from '../to-local-tool-name.utility';

/** toLocalToolName before 2026-11-29, with its regex trim, as the parity oracle. */
function oldToLocalToolName(remoteName: string): string | null {
  const folded = remoteName
    .toLowerCase()
    .replaceAll(/[^a-z0-9_]/g, '_')
    .replaceAll(/_+/g, '_')
    .slice(0, LOCAL_TOOL_NAME_MAX)
    .replaceAll(/^_+|_+$/g, '');
  return folded === '' ? null : folded;
}

function rng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 4_294_967_296;
  };
}

const PIECES = ['_', '__', '-', '.', 'a', 'Z', '9', ' ', 'é', 'Git', 'create', ':', '/', 'x'];

function sample(random: () => number, maxPieces: number): string {
  const length = Math.floor(random() * (maxPieces + 1));
  return Array.from({ length }, () => PIECES[Math.floor(random() * PIECES.length)] ?? '').join('');
}

describe('toLocalToolName without the regex trim', () => {
  it('answers as before on 20,000 server tool names, short and past the 40-character cut', () => {
    const random = rng(1129);
    for (let index = 0; index < 20_000; index += 1) {
      const name = sample(random, index % 2 === 0 ? 8 : 40);
      expect({ name, local: toLocalToolName(name) }).toEqual({
        name,
        local: oldToLocalToolName(name),
      });
    }
  });

  it('trimChars equals the regex trim on 20,000 strings', () => {
    const random = rng(29);
    for (let index = 0; index < 20_000; index += 1) {
      const text = sample(random, 12);
      expect(trimChars(text, '_')).toBe(text.replaceAll(/^_+|_+$/g, ''));
    }
  });

  it('stays linear on 200,000 underscores between two letters', () => {
    const hostile = `a${'_'.repeat(200_000)}b`;
    const started = performance.now();
    expect(trimChars(hostile, '_')).toBe(hostile);
    expect(toLocalToolName(hostile)).toBe('a_b');
    expect(performance.now() - started).toBeLessThan(500);
  });
});
