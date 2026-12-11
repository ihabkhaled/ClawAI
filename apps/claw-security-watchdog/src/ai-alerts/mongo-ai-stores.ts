import { MongoServerError, type Collection, type Filter } from 'mongodb';

import { WATCHDOG_ALERTS_OWN_COLLECTION } from '../alerting/constants/alerting.constants';
import type { AlertDetail } from '../explorer/alert-detail';
import { MongoSearchReader } from '../explorer/mongo-search';
import { getDatabase } from '../shared/mongo-client';
import {
  AI_ANALYSES_COLLECTION,
  AI_DEFAULT_MODEL,
  AI_DEFAULT_PROVIDER,
  AI_MAX_CALLS_PER_HOUR,
  AI_MAX_CALLS_PER_MINUTE,
  AI_SETTINGS_COLLECTION,
  AI_SETTINGS_ID,
  AI_THROTTLE_ID,
  AI_USAGE_COLLECTION,
} from './ai-alerts.constants';
import type {
  AiAlertSource,
  AiAnalysis,
  AiAnalysisStore,
  AiCallThrottle,
  AiSettings,
  AiSettingsInput,
  AiSettingsStore,
} from './ai-alerts.types';
import { asAiProvider, isModelId } from './ai-input';

const DEFAULT_SETTINGS: AiSettings = {
  enabled: false,
  provider: AI_DEFAULT_PROVIDER,
  model: AI_DEFAULT_MODEL,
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
    // Field by field: older rows also hold a spend cap and prices. A provider or model the API
    // would refuse (a hand-edited row) leaves the switch off.
    const provider = asAiProvider(document.provider);
    const usable = provider !== undefined && isModelId(document.model);
    return {
      enabled: usable && document.enabled,
      provider: provider ?? AI_DEFAULT_PROVIDER,
      model: usable ? document.model : AI_DEFAULT_MODEL,
      enabledAt: document.enabledAt,
      updatedAt: document.updatedAt,
      updatedByUserId: document.updatedByUserId,
    };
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

interface ThrottleDocument {
  _id: string;
  /** Start times of the latest model calls, newest first, at most one hour's worth. */
  recentCalls: Date[];
}

async function throttleCollection(): Promise<Collection<ThrottleDocument>> {
  return (await getDatabase()).collection<ThrottleDocument>(AI_USAGE_COLLECTION);
}

/** Matches while the `limit`-th newest call is missing or already older than `windowStart`. */
function roomFor(limit: number, windowStart: Date): Filter<ThrottleDocument> {
  const oldest = `recentCalls.${limit - 1}`;
  return { $or: [{ [oldest]: { $exists: false } }, { [oldest]: { $lte: windowStart } }] };
}

export class MongoAiCallThrottle implements AiCallThrottle {
  async take(now: Date): Promise<boolean> {
    const minuteAgo = new Date(now.getTime() - 60_000);
    const hourAgo = new Date(now.getTime() - 3_600_000);
    try {
      // One atomic write: the filter only matches while there is room. A full window does not
      // match, so the upsert collides with the existing document and is refused.
      await (
        await throttleCollection()
      ).updateOne(
        {
          _id: AI_THROTTLE_ID,
          $and: [
            roomFor(AI_MAX_CALLS_PER_MINUTE, minuteAgo),
            roomFor(AI_MAX_CALLS_PER_HOUR, hourAgo),
          ],
        },
        { $push: { recentCalls: { $each: [now], $sort: -1, $slice: AI_MAX_CALLS_PER_HOUR } } },
        { upsert: true },
      );
      return true;
    } catch (error) {
      if (error instanceof MongoServerError && error.code === 11_000) return false;
      throw error;
    }
  }

  async callsLastHour(now: Date): Promise<number> {
    const document = await (await throttleCollection()).findOne({ _id: AI_THROTTLE_ID });
    const hourAgo = now.getTime() - 3_600_000;
    return document?.recentCalls.filter((at) => at.getTime() > hourAgo).length ?? 0;
  }
}

type AnalysisDocument = AiAnalysis & { _id: string };

async function analysesCollection(): Promise<Collection<AnalysisDocument>> {
  return (await getDatabase()).collection<AnalysisDocument>(AI_ANALYSES_COLLECTION);
}

/** Field by field: older rows also hold what the call cost. */
function toAnalysis(document: AnalysisDocument): AiAnalysis {
  return {
    alertId: document.alertId,
    status: document.status,
    verdict: document.verdict,
    failure: document.failure,
    model: document.model,
    requestedByUserId: document.requestedByUserId,
    createdAt: document.createdAt,
  };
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
