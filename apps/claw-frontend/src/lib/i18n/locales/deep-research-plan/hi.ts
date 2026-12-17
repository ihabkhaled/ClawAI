import type { DeepResearchPlanTranslation } from '@/types/deep-research-plan-i18n.types';

export const deepResearchPlanHi: DeepResearchPlanTranslation = {
  line: {
    limited: 'हर महीने गहन शोध कार्य: {count}',
    limitedWithPrice: 'हर महीने गहन शोध कार्य: {count}, फिर हर एक का {price}',
    unlimited: 'असीमित गहन शोध',
  },
  admin: {
    jobsPerMonth: 'हर महीने गहन शोध कार्य',
    jobSize: 'गहन शोध कार्य का आकार',
    sizeStandard: 'मानक',
    sizeLarge: 'बड़ा',
    help: 'खाली का मतलब कोई सीमा नहीं; 0 का मतलब कोई नहीं। बड़े कार्य ज़्यादा पेज पढ़ते और जाँचते हैं।',
    jobsInvalid: '0 से 100000 के बीच पूर्ण संख्या लिखें, या सीमा न रखने के लिए खाली छोड़ें।',
  },
};
