import { PAYG_ENABLED_SETTING_KEY } from '@claw/shared-constants';
import { CachedSettingsReader } from '@claw/shared-settings';
import { Injectable } from '@nestjs/common';

import { SystemSettingService } from '../../system-settings/services/system-setting.service';
import { authSettingsRegistry } from '../../tunable-settings/settings/auth.settings';
import { type CreditNoticeView } from '../types/credit-notice.types';

/** Read only: the notice never turns charging on. The pilot list is per user and is not "charging is on". */
@Injectable()
export class CreditNoticeService {
  constructor(
    private readonly settings: SystemSettingService,
    private readonly tunables: CachedSettingsReader,
  ) {}

  async read(): Promise<CreditNoticeView> {
    return {
      charging: await this.settings.isEnabled(PAYG_ENABLED_SETTING_KEY, false),
      startDate: this.tunables.get(authSettingsRegistry.settings.freeCreditNoticeDate),
    };
  }
}
