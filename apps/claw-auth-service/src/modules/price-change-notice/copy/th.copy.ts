import type { PriceChangeCopy } from '../types/price-change-notice.types';

export const TH_PRICE_CHANGE_COPY: PriceChangeCopy = {
  subject: 'ราคาแพ็กเกจ {plan} จะเปลี่ยน',
  body: 'แพ็กเกจ {plan} ของคุณสิ้นสุดวันที่ {end} เราจะไม่เรียกเก็บเงิน ไม่มีการต่ออายุอัตโนมัติ หากต้องการใช้ต่อ ให้ซื้อใหม่: {new} ต่อ{term} (วันนี้ {old}) พร้อมเครดิต {credit} ทุกเดือน หากไม่ต้องการใช้ต่อ ไม่ต้องทำอะไร',
  currencyNote: 'หากชำระด้วยสกุลเงินอื่น ระบบจะเรียกเก็บยอดที่แปลงตามอัตราแลกเปลี่ยนของวันนั้น',
  actionLabel: 'ดูแพ็กเกจ',
  terms: { MONTHLY: 'เดือน', QUARTERLY: '3 เดือน', SEMIANNUAL: '6 เดือน', YEARLY: 'ปี' },
};
