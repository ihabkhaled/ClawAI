import type { PriceChangeCopy } from '../types/price-change-notice.types';

export const JA_PRICE_CHANGE_COPY: PriceChangeCopy = {
  subject: '{plan} の価格が変わります',
  body: 'ご利用の {plan} プランは {end} に終了します。自動更新はなく、当社が請求することはありません。その後も続けるには改めてご購入ください。{term}あたり {new}（現在 {old}）、毎月のクレジットは {credit} です。続けない場合は何もする必要はありません。',
  currencyNote: '別の通貨でお支払いの場合は、支払日の為替レートで換算した金額が請求されます。',
  actionLabel: 'プランを見る',
  terms: { MONTHLY: '1か月', QUARTERLY: '3か月', SEMIANNUAL: '6か月', YEARLY: '1年' },
};
