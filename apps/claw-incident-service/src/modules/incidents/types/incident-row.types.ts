/** A row with plain strings where Prisma 8 brands a `varchar(n)` column with its length. */
export type PlainTextRow<Row> = {
  [Field in keyof Row]: Row[Field] extends { __varcharLength: number } | null
    ? string | Extract<Row[Field], null>
    : Row[Field];
};
