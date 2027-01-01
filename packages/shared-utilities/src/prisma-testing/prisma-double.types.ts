/** The parts of an emitted Prisma 8 contract the double checks a query against. */
export type DoubleContract = {
  domain: {
    namespaces: {
      public: {
        models: Record<
          string,
          {
            fields: Record<string, unknown>;
            relations?: Record<string, { cardinality: string; to: { model: string } }>;
            storage: { table: string; fields: Record<string, { column: string }> };
          }
        >;
      };
    };
  };
  storage: {
    namespaces: {
      public: {
        entries: {
          table?: Record<
            string,
            {
              primaryKey?: { columns: string[] };
              uniques?: Array<{ columns: string[] }>;
              indexes?: Array<{ columns?: string[]; unique?: boolean }>;
            }
          >;
        };
      };
    };
  };
};

export type DoubleFunction = (...args: never[]) => unknown;
/** What a spec supplies: one object per model (camelCase), holding a `vi.fn()` per operation it expects. */
export type DoubleHandlers = Record<string, unknown>;

/** One query as the handlers receive it. */
export type RecordedQuery = {
  where?: Record<string, unknown>;
  select?: Record<string, unknown>;
  include?: Record<string, unknown>;
  orderBy?: Record<string, unknown> | Array<Record<string, unknown>>;
  take?: number;
  skip?: number;
  cursor?: Record<string, unknown>;
  distinct?: string[];
  lock?: Record<string, unknown>;
};
