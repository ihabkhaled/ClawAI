import type { SpeechCostsLocaleTranslation } from '@/types/speech-cost-i18n.types';

export const speechCostsJa: SpeechCostsLocaleTranslation = {
  nav: { adminSpeechCosts: '音声コスト' },
  title: '音声文字起こしのコスト',
  description:
    'ユーザーに請求せず、プラットフォームが負担した音声文字起こしの費用です。Live Intelligence と Highlight Studio の音声は、応答が届かなかった場合を除き、それぞれの管理ページで集計されます。',
  periodLabel: '期間',
  periodDays: '過去{days}日間',
  periodNote: '日付は UTC で集計します。',
  loading: 'コストを読み込んでいます…',
  error: 'コストを読み込めませんでした。',
  empty: 'この期間にプラットフォームの音声文字起こしコストはありません。',
  help: '「途中で打ち切り」「ブロック」「応答未達」「その他の失敗」の合計がすべての呼び出し数です。推定の呼び出しは応答がありませんでした。コストは考えられる最大額で、上のいずれかの列にも数えられます。',
  totals: {
    cost: 'プラットフォーム費用',
    calls: '呼び出し数',
    failed: 'その他の失敗',
    cutOff: '途中で打ち切り',
    blocked: 'ブロック',
    undelivered: '応答未達',
    estimated: '推定',
    estimatedCost: '合計のうち{cost}は推定です',
    unknownCalls: 'コスト不明の呼び出し: {count}',
  },
  tables: {
    byDay: '日別',
    bySource: '発生元別',
    byProvider: 'プロバイダー別',
    byModel: 'モデル別',
    day: '日付',
    source: '発生元',
    provider: 'プロバイダー',
    model: 'プロバイダーとモデル',
  },
  sources: {
    TRANSCRIPTION: 'アップロードと動画の音声',
    TRANSCRIPTION_READ: 'メディアの読み取り',
    LIVE_INTELLIGENCE: 'Live Intelligence のライブ分析',
    HIGHLIGHT_STUDIO: 'Highlight Studio の切り抜き',
    RESEARCH_MEDIA: 'リサーチの録音',
  },
};
