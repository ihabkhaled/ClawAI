import { TurnClientStore } from '../repositories/turn-client.store';
import { HttpStatus, Injectable, Optional } from '@nestjs/common';
import { resolvePlanLimit, type UserEntitlements } from '@claw/shared-entitlements';
import { EventPattern } from '@claw/shared-types';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { randomBytes } from 'node:crypto';

import { CachedSettingsReader } from '@claw/shared-settings';

import { ResearchMode } from '../../../common/enums/research-mode.enum';
import { BusinessException, EntityNotFoundException } from '../../../common/errors';
import { chatSettingsRegistry } from '../../tunable-settings/settings/chat.settings';
import { readChatSetting } from '../../tunable-settings/utilities/chat-setting-reader.utility';
import { MessageRole, type Prisma } from '../../../generated/prisma';
import { ChatThreadsRepository } from '../../chat-threads/repositories/chat-threads.repository';
import { RUNTIME_V2_ACTIVE_TTL_SECONDS } from '../constants/runtime-v2-run.constants';
import type { RuntimeStartDto } from '../dto/runtime-v2.dto';
import { ChatMessagesRepository } from '../repositories/chat-messages.repository';
import { RuntimeV2Store } from '../repositories/runtime-v2.store';
import type { RuntimeV2RoutingSelection } from '../types/runtime-v2-routing.types';
import type { RuntimeV2BoundInput, RuntimeV2StartAck } from '../types/runtime-v2-store.types';
import { runtimeV2MessageMetadataSchema } from '../types/runtime-v2-run.types';
import { appLanguageField } from '../utilities/user-message-metadata.utility';
import {
  assertResearchModeRunnable,
  runtimeStartCarrierMetadata,
} from '../utilities/runtime-v2-start-carriers.utility';
import { assertWorkspaceContextWithinLimit } from '../utilities/runtime-v2-workspace-context.utility';
import {
  resolveRuntimeRouting,
  runtimeV2AutoPlanFields,
} from '../utilities/runtime-v2-routing.utility';
import { RuntimeV2AccessService } from './runtime-v2-access.service';
import { ZeroRetentionService } from './zero-retention.service';

@Injectable()
export class RuntimeV2RunService {
  constructor(
    private readonly threads: ChatThreadsRepository,
    private readonly messages: ChatMessagesRepository,
    private readonly access: RuntimeV2AccessService,
    private readonly store: RuntimeV2Store,
    private readonly rabbit: RabbitMQService,
    // Optional so hand-built specs keep their shape. Absent → the header is
    // ignored, exactly as before F055.
    @Optional() private readonly zeroRetention?: ZeroRetentionService,
    // Optional for the same reason. Absent → the run's usage rows name no app.
    @Optional() private readonly turnClients?: TurnClientStore,
    // Optional for the same reason. Absent → the context size limit is the setting's default.
    @Optional() private readonly settings?: CachedSettingsReader,
  ) {}

  async start(
    ownerId: string,
    request: RuntimeStartDto,
    zeroRetention?: boolean,
  ): Promise<RuntimeV2StartAck> {
    // Everything the request alone decides is refused first: before the thread
    // is read, a quota is reserved, a row is written or an event is published.
    const routing = this.checkCarriers(request);
    const thread = await this.threads.findById(request.threadId);
    if (thread?.userId !== ownerId) {
      throw new EntityNotFoundException('ChatThread', request.threadId);
    }

    // The plan first: an expired trial is refused under its own code.
    const entitlements = await this.access.entitlementsFor(ownerId);
    const researchMode = await this.gatedResearchMode(ownerId, request);
    await this.access.reserveStart(ownerId, request);
    const messageId = `msg_${randomBytes(16).toString('hex')}`;
    let acknowledgement: RuntimeV2StartAck;
    try {
      acknowledgement = await this.store.start({
        ownerId,
        messageId,
        request,
        ttlSeconds: RUNTIME_V2_ACTIVE_TTL_SECONDS,
      });
    } catch (error) {
      await this.releaseAdmission(ownerId, request.clientRequestId);
      throw error;
    }

    const binding = this.binding(ownerId, acknowledgement, request);
    if (acknowledgement.replayed) {
      return this.completeReplay(ownerId, request, acknowledgement, routing, entitlements);
    }

    try {
      // Marked before the prompt is stored or published, so however fast the
      // run ends, its terminal event finds the mark and purges it (F055).
      await this.markZeroRetention(zeroRetention, acknowledgement.runId, request.threadId);
      await this.storeFirstMessage(
        ownerId,
        request,
        acknowledgement,
        routing,
        entitlements,
        researchMode,
      );
    } catch (error) {
      await this.compensate(binding, false);
      throw error;
    }
    await this.publishOrUndo(binding, request, acknowledgement, routing, entitlements);
    await this.markPublishedOrUncertain(acknowledgement, request, researchMode);
    return acknowledgement;
  }

  private async markPublishedOrUncertain(
    acknowledgement: RuntimeV2StartAck,
    request: RuntimeStartDto,
    researchMode: ResearchMode | undefined,
  ): Promise<void> {
    try {
      // The same base the message was stored with: markPublished REPLACES the metadata.
      await this.markPublished(acknowledgement, request, {
        ...(await this.researchAlreadyStored(acknowledgement.messageId, researchMode)),
        ...this.attachmentMetadata(request),
        ...runtimeStartCarrierMetadata(request, researchMode),
      });
    } catch {
      throw new BusinessException(
        'Runtime start publication state is uncertain',
        'RUNTIME_START_OUTCOME_UNCERTAIN',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
  }

  /**
   * The run may have started before this mark is written, and the mark replaces the metadata: what its research
   * stored is carried over, so it is neither lost nor done twice.
   */
  private async researchAlreadyStored(
    messageId: string,
    researchMode: ResearchMode | undefined,
  ): Promise<Record<string, unknown>> {
    if (researchMode === undefined || researchMode === ResearchMode.NONE) return {};
    const stored = this.storedMetadata((await this.messages.findById(messageId))?.metadata);
    return Object.fromEntries(
      Object.entries(stored).filter(([key]) => key === 'research' || key === 'runtimeV2Research'),
    );
  }

  private async publishOrUndo(
    binding: RuntimeV2BoundInput,
    request: RuntimeStartDto,
    acknowledgement: RuntimeV2StartAck,
    routing: RuntimeV2RoutingSelection,
    entitlements: UserEntitlements,
  ): Promise<void> {
    try {
      await this.publish(binding.ownerId, request, acknowledgement, routing, entitlements);
    } catch {
      await this.compensate(binding, true);
      throw new BusinessException(
        'Runtime start could not be published',
        'RUNTIME_START_PUBLISH_UNAVAILABLE',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
  }

  /**
   * The run's first user message, through the same daily message limit insert as
   * a web send: it counts against that limit, so it must also be refused by it.
   * Only a new start inserts, so a replayed one counts once.
   */
  private async storeFirstMessage(
    ownerId: string,
    request: RuntimeStartDto,
    acknowledgement: RuntimeV2StartAck,
    routing: RuntimeV2RoutingSelection,
    entitlements: UserEntitlements,
    researchMode: ResearchMode | undefined,
  ): Promise<void> {
    const stored = await this.messages.createUserMessageWithinDailyLimit(
      ownerId,
      {
        id: acknowledgement.messageId,
        threadId: request.threadId,
        role: MessageRole.USER,
        content: request.prompt,
        routingMode: routing.routingMode,
        ...(routing.provider === undefined ? {} : { provider: routing.provider }),
        ...(routing.model === undefined ? {} : { model: routing.model }),
        // `fileIds` is stored where every other surface already looks for
        // attachments: the context assembler reads `metadata.fileIds` off the
        // latest user message, so this is what makes an agent run see the
        // file the user dropped in.
        metadata: {
          ...this.runtimeMetadata(acknowledgement, request, false),
          ...this.attachmentMetadata(request),
          // The prompt stays the message content. The workspace context sits
          // beside it as data, never inside the text the model reads as the user.
          ...runtimeStartCarrierMetadata(request, researchMode),
          ...appLanguageField(),
        },
      },
      resolvePlanLimit(entitlements, (limits) => limits.messagesPerDay),
    );
    if (stored === null) {
      throw new BusinessException(
        'Daily message limit exceeded',
        'PLAN_DAILY_MESSAGE_LIMIT_EXCEEDED',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  /**
   * What the request alone decides, before anything is read or reserved: the
   * context against the live size setting, Deep research (a separate paid job
   * an agent run cannot host) and the routing mode against provider and model.
   */
  private checkCarriers(request: RuntimeStartDto): RuntimeV2RoutingSelection {
    if (request.workspaceContext !== undefined) {
      assertWorkspaceContextWithinLimit(
        request.workspaceContext,
        readChatSetting(
          this.settings,
          chatSettingsRegistry.settings.runtimeV2WorkspaceContextMaxBytes,
        ),
      );
    }
    assertResearchModeRunnable(request.researchMode);
    return resolveRuntimeRouting(request.provider, request.model, request.routingMode);
  }

  /** The research mode the plan lets this run use; undefined when none was asked for. */
  private async gatedResearchMode(
    ownerId: string,
    request: RuntimeStartDto,
  ): Promise<ResearchMode | undefined> {
    return request.researchMode === undefined
      ? undefined
      : this.access.gateResearch(ownerId, request.researchMode);
  }

  private async markZeroRetention(
    requested: boolean | undefined,
    runId: string,
    threadId: string,
  ): Promise<void> {
    if (requested !== true || this.zeroRetention === undefined) return;
    await this.zeroRetention.markRuntimeRun(runId, threadId);
  }

  /** Finishes a start the caller already made, publishing it if that step never landed. */
  private async completeReplay(
    ownerId: string,
    request: RuntimeStartDto,
    acknowledgement: RuntimeV2StartAck,
    routing: RuntimeV2RoutingSelection,
    entitlements: UserEntitlements,
  ): Promise<RuntimeV2StartAck> {
    const existing = await this.messages.findById(acknowledgement.messageId);
    if (existing === null) {
      throw new BusinessException(
        'The earlier Runtime V2 start did not complete',
        'RUNTIME_START_INCOMPLETE',
        HttpStatus.CONFLICT,
      );
    }
    const metadata = runtimeV2MessageMetadataSchema.safeParse(existing.metadata);
    if (!metadata.success) {
      throw new BusinessException(
        'The earlier Runtime V2 start has invalid state',
        'RUNTIME_START_INCOMPLETE',
        HttpStatus.CONFLICT,
      );
    }
    if (metadata.data.runtimeV2.publicationState === 'pending') {
      await this.publish(ownerId, request, acknowledgement, routing, entitlements);
      await this.markPublished(acknowledgement, request, this.storedMetadata(existing.metadata));
    }
    return acknowledgement;
  }

  private async publish(
    ownerId: string,
    request: RuntimeStartDto,
    acknowledgement: RuntimeV2StartAck,
    routing: RuntimeV2RoutingSelection,
    entitlements: UserEntitlements,
  ): Promise<void> {
    // The run's app, saved before it is routed: every later model call uses it.
    await this.turnClients?.remember(acknowledgement.messageId);
    return this.rabbit.publishConfirmed(EventPattern.MESSAGE_CREATED, {
      messageId: acknowledgement.messageId,
      threadId: request.threadId,
      userId: ownerId,
      content: request.prompt,
      runtimeV2: true,
      routingMode: routing.routingMode,
      // AUTO carries the plan so routing offers only what it grants.
      ...(routing.provider === undefined
        ? runtimeV2AutoPlanFields(entitlements)
        : {
            forcedProvider: routing.provider,
            forcedModel: routing.model,
            allowedModels: routing.allowedModels,
          }),
      timestamp: new Date().toISOString(),
    });
  }

  private runtimeMetadata(
    acknowledgement: RuntimeV2StartAck,
    request: RuntimeStartDto,
    confirmed: boolean,
  ): { runtimeV2: Record<string, string> } {
    return {
      runtimeV2: {
        runId: acknowledgement.runId,
        generation: acknowledgement.generation,
        clientRequestId: request.clientRequestId,
        publicationState: confirmed ? 'confirmed' : 'pending',
      },
    };
  }

  private attachmentMetadata(request: RuntimeStartDto): { fileIds?: string[] } {
    return request.fileIds === undefined || request.fileIds.length === 0
      ? {}
      : { fileIds: request.fileIds };
  }

  private storedMetadata(stored: unknown): Record<string, unknown> {
    return typeof stored === 'object' && stored !== null && !Array.isArray(stored)
      ? { ...stored }
      : {};
  }

  /**
   * `updateMetadata` REPLACES the whole object. Writing only `{ runtimeV2 }`
   * here wiped the `fileIds` stored at create time, so an image attached to a
   * run never reached the model. The mark is merged over `base`: the stored
   * metadata on a replay, or the attachments this request carried.
   */
  private markPublished(
    acknowledgement: RuntimeV2StartAck,
    request: RuntimeStartDto,
    base: Record<string, unknown>,
  ): Promise<void> {
    return this.messages.updateMetadata(acknowledgement.messageId, {
      ...base,
      ...this.runtimeMetadata(acknowledgement, request, true),
    } as Prisma.InputJsonObject);
  }

  private binding(
    ownerId: string,
    acknowledgement: RuntimeV2StartAck,
    request: RuntimeStartDto,
  ): RuntimeV2BoundInput {
    return {
      ownerId,
      threadId: request.threadId,
      messageId: acknowledgement.messageId,
      clientRequestId: request.clientRequestId,
      startIdempotencyKey: request.idempotencyKey,
      runId: acknowledgement.runId,
      generation: acknowledgement.generation,
      epochs: request.epochs,
      manifestHash: request.manifestHash,
      toolCatalogHash: request.toolCatalogHash,
      toolDefinitions: request.toolDefinitions,
      provider: request.provider,
      model: request.model,
      ttlSeconds: RUNTIME_V2_ACTIVE_TTL_SECONDS,
    };
  }

  private async compensate(binding: RuntimeV2BoundInput, deleteMessage: boolean): Promise<void> {
    try {
      await this.store.cancel({
        ...binding,
        command: {
          generation: binding.generation,
          idempotencyKey: `cancel_${randomBytes(16).toString('hex')}`,
          epochs: binding.epochs,
          requestedAt: new Date().toISOString(),
        },
      });
      if (deleteMessage) await this.messages.deleteById(binding.messageId);
      await this.access.releaseStart(binding.ownerId, binding.clientRequestId);
    } catch {
      throw new BusinessException(
        'Runtime start compensation is uncertain',
        'RUNTIME_START_OUTCOME_UNCERTAIN',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
  }

  private async releaseAdmission(ownerId: string, requestId: string): Promise<void> {
    try {
      await this.access.releaseStart(ownerId, requestId);
    } catch {
      throw new BusinessException(
        'Runtime admission release is uncertain',
        'RUNTIME_START_OUTCOME_UNCERTAIN',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
  }
}
