import {
  AUTHOR_RESEARCH_PASSES_MAX,
  MODEL_RESEARCH_QUERIES_PER_ATTEMPT,
  MODEL_RESEARCH_QUERIES_PER_PASS,
  MODEL_RESEARCH_QUERY_MIN_CHARS,
  RESEARCH_REOPEN_WINDOW_MS,
  REVIEW_RESEARCH_PASSES_MAX,
} from '../constants/research-requests.constants';
import type { ResearchPassKind, ResearchQueryProof } from '../types/research-requests.types';
import {
  carriesPrivateRun,
  evidenceNamesResearchRequest,
  isDictatedBySource,
  scrubResearchQuery,
} from './model-research-queries.utility';
import { clampQuery } from './research-text.utility';

/**
 * The bounds of one job attempt's shared research workspace (ADR-244): the evidence itself is the job's one bundle;
 * this counts the passes and the model-written queries spent on it, and remembers what was already searched. A pass
 * that failed or found nothing new ends further passes.
 */
export class ResearchWorkspace {
  private readonly passes = new Map<ResearchPassKind, number>();
  private readonly searched = new Set<string>();
  private authorRequests: string[] = [];
  private requestedQueries = 0;
  private exhausted = false;

  constructor(private readonly startedAtMs: number) {}

  /** True while another pass of this kind may start. */
  mayRun(kind: ResearchPassKind, nowMs: number): boolean {
    const limit = kind === 'author' ? AUTHOR_RESEARCH_PASSES_MAX : REVIEW_RESEARCH_PASSES_MAX;
    return (
      !this.exhausted &&
      nowMs - this.startedAtMs <= RESEARCH_REOPEN_WINDOW_MS &&
      (this.passes.get(kind) ?? 0) < limit
    );
  }

  startPass(kind: ResearchPassKind): void {
    this.passes.set(kind, (this.passes.get(kind) ?? 0) + 1);
  }

  /** No further pass in this attempt. */
  close(): void {
    this.exhausted = true;
  }

  noteSearched(queries: readonly string[]): void {
    for (const query of queries) this.searched.add(query.toLowerCase());
  }

  collectAuthorRequests(requests: readonly string[]): void {
    this.authorRequests.push(...requests);
  }

  /** The requests of the authors' last drafts; taking them clears the list. */
  takeAuthorRequests(): string[] {
    const taken = this.authorRequests;
    this.authorRequests = [];
    return taken;
  }

  /**
   * The queries that may be searched for these model requests: cleaned, new, not dictated by a source, within the
   * per-pass and per-attempt limits, which they count against. None when a source names the request key.
   */
  accept(requests: readonly string[], proof: ResearchQueryProof): string[] {
    if (requests.length === 0 || evidenceNamesResearchRequest(proof.evidenceItems)) return [];
    const room = Math.min(
      MODEL_RESEARCH_QUERIES_PER_PASS,
      MODEL_RESEARCH_QUERIES_PER_ATTEMPT - this.requestedQueries,
    );
    const accepted: string[] = [];
    const seen = new Set(this.searched);
    for (const request of requests) {
      if (accepted.length >= room) break;
      if (isDictatedBySource(request, proof)) continue;
      const query = clampQuery(scrubResearchQuery(request, proof.ownerTexts));
      const key = query.toLowerCase();
      if (query.length < MODEL_RESEARCH_QUERY_MIN_CHARS || seen.has(key)) continue;
      // Asked again of what is sent: taking a part out must not leave a copied query or a private line behind.
      if (isDictatedBySource(query, proof) || carriesPrivateRun(query, proof)) continue;
      seen.add(key);
      accepted.push(query);
    }
    this.requestedQueries += accepted.length;
    return accepted;
  }
}
