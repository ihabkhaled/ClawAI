import { Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import {
  ENTITLEMENTS_ADAPTER,
  EntitlementsAdapter,
  hasPlanFeature,
} from '@claw/shared-entitlements';

import { InvokeErrorCode } from '../../../common/enums/invoke-error-code.enum';
import { McpServersRepository } from '../../mcp-servers/repositories/mcp-servers.repository';
import { RuntimeSettingsManager } from '../../runtime-settings/managers/runtime-settings.manager';
import {
  AGENT_TOOLS_CONNECT_PATH,
  AGENT_TOOLS_SERVERS_PATH,
} from '../constants/agent-tools.constants';
import { AgentToolsRepository } from '../repositories/agent-tools.repository';
import type { AgentSourceView, AgentToolsView } from '../types/agent-tools.types';
import { buildPluginSource, buildServerSource } from '../utilities/build-agent-sources.utility';

/**
 * What the signed-in user's coding agent may offer its model: the tools of their own installs and
 * their own MCP servers, each with the state the web app shows. It never runs anything and never
 * returns a credential or an address; running a tool stays `POST /plugins/invoke`, with its consent
 * flow. Every read is scoped by the JWT user, so another user's id has no way in.
 */
@Injectable()
export class AgentToolsService {
  private readonly logger = new Logger(AgentToolsService.name);

  constructor(
    private readonly repository: AgentToolsRepository,
    private readonly servers: McpServersRepository,
    private readonly settings: RuntimeSettingsManager,
    @Inject(ENTITLEMENTS_ADAPTER) private readonly entitlements: EntitlementsAdapter,
  ) {}

  async list(userId: string, now: number = Date.now()): Promise<AgentToolsView> {
    const base = { connectPath: AGENT_TOOLS_CONNECT_PATH, serversPath: AGENT_TOOLS_SERVERS_PATH };
    if (!(await this.planAllows(userId))) return { ...base, planAllowed: false, sources: [] };
    const limits = await this.settings.loadAgentTools();
    const installs = await this.repository.findInstalls(userId, limits.installsMax);
    const sources: AgentSourceView[] = installs
      .map((install) => buildPluginSource(install, limits))
      .filter((source): source is AgentSourceView => source !== null);
    if ((await this.settings.load()).userServersEnabled) {
      const owned = await this.servers.findAllOwned(userId, limits.serversMax);
      sources.push(
        ...owned
          .filter((server) => server.ownerUserId === userId)
          .map((server) => buildServerSource(server, now, limits)),
      );
    }
    return { ...base, planAllowed: true, sources: this.capTools(sources, limits.toolsMax) };
  }

  /** At most `toolsMax` (agentTools.maxTools) tools in total; sources keep their order and the rest are cut off. */
  private capTools(sources: AgentSourceView[], toolsMax: number): AgentSourceView[] {
    let left = toolsMax;
    return sources.map((source) => {
      const tools = source.tools.slice(0, left);
      left -= tools.length;
      return { ...source, tools };
    });
  }

  private async planAllows(userId: string): Promise<boolean> {
    try {
      return hasPlanFeature(await this.entitlements.getEntitlements(userId), 'allowPlugins');
    } catch {
      this.logger.error('list: entitlements lookup failed, failing closed');
      throw new ServiceUnavailableException({
        message: 'Your plan could not be checked right now',
        errorCode: InvokeErrorCode.QUOTA_UNAVAILABLE,
      });
    }
  }
}
