import type { PlanAffordabilityTranslation } from '@/types/plan-affordability-i18n.types';

export const planAffordabilityZh: PlanAffordabilityTranslation = {
  title: '各套餐负担得起的模型',
  description:
    '只有当套餐的每月模型额度能买到足够多的该模型 token 时，套餐才显示它。价格最高的套餐显示全部模型。您的手动设置优先。用户已购买且尚未用完的额度也计入该用户。',
  link: '负担得起的模型',
  ruleOff: '规则已关闭：目前没有套餐会失去模型。请在设置中开启。',
  ruleOn: '规则已开启。这些模型现在被隐藏。',
  tokensLabel: '额度必须买到的 token 数',
  inputShareLabel: '混合价格中输入所占比例（%）',
  periodLabel: '周期（天）',
  preview: '预览',
  settingsLink: '打开设置',
  pricesUnavailable:
    '无法读取价格表，因此无法列出隐藏模型。规则开启且价格未读取期间，有金额上限的套餐没有任何可用模型。',
  topPlan: '价格最高的套餐：显示全部模型。',
  budget: '每月模型额度：{amount}',
  noLimit: '没有金额上限：显示全部模型。',
  hiddenTitle: '隐藏的模型（{count}）',
  noneHidden: '没有隐藏任何模型。',
  buys: '可买 {tokens} / {needed} 个 token',
  hiddenByAdmin: '由您隐藏',
  alwaysShow: '始终显示',
  alwaysHide: '始终隐藏某个模型',
  overridesTitle: '您的手动设置',
  remove: '移除',
  automatic: '自动',
  show: '始终显示',
  hide: '始终隐藏',
  saved: '已保存',
  error: '出错了',
  loading: '加载中…',
};
