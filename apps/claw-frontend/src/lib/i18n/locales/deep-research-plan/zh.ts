import type { DeepResearchPlanTranslation } from '@/types/deep-research-plan-i18n.types';

export const deepResearchPlanZh: DeepResearchPlanTranslation = {
  line: {
    limited: '每月深度研究任务数：{count}',
    limitedWithPrice: '每月深度研究任务数：{count}，超出后每个 {price}',
    unlimited: '不限次数的深度研究',
  },
  admin: {
    jobsPerMonth: '每月深度研究任务数',
    jobSize: '深度研究任务规模',
    sizeStandard: '标准',
    sizeLarge: '大型',
    help: '留空表示不设上限，0 表示没有。大型任务会阅读和研究更多页面。',
    jobsInvalid: '请输入 0 到 100000 的整数，或留空表示不设上限。',
  },
};
