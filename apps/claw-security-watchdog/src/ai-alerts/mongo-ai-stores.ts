import { MongoServerError, type Collection } from 'mongodb';

import { WATCHDOG_ALERTS_OWN_COLLECTION } from '../alerting/constants/alerting.constants';
import type { AlertDetail } from '../explorer/alert-detail';
import { MongoSearchReader } from '../explorer/mongo-search';
import { getDatabase } from '../shared/mongo-client';
import {
  AI_ANALYSES_COLLECTION,
  AI_DEFAULT_DAILY_CAP_USD,
  AI_DEFAULT_INPUT_USD_PER_MILLION,
  AI_DEFAULT_MODEL,
  AI_DEFAULT_OUTPUT_USD_PER_MILLION,
  AI_DEFAULT_PROVIDER,
  AI_MAX_CALLS_PER_DAY,
  AI_SETTINGS_COLLECTION,
  AI_SETTINGS_ID,
  AI_USAGE_COLLECTION,
} from './ai-alerts.constants';
import type {
  AiAlertSource,
  AiAnalysis,
  AiAnalysisStore,
  AiSettings,
  AiSettingsInput,
  AiSettingsStore,
  AiUsage,
  AiUsageStore,
} from './ai-alerts.types';

const DEFAULT_SETTINGS: AiSettings = {
  enabled: false,
  provider: AI_DEFAULT_PROVIDER,
  model: AI_DEFAULT_MODEL,
  dailyCapUsd: AI_DEFAULT_DAILY_CAP_USD,
  inputUsdPerMillion: AI_DEFAULT_INPUT_USD_PER_MILLION,
  outputUsdPerMillion: AI_DEFAULT_OUTPUT_USD_PER_MILLION,
  enabledAt: null,
  updatedAt: null,
  updatedByUserId: null,
};

type SettingsDocument = AiSettings & { _id: string };

async function settingsCollection(): Promise<Collection<SettingsDocument>> {
  return (await getDatabase()).collection<SettingsDocument>(AI_SETTINGS_COLLECTION);
}

export class MongoAiSettingsStore implements AiSettingsStore {
  async get(): Promise<AiSettings> {
    const document = await (await settingsCollection()).findOne({ _id: AI_SETTINGS_ID });
    if (document === null) return DEFAULT_SETTINGS;
    const { _id, ...settings } = document;
    return settings;
  }

  async save(input: AiSettingsInput, userId: string, now: Date): Promise<AiSettings> {
    const before = await this.get();
    const settings: AiSettings = {
      ...input,
      enabledAt: input.enabled ? (before.enabled ? before.enabledAt : now) : null,
      updatedAt: now,
      updatedByUserId: userId,
    };
    await (
      await settingsCollection()
    ).updateOne({ _id: AI_SETTINGS_ID }, { $set: settings }, { upsert: true });
    return settings;
  }
}

type UsageDocument = AiUsage & { _id: string };

async function usageCollection(): Promise<Collection<UsageDocument>> {
  return (await getDatabase()).collection<UsageDocument>(AI_USAGE_COLLECTION);
}

export class MongoAiUsageStore implements AiUsageStore {
  async reserve(day: string, microUsd: number, capMicroUsd: number): Promise<boolean> {
    if (microUsd > capMicroUsd) return false;
    try {
      // One atomic write: the filter only matches while there is room. A day that is full does not
      // match, so the upsert collides with the existing document and is refused.
      await (
        await usageCollection()
      ).updateOne(
        {
          _id: day,
          spentMicroUsd: { $lte: capMicroUsd - microUsd },
          calls: { $lt: AI_MAX_CALLS_PER_DAY },
        },
        { $inc: { spentMicroUsd: microUsd, calls: 1 } },
        { upsert: true },
      );
      return true;
    } catch (error) {
      if (error instanceof MongoServerError && error.code === 11_000) return false;
      throw error;
    }
  }

  async settle(day: string, differenceMicroUsd: number): Promise<void> {
    await (
      await usageCollection()
    ).updateOne({ _id: day }, { $inc: { spentMicroUsd: differenceMicroUsd } });
  }

  async get(day: string): Promise<AiUsage> {
    const document = await (await usageCollection()).findOne({ _id: day });
    return { spentMicroUsd: document?.spentMicroUsd ?? 0, calls: document?.calls ?? 0 };
  }
}

type AnalysisDocument = AiAnalysis & { _id: string };

async function analysesCollection(): Promise<Collection<AnalysisDocument>> {
  return (await getDatabase()).collection<AnalysisDocument>(AI_ANALYSES_COLLECTION);
}

function toAnalysis({ _id, ...analysis }: AnalysisDocument): AiAnalysis {
  return analysis;
}

export class MongoAiAnalysisStore implements AiAnalysisStore {
  async save(analysis: AiAnalysis): Promise<void> {
    await (
      await analysesCollection()
    ).replaceOne({ _id: analysis.alertId }, { ...analysis }, { upsert: true });
  }

  async get(alertId: string): Promise<AiAnalysis | null> {
    const document = await (await analysesCollection()).findOne({ _id: alertId });
    return document === null ? null : toAnalysis(document);
  }

  async recent(limit: number): Promise<AiAnalysis[]> {
    const documents = await (
      await analysesCollection()
    )
      .find({})
      .sort({ createdAt: -1 })
      .limit(limit)
      .toArray();
    return documents.map(toAnalysis);
  }

  async analysed(alertIds: readonly string[]): Promise<Set<string>> {
    const documents = await (
      await analysesCollection()
    )
      .find({ _id: { $in: [...alertIds] } }, { projection: { _id: 1 } })
      .toArray();
    return new Set(documents.map((document) => document._id));
  }
}

export class MongoAiAlertSource implements AiAlertSource {
  private readonly reader = new MongoSearchReader();

  detail(alertId: string, now: Date): Promise<AlertDetail | null> {
    return this.reader.alertDetail(alertId, now);
  }

  async recentHighAlertIds(since: Date, limit: number): Promise<string[]> {
    const documents = await (
      await getDatabase()
    )
      .collection<{ _id: string }>(WATCHDOG_ALERTS_OWN_COLLECTION)
      .find(
        { severity: 'high', category: { $ne: 'monitoring-gap' }, createdAt: { $gte: since } },
        { projection: { _id: 1 }, maxTimeMS: 5_000 },
      )
      .sort({ createdAt: -1 })
      .limit(limit)
      .toArray();
    return documents.map((document) => String(document._id));
  }
}
