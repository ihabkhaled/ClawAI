import { describe, expect, it } from 'vitest';

import { LiveModelChainDirection, LiveModelChainKind } from '@/enums/live-model-chain.enum';
import {
  liveModelChainAdd,
  liveModelChainMove,
  liveModelChainRemove,
} from '@/utilities/live-model-chain.utility';

const a = { connector: 'OLLAMA', model: 'gemma4:31b', style: 'OLLAMA' };
const b = { connector: 'OLLAMA', model: 'deepseek-v4.1-flash', style: 'OLLAMA' };
const c = { connector: 'GEMINI', model: 'gemini-3.1-flash-lite', style: 'OPENAI_COMPAT' };

describe('chain edits', () => {
  it('moves a row up and down, and ignores a move past either end', () => {
    expect(liveModelChainMove([a, b, c], 1, LiveModelChainDirection.UP)).toEqual([b, a, c]);
    expect(liveModelChainMove([a, b, c], 1, LiveModelChainDirection.DOWN)).toEqual([a, c, b]);
    const chain = [a, b];
    expect(liveModelChainMove(chain, 0, LiveModelChainDirection.UP)).toBe(chain);
    expect(liveModelChainMove(chain, 1, LiveModelChainDirection.DOWN)).toBe(chain);
  });

  it('removes a row but never the last one', () => {
    expect(liveModelChainRemove(LiveModelChainKind.SUMMARY, [a, b, c], 1)).toEqual([a, c]);
    expect(liveModelChainRemove(LiveModelChainKind.COUNCIL, [a], 0)).toEqual([a]);
  });

  it('adds a copy of the last row up to the maximum (main 5, council 3)', () => {
    expect(liveModelChainAdd(LiveModelChainKind.COUNCIL, [a, c])).toEqual([a, c, c]);
    expect(liveModelChainAdd(LiveModelChainKind.COUNCIL, [a, b, c])).toEqual([a, b, c]);
    const four = [a, b, c, a];
    expect(liveModelChainAdd(LiveModelChainKind.SUMMARY, four)).toHaveLength(5);
    expect(liveModelChainAdd(LiveModelChainKind.SUMMARY, [...four, b])).toHaveLength(5);
  });
});
