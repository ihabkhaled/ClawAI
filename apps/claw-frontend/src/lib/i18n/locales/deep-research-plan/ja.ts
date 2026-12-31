import type { DeepResearchPlanTranslation } from '@/types/deep-research-plan-i18n.types';

export const deepResearchPlanJa: DeepResearchPlanTranslation = {
  line: {
    credit: 'ディープリサーチ: クレジットからの従量払い',
    creditKept: 'ディープリサーチ: クレジットからの従量払い。レポートの保存日数: {days}',
    creditKeptForever: 'ディープリサーチ: クレジットからの従量払い。自動的な期限なし',
    limited: '月間のディープリサーチジョブ数: {count}',
    limitedWithPrice: '月間のディープリサーチジョブ数: {count}、超過分は1ジョブあたり{price}',
    unlimited: 'ディープリサーチ無制限',
  },
  admin: {
    startAllowed: 'ディープリサーチを開始できる（クレジット払い）',
    startAllowedHelp:
      'ディープリサーチがクレジット払いになったときに使われます。無料プランと試用プランは開始できません。',
    retentionDays: 'レポートの保存日数',
    retentionHelp:
      '空欄はこのプランの既定値、0 は自動的な期限なしです。変更は以降のジョブにのみ適用されます。',
    retentionForever: '自動的な期限はありません。',
    retentionInvalid: '0 から 3650 の整数を入力するか、空欄にしてください。',
    jobsPerMonth: '月間のディープリサーチジョブ数',
    maxCostPerJob: '1 ジョブあたりの調査予算 (USD)',
    maxCostHelp:
      '含まれる 1 ジョブが使える上限額 (米ドル)。ジョブはそこで止まりますが、レポートは作成されます。空欄はプラットフォームの既定値を使います。',
    maxCostInvalid: '0.10 〜 50 ドルの金額を入力するか、空欄にしてください。',
    jobSize: 'ディープリサーチジョブの規模',
    sizeStandard: '標準',
    sizeLarge: '大規模',
    help: '空欄は上限なし、0 は利用不可です。大規模はより多くのページを読み込み、調べます。',
    jobsInvalid: '0〜100000 の整数を入力するか、上限なしの場合は空欄にしてください。',
    priceLabel: '月間の件数を超えたジョブの料金 (USD)',
    pricePlaceholder: 'グローバル料金と同じ',
    priceHelp:
      '空欄にすると設定のグローバル料金を使います。ここで決めた料金はこのプランだけに適用され、ユーザーは同意する前にそれを確認できます。',
    priceInvalid: '0.10 から 50 の料金を入力するか、グローバル料金を使う場合は空欄にしてください。',
    sizeMeans:
      'このサイズは現在、1 ジョブにつき最大 {searches} 回の検索、{pages} ページ、{minutes} 分まで許可します。',
    sizeMeansUnknown: '各サイズの許容範囲は、設定の「調査」(ジョブサイズの上限) で決まります。',
  },
};
