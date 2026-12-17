import { researchSettingsRegistry } from '../../tunable-settings/settings/research.settings';
import { VendorPlatform } from '../enums/platform-read-kind.enum';

const { settings } = researchSettingsRegistry;

/** The registry setting that switches each platform on or off. */
export const VENDOR_PLATFORM_SWITCH = new Map([
  [VendorPlatform.YOUTUBE, settings.vendorYoutubeEnabled],
  [VendorPlatform.REDDIT, settings.vendorRedditEnabled],
  [VendorPlatform.TIKTOK, settings.vendorTiktokEnabled],
  [VendorPlatform.TELEGRAM, settings.vendorTelegramEnabled],
  [VendorPlatform.THREADS, settings.vendorThreadsEnabled],
  [VendorPlatform.INSTAGRAM, settings.vendorInstagramEnabled],
  [VendorPlatform.X, settings.vendorXEnabled],
  [VendorPlatform.FACEBOOK, settings.vendorFacebookEnabled],
  [VendorPlatform.LINKEDIN, settings.vendorLinkedinEnabled],
  [VendorPlatform.SUBSTACK, settings.vendorSubstackEnabled],
  [VendorPlatform.WEB, settings.vendorWebEnabled],
]);

/** The switch of one platform. */
export function vendorSwitchOf(platform: VendorPlatform): typeof settings.vendorWebEnabled {
  return VENDOR_PLATFORM_SWITCH.get(platform) ?? settings.vendorWebEnabled;
}
