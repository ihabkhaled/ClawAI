import {
  AndExpr,
  type AnyExpression,
  NotExpr,
  OrExpr,
} from '@prisma/orm-postgres/relational-core/ast';

type Described = Record<string, unknown>;

/** What each recorded condition says. Prisma freezes its expression nodes, so the text lives beside them. */
const descriptions = new WeakMap<object, Described>();

/** A condition that remembers what it says, in a form Prisma's own `and`, `or` and `not` accept. */
export class RecordedCondition extends AndExpr {
  constructor(described: Described) {
    super([]);
    descriptions.set(this, described);
  }
}

/** A value from `fns`: it can be ordered by, written to a field, or used as a condition. */
export class RecordedExpression {
  readonly returnType = { codecId: 'pg/bool@1', nullable: true };

  constructor(readonly described: Described) {}

  returns(): this {
    return this;
  }
  asc(): Described {
    return { raw: this.described, direction: 'asc' };
  }
  desc(): Described {
    return { raw: this.described, direction: 'desc' };
  }
  buildAst(): RecordedCondition {
    return new RecordedCondition(this.described);
  }
}

function isPlainObject(value: unknown): value is Described {
  return (
    typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype
  );
}

/** Two conditions on one field merge when both are operator objects with different operators. */
function mergeInto(target: Described, part: Described): boolean {
  for (const [key, value] of Object.entries(part)) {
    const held: unknown = Reflect.get(target, key);
    if (!(key in target)) continue;
    if (!isPlainObject(held) || !isPlainObject(value)) return false;
    if (Object.keys(value).some((operator) => operator in held)) return false;
  }
  for (const [key, value] of Object.entries(part)) {
    const held: unknown = Reflect.get(target, key);
    Reflect.set(
      target,
      key,
      isPlainObject(held) && isPlainObject(value) ? { ...held, ...value } : value,
    );
  }
  return true;
}

export function mergeConditions(parts: readonly Described[]): Described {
  const merged: Described = {};
  const rest: Described[] = [];
  for (const part of parts) {
    if (!mergeInto(merged, part)) rest.push(part);
  }
  if (rest.length === 0) return merged;
  const held = Array.isArray(merged['AND']) ? merged['AND'] : [];
  return { ...merged, AND: [...held, ...rest] };
}

/** Reads a condition tree back as the plain object a spec asserts on. */
export function describeCondition(given: AnyExpression | RecordedExpression): Described {
  const condition = 'buildAst' in given ? given.buildAst() : given;
  const described = descriptions.get(condition);
  if (described !== undefined) return described;
  if (condition instanceof AndExpr) return mergeConditions(condition.exprs.map(describeCondition));
  if (condition instanceof OrExpr) return { OR: condition.exprs.map(describeCondition) };
  if (condition instanceof NotExpr) return { NOT: describeCondition(condition.expr) };
  throw new Error(`The Prisma double cannot read a ${condition.kind} condition`);
}

export function assertDefined(value: unknown, place: string): void {
  if (value === undefined || (Array.isArray(value) && value.includes(undefined))) {
    throw new Error(`Prisma 8 refuses undefined in a filter: ${place}`);
  }
}

export { type AnyExpression };
