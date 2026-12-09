import { Injectable, Logger } from '@nestjs/common';

import { ResearchGovernanceSettingsService } from '../../governance/services/research-governance-settings.service';

/**
 * The admin switch `platformContentEnabled` (database column of the governance settings, no env var), read
 * through the settings the research runs already cache. Only an explicit `false` turns it off. A settings
 * read that fails fails OPEN (on, the built-in default) and is logged once per process.
 */
@Injectable()
export class PlatformContentSettingsService {
  private readonly logger = new Logger(PlatformContentSettingsService.name);
  private warned = false;

  constructor(private readonly governance: ResearchGovernanceSettingsService) {}

  async isEnabled(): Promise<boolean> {
    try {
      const { settings } = await this.governance.current();
      return settings.platformContentEnabled !== false;
    } catch {
      if (!this.warned) {
        this.warned = true;
        this.logger.warn('platform-content switch unreadable, treating it as on');
      }
      return true;
    }
  }
}
