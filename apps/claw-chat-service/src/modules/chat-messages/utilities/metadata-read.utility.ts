import { recordGet } from '../../../common/utilities';

// Typed reads of the free-form JSON stored on a message.

export function readMetadata(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

export function readNestedObject(
  source: Record<string, unknown> | null,
  key: string,
): Record<string, unknown> | null {
  const value = recordGet(source, key);
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

export function readMetaString(
  source: Record<string, unknown> | null,
  key: string,
): string | undefined {
  const value = recordGet(source, key);
  return typeof value === 'string' ? value : undefined;
}

export function readMetaNumber(
  source: Record<string, unknown> | null,
  key: string,
): number | undefined {
  const value = recordGet(source, key);
  return typeof value === 'number' ? value : undefined;
}

export function readStringArray(source: Record<string, unknown>, key: string): string[] {
  const value = recordGet(source, key);
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

export function readUnknownArray(source: Record<string, unknown>, key: string): unknown[] {
  const value = recordGet(source, key);
  return Array.isArray(value) ? value : [];
}

export function readArrayLength(source: Record<string, unknown>, key: string): number {
  const value = recordGet(source, key);
  return Array.isArray(value) ? value.length : 0;
}
