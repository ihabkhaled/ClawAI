import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { type ModelBehaviorProbeResult, Permission } from '@claw/shared-types';
import { RequirePermissions } from '@claw/shared-entitlements';
import { type ConnectorModel } from '../../../generated/prisma';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { type PaginatedResult } from '../../../common/types';
import { ConnectorsService } from '../services/connectors.service';
import { CreateConnectorDto, createConnectorSchema } from '../dto/create-connector.dto';
import { UpdateConnectorDto, updateConnectorSchema } from '../dto/update-connector.dto';
import { SetModelExposureDto, setModelExposureSchema } from '../dto/set-model-exposure.dto';
import {
  SetModelPromptCachingDto,
  setModelPromptCachingSchema,
} from '../dto/set-model-prompt-caching.dto';
import {
  ListConnectorsQueryDto,
  listConnectorsQuerySchema,
} from '../dto/list-connectors-query.dto';
import {
  type AvailableModelEntry,
  type ConnectorWithModels,
  type HealthCheckResult,
  type ModelVisibilityReport,
  type NotInPickerModel,
  type SyncModelsResult,
} from '../types/connectors.types';
import {
  type ModelsByKindQueryDto,
  modelsByKindQuerySchema,
} from '../dto/models-by-kind-query.dto';
import { ModelVisibilityService } from '../services/model-visibility.service';
import {
  type ModelVisibilityQueryDto,
  modelVisibilityQuerySchema,
} from '../dto/model-visibility-query.dto';

@Controller('connectors')
export class ConnectorsController {
  constructor(
    private readonly connectorsService: ConnectorsService,
    private readonly modelVisibilityService: ModelVisibilityService,
  ) {}

  @Post()
  @RequirePermissions(Permission.ADMIN_CONNECTORS_MANAGE)
  async create(
    @Body(new ZodValidationPipe(createConnectorSchema)) dto: CreateConnectorDto,
  ): Promise<ConnectorWithModels> {
    return this.connectorsService.createConnector(dto);
  }

  @Get()
  @RequirePermissions(Permission.ADMIN_CONNECTORS_MANAGE)
  async findAll(
    @Query(new ZodValidationPipe(listConnectorsQuerySchema)) query: ListConnectorsQueryDto,
  ): Promise<PaginatedResult<ConnectorWithModels>> {
    return this.connectorsService.getConnectors(query);
  }

  // USER-facing aggregated model catalog for the chat picker (cloud + connector
  // models). MODEL_USE_ALLOWED, not connector-admin. MUST stay above @Get(':id')
  // so the static segment is not captured as an :id param.
  @Get('available-models')
  @RequirePermissions(Permission.MODEL_USE_ALLOWED)
  async getAvailableModels(): Promise<AvailableModelEntry[]> {
    return this.connectorsService.getAvailableModels();
  }

  // Media model catalogue (image, video, audio, transcription, decision) for the price screens and
  // the media pickers: the chat list above is CHAT-shaped. Same permission as `available-models`.
  // MUST stay above @Get(':id').
  @Get('models-by-kind')
  @RequirePermissions(Permission.MODEL_USE_ALLOWED)
  async getModelsByKind(
    @Query(new ZodValidationPipe(modelsByKindQuerySchema)) query: ModelsByKindQueryDto,
  ): Promise<AvailableModelEntry[]> {
    return this.connectorsService.getModelsByKind(query.kinds);
  }

  // Admin diagnostic: "why is model X not in the chat picker?" Walks every gate
  // the picker applies, in order, with pass/fail and the reason. Query params,
  // not path params: Gemini keys carry a slash (`models/gemini-decision-1`).
  // MUST stay above @Get(':id').
  @Get('model-visibility')
  @RequirePermissions(Permission.ADMIN_CONNECTORS_MANAGE)
  async getModelVisibility(
    @Query(new ZodValidationPipe(modelVisibilityQuerySchema)) query: ModelVisibilityQueryDto,
  ): Promise<ModelVisibilityReport> {
    return this.modelVisibilityService.diagnose(query.provider, query.modelKey);
  }

  @Get(':id')
  @RequirePermissions(Permission.ADMIN_CONNECTORS_MANAGE)
  async findOne(@Param('id') id: string): Promise<ConnectorWithModels> {
    return this.connectorsService.getConnector(id);
  }

  @Patch(':id')
  @RequirePermissions(Permission.ADMIN_CONNECTORS_MANAGE)
  async update(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateConnectorSchema)) dto: UpdateConnectorDto,
  ): Promise<ConnectorWithModels> {
    return this.connectorsService.updateConnector(id, dto);
  }

  @Delete(':id')
  @RequirePermissions(Permission.ADMIN_CONNECTORS_MANAGE)
  async remove(@Param('id') id: string): Promise<ConnectorWithModels> {
    return this.connectorsService.deleteConnector(id);
  }

  @Post(':id/test')
  @RequirePermissions(Permission.ADMIN_CONNECTORS_MANAGE)
  async test(@Param('id') id: string): Promise<HealthCheckResult> {
    return this.connectorsService.testConnector(id);
  }

  // Behavioural tool probe for one model (§9.2). On-demand rather than part
  // of sync: a ~250-model catalog would mean 250 inference calls per sync.
  @Post(':id/models/:modelKey/probe-tools')
  @RequirePermissions(Permission.ADMIN_CONNECTORS_MANAGE)
  async probeTools(
    @Param('id') id: string,
    @Param('modelKey') modelKey: string,
  ): Promise<ModelBehaviorProbeResult> {
    return this.connectorsService.probeModelToolCapability(id, modelKey);
  }

  @Post(':id/sync')
  @RequirePermissions(Permission.ADMIN_CONNECTORS_MANAGE)
  async sync(@Param('id') id: string): Promise<SyncModelsResult> {
    return this.connectorsService.syncModels(id);
  }

  // Lists a connector's FULL inventory, including models no administrator has
  // exposed yet. Administrator-only; every sibling route here already requires it.
  @Get(':id/models')
  @RequirePermissions(Permission.ADMIN_CONNECTORS_MANAGE)
  async getModels(@Param('id') id: string): Promise<ConnectorModel[]> {
    return this.connectorsService.getModels(id);
  }

  // Expose or unexpose a bounded set of a connector's synced models. Exposure is
  // the gate between what a provider happens to offer and what ClawAI is willing
  // to put in front of a user, so this is administrator-only and never inferred.
  // previouslyExposed lets the caller report exactly what an unexpose took away.
  @Put(':id/models/exposure')
  @RequirePermissions(Permission.ADMIN_CONNECTORS_MANAGE)
  async setModelExposure(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(setModelExposureSchema)) dto: SetModelExposureDto,
  ): Promise<{ updated: number; previouslyExposed: string[]; notInPicker: NotInPickerModel[] }> {
    return this.connectorsService.setModelExposure(id, dto.modelKeys, dto.exposed);
  }

  // F093: switch Anthropic prompt caching on or off for a bounded set of models.
  // Default is OFF everywhere. A cache write is billed at a premium over input,
  // so this is administrator-only and never inferred from a sync.
  @Put(':id/models/prompt-caching')
  @RequirePermissions(Permission.ADMIN_CONNECTORS_MANAGE)
  async setModelPromptCaching(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(setModelPromptCachingSchema)) dto: SetModelPromptCachingDto,
  ): Promise<{ updated: number }> {
    return this.connectorsService.setModelPromptCaching(id, dto.modelKeys, dto.enabled);
  }
}
