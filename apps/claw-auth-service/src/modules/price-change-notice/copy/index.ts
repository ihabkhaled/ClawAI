import { UserLanguagePreference } from '../../../generated/prisma';
import type { PriceChangeCopy } from '../types/price-change-notice.types';
import { AR_PRICE_CHANGE_COPY } from './ar.copy';
import { DE_PRICE_CHANGE_COPY } from './de.copy';
import { EN_PRICE_CHANGE_COPY } from './en.copy';
import { ES_PRICE_CHANGE_COPY } from './es.copy';
import { FA_PRICE_CHANGE_COPY } from './fa.copy';
import { FR_PRICE_CHANGE_COPY } from './fr.copy';
import { HI_PRICE_CHANGE_COPY } from './hi.copy';
import { IT_PRICE_CHANGE_COPY } from './it.copy';
import { JA_PRICE_CHANGE_COPY } from './ja.copy';
import { PT_PRICE_CHANGE_COPY } from './pt.copy';
import { RU_PRICE_CHANGE_COPY } from './ru.copy';
import { TH_PRICE_CHANGE_COPY } from './th.copy';
import { ZH_PRICE_CHANGE_COPY } from './zh.copy';

/** A total record: a new account language does not compile until its copy exists. */
export const PRICE_CHANGE_COPY: Record<UserLanguagePreference, PriceChangeCopy> = {
  [UserLanguagePreference.EN]: EN_PRICE_CHANGE_COPY,
  [UserLanguagePreference.AR]: AR_PRICE_CHANGE_COPY,
  [UserLanguagePreference.DE]: DE_PRICE_CHANGE_COPY,
  [UserLanguagePreference.ES]: ES_PRICE_CHANGE_COPY,
  [UserLanguagePreference.FA]: FA_PRICE_CHANGE_COPY,
  [UserLanguagePreference.FR]: FR_PRICE_CHANGE_COPY,
  [UserLanguagePreference.HI]: HI_PRICE_CHANGE_COPY,
  [UserLanguagePreference.IT]: IT_PRICE_CHANGE_COPY,
  [UserLanguagePreference.JA]: JA_PRICE_CHANGE_COPY,
  [UserLanguagePreference.PT]: PT_PRICE_CHANGE_COPY,
  [UserLanguagePreference.RU]: RU_PRICE_CHANGE_COPY,
  [UserLanguagePreference.TH]: TH_PRICE_CHANGE_COPY,
  [UserLanguagePreference.ZH]: ZH_PRICE_CHANGE_COPY,
};
