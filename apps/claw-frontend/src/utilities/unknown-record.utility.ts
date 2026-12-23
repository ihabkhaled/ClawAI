/** Readers for stored JSON whose shape is not guaranteed: a wrong or missing value reads as empty. */
export function textOf(source: unknown, key: string): string {
  const value = valueOf(source, key);
  return typeof value === 'string' ? value : '';
}

export function countOf(source: unknown, key: string): number {
  const value = valueOf(source, key);
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

export function listOf(source: unknown, key: string): unknown[] {
  const value = valueOf(source, key);
  return Array.isArray(value) ? value : [];
}

export function textsOf(source: unknown, key: string): string[] {
  return listOf(source, key).filter((entry): entry is string => typeof entry === 'string');
}

export function valueOf(source: unknown, key: string): unknown {
  return typeof source === 'object' && source !== null ? Reflect.get(source, key) : undefined;
}
