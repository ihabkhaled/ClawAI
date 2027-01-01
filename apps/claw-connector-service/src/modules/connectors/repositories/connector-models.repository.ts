import { Injectable } from '@nestjs/common';
import { and, optionalFilters, or } from '@prisma/orm-postgres/orm-client';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type PrismaModels, type PrismaSession } from '../../../generated/prisma/client';
import {
  type ConnectorModel,
  type ConnectorModelUpdateInput,
  type ConnectorProvider,
  type ModelKind,
  ModelUsageTier,
} from '../../../generated/prisma';
import {
  type ModelVisibilityRow,
  type NormalizedModel,
  type NotInPickerModel,
} from '../types/connectors.types';
import {
  MODEL_UNAVAILABLE_RETIRE_THRESHOLD,
  MODEL_UNAVAILABLE_WINDOW_MS,
} from '../constants/model-unavailable.constants';
import { isPricedMediaModel, withRelation } from '@claw/shared-utilities';
import { EXPOSED_PAIR_MODEL_KINDS, PICKER_MODEL_KINDS } from '../constants/model-kind.constants';
import { newMediaModelExposure } from '../utilities/adapter-kind-fields.utility';
import { syncEffortFields } from '../utilities/model-effort.utility';
import { syncKindFields } from '../utilities/sync-kind-fields.utility';
import { syncVisionUpdate } from '../utilities/sync-vision-field.utility';
import { isConnectorProvider } from '../utilities/connector-provider.utility';
import { extraPriceColumns, toPriceColumn } from '../utilities/extra-price-columns.utility';

@Injectable()
export class ConnectorModelsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async upsertMany(
    connectorId: string,
    provider: ConnectorProvider,
    models: NormalizedModel[],
  ): Promise<number> {
    await this.prisma.transaction(async (tx) => {
      for (const model of models) {
        await this.upsertOne(tx, connectorId, provider, model);
      }
    });
    return models.length;
  }

  async replaceMany(
    connectorId: string,
    provider: ConnectorProvider,
    models: NormalizedModel[],
  ): Promise<{ upserted: number; deleted: number }> {
    const uniqueModels = [...new Map(models.map((model) => [model.modelKey, model])).values()];
    const modelKeys = uniqueModels.map((model) => model.modelKey);

    // A provider listing that is truncated, rate-limited or briefly failing used to
    // erase inventory permanently, taking with it the identity that plan entitlements
    // and audit history point at. Marking REMOVED keeps the row and its id, and forcing
    // exposure back to UNEXPOSED means a model that disappears cannot keep serving users.
    // The prompt-caching switch (F093) goes back to OFF for the same reason: it changes
    // what a request costs, so a model that returns must be switched on again on purpose.
    //
    // A priced media model (Veo, chatgpt-image-latest, TTS, Lyria) is the exception: providers'
    // model lists omit models that still work, and marking them REMOVED hid Veo and
    // chatgpt-image-latest on prod. They keep their rows, and a row an earlier sync removed
    // comes back ACTIVE + EXPOSED.
    const { keepIds, restoreIds } = await this.pricedMediaOmitted(connectorId, provider, modelKeys);
    const deleted = await this.prisma.transaction(async (tx) => {
      const { ConnectorModel } = tx.orm.public;
      // `removed` is models marked REMOVED rather than rows destroyed.
      const removed = await ConnectorModel.where({ connectorId })
        .where((model) => model.lifecycle.neq('REMOVED'))
        .with((query) => modelKeys.length > 0 && query.where((m) => m.modelKey.notIn(modelKeys)))
        .with((query) => keepIds.length > 0 && query.where((m) => m.id.notIn(keepIds)))
        .updateAndCount({ lifecycle: 'REMOVED', exposure: 'UNEXPOSED', promptCaching: false });
      for (const model of uniqueModels) {
        await this.upsertOne(tx, connectorId, provider, model, { lastSeenAt: new Date() });
      }

      // A model chat-service keeps seeing refused as gone stays retired: the
      // upserts above set the provider's own lifecycle, which would bring it back.
      await ConnectorModel.where({ connectorId, lifecycle: 'ACTIVE' })
        .where((model) => model.unavailableCount.gte(MODEL_UNAVAILABLE_RETIRE_THRESHOLD))
        .updateAndCount({ lifecycle: 'SUNSET', exposure: 'UNEXPOSED' });

      if (restoreIds.length > 0) {
        await ConnectorModel.where((model) => model.id.in(restoreIds)).updateAndCount({
          lifecycle: 'ACTIVE',
          exposure: 'EXPOSED',
        });
      }
      return removed;
    });
    return { deleted, upserted: uniqueModels.length };
  }

  /** One model of a sync: every column a listing owns, on the row it already has or a new one. */
  private async upsertOne(
    session: PrismaSession,
    connectorId: string,
    provider: ConnectorProvider,
    model: NormalizedModel,
    seen: { lastSeenAt?: Date } = {},
  ): Promise<void> {
    const listed = {
      displayName: model.displayName,
      lifecycle: model.lifecycle,
      supportsStreaming: model.capabilities.supportsStreaming,
      supportsTools: model.capabilities.supportsTools,
      supportsAudio: model.capabilities.supportsAudio,
      supportsVideoInput: model.capabilities.supportsVideoInput,
      supportsStructuredOutput: model.capabilities.supportsStructuredOutput,
      maxContextTokens: model.capabilities.maxContextTokens,
      maxOutputTokens: model.capabilities.maxOutputTokens,
      usageTier: model.usage?.tier ?? ModelUsageTier.UNKNOWN,
      inputUsdPerMillion: toPriceColumn(model.usage?.inputUsdPerMillion),
      cachedInputUsdPerMillion: toPriceColumn(model.usage?.cachedInputUsdPerMillion),
      outputUsdPerMillion: toPriceColumn(model.usage?.outputUsdPerMillion),
      ...extraPriceColumns(model.usage),
      ...syncEffortFields(model, provider),
      ...seen,
    };
    await session.orm.public.ConnectorModel.upsert({
      conflictOn: ['connectorId', 'modelKey'],
      update: {
        ...listed,
        ...syncVisionUpdate(model),
        ...syncKindFields(model, true, provider),
        syncedAt: new Date(),
      },
      create: {
        ...listed,
        connectorId,
        provider,
        modelKey: model.modelKey,
        supportsVision: model.capabilities.supportsVision,
        ...syncKindFields(model, false, provider),
        ...newMediaModelExposure(provider, model.modelKey),
      },
    });
  }

  /**
   * Known priced media models this sync's provider list omitted: `keepIds` are not marked
   * REMOVED, `restoreIds` (the ones an earlier sync already removed) are brought back.
   */
  private async pricedMediaOmitted(
    connectorId: string,
    provider: ConnectorProvider,
    listedKeys: string[],
  ): Promise<{ keepIds: string[]; restoreIds: string[] }> {
    const omitted = await this.prisma.orm.public.ConnectorModel.where({ connectorId })
      .with((query) => listedKeys.length > 0 && query.where((m) => m.modelKey.notIn(listedKeys)))
      .select('id', 'modelKey', 'lifecycle')
      .all();
    const priced = omitted.filter(
      (row) => row.modelKey !== undefined && isPricedMediaModel(provider, row.modelKey),
    );
    return {
      keepIds: priced.map((row) => row.id),
      restoreIds: priced.filter((row) => row.lifecycle === 'REMOVED').map((row) => row.id),
    };
  }

  async findByConnectorId(connectorId: string): Promise<ConnectorModel[]> {
    return this.prisma.orm.public.ConnectorModel.where({ connectorId })
      .orderBy((model) => model.displayName.asc())
      .all();
  }

  async deleteByConnectorId(connectorId: string): Promise<number> {
    return this.prisma.orm.public.ConnectorModel.where({ connectorId }).deleteAndCount();
  }

  async countByConnectorId(connectorId: string): Promise<number> {
    const { total } = await this.prisma.orm.public.ConnectorModel.where({ connectorId }).aggregate(
      (agg) => ({ total: agg.count() }),
    );
    return total;
  }

  async findAllForSnapshot(): Promise<
    Array<
      ConnectorModel & {
        connector: {
          status: string;
          isEnabled: boolean;
          providerDefinition: { key: string; displayName: string; adapterFamily: string } | null;
        };
      }
    >
  > {
    const rows = await this.active()
      .include('connector', (connector) =>
        connector
          .select('status', 'isEnabled')
          .include('providerDefinition', (definition) =>
            definition.select('key', 'displayName', 'adapterFamily'),
          ),
      )
      .orderBy([(model) => model.provider.asc(), (model) => model.displayName.asc()])
      .all();
    return rows.map((row) => withRelation(row, 'connector'));
  }

  // User-facing catalog: a model reaches a user only if its connector is enabled,
  // it is ACTIVE, an administrator has EXPOSED it, and it is a CHAT model rather than
  // router infrastructure or an embedding or reranker deployment. The snapshot query
  // (findAllForSnapshot) stays unfiltered on purpose because the router needs
  // infrastructure models that are never user-executable.
  // `includeMedia` also returns kind AUDIO, IMAGE and VIDEO rows (tts, lyria, native-audio, but also
  // realtime); the caller keeps only the ones `isPickerKind` accepts.
  async findExposedForCatalog(includeMedia = false): Promise<
    Array<
      ConnectorModel & {
        connector: {
          status: string;
          isEnabled: boolean;
          providerDefinition: { key: string; displayName: string; adapterFamily: string } | null;
        };
      }
    >
  > {
    const rows = await this.active()
      .where({ exposure: 'EXPOSED' })
      .where((model) => model.kind.in(includeMedia ? [...PICKER_MODEL_KINDS] : ['CHAT']))
      .include('connector', (connector) =>
        connector
          .select('status', 'isEnabled')
          .include('providerDefinition', (definition) =>
            definition.select('key', 'displayName', 'adapterFamily'),
          ),
      )
      .orderBy([(model) => model.provider.asc(), (model) => model.displayName.asc()])
      .all();
    return rows.map((row) => withRelation(row, 'connector'));
  }

  // Only a model that already exists on this connector and is not REMOVED may be
  // exposed. A forged or stale modelKey must change nothing rather than create a row.
  async setExposure(
    connectorId: string,
    modelKeys: string[],
    exposed: boolean,
  ): Promise<{ updated: number }> {
    const updated = await this.updateExisting(
      connectorId,
      modelKeys,
      // An administrator who re-exposes a model clears its unavailable reports.
      exposed
        ? { exposure: 'EXPOSED', unavailableCount: 0, unavailableAt: null }
        : { exposure: 'UNEXPOSED' },
    );
    return { updated };
  }

  // F093: switches Anthropic prompt caching for a bounded set of one connector's
  // models. Same safety as setExposure (existing, non-REMOVED rows only), and
  // ANTHROPIC-only: the flag is meaningless on every other provider, so a
  // forged key for one changes nothing rather than storing a dead switch.
  async setPromptCaching(
    connectorId: string,
    modelKeys: string[],
    enabled: boolean,
  ): Promise<{ updated: number }> {
    const updated = await this.updateExisting(
      connectorId,
      modelKeys,
      { promptCaching: enabled },
      'ANTHROPIC',
    );
    return { updated };
  }

  // Kind and reason for a bounded set of one connector's models, so an expose can
  // warn about the ones the chat picker will still not show.
  async findKinds(connectorId: string, modelKeys: string[]): Promise<NotInPickerModel[]> {
    return this.prisma.orm.public.ConnectorModel.where({ connectorId })
      .where((model) => and(model.modelKey.in(modelKeys), model.lifecycle.neq('REMOVED')))
      .select('modelKey', 'kind', 'kindReason')
      .all();
  }

  // Every row a (provider, model) pair can mean, on any connector, for the
  // "why is this model not in the picker" diagnostic. `modelKeys` carries every
  // catalog spelling (bare, `models/...`). A custom provider is matched by its
  // definition key, a built-in one by its enum, as findExposedPairs does.
  async findForVisibility(provider: string, modelKeys: string[]): Promise<ModelVisibilityRow[]> {
    const rows = await this.prisma.orm.public.ConnectorModel.where((model) =>
      and(
        model.modelKey.in(modelKeys),
        isConnectorProvider(provider)
          ? model.provider.eq(provider)
          : model.connector.some((connector) =>
              connector.providerDefinition.some({ key: provider }),
            ),
      ),
    )
      .select(
        'connectorId',
        'provider',
        'modelKey',
        'displayName',
        'kind',
        'kindReason',
        'exposure',
        'lifecycle',
      )
      .include('connector', (connector) =>
        connector
          .select('name', 'isEnabled')
          .include('providerDefinition', (definition) => definition.select('key', 'isActive')),
      )
      .all();
    return rows.map((row) => withRelation(row, 'connector'));
  }

  // Which of these keys are currently exposed. The caller uses this to show what an
  // unexpose would actually take away before it is committed.
  async findExposedKeys(connectorId: string, modelKeys: string[]): Promise<string[]> {
    const rows = await this.prisma.orm.public.ConnectorModel.where({
      connectorId,
      exposure: 'EXPOSED',
    })
      .where((model) => model.modelKey.in(modelKeys))
      .select('modelKey')
      .all();
    return rows.map((row) => row.modelKey);
  }

  // Records an output ceiling learned from a provider refusal (ADR-125). Only
  // ever LOWERS it: a row whose learned value is already at or below `max`
  // is left alone, so one mis-parsed refusal can never widen a model's cap.
  async lowerLearnedMaxOutputTokens(
    provider: ConnectorProvider,
    modelKeys: string[],
    max: number,
  ): Promise<number> {
    return this.prisma.orm.public.ConnectorModel.where({ provider })
      .where((model) =>
        and(
          model.modelKey.in(modelKeys),
          or(model.learnedMaxOutputTokens.isNull(), model.learnedMaxOutputTokens.gt(max)),
        ),
      )
      .updateAndCount({ learnedMaxOutputTokens: max, learnedMaxOutputAt: new Date() });
  }

  // Counts one "the provider says this model does not exist" report (ADR-151)
  // and retires the row once MODEL_UNAVAILABLE_RETIRE_THRESHOLD reports landed
  // inside MODEL_UNAVAILABLE_WINDOW_MS. A retired row is hidden from every
  // catalog (lifecycle is no longer ACTIVE) and a sync does not bring it back.
  async recordUnavailable(
    provider: ConnectorProvider,
    modelKeys: string[],
  ): Promise<{ counted: number; retired: number }> {
    const now = new Date();
    return this.prisma.transaction(async (tx) => {
      const matching = tx.orm.public.ConnectorModel.where({ provider }).where((model) =>
        model.modelKey.in(modelKeys),
      );
      await matching
        .where((model) =>
          model.unavailableAt.lt(new Date(now.getTime() - MODEL_UNAVAILABLE_WINDOW_MS)),
        )
        .updateAndCount({ unavailableCount: 0 });
      const counted = await matching
        .where((model) => model.lifecycle.neq('REMOVED'))
        .updateAndCount((model, { fns }) => ({
          unavailableCount: fns.add(model.unavailableCount, 1),
          unavailableAt: now,
        }));
      const retired = await matching
        .where({ lifecycle: 'ACTIVE' })
        .where((model) => model.unavailableCount.gte(MODEL_UNAVAILABLE_RETIRE_THRESHOLD))
        .updateAndCount({ lifecycle: 'SUNSET', exposure: 'UNEXPOSED' });
      return { counted, retired };
    });
  }

  // The exposed, ACTIVE models of the given kinds (TRANSCRIPTION, DECISION, IMAGE, VIDEO, AUDIO):
  // the catalogue a media model picker reads, because the chat catalog above is CHAT only.
  async findExposedByKinds(kinds: readonly ModelKind[]): Promise<
    Array<
      ConnectorModel & {
        connector: {
          providerDefinition: { key: string; displayName: string } | null;
        };
      }
    >
  > {
    const rows = await this.active()
      .where({ exposure: 'EXPOSED' })
      .where((model) => model.kind.in([...kinds]))
      .include('connector', (connector) =>
        connector.include('providerDefinition', (definition) =>
          definition.select('key', 'displayName'),
        ),
      )
      .orderBy([(model) => model.provider.asc(), (model) => model.displayName.asc()])
      .all();
    return rows.map((row) => withRelation(row, 'connector'));
  }

  // Which of these (provider, model) pairs are real, exposed, callable
  // deployments right now (chat, speech, image, video, transcription, decision). One query for the whole set, so a plan with 200
  // models costs one round trip. A pair that matches nothing is simply absent.
  async findExposedPairs(
    pairs: Array<{ provider: string; model: string }>,
  ): Promise<Array<{ provider: string; model: string }>> {
    // One condition per provider, not per pair: every custom-provider pair adds its own joins,
    // and a few hundred of them took PostgreSQL longer than the callers wait (5 s).
    const keysByProvider = new Map<string, Set<string>>();
    for (const { provider, model } of pairs) {
      const keys = keysByProvider.get(provider) ?? new Set<string>();
      keysByProvider.set(provider, keys.add(model));
    }
    if (keysByProvider.size === 0) return [];
    const found = await this.prisma.orm.public.ConnectorModel.where({
      exposure: 'EXPOSED',
      lifecycle: 'ACTIVE',
    })
      .where((model) =>
        and(
          model.kind.in([...EXPOSED_PAIR_MODEL_KINDS]),
          model.connector.some({ isEnabled: true }),
          or(
            ...[...keysByProvider].map(([provider, keys]) =>
              and(
                model.modelKey.in([...keys]),
                isConnectorProvider(provider)
                  ? model.provider.eq(provider)
                  : model.connector.some((connector) =>
                      connector.providerDefinition.some({ key: provider, isActive: true }),
                    ),
              ),
            ),
          ),
        ),
      )
      .select('provider', 'modelKey')
      .include('connector', (connector) =>
        connector
          .select('id')
          .include('providerDefinition', (definition) => definition.select('key')),
      )
      .all();
    const rows = found.map((row) => withRelation(row, 'connector'));
    return rows.map((row) => ({
      provider: row.connector.providerDefinition?.key ?? row.provider,
      model: row.modelKey,
    }));
  }

  /** ACTIVE models of an enabled connector whose provider definition, if any, is active. */
  private active(): PrismaModels['ConnectorModel'] {
    return this.prisma.orm.public.ConnectorModel.where({ lifecycle: 'ACTIVE' }).where((model) =>
      model.connector.some((connector) =>
        and(
          connector.isEnabled.eq(true),
          or(
            connector.providerDefinitionId.isNull(),
            connector.providerDefinition.some({ isActive: true }),
          ),
        ),
      ),
    );
  }

  /** Writes to these models of one connector, without the REMOVED ones. Answers how many it changed. */
  private updateExisting(
    connectorId: string,
    modelKeys: string[],
    data: ConnectorModelUpdateInput,
    provider?: ConnectorProvider,
  ): Promise<number> {
    return this.prisma.orm.public.ConnectorModel.where({ connectorId })
      .where((model) => and(model.modelKey.in(modelKeys), model.lifecycle.neq('REMOVED')))
      .with(optionalFilters({ provider }))
      .updateAndCount(data);
  }
}
