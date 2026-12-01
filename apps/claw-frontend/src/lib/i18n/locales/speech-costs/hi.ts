import type { SpeechCostsLocaleTranslation } from '@/types/speech-cost-i18n.types';

export const speechCostsHi: SpeechCostsLocaleTranslation = {
  nav: { adminSpeechCosts: 'वाणी लागत' },
  title: 'वाणी-से-पाठ की लागत',
  description:
    'वाणी-से-पाठ के लिए प्लेटफ़ॉर्म ने जो भुगतान किया और किसी उपयोगकर्ता से नहीं लिया। Live Intelligence और Highlight Studio का ऑडियो उनके अपने एडमिन पेजों पर गिना जाता है, जब तक कि उत्तर उन तक पहुँचा ही न हो।',
  periodLabel: 'अवधि',
  periodDays: 'पिछले {days} दिन',
  periodNote: 'दिन UTC के अनुसार गिने जाते हैं।',
  loading: 'लागत लोड हो रही है…',
  error: 'लागत लोड नहीं हो सकी।',
  empty: 'इस अवधि में प्लेटफ़ॉर्म की कोई वाणी-से-पाठ लागत नहीं है।',
  help: 'बीच में कटे, रोके गए, कभी न मिले उत्तर और अन्य विफल मिलकर सभी कॉल बनते हैं। अनुमानित कॉल का कभी उत्तर नहीं आया: उसकी लागत अधिकतम संभव राशि है, और वह इन्हीं में से एक कॉलम में भी गिनी जाती है।',
  totals: {
    cost: 'प्लेटफ़ॉर्म लागत',
    calls: 'कॉल',
    failed: 'अन्य विफल',
    cutOff: 'बीच में कटे',
    blocked: 'रोके गए',
    undelivered: 'उत्तर कभी नहीं मिला',
    estimated: 'अनुमानित',
    estimatedCost: 'कुल में से {cost} अनुमानित है',
    unknownCalls: 'अज्ञात लागत वाली कॉल: {count}',
  },
  tables: {
    byDay: 'दिन के अनुसार',
    bySource: 'स्रोत के अनुसार',
    byProvider: 'प्रदाता के अनुसार',
    byModel: 'मॉडल के अनुसार',
    day: 'दिन',
    source: 'स्रोत',
    provider: 'प्रदाता',
    model: 'प्रदाता और मॉडल',
  },
  sources: {
    TRANSCRIPTION: 'अपलोड और वीडियो ऑडियो',
    TRANSCRIPTION_READ: 'मीडिया पढ़ना',
    LIVE_INTELLIGENCE: 'Live Intelligence',
    HIGHLIGHT_STUDIO: 'Highlight Studio',
    RESEARCH_MEDIA: 'शोध रिकॉर्डिंग',
  },
};
