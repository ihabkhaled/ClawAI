import type { DeepResearchPlanTranslation } from '@/types/deep-research-plan-i18n.types';

export const deepResearchPlanZh: DeepResearchPlanTranslation = {
  line: {
    credit: '深度研究：按用量从余额支付',
    creditKept: '深度研究：按用量从余额支付。报告保留天数：{days}',
    creditKeptForever: '深度研究：按用量从余额支付。不会自动过期',
    limited: '每月深度研究任务数：{count}',
    limitedWithPrice: '每月深度研究任务数：{count}，超出后每个 {price}',
    unlimited: '不限次数的深度研究',
  },
  admin: {
    startAllowed: '可发起深度研究（从余额支付）',
    startAllowedHelp: '当深度研究改为从余额支付后生效。免费和试用套餐永远无法发起。',
    retentionDays: '报告保留天数',
    retentionHelp: '留空使用该套餐的默认值；0 表示不自动过期。修改只影响之后的任务。',
    retentionForever: '不会自动过期。',
    retentionInvalid: '请输入 0 到 3650 的整数，或留空。',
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
