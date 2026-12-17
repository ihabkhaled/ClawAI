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
  },
};
