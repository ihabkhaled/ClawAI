import type { HighlightPlansLocaleTranslation } from '@/types/highlight-plans-i18n.types';
import { fillPluralForms } from '@/utilities/plural-forms.utility';

export const highlightPlansJa: HighlightPlansLocaleTranslation = {
  jobsPerMonth: fillPluralForms({
    other: '月に {count} 件のハイライトジョブ',
  }),
  unlimitedJobsPerMonth: '月のハイライトジョブ数は無制限',
  pricingLine: '{jobs}、動画は最長 {duration}',
  marketing: {
    title: 'プランごとの Highlight Studio の上限',
    intro:
      '各プランが Highlight Studio でできること。この数値は ClawAI の現在の設定からリアルタイムで読み込まれるため、常に今日適用されている値です。',
    note: '各数値は上限であり、約束ではありません。動画にクリップ数の上限ほど強い瞬間がない場合もあります。料金はここには載せていません。ジョブを始める前に見積もりが表示されます。',
    pricingCta: 'プランと料金を見る',
    jobsPerMonth: '月のジョブ数',
    jobsPerDay: '1 日のジョブ数',
    longestVideo: '最長の動画',
    clipsPerJob: '1 ジョブあたりのクリップ数',
    outputQuality: 'クリップの画質（最大）',
    unlimited: '無制限',
  },
  app: {
    title: 'ハイライトの上限',
    jobsUsed: fillPluralForms({
      other: '今月のハイライトジョブ {count} 件中 {used} 件を使用済み',
    }),
    jobsUsedUnlimited: fillPluralForms({
      other: '今月のハイライトジョブ使用数は {count} 件（月の上限なし）',
    }),
    longestVideo: '最長の動画: {duration}',
    clipsPerJob: fillPluralForms({
      other: '1 ジョブあたり最大 {count} 本のクリップ',
    }),
    jobsPerDay: fillPluralForms({
      other: '1 日に最大 {count} 件のジョブ',
    }),
    comparedToggle: 'プランを比較',
    comparedIntro: '各プランのハイライトの上限です。お使いのプランに印が付いています。',
    comparedCaption: 'プランごとのハイライトの上限',
    columnPlan: 'プラン',
    columnJobs: '月のジョブ数',
    columnVideo: '最長の動画',
    columnClips: '1 ジョブあたりのクリップ数',
    unlimited: '無制限',
    yourPlan: 'お使いのプラン',
    loading: 'プランを読み込み中…',
    error: '現在、プランの比較を読み込めませんでした。',
    planLink: 'お使いのプランとアップグレードの選択肢を見る',
  },
};
