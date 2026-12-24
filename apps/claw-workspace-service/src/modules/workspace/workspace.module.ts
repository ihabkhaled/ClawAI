import { WorkspaceMentionService } from './services/workspace-mention.service';
import { Module } from '@nestjs/common';
import { BitbucketAdapter } from './adapters/bitbucket.adapter';
import { AbuseSignalClient } from './clients/abuse-signal.client';
import { ClickUpAdapter } from './adapters/clickup.adapter';
import { ConfluenceAdapter } from './adapters/confluence.adapter';
import { FigmaAdapter } from './adapters/figma.adapter';
import { FigmaDesignAnalyzerHelper } from './adapters/figma-design-analyzer.helper';
import { GitHubAdapter } from './adapters/github.adapter';
import { GitHubWriteActionsHelper } from './adapters/github-write-actions.helper';
import { GitLabAdapter } from './adapters/gitlab.adapter';
import { GitLabWriteActionsHelper } from './adapters/gitlab-write-actions.helper';
import { GmailAdapter } from './adapters/gmail.adapter';
import { GmailAttachmentHelper } from './adapters/gmail-attachment.helper';
import { GmailComposeHelper } from './adapters/gmail-compose.helper';
import { GoogleCalendarAdapter } from './adapters/google-calendar.adapter';
import { GoogleDriveAdapter } from './adapters/google-drive.adapter';
import { JiraAdapter } from './adapters/jira.adapter';
import { OneDriveAdapter } from './adapters/onedrive.adapter';
import { OutlookCalendarAdapter } from './adapters/outlook-calendar.adapter';
import { SharePointAdapter } from './adapters/sharepoint.adapter';
import { SlackAdapter } from './adapters/slack.adapter';
import { WorkspaceAdapterFactory } from './adapters/workspace-adapter.factory';
import { WorkspaceSyncConsumer } from './consumers/workspace-sync.consumer';
import { SyncHealthController } from './controllers/sync-health.controller';
import { SyncHealthInternalController } from './controllers/sync-health-internal.controller';
import { WorkspaceConnectorController } from './controllers/workspace-connector.controller';
import { WorkspaceOAuthController } from './controllers/workspace-oauth.controller';
import { WorkspaceObjectController } from './controllers/workspace-object.controller';
import { WorkspaceProviderRegistryController } from './controllers/workspace-provider-registry.controller';
import { WorkspaceSearchController } from './controllers/workspace-search.controller';
import { WorkspaceSearchInternalController } from './controllers/workspace-search-internal.controller';
import { FigmaDesignController } from './controllers/figma-design.controller';
import { ConnectorActivationManager } from './managers/connector-activation.manager';
import { OAuthTokenManager } from './managers/oauth-token.manager';
import { OrphanSyncRecoveryManager } from './managers/orphan-sync-recovery.manager';
import { StaleDetectorManager } from './managers/stale-detector.manager';
import { TokenRefreshManager } from './managers/token-refresh.manager';
import { WorkspaceHealthManager } from './managers/workspace-health.manager';
import { WorkspaceObjectManager } from './managers/workspace-object.manager';
import { WorkspaceSearchManager } from './managers/workspace-search.manager';
import { WorkspaceSyncManager } from './managers/workspace-sync.manager';
import { SyncCadenceSeederManager } from './managers/sync-cadence-seeder.manager';
import { WorkspaceSyncSchedulerManager } from './managers/workspace-sync-scheduler.manager';
import { ProviderAppConfigRepository } from './repositories/provider-app-config.repository';
import { ProviderDefinitionRepository } from './repositories/provider-definition.repository';
import { SyncCadenceRepository } from './repositories/sync-cadence.repository';
import { ConnectorGrantRepository } from '../connector-access/repositories/connector-grant.repository';
import { ConnectorAccessService } from '../connector-access/services/connector-access.service';
import { WorkspaceEventRepository } from '../workspace-events/repositories/workspace-event.repository';
import { WorkspaceSyncEventBridgeService } from '../workspace-events/services/workspace-sync-event-bridge.service';
import { WorkspaceConnectorRepository } from './repositories/workspace-connector.repository';
import { WorkspaceObjectRepository } from './repositories/workspace-object.repository';
import { ProviderAppConfigService } from './services/provider-app-config.service';
import { ProviderRegistryService } from './services/provider-registry.service';
import { SyncHealthService } from './services/sync-health.service';
import { FigmaDesignService } from './services/figma-design.service';
import { WorkspaceConnectorService } from './services/workspace-connector.service';
import { WorkspaceObjectService } from './services/workspace-object.service';
import { WorkspaceSearchService } from './services/workspace-search.service';
import { WorkspaceEntitlementService } from './services/workspace-entitlement.service';

@Module({
  controllers: [
    WorkspaceConnectorController,
    WorkspaceOAuthController,
    WorkspaceObjectController,
    WorkspaceProviderRegistryController,
    WorkspaceSearchController,
    WorkspaceSearchInternalController,
    SyncHealthController,
    SyncHealthInternalController,
    FigmaDesignController,
  ],
  providers: [
    WorkspaceMentionService,
    WorkspaceConnectorRepository,
    WorkspaceObjectRepository,
    ProviderDefinitionRepository,
    ProviderAppConfigRepository,
    SyncCadenceRepository,
    ConnectorAccessService,
    ConnectorGrantRepository,
    WorkspaceEventRepository,
    WorkspaceSyncEventBridgeService,
    WorkspaceConnectorService,
    AbuseSignalClient,
    WorkspaceEntitlementService,
    WorkspaceObjectService,
    WorkspaceSearchService,
    ProviderRegistryService,
    ProviderAppConfigService,
    SyncHealthService,
    FigmaDesignService,
    FigmaDesignAnalyzerHelper,
    OAuthTokenManager,
    TokenRefreshManager,
    WorkspaceHealthManager,
    WorkspaceSyncManager,
    WorkspaceSyncSchedulerManager,
    SyncCadenceSeederManager,
    StaleDetectorManager,
    OrphanSyncRecoveryManager,
    WorkspaceObjectManager,
    WorkspaceSearchManager,
    ConnectorActivationManager,
    WorkspaceSyncConsumer,
    WorkspaceAdapterFactory,
    GitHubAdapter,
    GitHubWriteActionsHelper,
    GitLabAdapter,
    GitLabWriteActionsHelper,
    BitbucketAdapter,
    SlackAdapter,
    JiraAdapter,
    ConfluenceAdapter,
    GoogleDriveAdapter,
    GmailAdapter,
    GmailAttachmentHelper,
    GmailComposeHelper,
    SharePointAdapter,
    OneDriveAdapter,
    FigmaAdapter,
    ClickUpAdapter,
    GoogleCalendarAdapter,
    OutlookCalendarAdapter,
  ],
  exports: [
    WorkspaceMentionService,
    WorkspaceConnectorService,
    WorkspaceObjectService,
    WorkspaceSearchService,
    ProviderRegistryService,
    ProviderAppConfigService,
    SyncHealthService,
    WorkspaceSyncSchedulerManager,
    WorkspaceAdapterFactory,
    OAuthTokenManager,
    // DeliveryModule finds the user's own Drive connection and its token through these.
    TokenRefreshManager,
    WorkspaceConnectorRepository,
  ],
})
export class WorkspaceModule {}
