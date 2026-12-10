import { WatchdogAddressTag } from '@/enums/watchdog-address-tag.enum';

export const WATCHDOG_ADDRESS_TAG_LABEL_KEYS: Readonly<Record<WatchdogAddressTag, string>> = {
  [WatchdogAddressTag.CLOUD_PROVIDER]: 'adminWatchdog.address.tag.cloudProvider',
  [WatchdogAddressTag.KNOWN_SCANNER]: 'adminWatchdog.address.tag.knownScanner',
  [WatchdogAddressTag.TOR_EXIT]: 'adminWatchdog.address.tag.torExit',
  [WatchdogAddressTag.PREVIOUSLY_BANNED]: 'adminWatchdog.address.tag.previouslyBanned',
};
