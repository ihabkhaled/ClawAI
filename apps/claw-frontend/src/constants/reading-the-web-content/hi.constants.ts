import type { PublicPageSeoCopy } from '@/types/content-registry.types';
import type { ReadingTheWebDictionary } from '@/types/deep-research-marketing-content.types';

/** Public "How we read the web" page copy (hi). Shape and rules: `ReadingTheWebDictionary`. */
export const HI_READING_THE_WEB_CONTENT: ReadingTheWebDictionary = {
  eyebrow: 'हमारा रीडर',
  title: 'हम वेब कैसे पढ़ते हैं',
  intro:
    'जब ClawAI किसी सवाल की खोजबीन करता है, तो वह आपकी ओर से सार्वजनिक वेब पेज पढ़ता है। यह पेज बताता है कि हमारा रीडर कैसे व्यवहार करता है और किसी साइट का मालिक, या पेज पर उल्लिखित कोई भी व्यक्ति, हमसे रुकने को कैसे कह सकता है।',
  sectionNavLabel: 'इस पेज पर',
  sections: [
    {
      title: 'हम कौन हैं',
      body: 'हमारे रीडर का नाम ClawAI-ResearchBot है। उसके सादे अनुरोधों में यही नाम होता है, इसलिए आप उसे अपने सर्वर लॉग में देख सकते हैं। robots.txt फ़ाइल में आप ClawAI-ResearchBot के लिए जो नियम लिखते हैं, वे उस पर लागू होते हैं। कुछ पेज एक सामान्य ब्राउज़र से खोले जाते हैं, और उन विज़िट पर यह नाम नहीं होता; दोनों ही स्थितियों में robots.txt की जाँच पहले होती है।',
    },
    {
      title: 'robots.txt',
      body: 'कोई पेज खोलने से पहले हमारा रीडर साइट की robots.txt पढ़ता है और वह नहीं खोलता जो फ़ाइल उसके लिए मना करती है। वह अपने अनुरोधों के बीच अंतराल रखता है। एक ही अपवाद: जब कोई व्यक्ति ClawAI को एक अकेला लिंक देकर उस पेज को पढ़ने को कहता है, तो वह केवल वही एक पेज पढ़ता है।',
    },
    {
      title: 'यह क्या पढ़ता है',
      body: 'केवल सार्वजनिक पेज। यह लॉगिन नहीं करता, किसी के खाते का उपयोग नहीं करता, और लॉगिन या पेवॉल को पार करने की कोशिश नहीं करता।',
    },
    {
      title: 'हमसे रुकने या कुछ हटाने को कहना',
      body: 'हमसे अपनी साइट न पढ़ने को कहने के लिए अपनी robots.txt में ClawAI-ResearchBot के नियम जोड़ें। सहेजे गए शोध परिणामों से अपना कोई पेज या पोस्ट हटाने को कहने के लिए हमें पेज का पता लिखें और, हो सके तो, वह साइट या व्यक्ति जिसका वह है। हम उसकी समीक्षा करेंगे और कार्रवाई करेंगे।',
    },
  ],
  contactLabel: 'लिखें',
  featuresCta: 'देखें ClawAI क्या कर सकता है',
};

export const HI_READING_THE_WEB_SEO: PublicPageSeoCopy = {
  title: 'ClawAI वेब कैसे पढ़ता है: हमारे रीडर का नाम, robots.txt और हमसे रुकने को कैसे कहें',
  description:
    'ClawAI के शोध रीडर का नाम, वह robots.txt का पालन कैसे करता है, क्या पढ़ता है, और साइट का मालिक या कोई व्यक्ति हमसे रुकने या कुछ हटाने को कैसे कह सकता है।',
  keywords: ['ClawAI-ResearchBot', 'robots.txt', 'AI क्रॉलर', 'AI शोध से मेरा पेज हटाएँ'],
};
