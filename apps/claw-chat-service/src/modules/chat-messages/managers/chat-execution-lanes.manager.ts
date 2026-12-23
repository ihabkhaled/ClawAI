import { ProviderRecoveryManager } from './provider-recovery.manager';
import { ProviderRequestBodyManager } from './provider-request-body.manager';
import { ProviderConnectorConfigManager } from './provider-connector-config.manager';
import { ProviderTransportManager } from './provider-transport.manager';
import { ImageGenerationDispatchManager } from './image-generation-dispatch.manager';
import { FileRenderClient } from '../clients/file-render.client';
import { FileTransformClient } from '../../file-turn/clients/file-transform.client';
import { FileGenerationDispatchManager } from './file-generation-dispatch.manager';
import { OllamaToolLoopManager } from './ollama-tool-loop.manager';
import { ProviderStreamTransportManager } from './provider-stream-transport.manager';
import type { ChatExecutionLaneDependencies } from '../types/chat-execution-collaborators.types';

/**
 * Builds the collaborators that carry a provider call: request bodies, transports, the
 * Ollama tool loop, the image and file lanes and provider recovery. Billing stays with
 * the host.
 */
export class ChatExecutionLanesManager {
  readonly requestBodies: ProviderRequestBodyManager;
  readonly connectorConfig: ProviderConnectorConfigManager;
  readonly transport: ProviderTransportManager;
  readonly streamTransport: ProviderStreamTransportManager;
  readonly toolLoop: OllamaToolLoopManager;
  readonly imageDispatch: ImageGenerationDispatchManager;
  readonly fileDispatch: FileGenerationDispatchManager;
  readonly recovery: ProviderRecoveryManager;

  constructor(deps: ChatExecutionLaneDependencies) {
    const { logger, contextAssembly, toolCatalogs, providerReplies, accessControlService } = deps;
    this.requestBodies = new ProviderRequestBodyManager(
      logger,
      contextAssembly,
      toolCatalogs,
      deps.samplingSupport,
      deps.geminiFilesApiManager,
    );
    this.connectorConfig = new ProviderConnectorConfigManager(logger, deps.resolveOllamaBaseUrl);
    this.transport = new ProviderTransportManager(
      logger,
      this.requestBodies,
      providerReplies,
      this.connectorConfig,
      deps.localModelSelection,
      deps.markProviderDispatch,
    );
    this.streamTransport = new ProviderStreamTransportManager(
      logger,
      contextAssembly,
      toolCatalogs,
      this.requestBodies,
      this.connectorConfig,
      this.transport,
      deps.thinkingOfFailedStreams,
      deps.providerStreamExecutor,
      deps.streamCancellation,
    );
    this.toolLoop = new OllamaToolLoopManager(
      logger,
      accessControlService,
      deps.chatStreamService,
      this.requestBodies,
      providerReplies,
      deps.withSearchedVideos,
      deps.withAttachmentDelivery,
      deps.settings,
    );
    this.imageDispatch = new ImageGenerationDispatchManager(
      logger,
      accessControlService,
      deps.buildImagePromptFromVision,
    );
    this.fileDispatch = new FileGenerationDispatchManager(
      logger,
      accessControlService,
      deps.fileWriterCandidates,
      deps.localModelSelection,
      deps.callProvider,
      new FileRenderClient(),
      deps.settings,
      new FileTransformClient(),
      deps.streamCancellation,
    );
    this.recovery = new ProviderRecoveryManager(
      logger,
      contextAssembly,
      deps.samplingSupport,
      deps.sharedProviderBreaker,
      deps.modelOutputLimits,
      deps.modelUnavailable,
      deps.paygRequestedMaxOutputTokens,
    );
  }
}
