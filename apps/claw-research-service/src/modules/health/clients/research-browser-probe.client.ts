import { Injectable } from '@nestjs/common';

import { HEADLESS_BROWSER_PORT } from '../../../common/constants/headless-fetch.constants';
import {
  RESEARCH_BROWSER_HOST,
  RESEARCH_BROWSER_PROBE_TIMEOUT_MS,
} from '../constants/health.constants';
import { probeTcpPort } from '../utilities/tcp-probe.utility';

/** Asks whether the `research-browser` container's browser port is open: the check its own healthcheck makes. */
@Injectable()
export class ResearchBrowserProbeClient {
  async isListening(): Promise<boolean> {
    return probeTcpPort(
      RESEARCH_BROWSER_HOST,
      HEADLESS_BROWSER_PORT,
      RESEARCH_BROWSER_PROBE_TIMEOUT_MS,
    );
  }
}
