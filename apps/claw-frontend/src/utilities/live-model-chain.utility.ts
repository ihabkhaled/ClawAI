import {
  LIVE_COUNCIL_DEFAULT_CHAIN,
  LIVE_MODEL_CHAIN_EDITORS,
} from '@/constants/live-model-chain.constants';
import { LiveModelChainKind } from '@/enums/live-model-chain.enum';
import type { LiveModelChainDirection } from '@/enums/live-model-chain.enum';
import type { LiveModelChains, LiveModelRef, LivePolicyConfig } from '@/types/live-admin.types';

/** The three chains of a stored version; one without a council gets the server's default agent. */
export function liveModelChainsFromConfig(config: LivePolicyConfig): LiveModelChains {
  return {
    [LiveModelChainKind.SUMMARY]: config.summaryModelChain.map((ref) => ({ ...ref })),
    [LiveModelChainKind.VISION]: config.visionModelChain.map((ref) => ({ ...ref })),
    [LiveModelChainKind.COUNCIL]: (config.councilModelChain ?? LIVE_COUNCIL_DEFAULT_CHAIN).map(
      (ref) => ({ ...ref }),
    ),
  };
}

function editorFor(kind: LiveModelChainKind): { min: number; max: number } {
  return LIVE_MODEL_CHAIN_EDITORS.find((editor) => editor.kind === kind) ?? { min: 1, max: 1 };
}

/** The first chain whose length the server would refuse, else null. */
export function liveInvalidModelChain(chains: LiveModelChains): LiveModelChainKind | null {
  for (const editor of LIVE_MODEL_CHAIN_EDITORS) {
    const length = chains[editor.kind].length;
    if (length < editor.min || length > editor.max) {
      return editor.kind;
    }
  }
  return null;
}

export function liveModelChainSet(
  chain: LiveModelRef[],
  index: number,
  ref: LiveModelRef,
): LiveModelRef[] {
  return chain.map((current, position) => (position === index ? ref : current));
}

/** Swaps a row with its neighbour; a move past either end changes nothing. */
export function liveModelChainMove(
  chain: LiveModelRef[],
  index: number,
  direction: LiveModelChainDirection,
): LiveModelRef[] {
  const target = index + direction;
  const from = chain[index];
  const to = chain[target];
  if (from === undefined || to === undefined) {
    return chain;
  }
  const next = [...chain];
  next[index] = to;
  next[target] = from;
  return next;
}

/** Removes a row, never below the chain's minimum. */
export function liveModelChainRemove(
  kind: LiveModelChainKind,
  chain: LiveModelRef[],
  index: number,
): LiveModelRef[] {
  if (chain.length <= editorFor(kind).min) {
    return chain;
  }
  return chain.filter((_ref, position) => position !== index);
}

/** Adds a row (a copy of the last one, for the admin to change), never above the maximum. */
export function liveModelChainAdd(kind: LiveModelChainKind, chain: LiveModelRef[]): LiveModelRef[] {
  const last = chain.at(-1) ?? LIVE_COUNCIL_DEFAULT_CHAIN[0];
  if (chain.length >= editorFor(kind).max || last === undefined) {
    return chain;
  }
  return [...chain, { ...last }];
}
