import { Inject, Injectable, Optional } from '@nestjs/common';

import {
  HIGHLIGHT_CHARGE_PORT,
  HIGHLIGHT_MEDIA_TOOL_PORT,
  HIGHLIGHT_MEDIA_WORKSPACE_PORT,
  HIGHLIGHT_MODEL_GATEWAY_PORT,
} from '../../contracts/constants/highlight-tokens.constants';
import type { ChargePort } from '../../contracts/ports/highlight-charge.port';
import type { MediaToolPort } from '../../contracts/ports/highlight-media-tool.port';
import type { MediaWorkspacePort } from '../../contracts/ports/highlight-media-workspace.port';
import type { ModelGatewayPort } from '../../contracts/ports/highlight-model-gateway.port';

/**
 * The ports of other packages that TRANSCRIBE and OBSERVE need. All optional, so a missing
 * one never stops the process: a stage whose ports are missing is simply not registered, which
 * leaves only the Highlight engine off.
 */
@Injectable()
export class HighlightAnalysisPortsService {
  constructor(
    @Optional() @Inject(HIGHLIGHT_MEDIA_TOOL_PORT) private readonly media?: MediaToolPort,
    @Optional()
    @Inject(HIGHLIGHT_MEDIA_WORKSPACE_PORT)
    private readonly files?: MediaWorkspacePort,
    @Optional() @Inject(HIGHLIGHT_CHARGE_PORT) private readonly billing?: ChargePort,
    @Optional()
    @Inject(HIGHLIGHT_MODEL_GATEWAY_PORT)
    private readonly gateway?: ModelGatewayPort,
  ) {}

  hasMedia(): boolean {
    return this.media !== undefined && this.files !== undefined;
  }

  /** What OBSERVE needs: the media files, the model gateway and the charge port. */
  hasObserve(): boolean {
    return this.files !== undefined && this.billing !== undefined && this.gateway !== undefined;
  }

  get tool(): MediaToolPort {
    if (this.media === undefined) throw new Error('HIGHLIGHT_MEDIA_TOOL_PORT is not provided');
    return this.media;
  }

  get workspace(): MediaWorkspacePort {
    if (this.files === undefined) {
      throw new Error('HIGHLIGHT_MEDIA_WORKSPACE_PORT is not provided');
    }
    return this.files;
  }

  get charge(): ChargePort {
    if (this.billing === undefined) throw new Error('HIGHLIGHT_CHARGE_PORT is not provided');
    return this.billing;
  }

  get models(): ModelGatewayPort {
    if (this.gateway === undefined) {
      throw new Error('HIGHLIGHT_MODEL_GATEWAY_PORT is not provided');
    }
    return this.gateway;
  }
}
