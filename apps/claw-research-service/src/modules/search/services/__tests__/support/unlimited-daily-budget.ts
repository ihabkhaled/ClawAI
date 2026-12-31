/** A daily budget with room for every call, for specs that are not about the cap. */
export const UNLIMITED_DAILY_BUDGET = { tryTake: async (): Promise<boolean> => true } as never;
