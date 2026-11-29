import { toEnumMember } from '../../contracts/utilities/highlight-enum.utility';

/**
 * A value as a member of the other enum of the same strings: Prisma's generated enums and the
 * @claw/shared-types enums are different TypeScript types. A value that is no member means the
 * two drifted apart (the contract spec guards that), so it throws.
 */
export function asEnum<TValue extends string>(
  target: Readonly<Record<string, TValue>>,
  value: string,
): TValue {
  const member = toEnumMember(target, value);
  if (member === null) throw new Error('HIGHLIGHT_ENUM_DRIFT');
  return member;
}
