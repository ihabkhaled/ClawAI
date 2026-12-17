import type { DeepResearchPlanTranslation } from '@/types/deep-research-plan-i18n.types';

export const deepResearchPlanTh: DeepResearchPlanTranslation = {
  line: {
    limited: 'งานวิจัยเชิงลึกต่อเดือน: {count}',
    limitedWithPrice: 'งานวิจัยเชิงลึกต่อเดือน: {count} จากนั้นงานละ {price}',
    unlimited: 'วิจัยเชิงลึกไม่จำกัด',
  },
  admin: {
    jobsPerMonth: 'งานวิจัยเชิงลึกต่อเดือน',
    jobSize: 'ขนาดของงานวิจัยเชิงลึก',
    sizeStandard: 'มาตรฐาน',
    sizeLarge: 'ใหญ่',
    help: 'เว้นว่างคือไม่จำกัด 0 คือไม่มีเลย งานขนาดใหญ่อ่านและศึกษาหน้าเว็บมากกว่า',
    jobsInvalid: 'กรอกจำนวนเต็มตั้งแต่ 0 ถึง 100000 หรือเว้นว่างหากไม่จำกัด',
  },
};
