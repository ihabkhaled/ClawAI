import { Inject, Injectable, Optional } from '@nestjs/common';

import {
  HIGHLIGHT_MEDIA_WORKSPACE_PORT,
  HIGHLIGHT_MODEL_GATEWAY_PORT,
} from '../../contracts/constants/highlight-tokens.constants';
import type { MediaWorkspacePort } from '../../contracts/ports/highlight-media-workspace.port';
import type { ModelGatewayPort } from '../../contracts/ports/highlight-model-gateway.port';

/**
 * The ports of other packages JUDGE needs. Optional, so a missing one never stops the process:
 * JUDGE is then not registered, which leaves only the Highlight engine off.
 */
@Injectable()
export class HighlightSelectionPortsService {
  constructor(
    @Optional()
    @Inject(HIGHLIGHT_MODEL_GATEWAY_PORT)
    private readonly gateway?: ModelGatewayPort,
    @Optional()
    @Inject(HIGHLIGHT_MEDIA_WORKSPACE_PORT)
    private readonly files?: MediaWorkspacePort,
  ) {}

  hasJudge(): boolean {
    return this.gateway !== undefined && this.files !== undefined;
  }

  get models(): ModelGatewayPort {
    if (this.gateway === undefined) {
      throw new Error('HIGHLIGHT_MODEL_GATEWAY_PORT is not provided');
    }
    return this.gateway;
  }

  get workspace(): MediaWorkspacePort {
    if (this.files === undefined) {
      throw new Error('HIGHLIGHT_MEDIA_WORKSPACE_PORT is not provided');
    }
    return this.files;
  }
}
