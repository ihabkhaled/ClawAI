import { Body, Controller, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { type Request } from 'express';
import { ChatMessagesService } from '../services/chat-messages.service';
import { FileDeliveryRecordService } from '../services/file-delivery-record.service';
import { EffortOptionsService } from '../services/effort-options.service';
import {
  type EffortOptionsQueryDto,
  effortOptionsQuerySchema,
} from '../dto/effort-options-query.dto';
import { type EffortOptions } from '../types/effort-options.types';
import { extractBearer } from '../../../common/utilities';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { AttachmentOwnerGuard } from '../guards/attachment-owner.guard';
import { type ConsensusMessageDto, consensusMessageSchema } from '../dto/consensus-message.dto';
import {
  type EscalationChainMessageDto,
  escalationChainMessageSchema,
} from '../dto/escalation-chain-message.dto';
import { type EditMessageDto, editMessageSchema } from '../dto/edit-message.dto';
import { type RepairMessageDto, repairMessageSchema } from '../dto/repair-message.dto';
import { type DecomposeTaskDto, decomposeTaskSchema } from '../dto/decompose-task.dto';
import { type BestOfNMessageDto, bestOfNMessageSchema } from '../dto/best-of-n-message.dto';
import {
  type CostEnsembleMessageDto,
  costEnsembleMessageSchema,
} from '../dto/cost-ensemble-message.dto';
import { type VerifyMessageDto, verifyMessageSchema } from '../dto/verify-message.dto';
import { type PipelineMessageDto, pipelineMessageSchema } from '../dto/pipeline-message.dto';
import { type RolePackMessageDto, rolePackMessageSchema } from '../dto/role-pack-message.dto';
import { CreateMessageDto, createMessageSchema } from '../dto/create-message.dto';
import { type RegenerateMessageDto, regenerateMessageSchema } from '../dto/regenerate-message.dto';
import { type ParallelMessageDto, parallelMessageSchema } from '../dto/parallel-message.dto';
import { ListMessagesQueryDto, listMessagesQuerySchema } from '../dto/list-messages-query.dto';
import { type CursorPaginatedResult } from '../types/chat-messages.types';
import {
  type SearchMessagesQueryDto,
  searchMessagesQuerySchema,
} from '../dto/search-messages-query.dto';
import { type InThreadSearchMatch } from '../types/in-thread-search.types';
import { SetFeedbackDto, setFeedbackSchema } from '../dto/set-feedback.dto';
import { CurrentUser } from '../../../app/decorators/current-user.decorator';
import { ZeroRetentionRequested } from '../../../app/decorators/zero-retention.decorator';
import { type AuthenticatedUser } from '../../../common/types';
import { type ConsensusResponse } from '../types/consensus.types';
import { type EscalationChainResponse } from '../types/escalation-chain.types';
import { type AnswerRepairResponse } from '../types/answer-repair.types';
import { type TaskDecompositionResponse } from '../types/task-decomposition.types';
import { type BestOfNResponse } from '../types/best-of-n.types';
import { type CostEnsembleResponse } from '../types/cost-ensemble.types';
import { type VerifyResponse } from '../types/verifier.types';
import { type ParallelResponse } from '../types/parallel.types';
import { type PipelineResponse } from '../types/pipeline.types';
import { type RolePackResponse } from '../types/role-pack.types';
import { type ChatMessage, type FileDeliveryRecord } from '../../../generated/prisma';

@Controller('chat-messages')
@UseGuards(AttachmentOwnerGuard)
export class ChatMessagesController {
  constructor(
    private readonly chatMessagesService: ChatMessagesService,
    private readonly fileDeliveryRecordService: FileDeliveryRecordService,
    private readonly effortOptionsService: EffortOptionsService,
  ) {}

  // Declared before `@Get(':id')`, which would otherwise take this path as a message id.
  @Get('effort-options')
  async effortOptions(
    @Query(new ZodValidationPipe(effortOptionsQuerySchema)) query: EffortOptionsQueryDto,
  ): Promise<EffortOptions> {
    return this.effortOptionsService.resolve(query.provider, query.model);
  }

  @Post()
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
    @Body(new ZodValidationPipe(createMessageSchema)) dto: CreateMessageDto,
    @ZeroRetentionRequested() zeroRetention: boolean,
  ): Promise<ChatMessage> {
    return this.chatMessagesService.createMessage(user.id, dto, extractBearer(req), zeroRetention);
  }

  @Post('parallel')
  async createParallel(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
    @Body(new ZodValidationPipe(parallelMessageSchema)) dto: ParallelMessageDto,
  ): Promise<ParallelResponse> {
    return this.chatMessagesService.createParallelMessage(user.id, dto, extractBearer(req));
  }

  @Post('consensus')
  async createConsensus(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
    @Body(new ZodValidationPipe(consensusMessageSchema)) dto: ConsensusMessageDto,
  ): Promise<ConsensusResponse> {
    return this.chatMessagesService.createConsensusMessage(user.id, dto, extractBearer(req));
  }

  @Post('escalation-chain')
  async createEscalationChain(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
    @Body(new ZodValidationPipe(escalationChainMessageSchema)) dto: EscalationChainMessageDto,
  ): Promise<EscalationChainResponse> {
    return this.chatMessagesService.createEscalationChainMessage(user.id, dto, extractBearer(req));
  }

  @Post('repair')
  async createRepair(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
    @Body(new ZodValidationPipe(repairMessageSchema)) dto: RepairMessageDto,
  ): Promise<AnswerRepairResponse> {
    return this.chatMessagesService.createRepairMessage(user.id, dto, extractBearer(req));
  }

  @Post('decompose')
  async decomposeTask(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
    @Body(new ZodValidationPipe(decomposeTaskSchema)) dto: DecomposeTaskDto,
  ): Promise<TaskDecompositionResponse> {
    return this.chatMessagesService.executeDecomposition(user.id, dto, extractBearer(req));
  }

  @Post('best-of-n')
  async bestOfN(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
    @Body(new ZodValidationPipe(bestOfNMessageSchema)) dto: BestOfNMessageDto,
  ): Promise<BestOfNResponse> {
    return this.chatMessagesService.executeBestOfN(user.id, dto, extractBearer(req));
  }

  @Post('cost-ensemble')
  async costEnsemble(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
    @Body(new ZodValidationPipe(costEnsembleMessageSchema)) dto: CostEnsembleMessageDto,
  ): Promise<CostEnsembleResponse> {
    return this.chatMessagesService.executeCostEnsemble(user.id, dto, extractBearer(req));
  }

  @Post('verify')
  async verify(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
    @Body(new ZodValidationPipe(verifyMessageSchema)) dto: VerifyMessageDto,
  ): Promise<VerifyResponse> {
    return this.chatMessagesService.executeVerify(user.id, dto, extractBearer(req));
  }

  @Post('role-pack')
  async executeRolePack(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
    @Body(new ZodValidationPipe(rolePackMessageSchema)) dto: RolePackMessageDto,
  ): Promise<RolePackResponse> {
    return this.chatMessagesService.executeRolePack(user.id, dto, extractBearer(req));
  }

  @Post('pipeline')
  async executePipeline(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
    @Body(new ZodValidationPipe(pipelineMessageSchema)) dto: PipelineMessageDto,
  ): Promise<PipelineResponse> {
    return this.chatMessagesService.executePipeline(user.id, dto, extractBearer(req));
  }

  @Get('thread/:threadId')
  async findByThread(
    @Param('threadId') threadId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(listMessagesQuerySchema)) query: ListMessagesQueryDto,
  ): Promise<CursorPaginatedResult<ChatMessage>> {
    return this.chatMessagesService.getMessages(threadId, user.id, query);
  }

  /**
   * Finds matches inside one thread, for jump-to navigation.
   *
   * Declared before `@Get(':id')`: Nest matches in declaration order, so a
   * literal segment placed after a parameterised one is unreachable.
   */
  @Get('thread/:threadId/search')
  async searchInThread(
    @Param('threadId') threadId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(searchMessagesQuerySchema)) query: SearchMessagesQueryDto,
  ): Promise<InThreadSearchMatch[]> {
    return this.chatMessagesService.searchInThread(threadId, user.id, query);
  }

  @Get(':id')
  async findOne(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ChatMessage> {
    return this.chatMessagesService.getMessage(id, user.id);
  }

  @Post(':id/regenerate')
  async regenerate(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(regenerateMessageSchema)) dto: RegenerateMessageDto,
  ): Promise<ChatMessage> {
    return this.chatMessagesService.regenerateMessage(id, user.id, dto);
  }

  @Post(':id/edit')
  async edit(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(editMessageSchema)) dto: EditMessageDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ChatMessage> {
    return this.chatMessagesService.editAndRerunMessage(
      id,
      user.id,
      dto.content,
      dto.contextSaveMode,
      dto.disclosureConsent,
    );
  }

  @Patch(':id/feedback')
  async setFeedback(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(setFeedbackSchema)) dto: SetFeedbackDto,
  ): Promise<ChatMessage> {
    return this.chatMessagesService.setFeedback(user.id, id, dto.feedback);
  }

  @Get(':id/file-delivery')
  async getFileDelivery(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<FileDeliveryRecord[]> {
    return this.fileDeliveryRecordService.getDeliveriesForMessage(id, user.id);
  }
}
