import type { DeepResearchPlanTranslation } from '@/types/deep-research-plan-i18n.types';

export const deepResearchPlanHi: DeepResearchPlanTranslation = {
  line: {
    limited: 'हर महीने गहन शोध कार्य: {count}',
    limitedWithPrice: 'हर महीने गहन शोध कार्य: {count}, फिर हर एक का {price}',
    perJobCap: 'प्रति कार्य {amount} तक का शोध',
    unlimited: 'असीमित गहन शोध',
  },
  admin: {
    jobsPerMonth: 'हर महीने गहन शोध कार्य',
    maxCostPerJob: 'प्रति कार्य शोध बजट (USD)',
    maxCostHelp:
      'एक शामिल कार्य अधिकतम कितना खर्च कर सकता है, अमेरिकी डॉलर में। कार्य वहीं रुक जाता है और फिर भी रिपोर्ट लिखता है। खाली छोड़ने पर प्लेटफ़ॉर्म का डिफ़ॉल्ट लागू होता है।',
    maxCostInvalid: '0.10 से 50 डॉलर के बीच की राशि डालें या खाली छोड़ें।',
    jobSize: 'गहन शोध कार्य का आकार',
    sizeStandard: 'मानक',
    sizeLarge: 'बड़ा',
    help: 'खाली का मतलब कोई सीमा नहीं; 0 का मतलब कोई नहीं। बड़े कार्य ज़्यादा पृष्ठ पढ़ते और जाँचते हैं।',
    jobsInvalid: '0 से 100000 के बीच पूर्ण संख्या लिखें, या सीमा न रखने के लिए खाली छोड़ें।',
    priceLabel: 'मासिक संख्या के बाद एक कार्य की कीमत (USD)',
    pricePlaceholder: 'वैश्विक कीमत जैसी',
    priceHelp:
      'सेटिंग्स की वैश्विक कीमत के लिए खाली छोड़ें। यहाँ की कीमत सिर्फ़ इस प्लान पर लागू होती है, और उपयोगकर्ता सहमत होने से पहले उसे देखते हैं।',
    priceInvalid: '0.10 से 50 के बीच कीमत लिखें, या वैश्विक कीमत के लिए खाली छोड़ें।',
    sizeMeans:
      'आज यह आकार हर कार्य में अधिकतम {searches} खोज, {pages} पृष्ठ और {minutes} मिनट की अनुमति देता है।',
    sizeMeansUnknown: 'हर आकार क्या अनुमति देता है, यह सेटिंग्स, शोध (कार्य आकार की सीमाएँ) में तय होता है।',
  },
};
