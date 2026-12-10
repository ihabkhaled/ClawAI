import { getDetectorGuidance } from '../catalog/detector-catalog';
import { safeText } from './safe-text';
import type { WatchdogAlertSummary } from '../alerting/types/alerting.types';
import type { NotifyReport, OpenAlertCounts, PeriodStats } from './notify.types';
import { NO_CONTENT_OUTCOMES } from '../outcome/attack-outcome.constants';

function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** "212 attack requests from 19 addresses, all refused. 0 served. 3 addresses banned." */
export function headline(stats: PeriodStats): string {
  const { attackRequests, addresses, served, needsReview, banned } = stats;
  let first = '0 attack requests.';
  if (attackRequests > 0) {
    const refused = attackRequests - served - needsReview;
    const answer =
      served === 0 && needsReview === 0
        ? 'all refused'
        : `${refused} refused, ${needsReview} to review`;
    first = `${plural(attackRequests, 'attack request')} from ${plural(addresses, 'address', 'addresses')}, ${answer}.`;
  }
  return `${first} ${served} served. ${plural(banned, 'address', 'addresses')} banned.`;
}

type TargetFacts = Pick<WatchdogAlertSummary, 'source'> &
  Partial<Pick<WatchdogAlertSummary, 'campaign'>>;

/** The attacking address, and how many more there are when the alert is a campaign. */
export function addressLabel({ source, campaign }: TargetFacts): string | null {
  if (!source) return null;
  const others = (campaign?.sourceCount ?? 1) - 1;
  const address = safeText(source, 80);
  return others > 0
    ? `${address} and ${plural(others, 'other address', 'other addresses')}`
    : address;
}

const QUOTED_REQUEST = /"[A-Z]{3,10} (\/[^\s"?]{0,200})/;

/** The requested path without its query, when the alert is about a web request. */
export function requestedPath(
  alert: Pick<WatchdogAlertSummary, 'explanation'> & TargetFacts,
): string | null {
  const path = alert.campaign?.paths[0] ?? QUOTED_REQUEST.exec(alert.explanation)?.[1];
  return path === undefined ? null : safeText(path.split('?')[0] ?? path, 60);
}

/** "3 h 5 min": how long the alert has been open. */
export function openFor(
  alert: Pick<WatchdogAlertSummary, 'createdAt' | 'firstSeenAt'>,
  now: Date,
): string {
  const since = alert.firstSeenAt ?? alert.createdAt;
  const minutes = Math.max(0, Math.floor((now.getTime() - since.getTime()) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours >= 48) return `${Math.floor(hours / 24)} days`;
  return minutes % 60 === 0 ? `${hours} h` : `${hours} h ${minutes % 60} min`;
}

/** A probe family already has a name; a detector id (or several joined by `+`) gets its title. */
function familyLabel(name: string): string {
  return name
    .split('+')
    .map((part) => getDetectorGuidance(part)?.title ?? part)
    .join(' + ');
}

type NoiseFacts = Pick<WatchdogAlertSummary, 'campaign' | 'outcome' | 'outcomeCounts'>;

/** Only a campaign that provably got nothing back is noise; anything else is listed on its own. */
export function isNoise(alert: NoiseFacts): boolean {
  if (alert.campaign?.noise !== true) return false;
  const seen = Object.keys(alert.outcomeCounts ?? {});
  if (alert.outcome !== undefined) seen.push(alert.outcome);
  return seen.every((outcome) => NO_CONTENT_OUTCOMES.some((known) => known === outcome));
}

/** "37 scanners, 412 requests, all refused" for every noise campaign together, or null. */
export function noiseLine(alerts: readonly NoiseFacts[]): string | null {
  const campaigns = alerts.filter(isNoise).flatMap((alert) => alert.campaign ?? []);
  if (campaigns.length === 0) return null;
  const listed = new Set(campaigns.flatMap((campaign) => campaign.sources));
  let scanners = listed.size;
  let requests = 0;
  for (const campaign of campaigns) {
    // A campaign lists a capped number of addresses; the rest are only counted.
    scanners += Math.max(0, campaign.sourceCount - campaign.sources.length);
    requests += campaign.requests;
  }
  return `${plural(scanners, 'scanner')}, ${plural(requests, 'request')}, all refused`;
}

function trend(current: number, previous: number): string {
  if (previous === 0) return current === 0 ? 'no change' : 'up from 0';
  const percent = Math.round(((current - previous) / previous) * 100);
  if (percent === 0) return `about the same as ${previous}`;
  return `${percent > 0 ? 'up' : 'down'} ${Math.abs(percent)}% from ${previous}`;
}

export function weeklyReport(
  current: PeriodStats,
  previous: PeriodStats,
  open: OpenAlertCounts,
): NotifyReport {
  const families = current.topFamilies.map(
    (family) => `- ${safeText(familyLabel(family.name), 160)}: ${family.count}`,
  );
  const served = current.servedRequests.map(
    (request) =>
      `- ${request.at} ${safeText(request.source, 80)}: ${safeText(request.summary, 200)}`,
  );
  const gaps = current.gapSummaries.map((summary) => `- ${safeText(summary, 200)}`);
  return {
    subject: `[ClawAI Watchdog] Weekly report — ${current.served} served`,
    lines: [
      headline(current),
      '',
      'Compared with the week before:',
      `- Attack requests: ${current.attackRequests} (${trend(current.attackRequests, previous.attackRequests)})`,
      `- Attacking addresses: ${current.addresses} (${trend(current.addresses, previous.addresses)})`,
      `- Served: ${current.served} (${trend(current.served, previous.served)})`,
      `- Bans: ${current.banned} (${trend(current.banned, previous.banned)})`,
      '',
      'Top attack families:',
      ...(families.length === 0 ? ['- none'] : families),
      '',
      `Served requests (${current.served}):`,
      ...(served.length === 0 ? ['- none'] : served),
      '',
      `Monitoring gaps (${current.monitoringGaps}):`,
      ...(gaps.length === 0 ? ['- none'] : gaps),
      '',
      `Open alerts: ${open.open} (${open.openHigh} high)`,
    ],
  };
}
