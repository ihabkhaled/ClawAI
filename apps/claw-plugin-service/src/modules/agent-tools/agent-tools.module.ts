import { Module } from '@nestjs/common';

import { McpServersModule } from '../mcp-servers/mcp-servers.module';
import { RuntimeSettingsModule } from '../runtime-settings/runtime-settings.module';
import { AgentToolsController } from './controllers/agent-tools.controller';
import { AgentToolsRepository } from './repositories/agent-tools.repository';
import { AgentToolsService } from './services/agent-tools.service';

/** The tool list of the VS Code coding agent. Read only: running a tool is the runtime module's invoke route. */
@Module({
  imports: [McpServersModule, RuntimeSettingsModule],
  controllers: [AgentToolsController],
  providers: [AgentToolsService, AgentToolsRepository],
})
export class AgentToolsModule {}
