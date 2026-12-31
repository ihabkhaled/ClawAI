import { TRANSPORT_ERROR_TEXT } from '@/constants/transport-error-text.constants';
import { Locale } from '@/enums/locale.enum';
import type { TransportErrorText } from '@/types/transport-error.types';

import { readActiveAppLocale } from './app-language.utility';

/** The API client's own sentences in the language the page is shown in, English when unknown. */
export function transportErrorText(): TransportErrorText {
  return TRANSPORT_ERROR_TEXT[readActiveAppLocale() ?? Locale.EN];
}
