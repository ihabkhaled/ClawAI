import { Injectable, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { researchSettingsRegistry } from '../../tunable-settings/settings/research.settings';
import { readResearchSetting } from '../../tunable-settings/utilities/research-tunables.utility';
import { vendorSwitchOf } from '../constants/vendor-platform-switch.constants';
import type { VendorPlatform } from '../enums/platform-read-kind.enum';
import type { VendorCallSettings, VendorCaps, VendorTryLimits } from '../types/vendor-read.types';

/** The one reader of the vendor-read registry keys. A reader that is missing or fails serves the (off, capped) defaults. */
@Injectable()
export class VendorReadSettingsService {
  constructor(@Optional() private readonly reader?: CachedSettingsReader) {}

  platformEnabled(platform: VendorPlatform): boolean {
    return readResearchSetting(this.reader, vendorSwitchOf(platform));
  }

  caps(): VendorCaps {
    const { settings } = researchSettingsRegistry;
    return {
      jobMicroUsd: readResearchSetting(this.reader, settings.vendorJobCapMicroUsd),
      dayMicroUsd: readResearchSetting(this.reader, settings.vendorDayCapMicroUsd),
      facebookJobMicroUsd: readResearchSetting(this.reader, settings.vendorFacebookJobCapMicroUsd),
      facebookDayMicroUsd: readResearchSetting(this.reader, settings.vendorFacebookDayCapMicroUsd),
    };
  }

  /** The own, tiny cap of an admin Try or Test of a paid vendor row. */
  tryLimits(): VendorTryLimits {
    const { settings } = researchSettingsRegistry;
    return {
      maxChargeMicroUsd: readResearchSetting(this.reader, settings.vendorTryMaxChargeMicroUsd),
      maxItems: readResearchSetting(this.reader, settings.vendorTryMaxItems),
    };
  }

  call(): VendorCallSettings {
    const { settings } = researchSettingsRegistry;
    return {
      resultsPerPlatform: readResearchSetting(this.reader, settings.vendorResultsPerPlatform),
      runTimeoutSeconds: readResearchSetting(this.reader, settings.vendorRunTimeoutSeconds),
      pollIntervalMs: readResearchSetting(this.reader, settings.vendorPollIntervalMs),
      callTimeoutMs: readResearchSetting(this.reader, settings.vendorCallTimeoutMs),
      spendRedisTimeoutMs: readResearchSetting(this.reader, settings.vendorSpendRedisTimeoutMs),
      textMaxChars: readResearchSetting(this.reader, settings.vendorTextMaxChars),
    };
  }
}
