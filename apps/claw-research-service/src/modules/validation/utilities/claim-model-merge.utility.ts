import { CLAIM_MODEL_MAX_NEW_CLAIMS } from '../constants/claim-model.constants';
import { EvidenceRelation } from '../enums/evidence-relation.enum';
import { toClaim } from './claim-assessment.utility';
import { claimSentenceKey } from './claim-model-keys.utility';
import { numbersOf } from './claim-numbers.utility';
import { quoteAppearsIn } from './quote-match.utility';
import { claimTokensOf } from './research-text.utility';
import type {
  ClaimContext,
  ClaimEntry,
  ClaimMatch,
  ClaimSentence,
  ClaimSentenceRef,
  ModelClaimPair,
} from '../types/validation.types';
import type { ModelGraphNode, ResolvedModelPair } from '../types/claim-model.types';

/**
 * Adds the pairs a model matched to the claim graph (ADR-252). A pair that
 * touches a code claim's own sentence adds one source to that claim; a pair
 * about a point code never assessed can start a new claim. Only DIRECT pairs are
 * edges: "A matches B" and "B matches C" never makes C evidence for A. A source
 * counts once per claim, as everywhere else.
 */
export function mergeModelPairs(
  entries: readonly ClaimEntry[],
  pairs: readonly ModelClaimPair[],
  context: ClaimContext,
): ClaimEntry[] {
  const resolved = pairs.flatMap((pair) => resolvePair(pair, context));
  const { extended, rest } = extendCodeClaims(entries, resolved, context);
  return [...extended, ...newClaims(rest, context)];
}

/** The pair's sentences as claim sentences; dropped unless both are really in their source. */
function resolvePair(pair: ModelClaimPair, context: ClaimContext): ResolvedModelPair[] {
  const left = sentenceOf(pair.left, context);
  const right = sentenceOf(pair.right, context);
  return left === null || right === null || left.clusterId === right.clusterId
    ? []
    : [{ left, right, relation: pair.relation }];
}

function sentenceOf(ref: ClaimSentenceRef, context: ClaimContext): ClaimSentence | null {
  const known = context.sentences.find(
    (sentence) => sentence.itemId === ref.itemId && sentence.text === ref.text,
  );
  if (known !== undefined) {
    return known;
  }
  const source = context.assessments.get(ref.itemId);
  if (source === undefined || !quoteAppearsIn(ref.text, context.textByItem.get(ref.itemId) ?? '')) {
    return null;
  }
  return {
    itemId: ref.itemId,
    clusterId: source.clusterId,
    text: ref.text,
    tokens: claimTokensOf(ref.text),
    numbers: numbersOf(ref.text),
  };
}

function extendCodeClaims(
  entries: readonly ClaimEntry[],
  pairs: readonly ResolvedModelPair[],
  context: ClaimContext,
): { extended: ClaimEntry[]; rest: ResolvedModelPair[] } {
  const added = new Map<ClaimEntry, ClaimMatch[]>();
  const origins = new Map(entries.map((entry) => [claimSentenceKey(entry.origin), entry]));
  const assessed = new Set(
    entries.flatMap((entry) =>
      [entry.origin, ...entry.matches.map((match) => match.sentence)].map(claimSentenceKey),
    ),
  );
  const rest: ResolvedModelPair[] = [];
  for (const pair of pairs) {
    const leftEntry = origins.get(claimSentenceKey(pair.left));
    const entry = leftEntry ?? origins.get(claimSentenceKey(pair.right));
    if (entry !== undefined) {
      const sentence = leftEntry === undefined ? pair.left : pair.right;
      addMatch(added, entry, { sentence, relation: pair.relation, byModel: true });
    } else if (
      !assessed.has(claimSentenceKey(pair.left)) &&
      !assessed.has(claimSentenceKey(pair.right))
    ) {
      rest.push(pair);
    }
  }
  const extended = entries.map((entry) => {
    const matches = added.get(entry);
    if (matches === undefined) {
      return entry;
    }
    const all = [...entry.matches, ...matches];
    return { origin: entry.origin, matches: all, claim: toClaim(entry.origin, all, context) };
  });
  return { extended, rest };
}

/** One match per source: a source code already counted keeps code's verdict. */
function addMatch(
  added: Map<ClaimEntry, ClaimMatch[]>,
  entry: ClaimEntry,
  match: ClaimMatch,
): void {
  const current = added.get(entry) ?? [];
  const counted = [entry.origin, ...[...entry.matches, ...current].map((each) => each.sentence)];
  if (!counted.some((sentence) => sentence.clusterId === match.sentence.clusterId)) {
    added.set(entry, [...current, match]);
  }
}

/** New claims, each from the sentence with the most direct partners. */
function newClaims(pairs: readonly ResolvedModelPair[], context: ClaimContext): ClaimEntry[] {
  const used = new Set<string>();
  const claims: ClaimEntry[] = [];
  for (const node of rankedNodes(pairs, context)) {
    if (claims.length >= CLAIM_MODEL_MAX_NEW_CLAIMS) {
      break;
    }
    if (used.has(claimSentenceKey(node.sentence))) {
      continue;
    }
    const matches = directMatches(node, used);
    if (matches.length === 0) {
      continue;
    }
    for (const sentence of [node.sentence, ...matches.map((match) => match.sentence)]) {
      used.add(claimSentenceKey(sentence));
    }
    claims.push({
      origin: node.sentence,
      matches,
      claim: toClaim(node.sentence, matches, context),
    });
  }
  return claims;
}

function rankedNodes(pairs: readonly ResolvedModelPair[], context: ClaimContext): ModelGraphNode[] {
  const nodes = new Map<string, ModelGraphNode>();
  const link = (
    sentence: ClaimSentence,
    other: ClaimSentence,
    relation: EvidenceRelation,
  ): void => {
    const key = claimSentenceKey(sentence);
    const node = nodes.get(key) ?? { sentence, partners: [] };
    node.partners.push({ sentence: other, relation, byModel: true });
    nodes.set(key, node);
  };
  for (const pair of pairs) {
    link(pair.left, pair.right, pair.relation);
    link(pair.right, pair.left, pair.relation);
  }
  const score = (node: ModelGraphNode): number =>
    context.assessments.get(node.sentence.itemId)?.score ?? 0;
  const supports = (node: ModelGraphNode): number =>
    node.partners.filter((match) => match.relation === EvidenceRelation.SUPPORTS).length;
  return [...nodes.values()].sort(
    (a, b) =>
      supports(b) - supports(a) || b.partners.length - a.partners.length || score(b) - score(a),
  );
}

/** One partner per other source; a source that supports wins over one that disputes. */
function directMatches(node: ModelGraphNode, used: ReadonlySet<string>): ClaimMatch[] {
  const byCluster = new Map<string, ClaimMatch>();
  for (const match of node.partners) {
    const cluster = match.sentence.clusterId;
    if (used.has(claimSentenceKey(match.sentence)) || cluster === node.sentence.clusterId) {
      continue;
    }
    if (byCluster.get(cluster)?.relation !== EvidenceRelation.SUPPORTS) {
      byCluster.set(cluster, match);
    }
  }
  return [...byCluster.values()];
}
