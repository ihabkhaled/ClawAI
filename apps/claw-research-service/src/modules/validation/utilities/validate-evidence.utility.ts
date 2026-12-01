import { CLAIM_MAX_IN_BUNDLE, CLAIM_STATUS_ORDER } from '../constants/claim.constants';
import { ClaimAssessor } from '../enums/claim-assessor.enum';
import { assessClaims } from './claim-assessment.utility';
import { disagreementOf } from './claim-disagreement.utility';
import { mergeModelPairs } from './claim-model-merge.utility';
import { claimCandidatesOf, claimSentencesOf } from './claim-sentences.utility';
import { claimTokensOf, hasRefutationWording } from './research-text.utility';
import { scoreSource, sourceHostOf } from './source-score.utility';
import { clusterSyndicated } from './syndication.utility';
import { timelineOf } from './validation-timeline.utility';
import type {
  ClaimContext,
  ClaimSentence,
  EvidenceValidation,
  SourceAssessment,
  SyndicationCluster,
  ValidationInput,
  ValidationItem,
} from '../types/validation.types';

/**
 * Validation of one run's evidence (plan B5): copies grouped, every source scored
 * with reasons, the figures it reports checked against the other independent
 * sources, a claim graph with verbatim quotes, and a timeline. Pure: no model
 * call, no network, bounded by the claim and shingle caps. Null when there is
 * nothing to assess. By itself it can NOT judge a claim without a figure or
 * compare sources written in different languages: that needs `modelPairs`, which
 * the bounded model comparison finds beforehand (ADR-252). Without them the
 * result is code only.
 */
export function validateEvidence(input: ValidationInput): EvidenceValidation | null {
  if (input.items.length === 0) {
    return null;
  }
  const clusters = clusterSyndicated(input.items);
  const sources = assessSources(input.items, clusters);
  const topic = claimTokensOf(input.topic);
  const context = claimContext(input, sources, clusters, topic);
  const byCode = assessClaims(candidatesOf(input.items, clusters, context, topic), context);
  const assessed = mergeModelPairs(byCode, input.modelPairs ?? [], context);
  const ranked = [...assessed].sort(
    (left, right) =>
      CLAIM_STATUS_ORDER.indexOf(left.claim.status) -
        CLAIM_STATUS_ORDER.indexOf(right.claim.status) ||
      Number(left.claim.assessedBy === ClaimAssessor.MODEL) -
        Number(right.claim.assessedBy === ClaimAssessor.MODEL) ||
      right.claim.params.independentSupport - left.claim.params.independentSupport,
  );
  const listed = ranked.slice(0, CLAIM_MAX_IN_BUNDLE);
  const urlByItem = new Map(input.items.map((item) => [item.id, item.url]));
  const claims = listed.map(({ claim }) => claim);
  return {
    version: 1,
    sources,
    clusters,
    independentSources: clusters.length,
    syndicatedCopies: input.items.length - clusters.length,
    claims,
    disagreements: listed.flatMap(({ claim, origin, matches }) => {
      const disagreement = disagreementOf(claim, origin, matches, urlByItem);
      return disagreement === null ? [] : [disagreement];
    }),
    timeline: timelineOf(input.items, claims),
  };
}

function assessSources(
  items: readonly ValidationItem[],
  clusters: readonly SyndicationCluster[],
): SourceAssessment[] {
  return items.map((item) => {
    const cluster = clusters.find((entry) => entry.itemIds.includes(item.id));
    const representative = cluster?.representativeItemId ?? item.id;
    const copyOf = representative === item.id ? null : representative;
    return {
      itemId: item.id,
      host: sourceHostOf(item.url),
      clusterId: cluster?.id ?? item.id,
      copyOf,
      ...scoreSource(item, copyOf !== null),
    };
  });
}

function claimContext(
  input: ValidationInput,
  sources: readonly SourceAssessment[],
  clusters: readonly SyndicationCluster[],
  topic: ReadonlySet<string>,
): ClaimContext {
  const assessments = new Map(sources.map((source) => [source.itemId, source]));
  const sentences = input.items.flatMap((item) =>
    claimSentencesOf(item, assessments.get(item.id)?.clusterId ?? item.id),
  );
  return {
    sentences,
    refutations: claimCandidatesOf(sentences, topic, Number.POSITIVE_INFINITY).filter((sentence) =>
      hasRefutationWording(sentence.text),
    ),
    assessments,
    clusterSizes: new Map(clusters.map((cluster) => [cluster.id, cluster.itemIds.length])),
    snippetOnly: new Set(
      input.items.filter((item) => item.source === 'search').map((item) => item.id),
    ),
    textByItem: new Map(input.items.map((item) => [item.id, item.snippet])),
  };
}

/** Claim starters: from each story's representative only, the most credible story first. */
function candidatesOf(
  items: readonly ValidationItem[],
  clusters: readonly SyndicationCluster[],
  context: ClaimContext,
  topic: ReadonlySet<string>,
): ClaimSentence[] {
  const representatives = new Set(clusters.map((cluster) => cluster.representativeItemId));
  const scoreOf = (item: ValidationItem): number => context.assessments.get(item.id)?.score ?? 0;
  return items
    .filter((item) => representatives.has(item.id))
    .sort((left, right) => scoreOf(right) - scoreOf(left))
    .flatMap((item) =>
      claimCandidatesOf(
        context.sentences.filter((sentence) => sentence.itemId === item.id),
        topic,
      ),
    );
}
