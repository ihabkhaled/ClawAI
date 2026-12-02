import type { HighlightPlansLocaleTranslation } from '@/types/highlight-plans-i18n.types';
import { fillPluralForms } from '@/utilities/plural-forms.utility';

export const highlightPlansHi: HighlightPlansLocaleTranslation = {
  jobsPerMonth: fillPluralForms({
    one: 'हर महीने {count} हाइलाइट काम',
    other: 'हर महीने {count} हाइलाइट काम',
  }),
  unlimitedJobsPerMonth: 'हर महीने असीमित हाइलाइट काम',
  pricingLine: '{jobs}, {duration} तक के वीडियो',
  marketing: {
    title: 'हर प्लान में Highlight Studio की सीमाएँ',
    intro:
      'हर प्लान Highlight Studio में क्या कर सकता है। ये आँकड़े ClawAI की मौजूदा सेटिंग से सीधे पढ़े जाते हैं, इसलिए ये हमेशा वही होते हैं जो आज लागू हैं।',
    note: 'हर आँकड़ा एक ऊपरी सीमा है, वादा नहीं: हो सकता है वीडियो में क्लिप की सीमा जितने दमदार पल न हों। कीमतें यहाँ नहीं दी गई हैं: हर काम शुरू होने से पहले आपको अनुमान दिखता है।',
    pricingCta: 'प्लान और कीमतें देखें',
    jobsPerMonth: 'हर महीने काम',
    jobsPerDay: 'हर दिन काम',
    longestVideo: 'सबसे लंबा वीडियो',
    clipsPerJob: 'हर काम में क्लिप',
    outputQuality: 'क्लिप की क्वालिटी अधिकतम',
    unlimited: 'असीमित',
  },
  app: {
    title: 'आपकी हाइलाइट सीमाएँ',
    jobsUsed: fillPluralForms({
      one: 'इस महीने {count} में से {used} हाइलाइट काम इस्तेमाल हुआ',
      other: 'इस महीने {count} में से {used} हाइलाइट काम इस्तेमाल हुए',
    }),
    jobsUsedUnlimited: fillPluralForms({
      one: 'इस महीने {count} हाइलाइट काम इस्तेमाल हुआ, मासिक सीमा नहीं',
      other: 'इस महीने {count} हाइलाइट काम इस्तेमाल हुए, मासिक सीमा नहीं',
    }),
    longestVideo: 'सबसे लंबा वीडियो: {duration}',
    clipsPerJob: fillPluralForms({
      one: 'हर काम में {count} क्लिप तक',
      other: 'हर काम में {count} क्लिप तक',
    }),
    jobsPerDay: fillPluralForms({
      one: 'हर दिन {count} काम तक',
      other: 'हर दिन {count} काम तक',
    }),
    comparedToggle: 'प्लान की तुलना करें',
    comparedIntro: 'हर प्लान की हाइलाइट सीमाएँ। आपका प्लान चिह्नित है।',
    comparedCaption: 'प्लान के अनुसार हाइलाइट सीमाएँ',
    columnPlan: 'प्लान',
    columnJobs: 'हर महीने काम',
    columnVideo: 'सबसे लंबा वीडियो',
    columnClips: 'हर काम में क्लिप',
    unlimited: 'असीमित',
    yourPlan: 'आपका प्लान',
    loading: 'प्लान लोड हो रहे हैं…',
    error: 'अभी प्लान की तुलना लोड नहीं हो सकी।',
    planLink: 'अपना प्लान और अपग्रेड के विकल्प देखें',
  },
};
