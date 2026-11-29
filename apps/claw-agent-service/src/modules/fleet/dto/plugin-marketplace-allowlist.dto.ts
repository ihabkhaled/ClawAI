import { z } from 'zod';

import { PLUGIN_MARKETPLACE_LIMITS as L } from '../constants/plugin-marketplace.constants';
import {
  dedupeMarketplaceSources,
  marketplaceSourceProblem,
} from '../utilities/plugin-marketplace-source.utility';

/**
 * One allowlist entry: a marketplace source in the form the extension can
 * resolve (`https://…`, `git+https://…#ref` or an absolute folder).
 */
export const pluginMarketplaceSourceSchema = z
  .string()
  .max(L.entryLength)
  .superRefine((value, context) => {
    // Zod runs this even after `.max()` has failed. The length issue is already
    // reported, and no further work is done on an entry of unbounded size.
    if (value.length > L.entryLength) return;
    const problem = marketplaceSourceProblem(value);
    if (problem !== undefined) context.addIssue({ code: 'custom', message: problem });
  });

/**
 * F081 organization plugin marketplace allowlist.
 *
 * The size bound applies before de-duplication, so a payload of repeats is
 * refused rather than collapsed. The stored list is normalized and unique;
 * `[]` is valid and means no marketplace is allowed. Whether null means "no
 * opinion" is decided by the caller, which wraps this in `.nullable()`.
 */
export const pluginMarketplaceAllowlistSchema = z
  .array(pluginMarketplaceSourceSchema)
  .max(L.entries)
  .transform(dedupeMarketplaceSources);
