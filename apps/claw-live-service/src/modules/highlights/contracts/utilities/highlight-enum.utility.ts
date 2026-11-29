/**
 * The same value as a member of `target`, or null. Prisma's enums and the @claw/shared-types enums
 * hold identical strings but are different TypeScript types; repositories convert with this:
 * `toEnumMember(HighlightStage, row.stage)`.
 */
export function toEnumMember<TValue extends string>(
  target: Readonly<Record<string, TValue>>,
  value: string,
): TValue | null {
  return Object.values(target).find((member) => member === value) ?? null;
}
