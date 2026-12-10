import { apiClient } from '../../services/shared/api-client';
import type { WatchdogAddressProfileData } from '../../types/watchdog-address.types';
import { toWatchdogOutcomeWord } from '../../utilities/watchdog-alert-normalise.utility';

/** `GET /admin/watchdog/addresses/:ip`. Missing lists become empty so a thin answer never crashes. */
export async function getWatchdogAddressProfile(
  address: string,
): Promise<WatchdogAddressProfileData> {
  const response = await apiClient.get<Partial<WatchdogAddressProfileData>>(
    `/admin/watchdog/addresses/${encodeURIComponent(address)}`,
  );
  const raw = response.data;
  return {
    address: raw.address ?? address,
    databaseAvailable: raw.databaseAvailable === true,
    location: raw.location ?? null,
    tags: raw.tags ?? [],
    firstSeenAt: raw.firstSeenAt ?? null,
    lastSeenAt: raw.lastSeenAt ?? null,
    events: raw.events ?? 0,
    alertsByKind: raw.alertsByKind ?? [],
    outcomes: raw.outcomes ?? [],
    bans: raw.bans ?? [],
    recent: (raw.recent ?? []).map((entry) => ({
      ...entry,
      outcome: toWatchdogOutcomeWord(entry.outcome),
    })),
  };
}
