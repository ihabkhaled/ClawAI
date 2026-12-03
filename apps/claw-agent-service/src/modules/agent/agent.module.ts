import { Module } from '@nestjs/common';
import { PrismaModule } from '../../infrastructure/database/prisma/prisma.module';
import { RedisModule } from '../../infrastructure/redis/redis.module';
import { ChannelsModule } from '../channels/channels.module';
import { FleetModule } from '../fleet/fleet.module';
import { AuthRateLimitModule } from '../auth-rate-limit/auth-rate-limit.module';
import { AgentSessionController } from './controllers/agent-session.controller';
import { AgentCommandController } from './controllers/agent-command.controller';
import { AgentRepoController } from './controllers/agent-repo.controller';
import { AgentEventController } from './controllers/agent-event.controller';
import { AgentAuthController } from './controllers/agent-auth.controller';
import { AgentDeviceController } from './controllers/agent-device.controller';
import { AgentCommandStreamController } from './controllers/agent-command-stream.controller';
import { AgentScheduledCommandController } from './controllers/agent-scheduled-command.controller';
import { CapabilityController } from './controllers/capability.controller';
import { CapabilityCliController } from './controllers/capability-cli.controller';
import { CapabilityStreamController } from './controllers/capability-stream.controller';
import { AgentTerminalInternalController } from './controllers/agent-terminal-internal.controller';
import { RuntimeProtocolController } from './controllers/runtime-protocol.controller';
import { AgentRunnerController } from './controllers/agent-runner.controller';
import { RoutineWebhookController } from './controllers/routine-webhook.controller';
import { RoutineSecretController } from './controllers/routine-secret.controller';
import { AgentMobileController } from './controllers/agent-mobile.controller';
import { AgentSessionService } from './services/agent-session.service';
import { AgentCommandService } from './services/agent-command.service';
import { AgentRepoService } from './services/agent-repo.service';
import { AgentEventService } from './services/agent-event.service';
import { PairingService } from './services/pairing.service';
import { DeviceCodeService } from './services/device-code.service';
import { RefreshService } from './services/refresh.service';
import { AccountStandingService } from './services/account-standing.service';
import { AccountStandingClient } from './clients/account-standing.client';
import { AccountCredentialRepository } from './repositories/account-credential.repository';
import { AccountStandingSweeperManager } from './managers/account-standing-sweeper.manager';
import { DeviceService } from './services/device.service';
import { TokenService } from './services/token.service';
import { RevocationCacheService } from './services/revocation-cache.service';
import { PolicyService } from './services/policy.service';
import { CommandRiskService } from './services/command-risk.service';
import { CapabilityDualWriteMetricsService } from './services/capability-dual-write-metrics.service';
import { CapabilityEventBusService } from './services/capability-event-bus.service';
import { CapabilityRiskService } from './services/capability-risk.service';
import { CapabilityService } from './services/capability.service';
import { CommandStreamService } from './services/command-stream.service';
import { ScheduledCommandService } from './services/scheduled-command.service';
import { RemoteTriggerService } from './services/remote-trigger.service';
import { RemoteJobRunner, RemoteTriggerIdempotencyStore } from './services/remote-trigger.ports';
import { SchedulerRemoteJobRunner } from './services/scheduler-remote-job-runner.service';
import { RemoteTriggerIdempotencyRepository } from './repositories/remote-trigger-idempotency.repository';
import { AgentTerminalSeedService } from './services/agent-terminal-seed.service';
import { RuntimeProtocolService } from './services/runtime-protocol.service';
import { RunnerService } from './services/runner.service';
import { RunnerCredentialService } from './services/runner-credential.service';
import { RoutineSecretService } from './services/routine-secret.service';
import { RoutineWebhookService } from './services/routine-webhook.service';
import { AgentMobileService } from './services/agent-mobile.service';
import { RoutineWebhookRateStore } from './services/routine-webhook.ports';
import { RoutineWebhookRateRepository } from './repositories/routine-webhook-rate.repository';
import { AgentSessionManager } from './managers/agent-session.manager';
import { AgentCommandManager } from './managers/agent-command.manager';
import { PairingCleanupManager } from './managers/pairing-cleanup.manager';
import { RefreshCleanupManager } from './managers/refresh-cleanup.manager';
import { SchedulerManager } from './managers/scheduler.manager';
import { CapabilityApprovalManager } from './managers/capability-approval.manager';
import { CapabilityExpirySweeperManager } from './managers/capability-expiry-sweeper.manager';
import { AgentSessionRepository } from './repositories/agent-session.repository';
import { AgentCommandRepository } from './repositories/agent-command.repository';
import { AgentRepoRepository } from './repositories/agent-repo.repository';
import { AgentEventRepository } from './repositories/agent-event.repository';
import { DeviceRepository } from './repositories/device.repository';
import { RefreshTokenRepository } from './repositories/refresh-token.repository';
import { PairingRequestRepository } from './repositories/pairing-request.repository';
import { DeviceCodeRequestRepository } from './repositories/device-code-request.repository';
import { PolicyRepository } from './repositories/policy.repository';
import { ScheduledCommandRepository } from './repositories/scheduled-command.repository';
import { CapabilityInvocationRepository } from './repositories/capability-invocation.repository';
import { RoutineSecretRepository } from './repositories/routine-secret.repository';
import { RunnerRepository } from './repositories/runner.repository';
import { RunnerCredentialRepository } from './repositories/runner-credential.repository';
import { AgentKeyGuard } from '../../common/guards/agent-key.guard';
import { DeviceAccessGuard } from '../../common/guards/device-access.guard';
import { ScopeGuard } from '../../common/guards/scope.guard';
import { CompatAgentGuard } from '../../common/guards/compat-agent.guard';
import { RunnerTokenGuard } from '../../common/guards/runner-token.guard';

@Module({
  imports: [PrismaModule, RedisModule, ChannelsModule, FleetModule, AuthRateLimitModule],
  controllers: [
    AgentSessionController,
    AgentCommandController,
    AgentRepoController,
    AgentEventController,
    AgentAuthController,
    AgentDeviceController,
    AgentCommandStreamController,
    AgentScheduledCommandController,
    CapabilityController,
    CapabilityCliController,
    CapabilityStreamController,
    AgentTerminalInternalController,
    RuntimeProtocolController,
    AgentRunnerController,
    RoutineWebhookController,
    RoutineSecretController,
    AgentMobileController,
  ],
  providers: [
    AgentSessionService,
    AgentCommandService,
    AgentRepoService,
    AgentEventService,
    PairingService,
    DeviceCodeService,
    RefreshService,
    AccountStandingService,
    AccountStandingClient,
    AccountCredentialRepository,
    AccountStandingSweeperManager,
    DeviceService,
    TokenService,
    RevocationCacheService,
    PolicyService,
    CommandRiskService,
    CapabilityDualWriteMetricsService,
    CapabilityEventBusService,
    CapabilityRiskService,
    CapabilityService,
    CommandStreamService,
    ScheduledCommandService,
    RemoteTriggerService,
    { provide: RemoteJobRunner, useClass: SchedulerRemoteJobRunner },
    { provide: RemoteTriggerIdempotencyStore, useClass: RemoteTriggerIdempotencyRepository },
    AgentTerminalSeedService,
    RuntimeProtocolService,
    RunnerService,
    RunnerCredentialService,
    RoutineWebhookService,
    RoutineSecretService,
    AgentMobileService,
    { provide: RoutineWebhookRateStore, useClass: RoutineWebhookRateRepository },
    AgentSessionManager,
    AgentCommandManager,
    PairingCleanupManager,
    RefreshCleanupManager,
    SchedulerManager,
    CapabilityApprovalManager,
    CapabilityExpirySweeperManager,
    AgentSessionRepository,
    AgentCommandRepository,
    AgentRepoRepository,
    AgentEventRepository,
    DeviceRepository,
    RefreshTokenRepository,
    PairingRequestRepository,
    DeviceCodeRequestRepository,
    PolicyRepository,
    ScheduledCommandRepository,
    CapabilityInvocationRepository,
    RoutineSecretRepository,
    RunnerRepository,
    RunnerCredentialRepository,
    AgentKeyGuard,
    DeviceAccessGuard,
    ScopeGuard,
    CompatAgentGuard,
    RunnerTokenGuard,
  ],
  exports: [CapabilityApprovalManager],
})
export class AgentModule {}
