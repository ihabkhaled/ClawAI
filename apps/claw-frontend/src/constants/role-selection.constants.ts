import { UserRole } from '@/enums';

export const ROLE_OPTION_ENUM_PREFIX = 'enum:';
export const ROLE_OPTION_ID_PREFIX = 'role:';

export const BUILT_IN_ROLE_LABEL_KEYS: Readonly<Record<UserRole, string>> = {
  [UserRole.USER]: 'admin.roleUser',
  [UserRole.VIEWER]: 'admin.roleViewer',
  [UserRole.OPERATOR]: 'admin.roleOperator',
  [UserRole.ADMIN]: 'admin.roleAdmin',
};

/** Built-in roles in the order the picker lists them; ADMIN is added only for who may grant it. */
export const BUILT_IN_ROLE_ORDER: readonly UserRole[] = [
  UserRole.USER,
  UserRole.VIEWER,
  UserRole.OPERATOR,
  UserRole.ADMIN,
];

export const DEFAULT_NEW_USER_ROLE_VALUE = `${ROLE_OPTION_ENUM_PREFIX}${UserRole.USER}`;

export const ROLE_OPTION_VALUE_PATTERN = /^(?:enum|role):[A-Za-z0-9_-]{1,64}$/u;
