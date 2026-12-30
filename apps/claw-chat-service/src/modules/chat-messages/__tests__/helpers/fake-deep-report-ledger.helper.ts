import {
  type DeepResearchReportCallAnswer,
  DeepResearchReportCallOutcome,
  DeepResearchReportCallRefusal,
  type DeepResearchReportCallRequest,
  type DeepResearchReportCallResult,
  type DeepResearchReportFundingAnswer,
  type DeepResearchReportFundingRequest,
} from '@claw/shared-types';

type Row = {
  jobId: string;
  model: string;
  maxMicroUsd: number;
  state: 'HELD' | 'SETTLED' | 'RELEASED' | 'UNKNOWN';
  costMicroUsd: number;
};

/** Prices of a model, micro-USD per million tokens. */
export type FakeRates = Record<string, { input: number; output: number }>;

/**
 * research-service's side of a paid report in memory: money is held before a call, only what is left of the reserve can
 * be held, and a booking changes a row once. `down` makes the routes fail as an unreachable service does.
 */
export class FakeDeepReportLedger {
  readonly rows = new Map<string, Row>();
  readonly opened: DeepResearchReportCallRequest[] = [];
  readonly closed: DeepResearchReportCallResult[] = [];
  waiting = true;
  down = { terms: false, open: false, close: false };

  constructor(
    public reserve: number | null,
    private readonly rates: FakeRates,
  ) {}

  /** What the job paid, and what is still held for calls whose end is not known here. */
  get booked(): number {
    return [...this.rows.values()].reduce(
      (sum, row) => sum + (row.state === 'SETTLED' ? row.costMicroUsd : 0),
      0,
    );
  }

  states(): string[] {
    return [...this.rows.values()].map((row) => row.state);
  }

  terms = (
    _jobId: string,
    body: DeepResearchReportFundingRequest,
  ): Promise<DeepResearchReportFundingAnswer> => {
    if (this.down.terms) return Promise.reject(new Error('unreachable'));
    return Promise.resolve({
      waiting: this.waiting,
      reserveMicroUsd: this.waiting ? this.reserve : 0,
      models: body.models.flatMap(({ provider, model }) => {
        const rate = this.rateOf(model);
        return rate === undefined
          ? []
          : [
              {
                provider,
                model,
                inputPerMillionMicroUsd: rate.input,
                outputPerMillionMicroUsd: rate.output,
              },
            ];
      }),
    });
  };

  open = (
    jobId: string,
    body: DeepResearchReportCallRequest,
  ): Promise<DeepResearchReportCallAnswer> => {
    if (this.down.open) return Promise.reject(new Error('unreachable'));
    this.opened.push(body);
    if (!this.waiting) {
      return Promise.resolve({
        granted: false,
        refusal: DeepResearchReportCallRefusal.NOT_WAITING,
      });
    }
    let maxOutputTokens = body.maxOutputTokens;
    if (this.reserve !== null) {
      const forOutput = this.reserve - this.cost(body.model, body.promptTokens, 0);
      const room = Math.floor((forOutput * 1_000_000) / (this.rateOf(body.model)?.output ?? 1));
      maxOutputTokens = Math.min(maxOutputTokens, room);
    }
    if (maxOutputTokens < body.minOutputTokens) {
      return Promise.resolve({ granted: false, refusal: DeepResearchReportCallRefusal.NO_ROOM });
    }
    const grantId = `grant-${String(this.rows.size + 1)}`;
    const maxMicroUsd = this.cost(body.model, body.promptTokens, maxOutputTokens);
    this.rows.set(grantId, {
      jobId,
      model: body.model,
      maxMicroUsd,
      state: 'HELD',
      costMicroUsd: 0,
    });
    this.give(-maxMicroUsd);
    return Promise.resolve({
      granted: true,
      grant: {
        grantId,
        jobId,
        operationId: body.operationId,
        provider: body.provider,
        model: body.model,
        maxOutputTokens,
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      },
    });
  };

  close = (_jobId: string, body: DeepResearchReportCallResult): Promise<boolean> => {
    if (this.down.close) return Promise.reject(new Error('unreachable'));
    this.closed.push(body);
    const row = this.rows.get(body.grantId);
    if (row?.state !== 'HELD') return Promise.resolve(row !== undefined);
    if (body.outcome === DeepResearchReportCallOutcome.NOT_SENT) {
      row.state = 'RELEASED';
      this.give(row.maxMicroUsd);
    } else if (
      body.outcome === DeepResearchReportCallOutcome.UNUSABLE ||
      body.usage === undefined
    ) {
      row.state = 'UNKNOWN';
    } else {
      const { usage } = body;
      const read = usage.inputTokens + usage.cachedInputTokens + usage.cacheWriteInputTokens;
      row.state = 'SETTLED';
      row.costMicroUsd = Math.min(row.maxMicroUsd, this.cost(row.model, read, usage.outputTokens));
      this.give(row.maxMicroUsd - row.costMicroUsd);
    }
    return Promise.resolve(true);
  };

  private rateOf(model: string): { input: number; output: number } | undefined {
    return new Map(Object.entries(this.rates)).get(model);
  }

  private give(microUsd: number): void {
    this.reserve = this.reserve === null ? null : this.reserve + microUsd;
  }

  private cost(model: string, input: number, output: number): number {
    const rate = this.rateOf(model) ?? { input: 0, output: 0 };
    return (
      Math.ceil((input * rate.input) / 1_000_000) + Math.ceil((output * rate.output) / 1_000_000)
    );
  }
}

/** The Redis commands the bookings use. */
export function fakeBookingRedis(store = new Map<string, string>()): {
  store: Map<string, string>;
  redis: {
    getClient: () => {
      get: (key: string) => Promise<string | null>;
      set: (key: string, value: string) => Promise<string>;
      del: (key: string) => Promise<number>;
    };
  };
} {
  return {
    store,
    redis: {
      getClient: () => ({
        get: (key: string) => Promise.resolve(store.get(key) ?? null),
        set: (key: string, value: string) => {
          store.set(key, value);
          return Promise.resolve('OK');
        },
        del: (key: string) => Promise.resolve(store.delete(key) ? 1 : 0),
      }),
    },
  };
}
