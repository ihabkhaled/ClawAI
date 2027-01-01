import { Injectable, Logger } from '@nestjs/common';
import { type ConnectorModel } from '../../../generated/prisma';
import { SNAPSHOT_VIDEO_INPUT_MODALITY } from '../constants/models-snapshot.constants';
import { ConnectorModelsRepository } from '../repositories/connector-models.repository';
import {
  snapshotSupportsAudio,
  snapshotSupportsVideoInput,
} from '../utilities/snapshot-media-capability.utility';
import { snapshotMediaOutputFields } from '../utilities/snapshot-media-output.utility';
import { publishedSnapshotPrices } from '../utilities/snapshot-price.utility';
import { effectiveMaxOutputTokens } from '../utilities/model-output-limit.utility';
import {
  type ConnectorModelsSnapshotResult,
  type UpstreamModelSnapshotEntry,
} from '../types/connectors.types';

/// Phase 6 — builds the snapshot consumed by the routing-service's
/// RouterSyncManager. Returns only enabled connectors' ACTIVE models so
/// the router never proposes disabled/deprecated providers.
@Injectable()
export class ModelsSnapshotManager {
  private readonly logger = new Logger(ModelsSnapshotManager.name);

  constructor(private readonly modelsRepo: ConnectorModelsRepository) {}

  async build(): Promise<ConnectorModelsSnapshotResult> {
    this.logger.debug('build: collecting connector models snapshot for routing-service');
    const rows = await this.modelsRepo.findAllForSnapshot();
    const models: UpstreamModelSnapshotEntry[] = rows.map((row) => this.toSnapshotEntry(row));
    this.logger.log(`build: returning ${models.length} models for routing snapshot`);
    return {
      models,
      generatedAt: new Date().toISOString(),
    };
  }

  private toSnapshotEntry(
    row: ConnectorModel & {
      connector?: {
        providerDefinition: { key: string; displayName: string; adapterFamily: string } | null;
      };
    },
  ): UpstreamModelSnapshotEntry {
    const modalitiesIn: string[] = ['TEXT'];
    const providerKey = row.connector?.providerDefinition?.key ?? row.provider;
    if (row.supportsVision) modalitiesIn.push('IMAGE_INPUT');
    // Media flags go through the same fail-closed heuristic the sync uses, so
    // a row written before that heuristic cannot advertise audio it lacks.
    if (snapshotSupportsAudio(row)) modalitiesIn.push('AUDIO');
    // routing-service's Prisma `ModalityKind` spells this VIDEO_INPUT; a bare
    // 'VIDEO' is not a member and would fail that row's registry upsert.
    if (snapshotSupportsVideoInput(row)) modalitiesIn.push(SNAPSHOT_VIDEO_INPUT_MODALITY);
    return {
      provider: providerKey,
      ...(row.connector?.providerDefinition
        ? { providerDisplayName: row.connector.providerDefinition.displayName }
        : {}),
      ...(row.connector?.providerDefinition
        ? { adapterFamily: row.connector.providerDefinition.adapterFamily }
        : {}),
      modelKey: row.modelKey,
      displayName: row.displayName,
      isLocal: false,
      modalitiesIn,
      ...snapshotMediaOutputFields(row.modelKey, providerKey),
      contextWindowTokens: row.maxContextTokens ?? undefined,
      // chat-service pre-clamps `max_tokens` with this (ADR-125).
      maxOutputTokens: effectiveMaxOutputTokens(row.maxOutputTokens, row.learnedMaxOutputTokens),
      exposure: row.exposure,
      kind: row.kind,
      promptCaching: row.promptCaching,
      supportsTools: row.supportsTools,
      effortValues: [...row.effortValues],
      ...publishedSnapshotPrices(row),
    };
  }
}
