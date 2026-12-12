import { SECRET_LIKE_SETTING_KEY_PATTERN } from '../constants/tunable-settings.constants';

/** Does the key's name look like a credential? Its values are then never written to an audit line. */
export function isSecretLikeSettingKey(key: string): boolean {
  return SECRET_LIKE_SETTING_KEY_PATTERN.test(key);
}
