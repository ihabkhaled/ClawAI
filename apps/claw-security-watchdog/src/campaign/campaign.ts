import type {
  AlertCampaign,
  WatchdogAlertRecordDocument,
  WatchdogAlertRecordInput,
  WatchdogEvent,
} from '../alerting/types/alerting.types';
import { NO_CONTENT_OUTCOMES, type AttackOutcome } from '../outcome/attack-outcome.constants';
import { SIGNATURE_FAMILIES } from '../watchers/log/signatures/signature-families.constants';
import {
  CAMPAIGN_MAX_LABEL,
  CAMPAIGN_MAX_PATHS,
  CAMPAIGN_MAX_SOURCES,
  CAMPAIGN_MAX_SOURCES_SHOWN,
} from './campaign.constants';

const OUTCOME_PHRASES: Readonly<Record<AttackOutcome, string>> = {
  'refused-at-edge': 'refused at the edge',
  'rate-limited': 'rate-limited',
  refused: 'refused',
  'not-found': 'not found',
  redirected: 'redirected',
  served: 'served',
  'server-error': 'failed on the server',
  unknown: 'with an unknown outcome',
};

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

const text = (value: unknown): string =>
  typeof value === 'string' ? value.slice(0, CAMPAIGN_MAX_LABEL) : '';

function labelOf(evidence: Record<string, unknown>, kind: string): string {
  const probeName = text(asRecord(evidence['probeFamily'])['name']);
  if (probeName !== '') return probeName;
  const categories: unknown[] = Array.isArray(evidence['categories']) ? evidence['categories'] : [];
  const names = SIGNATURE_FAMILIES.filter((family) => categories.includes(family.category)).map(
    (family) => family.name,
  );
  return names.length > 0 ? names.join(' + ') : kind;
}

/**
 * The campaign one event starts, or null when the event must keep an alert of its own. Only a
 * suspicious request that got no content is grouped: served, server-error, unknown and every
 * confirmed threat break out.
 */
export function toCampaignStart(
  event: WatchdogEvent,
  kind: string,
  outcome: AttackOutcome | null,
  seenAt: Date,
): { campaign: AlertCampaign; campaignLabel: string } | null {
  const evidence = asRecord(event.rawEvidence['evidence']);
  const path = evidence['path'];
  if (event.severity !== 'suspicious' || kind === '' || event.source === '') return null;
  if (outcome === null || !NO_CONTENT_OUTCOMES.includes(outcome)) return null;
  if (typeof path !== 'string') return null;
  return {
    campaignLabel: labelOf(evidence, kind),
    campaign: {
      family: text(asRecord(evidence['probeFamily'])['id']) || kind,
      requests: 1,
      paths: [path],
      sources: [event.source],
      sourceCount: 1,
      startedAt: seenAt,
      lastAt: seenAt,
      noise: outcome === 'refused-at-edge',
    },
  };
}

/** True when `input` sorts after the last event the alert counted (the poller's own order). */
function isAfter(input: WatchdogAlertRecordInput, alert: WatchdogAlertRecordDocument): boolean {
  const seen = input.lastSeenAt?.getTime() ?? 0;
  const last = alert.lastSeenAt?.getTime() ?? 0;
  return seen > last || (seen === last && (input.lastEventId ?? '') > (alert.lastEventId ?? ''));
}

export type CampaignPlacement =
  { type: 'counted' } | { type: 'join'; alert: WatchdogAlertRecordDocument } | { type: 'new' };

/**
 * Where one event goes among the campaigns of its family that share its address, path or probe
 * family. `counted`: a campaign already holds this address at or after this moment, so this is a
 * re-read of the backlog. Otherwise the open campaign of the same address wins over another's.
 */
export function placeInCampaign(
  candidates: readonly WatchdogAlertRecordDocument[],
  input: WatchdogAlertRecordInput,
  windowMs: number,
): CampaignPlacement {
  const source = input.source ?? '';
  const holds = (alert: WatchdogAlertRecordDocument): boolean =>
    alert.campaign?.sources.includes(source) === true;
  if (candidates.some((alert) => holds(alert) && !isAfter(input, alert))) {
    return { type: 'counted' };
  }
  const seen = input.lastSeenAt?.getTime() ?? 0;
  const open = candidates.filter(
    (alert) => isAfter(input, alert) && seen - (alert.lastSeenAt?.getTime() ?? 0) <= windowMs,
  );
  const target =
    open.find(holds) ??
    open.find((alert) => (alert.campaign?.sources.length ?? 0) < CAMPAIGN_MAX_SOURCES);
  return target === undefined ? { type: 'new' } : { type: 'join', alert: target };
}

function span(milliseconds: number): string {
  const seconds = Math.max(1, Math.round(milliseconds / 1000));
  if (seconds < 120) return `${seconds} second${seconds === 1 ? '' : 's'}`;
  const minutes = Math.round(seconds / 60);
  return minutes < 120 ? `${minutes} minutes` : `${Math.round(minutes / 60)} hours`;
}

/** "Path-traversal scan from X: 4 requests in 8 seconds, all refused at the edge. Nothing was served." */
function describeCampaign(
  label: string,
  campaign: AlertCampaign,
  counts: Readonly<Partial<Record<string, number>>>,
): string {
  const from =
    campaign.sourceCount === 1 ? (campaign.sources[0] ?? '') : `${campaign.sourceCount} addresses`;
  const answered = Object.entries(OUTCOME_PHRASES).flatMap(([outcome, phrase]) => {
    // eslint-disable-next-line security/detect-object-injection -- looked up in a fixed table.
    const count = counts[outcome] ?? 0;
    return count === 0 ? [] : [{ count, phrase }];
  });
  const [only] = answered;
  const answers =
    answered.length === 1 && only !== undefined
      ? `all ${only.phrase}`
      : answered.map(({ count, phrase }) => `${count} ${phrase}`).join(', ');
  const took = span(campaign.lastAt.getTime() - campaign.startedAt.getTime());
  return `${label} scan from ${from}: ${campaign.requests} requests in ${took}, ${answers}. Nothing was served.`;
}

const addBounded = (list: readonly string[], value: string, max: number): string[] =>
  list.includes(value) || list.length >= max ? [...list] : [...list, value];

/** The fields that change when `input` joins the campaign alert. */
export function foldIntoCampaign(
  alert: WatchdogAlertRecordDocument,
  input: WatchdogAlertRecordInput,
): Partial<WatchdogAlertRecordDocument> {
  const previous = alert.campaign;
  const added = input.campaign;
  const { outcome, lastSeenAt, lastEventId } = input;
  if (
    previous === undefined ||
    added === undefined ||
    outcome === undefined ||
    lastSeenAt === undefined ||
    lastEventId === undefined
  ) {
    throw new Error('foldIntoCampaign: not a campaign alert and a campaign event');
  }
  const sources = addBounded(previous.sources, input.source ?? '', CAMPAIGN_MAX_SOURCES);
  const campaign: AlertCampaign = {
    ...previous,
    requests: previous.requests + 1,
    paths: addBounded(previous.paths, added.paths[0] ?? '', CAMPAIGN_MAX_PATHS),
    sources,
    sourceCount: sources.length,
    lastAt: lastSeenAt,
    noise: previous.noise && added.noise,
  };
  const outcomeCounts = {
    ...alert.outcomeCounts,
    // eslint-disable-next-line security/detect-object-injection -- a closed list.
    [outcome]: (alert.outcomeCounts?.[outcome] ?? 0) + 1,
  };
  return {
    campaign,
    outcome,
    outcomeCounts,
    explanation: describeCampaign(alert.campaignLabel ?? campaign.family, campaign, outcomeCounts),
    occurrenceCount: (alert.occurrenceCount ?? 1) + 1,
    lastSeenAt,
    lastEventId,
  };
}

/** The campaign as the API and emails see it. */
export function toPublicCampaign(campaign: AlertCampaign): AlertCampaign {
  return { ...campaign, sources: campaign.sources.slice(0, CAMPAIGN_MAX_SOURCES_SHOWN) };
}
