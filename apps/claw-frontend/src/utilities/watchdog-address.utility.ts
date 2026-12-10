import { ROUTES } from '@/constants/routes.constants';
import { WATCHDOG_ADDRESS_TAG_LABEL_KEYS } from '@/constants/watchdog-address.constants';
import { WATCHDOG_SOURCE_ADDRESS_PATTERN } from '@/constants/watchdog-attack.constants';
import type { TranslateFunction } from '@/types/i18n.types';
import type { WatchdogAddressProfileData } from '@/types/watchdog-address.types';
import type { WatchdogDetailField } from '@/types/watchdog-attack.types';
import { formatDateTimeSafe } from '@/utilities';
import { translateWatchdogMapped } from '@/utilities/watchdog-explorer-format.utility';

/** True for an IPv4 or IPv6 shaped source; a service or container name is not. */
export function isWatchdogIpAddress(value: string): boolean {
  return (
    WATCHDOG_SOURCE_ADDRESS_PATTERN.test(value) &&
    (value.includes(':') || value.split('.').length === 4)
  );
}

export function buildWatchdogAddressHref(address: string): string {
  return ROUTES.ADMIN_SECURITY_WATCHDOG_ADDRESS(encodeURIComponent(address));
}

/** The route parameter as typed; a broken escape stays as it is and fails the address check. */
export function decodeWatchdogAddressParam(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export function getWatchdogAddressTagLabel(t: TranslateFunction, tag: string): string {
  return translateWatchdogMapped(t, WATCHDOG_ADDRESS_TAG_LABEL_KEYS, tag);
}

export function getWatchdogAddressLocationFields(
  t: TranslateFunction,
  data: WatchdogAddressProfileData,
): WatchdogDetailField[] {
  const unknown = t('adminWatchdog.address.profile.unknown');
  return [
    { label: t('adminWatchdog.address.profile.country'), value: data.location?.country ?? unknown },
    { label: t('adminWatchdog.address.profile.asn'), value: String(data.location?.asn ?? unknown) },
    {
      label: t('adminWatchdog.address.profile.organisation'),
      value: data.location?.organisation ?? unknown,
    },
  ];
}

export function getWatchdogAddressSeenFields(
  t: TranslateFunction,
  data: WatchdogAddressProfileData,
): WatchdogDetailField[] {
  const unknown = t('adminWatchdog.address.profile.unknown');
  const when = (value: string | null): string =>
    value === null ? unknown : formatDateTimeSafe(value);
  return [
    { label: t('adminWatchdog.address.profile.firstSeen'), value: when(data.firstSeenAt) },
    { label: t('adminWatchdog.address.profile.lastSeen'), value: when(data.lastSeenAt) },
    { label: t('adminWatchdog.address.profile.events'), value: String(data.events) },
  ];
}
