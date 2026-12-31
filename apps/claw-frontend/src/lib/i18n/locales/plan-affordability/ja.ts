import type { PlanAffordabilityTranslation } from '@/types/plan-affordability-i18n.types';

export const planAffordabilityJa: PlanAffordabilityTranslation = {
  title: '各プランが利用できる価格のモデル',
  description:
    'プランの月間モデルクレジットで十分なトークンを購入できるモデルだけを表示します。最も高いプランはすべてのモデルを表示します。手動の指定が優先されます。ユーザーが購入して未使用のクレジットも、そのユーザーの分として加算されます。',
  link: '利用できるモデル',
  ruleOff: 'このルールはオフです。まだどのプランもモデルを失いません。設定でオンにしてください。',
  ruleOn: 'ルールはオンです。これらのモデルは現在非表示です。',
  tokensLabel: 'クレジットで購入できる必要があるトークン数',
  inputShareLabel: '混合価格に占める入力の割合（%）',
  periodLabel: '期間（日）',
  preview: 'プレビュー',
  settingsLink: '設定を開く',
  pricesUnavailable:
    '価格表を読み込めなかったため、非表示のモデルを一覧にできません。ルールがオンで価格を読み込めない間、金額の上限があるプランではどのモデルも利用できません。',
  topPlan: '最も高いプラン：すべてのモデルを表示します。',
  budget: '月間モデルクレジット：{amount}',
  noLimit: '金額の上限なし：すべてのモデルを表示します。',
  hiddenTitle: '非表示のモデル（{count}）',
  noneHidden: '非表示のモデルはありません。',
  buys: '{needed} 中 {tokens} トークン分',
  hiddenByAdmin: '手動で非表示',
  alwaysShow: '常に表示',
  alwaysHide: 'モデルを常に非表示',
  overridesTitle: '手動の指定',
  remove: '削除',
  automatic: '自動',
  show: '常に表示',
  hide: '常に非表示',
  saved: '保存しました',
  error: '問題が発生しました',
  loading: '読み込み中…',
};
