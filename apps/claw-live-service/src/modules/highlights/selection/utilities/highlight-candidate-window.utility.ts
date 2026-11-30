// One CANDIDATES window: observed events become seeds, seeds about one event become a cluster, and
// each cluster becomes a proposal cut to the user's clip length. Every word of an event is
// untrusted model output: it is cleaned again before it is kept.

import { type HighlightCategory } from '@claw/shared-types';

import { highlightObservationEventSchema } from '../../contracts/schemas/highlight-observation-event.schema';
import type { HighlightCandidateEvidence } from '../../contracts/schemas/highlight-candidate.schema';
import { HIGHLIGHT_OBSERVATION_MAX_EVENTS } from '../../contracts/constants/highlight-schema.constants';
import { cleanHighlightText } from '../../research/utilities/highlight-untrusted-text.utility';
import {
  HIGHLIGHT_CANDIDATE_CONTEXT_MS,
  HIGHLIGHT_CANDIDATE_MAX_EVIDENCE_ITEMS,
  HIGHLIGHT_CANDIDATE_MAX_PER_WINDOW,
  HIGHLIGHT_CANDIDATE_MAX_SEEDS,
  HIGHLIGHT_CANDIDATE_REASON_MAX_CHARS,
  HIGHLIGHT_CANDIDATE_STEP_MS,
  HIGHLIGHT_CANDIDATE_WINDOW_MS,
  HIGHLIGHT_CLUSTER_CONTAINED_SHARE,
  HIGHLIGHT_CLUSTER_IOU,
  HIGHLIGHT_CLUSTER_PEAK_GAP_MS,
  HIGHLIGHT_LOCAL_SIGNAL_MODEL_KEY,
  HIGHLIGHT_SCORE_MAX,
  HIGHLIGHT_SCORE_MAX_EXTRA_SEEDS,
  HIGHLIGHT_SCORE_PER_EXTRA_SEED,
  HIGHLIGHT_SCORE_PER_EXTRA_SOURCE,
  HIGHLIGHT_SCORE_PER_INTENSITY,
  HIGHLIGHT_SEED_SIGNAL_WEIGHT,
  HIGHLIGHT_SEED_SWEEP_WEIGHT,
} from '../constants/highlight-candidate.constants';
import type {
  HighlightObservedRow,
  HighlightProposal,
  HighlightSeed,
  HighlightSeedCluster,
  HighlightWindow,
  HighlightWindowMaterial,
} from '../types/highlight-selection.types';
import { cutHighlightClip } from './highlight-boundary.utility';
import {
  highlightOverlapMs,
  highlightOverlapRatio,
  highlightShorterShare,
} from './highlight-moment.utility';

export function highlightWindowCount(durationMs: number): number {
  const overlap = HIGHLIGHT_CANDIDATE_WINDOW_MS - HIGHLIGHT_CANDIDATE_STEP_MS;
  return Math.max(1, Math.ceil((durationMs - overlap) / HIGHLIGHT_CANDIDATE_STEP_MS));
}

/** Windows that cover every millisecond once: the last one owns everything left. */
export function planHighlightWindow(durationMs: number, index: number): HighlightWindow {
  const startMs = index * HIGHLIGHT_CANDIDATE_STEP_MS;
  const last = index >= highlightWindowCount(durationMs) - 1;
  return {
    index,
    ownFromMs: startMs,
    ownToMs: last ? durationMs + 1 : startMs + HIGHLIGHT_CANDIDATE_STEP_MS,
    readFromMs: Math.max(0, startMs - HIGHLIGHT_CANDIDATE_CONTEXT_MS),
    readToMs: Math.min(
      durationMs,
      startMs + HIGHLIGHT_CANDIDATE_WINDOW_MS + HIGHLIGHT_CANDIDATE_CONTEXT_MS,
    ),
  };
}

function toSeed(item: unknown, isSignal: boolean, durationMs: number): HighlightSeed | null {
  const parsed = highlightObservationEventSchema.safeParse(item);
  if (!parsed.success || parsed.data.fromMs >= durationMs) return null;
  const event = { ...parsed.data, toMs: Math.min(parsed.data.toMs, durationMs) };
  const weight = isSignal ? HIGHLIGHT_SEED_SIGNAL_WEIGHT : HIGHLIGHT_SEED_SWEEP_WEIGHT;
  const strength = event.intensity * weight;
  // An intensity of 0 means "nothing happens here": it never starts a candidate.
  return strength <= 0
    ? null
    : { event, isSignal, peakMs: Math.round((event.fromMs + event.toMs) / 2), strength };
}

/** The events of the stored rows. A bad event is dropped on its own; the strongest come first. */
export function highlightSeeds(
  rows: readonly HighlightObservedRow[],
  durationMs: number,
): HighlightSeed[] {
  const seeds = rows.flatMap((row) => {
    const isSignal = row.modelKey === HIGHLIGHT_LOCAL_SIGNAL_MODEL_KEY;
    const events: unknown[] = Array.isArray(row.events)
      ? row.events.slice(0, HIGHLIGHT_OBSERVATION_MAX_EVENTS)
      : [];
    return events.flatMap((event) => toSeed(event, isSignal, durationMs) ?? []);
  });
  return seeds
    .sort(
      (first, second) =>
        second.strength - first.strength || first.event.fromMs - second.event.fromMs,
    )
    .slice(0, HIGHLIGHT_CANDIDATE_MAX_SEEDS);
}

function belongsTo(seed: HighlightSeed, anchor: HighlightSeed): boolean {
  const first = { startMs: seed.event.fromMs, endMs: seed.event.toMs };
  const second = { startMs: anchor.event.fromMs, endMs: anchor.event.toMs };
  if (highlightOverlapRatio(first, second) >= HIGHLIGHT_CLUSTER_IOU) return true;
  if (highlightOverlapMs(first, second) <= 0) return false;
  return (
    Math.abs(seed.peakMs - anchor.peakMs) <= HIGHLIGHT_CLUSTER_PEAK_GAP_MS ||
    (seed.isSignal !== anchor.isSignal &&
      highlightShorterShare(first, second) >= HIGHLIGHT_CLUSTER_CONTAINED_SHARE)
  );
}

/** Each seed joins the first cluster whose ANCHOR it matches, so clusters never chain. */
export function clusterHighlightSeeds(seeds: readonly HighlightSeed[]): HighlightSeedCluster[] {
  const clusters: HighlightSeedCluster[] = [];
  for (const seed of seeds) {
    const home = clusters.find((cluster) => belongsTo(seed, cluster.anchor));
    if (home === undefined) clusters.push({ anchor: seed, members: [seed] });
    else home.members.push(seed);
  }
  return clusters;
}

export function highlightClusterScore(cluster: HighlightSeedCluster): number {
  const sources = new Set(cluster.members.map((member) => member.isSignal)).size;
  const extra = Math.min(HIGHLIGHT_SCORE_MAX_EXTRA_SEEDS, cluster.members.length - 1);
  return Math.min(
    HIGHLIGHT_SCORE_MAX,
    Math.round(
      cluster.anchor.strength * HIGHLIGHT_SCORE_PER_INTENSITY +
        (sources - 1) * HIGHLIGHT_SCORE_PER_EXTRA_SOURCE +
        extra * HIGHLIGHT_SCORE_PER_EXTRA_SEED,
    ),
  );
}

/** A measured spike inside the moment places the payoff better than the middle of a long event. */
function payoffOf(cluster: HighlightSeedCluster): number {
  const { fromMs, toMs } = cluster.anchor.event;
  const spike = cluster.members.find(
    (member) => member.isSignal && member.peakMs >= fromMs && member.peakMs <= toMs,
  );
  return spike?.peakMs ?? cluster.anchor.peakMs;
}

/** The words of a tag or a category name, lower-cased. */
function words(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

/** The wanted category whose name the tags mention most, else the first wanted one. */
export function highlightCategoryFromTags(
  tags: readonly string[],
  allowed: readonly [HighlightCategory, ...HighlightCategory[]],
): HighlightCategory {
  const seen = new Set(tags.flatMap(words));
  let best = allowed[0];
  let bestHits = 0;
  for (const category of allowed) {
    const hits = words(category.replaceAll('_', ' ')).filter((word) => seen.has(word)).length;
    if (hits > bestHits) {
      best = category;
      bestHits = hits;
    }
  }
  return best;
}

/** What was seen: the strongest description a vision model gave. A detector's text is not one. */
function reasonOf(cluster: HighlightSeedCluster): string {
  const seen = cluster.members.find((member) => !member.isSignal);
  return seen === undefined
    ? ''
    : cleanHighlightText(seen.event.why, HIGHLIGHT_CANDIDATE_REASON_MAX_CHARS);
}

/** The payoff first, then what else points at the moment. */
function evidenceOf(cluster: HighlightSeedCluster, payoffMs: number): HighlightCandidateEvidence {
  const items = [cluster.anchor, ...cluster.members.filter((member) => member !== cluster.anchor)]
    .slice(0, HIGHLIGHT_CANDIDATE_MAX_EVIDENCE_ITEMS - 1)
    .map((member) => ({
      source: member.isSignal ? ('SIGNAL' as const) : ('SWEEP' as const),
      atMs: member.peakMs,
      note: null,
    }));
  const first = { source: items[0]?.source ?? ('SWEEP' as const), atMs: payoffMs, note: null };
  const seen = new Set<number>([payoffMs]);
  const rest = items.filter((item) => {
    const fresh = !seen.has(item.atMs);
    seen.add(item.atMs);
    return fresh;
  });
  return [first, ...rest];
}

function toProposal(
  cluster: HighlightSeedCluster,
  material: HighlightWindowMaterial,
): HighlightProposal | null {
  const [first, ...others] = material.categories;
  if (first === undefined) return null;
  const payoffMs = payoffOf(cluster);
  const cut = cutHighlightClip(material.timeline, {
    coreStartMs: cluster.anchor.event.fromMs,
    coreEndMs: cluster.anchor.event.toMs,
    payoffMs,
    minMs: material.minMs,
    maxMs: material.maxMs,
  });
  if (cut === null) return null;
  const tags = cluster.members.flatMap((member) => member.event.tags);
  return {
    ...cut,
    payoffMs,
    score: highlightClusterScore(cluster),
    category: highlightCategoryFromTags(tags, [first, ...others]),
    reason: reasonOf(cluster),
    evidence: evidenceOf(cluster, payoffMs),
  };
}

/** The moments this window owns, strongest first. */
export function proposeHighlightWindow(material: HighlightWindowMaterial): HighlightProposal[] {
  const { window, rows, timeline } = material;
  return clusterHighlightSeeds(highlightSeeds(rows, timeline.durationMs))
    .filter((cluster) => {
      const peak = cluster.anchor.peakMs;
      return peak >= window.ownFromMs && peak < window.ownToMs;
    })
    .flatMap((cluster) => toProposal(cluster, material) ?? [])
    .sort(
      (first, second) =>
        // A cut between sentences first, so a window's limit never keeps only cuts in speech.
        Number(first.midSpeech) - Number(second.midSpeech) ||
        second.score - first.score ||
        first.startMs - second.startMs,
    )
    .slice(0, HIGHLIGHT_CANDIDATE_MAX_PER_WINDOW);
}
