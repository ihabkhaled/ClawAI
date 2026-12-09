/**
 * Sets a key in a map that must not grow without limit: the key moves to the newest position and the
 * least recently written entries are dropped past `maxEntries`.
 */
export function setBounded<K, V>(map: Map<K, V>, key: K, value: V, maxEntries: number): void {
  map.delete(key);
  map.set(key, value);
  for (const oldest of map.keys()) {
    if (map.size <= maxEntries) return;
    map.delete(oldest);
  }
}
