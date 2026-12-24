/**
 * Reads one key of a record. Same answer as `record[key]`, written so a key that comes from a row is never an
 * unchecked property access.
 */
export function lookupKey<Key extends string, Value>(
  record: Readonly<Record<Key, Value>>,
  key: Key,
): Value {
  return Reflect.get(record, key) as Value;
}

/** Reads one key of an open record: undefined when the key is not there. */
export function lookupOptional<Value>(
  record: Readonly<Partial<Record<string, Value>>>,
  key: string,
): Value | undefined {
  return Reflect.get(record, key) as Value | undefined;
}
