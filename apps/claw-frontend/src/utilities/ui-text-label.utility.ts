import { CONNECTOR_AUTH_TYPE_LABEL_KEYS } from '@/constants/ui-text-label.constants';
import type { TranslateFunction } from '@/types/i18n.types';

import { codeLabel } from './code-label.utility';

/** OAuth 2.0 is a protocol name, so it is written the same in every language. */
const OAUTH_PROTOCOL_NAME = 'OAuth 2.0';

/** A connector's sign-in method in the reader's language. */
export function connectorAuthTypeLabel(authType: string, t: TranslateFunction): string {
  return authType === 'OAUTH2'
    ? OAUTH_PROTOCOL_NAME
    : codeLabel(CONNECTOR_AUTH_TYPE_LABEL_KEYS, authType, t);
}
