import {
  RESERVE_TOKEN_HOLD_LUA,
  SETTLE_TOKEN_HOLD_LUA,
} from '../../constants/quota-redis.constants';

/**
 * The counters of the token quota in memory, with the two hold scripts written out in TypeScript. The scripts
 * themselves run in `token-hold.redis.spec.ts` against a real Redis; the same cases run against both.
 */
export function createMemoryQuotaRedis(): {
  values: Map<string, string>;
  client: Record<string, unknown>;
} {
  const values = new Map<string, string>();
  const add = async (key: string, delta: number): Promise<number> => {
    const total = Number(values.get(key) ?? 0) + delta;
    values.set(key, String(total));
    return total;
  };
  const reserve = async (keys: string[], argv: string[]): Promise<unknown[]> => {
    const [hold = '', day = ''] = keys;
    const held = values.get(hold);
    if (held !== undefined) return [2, held];
    const used = Number(values.get(day) ?? 0);
    if (used + Number(argv[0]) > Number(argv[1])) return [0, String(used)];
    for (const key of keys.slice(1)) await add(key, Number(argv[0]));
    values.set(hold, argv[2] ?? '');
    return [1, argv[2]];
  };
  const settle = async (keys: string[], argv: string[]): Promise<number> => {
    const [hold = '', ...counters] = keys;
    const held = values.get(hold);
    if (held === undefined || held === 'settled') return 0;
    values.set(hold, 'settled');
    for (const key of counters.filter((counter) => values.has(counter))) {
      values.set(key, String(Math.max(0, Number(values.get(key)) + Number(argv[0]))));
    }
    return 1;
  };
  const client = {
    get: async (key: string) => values.get(key) ?? null,
    incrby: add,
    decrby: async (key: string, by: number) => add(key, -by),
    expire: async () => 1,
    eval: async (script: string, count: number, ...rest: string[]) => {
      const keys = rest.slice(0, count);
      const argv = rest.slice(count).map(String);
      if (script === RESERVE_TOKEN_HOLD_LUA) return reserve(keys, argv);
      if (script === SETTLE_TOKEN_HOLD_LUA) return settle(keys, argv);
      throw new Error('unknown script');
    },
  };
  return { values, client };
}
