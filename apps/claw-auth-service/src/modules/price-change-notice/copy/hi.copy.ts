import type { PriceChangeCopy } from '../types/price-change-notice.types';

export const HI_PRICE_CHANGE_COPY: PriceChangeCopy = {
  subject: '{plan} की कीमत बदल रही है',
  body: 'आपका {plan} प्लान {end} को समाप्त होगा। हम कोई शुल्क नहीं काटेंगे: कुछ भी अपने आप नवीनीकृत नहीं होता। उसके बाद जारी रखने के लिए इसे फिर खरीदें: प्रति {term} {new} (आज {old}), हर महीने {credit} क्रेडिट के साथ। जारी नहीं रखना हो तो कुछ न करें।',
  currencyNote:
    'यदि आप किसी अन्य मुद्रा में भुगतान करते हैं, तो उस दिन की विनिमय दर पर बदली गई राशि ली जाती है।',
  actionLabel: 'प्लान देखें',
  terms: { MONTHLY: 'माह', QUARTERLY: '3 माह', SEMIANNUAL: '6 माह', YEARLY: 'वर्ष' },
};
