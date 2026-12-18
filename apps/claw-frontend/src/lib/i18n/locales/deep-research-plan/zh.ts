import type { DeepResearchPlanTranslation } from '@/types/deep-research-plan-i18n.types';

export const deepResearchPlanZh: DeepResearchPlanTranslation = {
  line: {
    limited: '每月深度研究任务数：{count}',
    limitedWithPrice: '每月深度研究任务数：{count}，超出后每个 {price}',
    perJobCap: '每个任务的研究费用最高 {amount}',
    unlimited: '不限次数的深度研究',
  },
  admin: {
    jobsPerMonth: '每月深度研究任务数',
    maxCostPerJob: '每个任务的研究预算 (USD)',
    maxCostHelp:
      '一个包含的任务最多可花费的金额，单位美元。任务到此停止并仍会撰写报告。留空则使用平台默认值。',
    maxCostInvalid: '请输入 0.10 到 50 美元之间的金额，或留空。',
    jobSize: '深度研究任务规模',
    sizeStandard: '标准',
    sizeLarge: '大型',
    help: '留空表示不设上限，0 表示没有。大型任务会阅读和研究更多页面。',
    jobsInvalid: '请输入 0 到 100000 的整数，或留空表示不设上限。',
    priceLabel: '超出每月次数后单个任务的价格 (USD)',
    pricePlaceholder: '与全局价格相同',
    priceHelp: '留空则使用设置中的全局价格。这里填写的价格只适用于此套餐，用户在同意之前就能看到。',
    priceInvalid: '请输入 0.10 到 50 之间的价格，或留空使用全局价格。',
    sizeMeans: '目前此规模每个任务最多允许 {searches} 次搜索、{pages} 个页面和 {minutes} 分钟。',
    sizeMeansUnknown: '各规模的允许范围在设置的“研究”（任务规模限制）中设定。',
  },
};
