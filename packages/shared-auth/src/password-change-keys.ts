import {
  PASSWORD_CHANGE_REQUIRED_KEY_PREFIX,
  PASSWORD_CHANGE_SATISFIED_KEY_PREFIX,
} from './password-change.constants';

export function passwordChangeRequiredKey(userId: string): string {
  return `${PASSWORD_CHANGE_REQUIRED_KEY_PREFIX}${userId}`;
}

export function passwordChangeSatisfiedKey(sessionId: string): string {
  return `${PASSWORD_CHANGE_SATISFIED_KEY_PREFIX}${sessionId}`;
}
