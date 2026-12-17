import type { DeepResearchPlanTranslation } from '@/types/deep-research-plan-i18n.types';

export const deepResearchPlanHi: DeepResearchPlanTranslation = {
  line: {
    limited: 'हर महीने डीप रिसर्च जॉब: {count}',
    limitedWithPrice: 'हर महीने डीप रिसर्च जॉब: {count}, फिर हर एक का {price}',
    unlimited: 'असीमित डीप रिसर्च',
  },
  admin: {
    jobsPerMonth: 'हर महीने डीप रिसर्च जॉब',
    jobSize: 'डीप रिसर्च जॉब का आकार',
    sizeStandard: 'मानक',
    sizeLarge: 'बड़ा',
    help: 'खाली का मतलब कोई सीमा नहीं; 0 का मतलब कोई नहीं। बड़े जॉब ज़्यादा पेज पढ़ते और जाँचते हैं।',
    jobsInvalid: '0 से 100000 के बीच पूर्ण संख्या लिखें, या सीमा न रखने के लिए खाली छोड़ें।',
  },
};
