/**
 * A row whose required relation was loaded with a refined `include`. Prisma 8 types every refined to-one
 * include as nullable, because the refinement could filter the row out; a foreign key that is NOT NULL and a
 * refinement that only selects cannot. Throws when the relation is missing, so the claim is checked.
 */
export function withRelation<Row extends object, Key extends keyof Row>(
  row: Row,
  relation: Key,
): Omit<Row, Key> & { [Name in Key]: NonNullable<Row[Name]> } {
  const value: unknown = Reflect.get(row, relation);
  if (value === null || value === undefined) {
    throw new Error(`Required relation "${String(relation)}" was not loaded`);
  }
  return { ...row, [relation]: value } as Omit<Row, Key> & {
    [Name in Key]: NonNullable<Row[Name]>;
  };
}
