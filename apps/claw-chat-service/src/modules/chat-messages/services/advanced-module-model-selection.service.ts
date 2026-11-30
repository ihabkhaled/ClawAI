import { Injectable } from '@nestjs/common';

import { OLLAMA_PROVIDER } from '../../../common/constants/execution.constants';
import { BusinessException } from '../../../common/errors';
import { isGenerationProvider } from '../utilities/generation-provider.utility';
import { isInstalledSpelling } from '../utilities/local-runtime-model.utility';
import { ModelSelectionMode } from '../../../common/enums/model-selection-mode.enum';
import type {
  AdvancedModelSelectionInput,
  AdvancedModelSelectionResolution,
} from '../types/advanced-model-selection.types';
import { LocalModelSelectionService } from './local-model-selection.service';

@Injectable()
export class AdvancedModuleModelSelectionService {
  constructor(private readonly localModelSelection: LocalModelSelectionService) {}

  async resolveSelection(
    selection: AdvancedModelSelectionInput,
    fallbackModel: string,
  ): Promise<AdvancedModelSelectionResolution> {
    const requestedModel = selection.requestedModel?.trim();
    const requestedProvider = selection.requestedProvider?.trim();
    const requestedDisplayName = selection.requestedDisplayName?.trim();
    const selectedModelSource = selection.selectedModelSource ?? null;
    return !requestedModel || requestedModel === 'AUTO'
      ? this.buildAutoResolution(
          requestedProvider,
          requestedDisplayName,
          selectedModelSource,
          fallbackModel,
        )
      : this.buildManualResolution(
          requestedModel,
          requestedProvider,
          requestedDisplayName,
          selectedModelSource,
        );
  }

  private async buildManualResolution(
    requestedModel: string,
    requestedProvider: string | undefined,
    requestedDisplayName: string | undefined,
    selectedModelSource: AdvancedModelSelectionInput['selectedModelSource'] | null,
  ): Promise<AdvancedModelSelectionResolution> {
    const connector = this.connectorProviderOf(requestedProvider);
    if (connector === null) {
      await this.assertModelInstalled(requestedModel);
    }
    const source = connector === null ? 'LOCAL' : 'CONNECTOR';
    return {
      modelSelectionMode: ModelSelectionMode.MANUAL_MODEL,
      requestedProvider: requestedProvider ?? OLLAMA_PROVIDER,
      requestedModel,
      requestedDisplayName: requestedDisplayName ?? requestedModel,
      selectedModelSource: selectedModelSource ?? source,
      actualProvider: connector ?? OLLAMA_PROVIDER,
      actualModel: requestedModel,
    };
  }

  private async buildAutoResolution(
    requestedProvider: string | undefined,
    requestedDisplayName: string | undefined,
    selectedModelSource: AdvancedModelSelectionInput['selectedModelSource'] | null,
    fallbackModel: string,
  ): Promise<AdvancedModelSelectionResolution> {
    return {
      modelSelectionMode: ModelSelectionMode.AUTO,
      requestedProvider: requestedProvider ?? null,
      requestedModel: null,
      requestedDisplayName: requestedDisplayName ?? null,
      selectedModelSource: selectedModelSource ?? null,
      actualProvider: OLLAMA_PROVIDER,
      actualModel: await this.resolveFallbackModel(fallbackModel),
    };
  }

  /**
   * The provider a lab dials for a model outside local Ollama, or null for a local one. Who may use a connector
   * model, and at what price, is decided by the lab gate (`AccessControlService.assertCanUseLabModel`), at entry
   * and again at the chokepoint. Image, video and file generation are not lab models.
   */
  private connectorProviderOf(requestedProvider: string | undefined): string | null {
    const provider = requestedProvider ?? '';
    if (provider.length === 0 || provider.toLowerCase() === OLLAMA_PROVIDER) {
      return null;
    }
    if (isGenerationProvider(provider)) {
      throw new BusinessException(
        `"${provider}" makes files or media, so a routing lab cannot run it. Pick a chat model.`,
        'ADVANCED_MODULE_MODEL_PROVIDER_UNSUPPORTED',
      );
    }
    return provider;
  }

  private async assertModelInstalled(requestedModel: string): Promise<void> {
    const installedModels = await this.localModelSelection.listInstalledModelNames();
    if (!isInstalledSpelling(requestedModel, new Set(installedModels))) {
      throw new BusinessException(
        `The selected local model "${requestedModel}" is not installed or is unavailable.`,
        'ADVANCED_MODULE_MODEL_UNAVAILABLE',
      );
    }
  }

  private async resolveFallbackModel(fallbackModel: string): Promise<string> {
    return fallbackModel === 'AUTO'
      ? this.localModelSelection.resolveDefaultModel()
      : fallbackModel;
  }
}
