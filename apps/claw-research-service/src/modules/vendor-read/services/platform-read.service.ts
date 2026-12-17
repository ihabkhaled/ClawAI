import { Injectable } from '@nestjs/common';

import type { PlatformContentKind } from '../../platform-content/enums/platform-content-kind.enum';
import type { VendorLinkRead } from '../types/vendor-read.types';
import { PlatformReadMode, VendorPlatform } from '../enums/platform-read-kind.enum';
import { wouldPassBudget } from '../utilities/budget.utility';
import { vendorPublicLink } from '../utilities/vendor-input.utility';
import { vendorPlatformOfLink } from '../utilities/vendor-platform.utility';
import { type VendorLinkPart, vendorRecordOf } from '../utilities/vendor-record.utility';
import { VendorReadService } from './vendor-read.service';

/**
 * The PLATFORM_READ step of the platform-content chain: asked only after our own server was refused and before
 * "archive" and "snippet only", only for a Deep research job, and only when an admin switched the link's platform
 * on and a row with a key exists (ADR-309 item 1). A link that is not public (a login in it, a key-like
 * parameter) is never handed to a vendor. The vendor receives the public link and nothing else.
 */
@Injectable()
export class PlatformReadService {
  constructor(private readonly vendor: VendorReadService) {}

  async read(
    jobId: string,
    canonicalUrl: string,
    kind: PlatformContentKind,
    signal?: AbortSignal,
    budgetMicroUsd?: number | null,
  ): Promise<VendorLinkRead> {
    const link = vendorPublicLink(canonicalUrl);
    if (link === null) {
      return { record: null, costMicroUsd: 0 };
    }
    // A platform with no row of its own falls to the page reader, which reads any public page as text.
    const platform = vendorPlatformOfLink(link) ?? VendorPlatform.WEB;
    let rows = await this.vendor.rowsFor(platform, PlatformReadMode.LINK);
    let used = platform;
    if (rows.length === 0 && platform !== VendorPlatform.WEB) {
      rows = await this.vendor.rowsFor(VendorPlatform.WEB, PlatformReadMode.LINK);
      used = VendorPlatform.WEB;
    }
    const parts: VendorLinkPart[] = [];
    let costMicroUsd = 0;
    for (const entry of rows) {
      // Rows are in priority order: a read kind that already delivered is not paid for twice.
      if (parts.some((part) => part.what === entry.row.what)) {
        continue;
      }
      // A row that could cost more than the job has left is not asked; the free readers still follow.
      if (wouldPassBudget(budgetMicroUsd, entry.row.reserveMicroUsd + costMicroUsd)) {
        continue;
      }
      const outcome = await this.vendor.call(entry, jobId, link, signal);
      costMicroUsd += outcome.costMicroUsd;
      if (outcome.result !== null && outcome.result.items.length > 0) {
        parts.push({ what: entry.row.what, items: outcome.result.items });
      }
    }
    return { record: vendorRecordOf(used, link, kind, parts), costMicroUsd };
  }
}
