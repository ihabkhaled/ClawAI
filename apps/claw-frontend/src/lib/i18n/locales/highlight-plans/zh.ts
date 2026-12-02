import type { HighlightPlansLocaleTranslation } from '@/types/highlight-plans-i18n.types';
import { fillPluralForms } from '@/utilities/plural-forms.utility';

export const highlightPlansZh: HighlightPlansLocaleTranslation = {
  jobsPerMonth: fillPluralForms({
    other: '每月 {count} 个剪辑任务',
  }),
  unlimitedJobsPerMonth: '每月剪辑任务不限数量',
  pricingLine: '{jobs}，视频最长 {duration}',
  marketing: {
    title: '各套餐的 Highlight Studio 上限',
    intro:
      '每个套餐在 Highlight Studio 中能做什么。这些数字实时读取自 ClawAI 当前的设置，因此始终是今天生效的数字。',
    note: '每个数字都是上限，而不是承诺：视频中的精彩时刻可能少于片段数上限。这里不列出价格：每个任务开始前你都会看到费用估算。',
    pricingCta: '查看套餐和价格',
    jobsPerMonth: '每月任务数',
    jobsPerDay: '每天任务数',
    longestVideo: '最长视频',
    clipsPerJob: '每个任务的片段数',
    outputQuality: '片段画质最高',
    unlimited: '不限',
  },
  app: {
    title: '你的剪辑上限',
    jobsUsed: fillPluralForms({
      other: '本月 {count} 个剪辑任务中已用 {used} 个',
    }),
    jobsUsedUnlimited: fillPluralForms({
      other: '本月已用 {count} 个剪辑任务，无月度上限',
    }),
    longestVideo: '最长视频：{duration}',
    clipsPerJob: fillPluralForms({
      other: '每个任务最多 {count} 个片段',
    }),
    jobsPerDay: fillPluralForms({
      other: '每天最多 {count} 个任务',
    }),
    comparedToggle: '比较套餐',
    comparedIntro: '各套餐的剪辑上限。你的套餐已标出。',
    comparedCaption: '各套餐的剪辑上限',
    columnPlan: '套餐',
    columnJobs: '每月任务数',
    columnVideo: '最长视频',
    columnClips: '每个任务的片段数',
    unlimited: '不限',
    yourPlan: '你的套餐',
    loading: '正在加载套餐…',
    error: '暂时无法加载套餐比较。',
    planLink: '查看你的套餐和升级选项',
  },
};
