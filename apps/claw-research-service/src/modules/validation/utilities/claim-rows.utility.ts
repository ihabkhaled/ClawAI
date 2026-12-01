import type { Prisma } from '../../../generated/prisma';
import type { PersistSourcesInput } from '../../research/types/research-engine.types';

/** One `research_claims` row per listed claim, with its edges (the source URL, not a bundle id). */
export function toResearchClaimRows(input: PersistSourcesInput): Prisma.ResearchClaimCreateInput[] {
  const urlByItem = new Map(input.items.map((item) => [item.id, item.url]));
  return (input.validation?.claims ?? []).map((claim) => ({
    run: { connect: { id: input.runId } },
    userId: input.userId,
    threadId: input.threadId,
    claimKey: claim.id,
    text: claim.text,
    status: claim.status,
    assessedBy: claim.assessedBy,
    explanation: claim.explanation,
    supportCount: claim.params.independentSupport,
    contradictCount: claim.params.independentContradict,
    createdAt: input.now,
    evidence: {
      create: claim.evidence.map((edge) => ({
        relation: edge.relation,
        url: urlByItem.get(edge.itemId) ?? '',
        quote: edge.quote,
        quoteVerified: edge.quoteVerified,
        matchedBy: edge.matchedBy,
        ...(edge.timestampSec === undefined ? {} : { timestampSec: edge.timestampSec }),
      })),
    },
  }));
}
