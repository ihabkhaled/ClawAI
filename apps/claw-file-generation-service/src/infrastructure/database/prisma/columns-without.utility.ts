import contractJson from '../../../generated/prisma/contract.json' with { type: 'json' };

/**
 * Every column of a model but the named ones, for a `select` that must leave them out. Read from the
 * contract, so a column added later is included without anyone listing it.
 */
export function columnsWithout<Row, Hidden extends keyof Row & string>(
  model: keyof typeof contractJson.domain.namespaces.public.models,
  hidden: readonly Hidden[],
): [Exclude<keyof Row & string, Hidden>, ...Exclude<keyof Row & string, Hidden>[]] {
  const { fields } = Reflect.get(contractJson.domain.namespaces.public.models, model) as {
    fields: object;
  };
  const left = Object.keys(fields).filter(
    (field) => !(hidden as readonly string[]).includes(field),
  );
  return left as [Exclude<keyof Row & string, Hidden>, ...Exclude<keyof Row & string, Hidden>[]];
}
