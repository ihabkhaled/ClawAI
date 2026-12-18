import type { DeepResearchPlanTranslation } from '@/types/deep-research-plan-i18n.types';

export const deepResearchPlanJa: DeepResearchPlanTranslation = {
  line: {
    limited: '月間のディープリサーチジョブ数: {count}',
    limitedWithPrice: '月間のディープリサーチジョブ数: {count}、超過分は1ジョブあたり{price}',
    unlimited: 'ディープリサーチ無制限',
  },
  admin: {
    jobsPerMonth: '月間のディープリサーチジョブ数',
    jobSize: 'ディープリサーチジョブの規模',
    sizeStandard: '標準',
    sizeLarge: '大',
    help: '空欄は上限なし、0 は利用不可です。大規模はより多くのページを読み込み、調べます。',
    jobsInvalid: '0〜100000 の整数を入力するか、上限なしの場合は空欄にしてください。',
    priceLabel: '月間の件数を超えたジョブの料金 (USD)',
    pricePlaceholder: 'グローバル料金と同じ',
    priceHelp:
      '空欄にすると設定のグローバル料金を使います。ここで決めた料金はこのプランだけに適用され、ユーザーは同意する前にそれを確認できます。',
    priceInvalid: '0.10 から 50 の料金を入力するか、グローバル料金を使う場合は空欄にしてください。',
    sizeMeans:
      'このサイズは現在、1 ジョブにつき最大 {searches} 回の検索、{pages} ページ、{minutes} 分まで許可します。',
    sizeMeansUnknown: '各サイズの許容範囲は、設定のリサーチ (ジョブサイズの上限) で決まります。',
  },
};
