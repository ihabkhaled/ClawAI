import { SettingRelationOperator } from '../enums/setting-relation-operator.enum';
import { SETTING_OPERATOR_TEXT } from '../constants/setting.constants';
import type {
  SettingNumeric,
  SettingRelation,
  SettingValue,
} from '../types/setting-definition.types';

function isNumeric(value: SettingValue | undefined): value is SettingNumeric {
  return typeof value === 'number' || typeof value === 'bigint';
}

export function relationHolds(
  operator: SettingRelationOperator,
  left: SettingNumeric,
  right: SettingNumeric,
): boolean {
  switch (operator) {
    case SettingRelationOperator.LessOrEqual:
      return left <= right;
    case SettingRelationOperator.Less:
      return left < right;
    case SettingRelationOperator.GreaterOrEqual:
      return left >= right;
    case SettingRelationOperator.Greater:
      return left > right;
  }
}

export function describeRelation(relation: SettingRelation): string {
  return `${relation.left} must be ${SETTING_OPERATOR_TEXT[relation.operator]} ${relation.right}`;
}

/** The relations that do not hold over `values`. A key missing from `values` leaves its relation unchecked. */
export function findRelationViolations(
  relations: readonly SettingRelation[],
  values: ReadonlyMap<string, SettingValue>,
): SettingRelation[] {
  return relations.filter((relation) => {
    const left = values.get(relation.left);
    const right = values.get(relation.right);
    return isNumeric(left) && isNumeric(right) && !relationHolds(relation.operator, left, right);
  });
}
