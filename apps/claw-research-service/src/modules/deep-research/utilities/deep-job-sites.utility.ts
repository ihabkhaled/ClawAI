import {
  PlatformAccessMethod,
  PlatformCategory,
  type ResearchPlatform,
} from '../../../generated/prisma';
import type { DeepJobSitePlatform } from '../types/deep-research.types';

/**
 * The enabled registry sites a job may limit a query to (`site:<first domain>`),
 * priority order. Shops are left out: a research job is not a product search.
 */
export function sitePlatformsOf(platforms: readonly ResearchPlatform[]): DeepJobSitePlatform[] {
  return platforms.flatMap((platform) => {
    const domain = platform.domains.at(0);
    return platform.accessMethod === PlatformAccessMethod.SITE_SEARCH &&
      platform.category !== PlatformCategory.COMMERCE &&
      domain !== undefined
      ? [{ domain }]
      : [];
  });
}
