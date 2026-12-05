import { getWatchdogFindingsCollection } from '../shared/mongo-client';
import type { WatchdogFindingDocument } from '../auto-action/types';
import type { AiAnalysisFinding } from './types';

/**
 * Projects the full internal {@link AiAnalysisFinding} down to the exact `watchdog_findings`
 * document shape `auto-action/types.ts` already depends on (`WatchdogFindingDocument` — that
 * module is this pipeline's downstream consumer for `recommendedAction: 'auto-act'` findings, so
 * this projection and that type must stay in lockstep).
 *
 * `proposedAction` is intentionally never set here: this pipeline does not yet classify a
 * concrete whitelisted `AutoActionType` + target from a verdict. Per auto-action's own contract
 * (see its `types.ts`), a finding with `recommendedAction: 'auto-act'` but no `proposedAction` is
 * rejected and logged as `rejected-not-whitelisted` rather than executed — safe by construction
 * until a future change teaches this pipeline to propose a specific action.
 */
export function toWatchdogFindingDocument(finding: AiAnalysisFinding): WatchdogFindingDocument {
  return {
    id: finding.id,
    domain: finding.event.domain,
    source: finding.event.source,
    recommendedAction: finding.verdict.recommendedAction,
    confidence: finding.verdict.confidence,
    summary: finding.verdict.explanation,
    // `WatchdogEvent.detectedAt` (shared/event-bus.ts) is an ISO-8601 string; `WatchdogFindingDocument.detectedAt`
    // (auto-action/types.ts) is a `Date` — alerting's change-stream/poll cursor and auto-action's correlation
    // guard both compare it as one. Convert once, here, at the boundary between the two contracts.
    detectedAt: new Date(finding.event.detectedAt),
    evidence: {
      originalEventSummary: finding.event.summary,
      rawEvidence: finding.event.rawEvidence,
      isLikelyRealThreat: finding.verdict.isLikelyRealThreat,
      aiAnalysisFailed: finding.aiAnalysisFailed,
      roleResults: finding.roleResults,
    },
  };
}

export interface WatchdogFindingsRepository {
  insert(finding: AiAnalysisFinding): Promise<void>;
}

/** Append-only in-memory repository, for tests and local dry-run review. */
export class InMemoryWatchdogFindingsRepository implements WatchdogFindingsRepository {
  readonly findings: AiAnalysisFinding[] = [];

  async insert(finding: AiAnalysisFinding): Promise<void> {
    this.findings.push(finding);
  }
}

/** The minimal surface this module needs from a Mongo collection — never the full driver type. */
export interface WatchdogFindingsCollectionPort {
  insertOne(document: WatchdogFindingDocument): Promise<unknown>;
}

async function defaultGetWatchdogFindingsCollection(): Promise<WatchdogFindingsCollectionPort> {
  return getWatchdogFindingsCollection<WatchdogFindingDocument>();
}

/** Writes every finding to the real `watchdog_findings` Mongo collection via `shared/mongo-client.ts`. */
export class MongoWatchdogFindingsRepository implements WatchdogFindingsRepository {
  constructor(
    private readonly getCollection: () => Promise<WatchdogFindingsCollectionPort> = defaultGetWatchdogFindingsCollection,
  ) {}

  async insert(finding: AiAnalysisFinding): Promise<void> {
    const collection = await this.getCollection();
    await collection.insertOne(toWatchdogFindingDocument(finding));
  }
}
