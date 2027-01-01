import { USER_SORT_FIELDS } from '../constants/user-admin.constants';

/** The column the user list sorts by. Anything outside the allow-list is refused, never passed on. */
export function resolveUserSortField(
  sortBy: string | undefined,
): (typeof USER_SORT_FIELDS)[number] {
  const field = USER_SORT_FIELDS.find((allowed) => allowed === (sortBy ?? 'createdAt'));
  if (field === undefined) {
    throw new Error(`Users cannot be sorted by ${String(sortBy)}`);
  }
  return field;
}
