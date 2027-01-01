import { and } from '@prisma/orm-postgres/orm-client';
import { Injectable } from '@nestjs/common';
import {
  isMediaOutputModel,
  NON_CHAT_TOOL_MODEL_PATTERN,
  requireRow,
} from '@claw/shared-utilities';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type ModelCostVersion } from '../../../generated/prisma';
import { type ModelCostPublishRequest } from '../types/model-cost.types';
import { readAccessClassEdges } from '../utilities/access-class-edges.utility';
import {
  carryOverRates,
  dearerCostClass,
  firstCostClass,
} from '../utilities/model-cost-record.utility';
import { type AccessClassEdges } from '../types/access-class.types';

@Injectable()
export class ModelCostRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findActive(provider: string, modelKey: string): Promise<ModelCostVersion | null> {
    return this.prisma.orm.public.ModelCostVersion.where({
      activeKey: `${provider}:${modelKey}`,
    }).first();
  }

  /**
   * The dearest TEXT-CHAT rate this provider publishes, ranked by the COMBINED
   * input + output rate per million tokens.
   *
   * The basis for the unpriced fallback: charging an unknown model at the
   * dearest rate we actually know for its provider can over-charge, but it can
   * never UNDER-charge, and under-charging is the failure that lets a user
   * outspend their credit. Ranked by the combined rate (not input alone) so a
   * model with a cheap input and a huge output cannot hide behind a
   * higher-input, cheaper-output sibling.
   *
   * Only TOKEN-priced TEXT rows qualify. A per-unit row (image, video, audio,
   * speech) keeps its money in a unit column and carries a zero output rate by
   * design; standing it in for an unknown CHAT model would price that model's
   * output at $0. A media model that bills per token (Gemini images: $120/M out,
   * speech) is left out too, by `isMediaOutputModel`: its rate is not a text
   * price. So are live, realtime and transcription models, which that classifier
   * (output side only) does not name: `NON_CHAT_TOOL_MODEL_PATTERN` does. No
   * text row means null, so the model stays unpriced. Prisma cannot
   * order by a sum, so the (small, per-provider) candidate set is ranked here.
   */
  async findMostExpensiveForProvider(provider: string): Promise<ModelCostVersion | null> {
    const candidates = await this.prisma.orm.public.ModelCostVersion.where({
      provider,
      isActive: true,
      imagePerUnitMicroUsd: null,
      audioPerUnitMicroUsd: null,
      videoPerUnitMicroUsd: null,
      ttsPerCharacterMicroUsd: null,
    })
      .where((version) =>
        and(version.inputPerMillionMicroUsd.gt(0n), version.outputPerMillionMicroUsd.gt(0n)),
      )
      .all();
    let dearest: ModelCostVersion | null = null;
    let dearestTotal = 0n;
    for (const candidate of candidates) {
      if (
        isMediaOutputModel(candidate.modelKey, provider) ||
        NON_CHAT_TOOL_MODEL_PATTERN.test(candidate.modelKey)
      ) {
        continue;
      }
      const total =
        (candidate.inputPerMillionMicroUsd ?? 0n) + (candidate.outputPerMillionMicroUsd ?? 0n);
      if (dearest === null || total > dearestTotal) {
        dearest = candidate;
        dearestTotal = total;
      }
    }
    return dearest;
  }

  /** Every ACTIVE row of one provider (small set), for the media-family fallback. */
  async findActiveForProvider(provider: string): Promise<ModelCostVersion[]> {
    return this.prisma.orm.public.ModelCostVersion.where({ provider, isActive: true }).all();
  }

  async listActive(): Promise<ModelCostVersion[]> {
    return this.prisma.orm.public.ModelCostVersion.where({ isActive: true })
      .orderBy([(version) => version.provider.asc(), (version) => version.modelKey.asc()])
      .all();
  }

  async listVersions(provider: string, modelKey: string): Promise<ModelCostVersion[]> {
    return this.prisma.orm.public.ModelCostVersion.where({ provider, modelKey })
      .orderBy((version) => version.version.desc())
      .all();
  }

  // Retires the current active row and inserts the next version in ONE
  // transaction. Two concurrent publishes cannot both leave an active row —
  // the partial-unique active_key index rejects the loser.
  //
  // Rates the request does not mention come from the retired row, read inside the
  // same transaction. `billedFrom` is the alias or dated-family row this model is
  // priced from when it has no row of its own: read for rates, never retired.
  async publish(
    input: ModelCostPublishRequest,
    billedFrom: ModelCostVersion | null = null,
    edges: AccessClassEdges = readAccessClassEdges(),
  ): Promise<ModelCostVersion> {
    const activeKey = `${input.provider}:${input.modelKey}`;
    return this.prisma.transaction(async (tx) => {
      const previous = await tx.orm.public.ModelCostVersion.where({ activeKey }).first();
      if (previous) {
        requireRow(
          await tx.orm.public.ModelCostVersion.where({ id: previous.id }).updateFirst({
            isActive: false,
            activeKey: null,
            retiredAt: new Date(),
          }),
          'ModelCostVersion',
        );
      }
      const replaced = previous ?? billedFrom;
      const rates = carryOverRates(input, replaced);
      return tx.orm.public.ModelCostVersion.create({
        provider: input.provider,
        modelKey: input.modelKey,
        version: (previous?.version ?? 0) + 1,
        currency: input.currency,
        ...rates,
        // The operator's pick, else this model's own class, else its price: a first row
        // never gets less than the class of the spelling it was billed from.
        costClass:
          input.costClass ??
          previous?.costClass ??
          dearerCostClass(billedFrom?.costClass, firstCostClass(rates, edges)),
        confidence: input.confidence,
        source: input.source,
        isAdminOverride: input.isAdminOverride,
        localComputeOwnership: input.localComputeOwnership,
        createdByUserId: input.createdByUserId,
        notes: input.notes,
        isActive: true,
        activeKey,
        lastVerifiedAt: new Date(),
      });
    });
  }

  // Records that an existing rate was re-confirmed by a sync, without minting a
  // new version. Keeps `lastVerifiedAt` honest when nothing actually changed.
  async touchVerified(id: string): Promise<void> {
    requireRow(
      await this.prisma.orm.public.ModelCostVersion.where({ id }).updateFirst({
        lastVerifiedAt: new Date(),
      }),
      'ModelCostVersion',
    );
  }
}
