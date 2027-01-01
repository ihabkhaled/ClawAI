/**
 * The slice of a service's Prisma 8 client this package touches. Structural on purpose: the package never
 * imports a service's `generated/prisma`; the service provides its own `PrismaService`, whose contract
 * declares the models `TunableSetting` and `TunableSettingHistory`.
 */
export type TunableSettingRecord = {
  key: string;
  value: string;
  version: number;
  updatedAt: Date;
  updatedByUserId: string | null;
  defaultHash: string | null;
};

export type TunableSettingHistoryRecord = {
  key: string;
  action: string;
  oldValue: string | null;
  newValue: string | null;
  version: number;
  reason: string;
  actorUserId: string | null;
  createdAt: Date;
};

export type TunableSettingCreateData = {
  key: string;
  value: string;
  version: number;
  defaultHash: string;
  updatedByUserId: string | null;
};

export type TunableSettingHistoryCreateData = Omit<TunableSettingHistoryRecord, 'createdAt'>;

export type SettingsOrder = unknown;
export type SettingsOrderField = { asc(): SettingsOrder; desc(): SettingsOrder };

export type TunableSettingCollection = {
  where(filter: { key: string; version?: number }): TunableSettingCollection;
  orderBy(select: (row: { key: SettingsOrderField }) => SettingsOrder): TunableSettingCollection;
  all(): PromiseLike<TunableSettingRecord[]>;
  first(): Promise<TunableSettingRecord | null>;
  createAndCount(
    rows: TunableSettingCreateData[],
    options: { onConflict: 'skip' },
  ): Promise<number>;
  updateAndCount(data: {
    value: string;
    version: number;
    updatedByUserId: string;
  }): Promise<number>;
  deleteAndCount(): Promise<number>;
};

export type TunableSettingHistoryCollection = {
  where(filter: { key: string }): TunableSettingHistoryCollection;
  orderBy(
    select: Array<
      (row: { createdAt: SettingsOrderField; id: SettingsOrderField }) => SettingsOrder
    >,
  ): TunableSettingHistoryCollection;
  limit(count: number): TunableSettingHistoryCollection;
  all(): PromiseLike<TunableSettingHistoryRecord[]>;
  create(data: TunableSettingHistoryCreateData): Promise<unknown>;
  aggregate(
    select: (agg: { max(field: 'version'): unknown }) => { latest: unknown },
  ): Promise<{ latest: number | null }>;
};

/** What a query runs on: the service's client, or the `tx` of an open transaction. */
export type TunableSettingsSession = {
  orm: {
    public: {
      TunableSetting: TunableSettingCollection;
      TunableSettingHistory: TunableSettingHistoryCollection;
    };
  };
};

export type TunableSettingsPrismaClient = TunableSettingsSession & {
  transaction<T>(work: (tx: TunableSettingsSession) => Promise<T>): Promise<T>;
};
