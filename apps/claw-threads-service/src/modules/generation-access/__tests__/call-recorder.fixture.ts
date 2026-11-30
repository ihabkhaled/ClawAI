export type CallRecorder = {
  calls: string[];
  replies: Map<string, unknown>;
  fake: (name: string) => object;
};

/** Names Nest or a promise would probe for; a fake must not look like it has them. */
const PROBED_NAMES = new Set([
  'then',
  'constructor',
  'onModuleInit',
  'onModuleDestroy',
  'onApplicationBootstrap',
  'beforeApplicationShutdown',
  'onApplicationShutdown',
]);

/**
 * Stand-ins for repositories and clients that remember every call as `name.method`, in order.
 * Any method exists; one listed in `answers` resolves to that value, any other to undefined.
 * "Nothing was written" is then an exact assertion on the whole call list.
 */
export function createRecorder(answers: Record<string, unknown> = {}): CallRecorder {
  const calls: string[] = [];
  const replies = new Map(Object.entries(answers));
  return {
    calls,
    replies,
    fake(name: string): object {
      return new Proxy(
        {},
        {
          get(_target, property): unknown {
            if (typeof property !== 'string' || PROBED_NAMES.has(property)) return undefined;
            return () => {
              const key = `${name}.${property}`;
              calls.push(key);
              return Promise.resolve(replies.get(key));
            };
          },
        },
      );
    },
  };
}
