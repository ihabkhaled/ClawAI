import type { PlatformModelsTranslation } from '@/types/platform-models-i18n.types';

export const platformModelsJa: PlatformModelsTranslation = {
  position: 'モデル {position}',
  placeholder: 'モデルを選択',
  unavailableGroup: '保存済み・現在は提供されていません',
  unavailableTag: '利用できません',
  unavailableNote:
    'この保存済みモデルは現在提供されていません。別のモデルを選ぶまで保存されたままになります。',
  catalogUnknown: 'モデル一覧を読み込めませんでした。保存済みのモデルはそのまま保たれます。',
  visionHint:
    'プラットフォームが呼び出せるプロバイダーの、画像を読めるモデルのみです。リクエスト形式はプロバイダーで決まります。',
  textHint:
    'プラットフォームが呼び出せるプロバイダーのテキストモデルのみです。リクエスト形式はプロバイダーで決まります。',
  speechHint:
    '任意です。GeminiまたはOpenAIの、音声を聞き取れるモデルのみです。空のままにすると、音声サービスが自分でモデルを選びます。',
  speechClipHint:
    '任意です。クリップの字幕のためにもう一度聞き直すときに使います。空のままにすると、音声サービスが自分でモデルを選びます。',
  errors: {
    styleMismatch:
      '保存済みモデルの 1 つがプロバイダーと一致しません。一覧から選び直してください。',
    unknownModel:
      '選んだモデルの 1 つは現在提供されていません。一覧から別のモデルを選んでください。',
    notVision: '画像用に選んだモデルの 1 つは画像を読めません。別のモデルを選んでください。',
    catalogUnavailable:
      'モデル一覧を確認できなかったため、新しいモデルは保存されませんでした。少し待ってからやり直してください。保存済みモデルを変えない変更は保存できます。',
  },
};
