const DEFAULT_WINDOW_MINUTES = 10;
const MAX_WINDOW_MINUTES = 24 * 60;

/**
 * `WATCHDOG_CAMPAIGN_WINDOW_MINUTES`: how long a run may stay quiet and still be the same campaign.
 * Anything missing, non-numeric or out of range (1 to 1440) means the default, 10.
 */
export function getCampaignWindowMs(): number {
  const minutes = Number(process.env['WATCHDOG_CAMPAIGN_WINDOW_MINUTES']);
  const valid = Number.isFinite(minutes) && minutes >= 1 && minutes <= MAX_WINDOW_MINUTES;
  return (valid ? minutes : DEFAULT_WINDOW_MINUTES) * 60_000;
}
