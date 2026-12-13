import { Inject, Injectable, Optional } from '@nestjs/common';

import {
  HIGHLIGHT_MEDIA_TOOL_PORT,
  HIGHLIGHT_MEDIA_WORKSPACE_PORT,
  HIGHLIGHT_MODEL_GATEWAY_PORT,
} from '../../contracts/constants/highlight-tokens.constants';
import type { MediaToolPort } from '../../contracts/ports/highlight-media-tool.port';
import type { MediaWorkspacePort } from '../../contracts/ports/highlight-media-workspace.port';
import type { ModelGatewayPort } from '../../contracts/ports/highlight-model-gateway.port';

/**
 * The ports of other packages JUDGE needs. Optional, so a missing one never stops the process:
 * JUDGE is then not registered, which leaves only the Highlight engine off. The media tool is optional
 * on its own: it only cuts the candidates' close-look sheets.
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
    @Optional() @Inject(HIGHLIGHT_MEDIA_TOOL_PORT) private readonly media?: MediaToolPort,
  ) {}

  hasJudge(): boolean {
    return this.gateway !== undefined && this.files !== undefined;
  }

  /** The close look needs the media tool; without it the judges see the sweep sheets only. */
  hasLook(): boolean {
    return this.media !== undefined && this.files !== undefined;
  }

  get tool(): MediaToolPort {
    if (this.media === undefined) throw new Error('HIGHLIGHT_MEDIA_TOOL_PORT is not provided');
    return this.media;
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
