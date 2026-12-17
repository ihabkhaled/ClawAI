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
  },
};
