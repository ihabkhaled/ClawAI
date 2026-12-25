/** The value of `key`, loaded once: later and parallel callers share the first load. */
export function readOnce<T>(
  cache: Map<string, Promise<T>>,
  key: string,
  load: () => Promise<T>,
): Promise<T> {
  const known = cache.get(key);
  if (known !== undefined) return known;
  const value = load();
  cache.set(key, value);
  return value;
}
