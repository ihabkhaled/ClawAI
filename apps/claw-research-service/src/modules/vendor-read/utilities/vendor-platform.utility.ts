import { VENDOR_PLATFORM_HOSTS } from '../constants/vendor-read.constants';
import { VendorPlatform } from '../enums/platform-read-kind.enum';

/** The platform whose host a link is on (subdomains count), or null. */
export function vendorPlatformOfLink(link: string): VendorPlatform | null {
  let host: string;
  try {
    host = new URL(link).hostname.toLowerCase();
  } catch {
    return null;
  }
  for (const platform of Object.values(VendorPlatform)) {
    if (
      (VENDOR_PLATFORM_HOSTS.get(platform) ?? []).some(
        (known) => host === known || host.endsWith(`.${known}`),
      )
    ) {
      return platform;
    }
  }
  return null;
}
