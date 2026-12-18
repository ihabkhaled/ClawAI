import type { DeepResearchPlanTranslation } from '@/types/deep-research-plan-i18n.types';

export const deepResearchPlanTh: DeepResearchPlanTranslation = {
  line: {
    limited: 'งานการค้นคว้าเชิงลึกต่อเดือน: {count}',
    limitedWithPrice: 'งานการค้นคว้าเชิงลึกต่อเดือน: {count} จากนั้นงานละ {price}',
    unlimited: 'การค้นคว้าเชิงลึกไม่จำกัด',
  },
  admin: {
    jobsPerMonth: 'งานการค้นคว้าเชิงลึกต่อเดือน',
    jobSize: 'ขนาดของงานการค้นคว้าเชิงลึก',
    sizeStandard: 'มาตรฐาน',
    sizeLarge: 'ใหญ่',
    help: 'เว้นว่างคือไม่จำกัด 0 คือไม่มีเลย งานขนาดใหญ่อ่านและศึกษาหน้าเว็บมากกว่า',
    jobsInvalid: 'กรอกจำนวนเต็มตั้งแต่ 0 ถึง 100000 หรือเว้นว่างหากไม่จำกัด',
    priceLabel: 'ราคางานเมื่อเกินจำนวนต่อเดือน (USD)',
    pricePlaceholder: 'เท่ากับราคากลาง',
    priceHelp: 'เว้นว่างเพื่อใช้ราคากลางจากการตั้งค่า ราคาที่กรอกที่นี่ใช้กับแพ็กเกจนี้เท่านั้น และผู้ใช้จะเห็นก่อนตกลง',
    priceInvalid: 'กรอกราคาตั้งแต่ 0.10 ถึง 50 หรือเว้นว่างเพื่อใช้ราคากลาง',
    sizeMeans: 'ขนาดนี้ปัจจุบันอนุญาตสูงสุด {searches} การค้นหา {pages} หน้า และ {minutes} นาทีต่อหนึ่งงาน',
    sizeMeansUnknown: 'สิ่งที่แต่ละขนาดอนุญาตตั้งไว้ที่ การตั้งค่า การค้นคว้า (ขีดจำกัดขนาดงาน)',
  },
};
