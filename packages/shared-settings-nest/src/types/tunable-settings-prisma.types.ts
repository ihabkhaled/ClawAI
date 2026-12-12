/**
 * The slice of a service's generated Prisma client this package touches. Structural on purpose: the
 * package never imports `@prisma/client` or a service's `generated/prisma`, so a service passes its own
 * `PrismaService` and TypeScript checks it fits.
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
  updatedByUserId: string;
};

export type TunableSettingDelegate = {
  findMany(args: { orderBy: { key: 'asc' } }): Promise<TunableSettingRecord[]>;
  findUnique(args: { where: { key: string } }): Promise<TunableSettingRecord | null>;
  createMany(args: {
    data: TunableSettingCreateData[];
    skipDuplicates: boolean;
  }): Promise<{ count: number }>;
  updateMany(args: {
    where: { key: string; version: number };
    data: { value: string; version: number; updatedByUserId: string };
  }): Promise<{ count: number }>;
  deleteMany(args: { where: { key: string; version: number } }): Promise<{ count: number }>;
};

export type TunableSettingHistoryDelegate = {
  findMany(args: {
    where: { key: string };
    orderBy: Array<{ createdAt: 'desc' } | { id: 'desc' }>;
    take: number;
  }): Promise<TunableSettingHistoryRecord[]>;
  create(args: {
    data: {
      key: string;
      action: string;
      oldValue: string | null;
      newValue: string | null;
      version: number;
      reason: string;
      actorUserId: string;
    };
  }): Promise<unknown>;
  aggregate(args: {
    where: { key: string };
    _max: { version: true };
  }): Promise<{ _max: { version: number | null } }>;
};

/** The two model delegates, which are also what a Prisma interactive transaction hands to its callback. */
export type TunableSettingsDelegates = {
  tunableSetting: TunableSettingDelegate;
  tunableSettingHistory: TunableSettingHistoryDelegate;
};

export type TunableSettingsPrismaClient = TunableSettingsDelegates & {
  $transaction<T>(work: (client: TunableSettingsDelegates) => Promise<T>): Promise<T>;
  /** Used as a tagged template only, so every value is a bound parameter. */
  $executeRaw(query: TemplateStringsArray, ...values: unknown[]): Promise<number>;
};
