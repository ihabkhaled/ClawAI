import type { FetchPhaseState } from '../utilities/fetch-phase-state.utility';
import type { EvidenceItem, ResearchTraceEntry } from './evidence-bundle.types';

export type TimedCue = {
  startSec: number;
  text: string;
};

/** One sentence-sized piece of a transcript with the second it starts at. */
export type TranscriptSegment = TimedCue;

/**
 * Timed text of a video or recording: a page's own caption file (`captions`, B6), or speech to
 * text of media the user linked (`speech`, ADR-251).
 */
export type EvidenceMedia = {
  kind: 'captions' | 'speech';
  language: string | null;
  /** Host of the caption file or of the recording. */
  host: string;
  segments: TranscriptSegment[];
};

export type CaptionTrack = {
  url: string;
  language: string | null;
};

export type AttachCaptionsInput = {
  /** Pages read in this run; the ones with captions are changed in place. */
  pages: EvidenceItem[];
  rawByUrl: ReadonlyMap<string, string>;
  languages: readonly string[];
  /** What is left of the page phase; the caption cap never exceeds it. */
  deadlineMs?: number;
  fetchTrack: (url: string) => Promise<{ content: string; finalUrl: string }>;
  toolsUsed: string[];
  trace: ResearchTraceEntry[];
};

export type PageLinks = {
  from: string;
  links: readonly string[];
};

/** What the first fetch wave hands to the frontier. */
export type FrontierInput = {
  searched: {
    items: EvidenceItem[];
    rawByUrl: Map<string, string>;
    /** The hits the first wave chose. */
    targets: readonly EvidenceItem[];
    links: readonly PageLinks[];
  };
  direct: readonly EvidenceItem[];
  searchTargets: readonly EvidenceItem[];
  /** Pasted and excluded URLs. */
  seen: readonly string[];
};

export type FrontierRunLog = {
  trace: ResearchTraceEntry[];
  toolsUsed: string[];
  warnings: string[];
  phase: FetchPhaseState;
  /** When the one page phase ends; set by the first wave. */
  deadlineAt?: number;
};

export type FetchedPages = {
  items: EvidenceItem[];
  rawByUrl: Map<string, string>;
};

export type PageWaveInput = {
  directPromise: Promise<FetchedPages>;
  searchTargets: readonly EvidenceItem[];
  requestedUrls: readonly string[];
};

export type PageWaveResult = {
  direct: FetchedPages;
  fetch: FetchedPages;
  deadlineAt: number;
};

export type FrontierCandidate = {
  url: string;
  priority: number;
  /** The search hit this candidate is, or null for a link found on a read page. */
  hit: EvidenceItem | null;
  /** The read page that linked to it. */
  parentUrl: string | null;
};

export type PickFrontierInput = {
  /** Search hits not read in the first wave, in rank order. */
  hits: readonly EvidenceItem[];
  pageLinks: readonly PageLinks[];
  topic: ReadonlySet<string>;
  /** Every URL already read, pasted or excluded. */
  seenUrls: readonly string[];
  limit: number;
};
