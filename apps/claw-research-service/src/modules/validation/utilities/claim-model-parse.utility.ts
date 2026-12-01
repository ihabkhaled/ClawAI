import {
  CLAIM_MODEL_FENCE_OPEN_PATTERN,
  CLAIM_MODEL_MAX_PAIRS,
} from '../constants/claim-model.constants';
import { ClaimModelVerdict } from '../enums/claim-model-verdict.enum';
import { EvidenceRelation } from '../enums/evidence-relation.enum';
import {
  claimProposalListSchema,
  claimProposalSchema,
  claimVerdictListSchema,
  claimVerdictSchema,
} from '../schemas/claim-model.schema';
import { codeAllowsPair } from './claim-model-guards.utility';
import type { ModelCheckPair, ModelSentence } from '../types/claim-model.types';
import type { ModelClaimPair } from '../types/validation.types';

const RELATION_BY_VERDICT: ReadonlyMap<ClaimModelVerdict, EvidenceRelation> = new Map([
  [ClaimModelVerdict.SAME, EvidenceRelation.SUPPORTS],
  [ClaimModelVerdict.OPPOSITE, EvidenceRelation.CONTRADICTS],
]);

/** The JSON object of a reply, code fence or not; null when there is none. */
export function jsonOf(content: string): unknown {
  const text = content.trim().replace(CLAIM_MODEL_FENCE_OPEN_PATTERN, '');
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) {
    return null;
  }
  try {
    return JSON.parse(text.slice(start, end + 1)) as unknown;
  } catch {
    return null;
  }
}

/**
 * The pairs of the first reply that name two offered sentences of two different
 * sources and pass code's own checks. Each pair once. Null = unreadable reply.
 */
export function proposedPairsOf(
  content: string,
  sentences: readonly ModelSentence[],
): ModelCheckPair[] | null {
  const list = claimProposalListSchema.safeParse(jsonOf(content));
  if (!list.success) {
    return null;
  }
  const byId = new Map(sentences.map((sentence) => [sentence.id, sentence]));
  const seen = new Set<string>();
  const pairs: ModelCheckPair[] = [];
  for (const entry of list.data.pairs) {
    const proposal = claimProposalSchema.safeParse(entry);
    if (!proposal.success || pairs.length >= CLAIM_MODEL_MAX_PAIRS) {
      continue;
    }
    const left = byId.get(proposal.data.a);
    const right = byId.get(proposal.data.b);
    const relation = RELATION_BY_VERDICT.get(proposal.data.relation);
    const key = [proposal.data.a, proposal.data.b].sort().join(' ');
    if (
      left === undefined ||
      right === undefined ||
      relation === undefined ||
      left.clusterId === right.clusterId ||
      seen.has(key) ||
      !codeAllowsPair(left.text, right.text, relation)
    ) {
      continue;
    }
    seen.add(key);
    pairs.push({ id: `P${String(pairs.length + 1)}`, left, right, relation });
  }
  return pairs;
}

/**
 * The pairs both calls agree on. A pair with no verdict, two different verdicts
 * or any other verdict than the first one is dropped. Null = unreadable reply.
 */
export function confirmedPairsOf(
  content: string,
  checks: readonly ModelCheckPair[],
): ModelClaimPair[] | null {
  const list = claimVerdictListSchema.safeParse(jsonOf(content));
  if (!list.success) {
    return null;
  }
  const verdicts = new Map<string, Set<ClaimModelVerdict>>();
  for (const entry of list.data.verdicts) {
    const parsed = claimVerdictSchema.safeParse(entry);
    if (parsed.success) {
      const seen = verdicts.get(parsed.data.pair) ?? new Set<ClaimModelVerdict>();
      verdicts.set(parsed.data.pair, seen.add(parsed.data.verdict));
    }
  }
  return checks.flatMap((check) => {
    const [verdict, ...others] = [...(verdicts.get(check.id) ?? [])];
    return verdict === undefined ||
      others.length > 0 ||
      RELATION_BY_VERDICT.get(verdict) !== check.relation
      ? []
      : [
          {
            left: { itemId: check.left.itemId, text: check.left.text },
            right: { itemId: check.right.itemId, text: check.right.text },
            relation: check.relation,
          },
        ];
  });
}
