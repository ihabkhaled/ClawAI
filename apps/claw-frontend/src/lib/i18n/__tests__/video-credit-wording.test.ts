// A paid plan pays for a filmed video from the monthly credit first, then from bought credit.
import { describe, expect, it } from 'vitest';

import { Locale } from '@/enums/locale.enum';
import { resolveTranslation } from '@/lib/i18n/translation-resolver';
import { getDictionary } from '@/lib/i18n/translations';

const MONTHLY_ONLY =
  /monthly credit|Monatsguthaben|crédit mensuel|crédito mensual|crédito mensal|credito mensile|месячного|رصيدك الشهري|ماهانه|मासिक|毎月|รายเดือน|每月/u;

describe('who pays for a filmed video', () => {
  it.each(Object.values(Locale))('%s does not say the monthly credit alone', (locale) => {
    const dictionary = getDictionary(locale);

    for (const key of ['videoProject.pricing.videoCredit', 'videoProject.pricing.faqAnswer']) {
      const text = resolveTranslation(dictionary, key);
      expect(text).not.toBe(key);
      expect(text).not.toMatch(MONTHLY_ONLY);
    }
  });
});
