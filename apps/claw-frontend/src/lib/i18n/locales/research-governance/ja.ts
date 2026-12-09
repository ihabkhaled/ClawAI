import type { ResearchGovernanceLocaleTranslation } from '@/types/research-governance-i18n.types';

export const researchGovernanceJa: ResearchGovernanceLocaleTranslation = {
  title: '調査の予算',
  description:
    '調査をどこまで深められるか、各プランがいくら使えるか、実際の費用、検索プロバイダーの状態を管理します。',
  loadFailed: '調査の設定を読み込めませんでした。',
  saved: '保存しました。',
  saving: '保存中…',
  saveSettings: '深さと価格を保存',
  levelName: 'レベル{level}',
  errors: {
    invalid:
      '数値を確認してください。深いレベルのクエリ数やページ数は、前のレベルより少なくできません。',
    saveFailed: '変更を保存できませんでした。もう一度お試しください。',
  },
  depth: {
    title: '深さのレベル',
    description:
      '各レベルで1回の調査が実行できる範囲です。レベル4と5は深い調査で、1回ごとにプランの月間回数に数えます。',
    level5: 'レベル5を許可する',
    level5Hint:
      '初期状態はオフです。オフの間は、管理者を含む全員でレベル5はレベル4として実行されます。',
    speech: 'リンクされた音声と動画を文字起こしする',
    speechHint:
      'ユーザーが音声や動画ファイルのリンクを送ると、リサーチは音声認識で内容を読み取れます。費用は運営側の負担で、ユーザーには請求されません。上限: 1 ファイル 10 分・20 MB、1 ファイル 0.15 ドル、全員で 1 日 1 ドル、さらに上のプランの分数まで。',
    platformContent: '既知のプラットフォームの公開ページを読む',
    platformContentHint:
      'ユーザーが対応プラットフォームの公開ページへのリンクを渡した場合や、リサーチがそれを見つけた場合、そのプラットフォーム専用のアダプターで読み取ります。オフの場合、それらのページは他のページと同じように読み取られます。',
    fallback: '個別の上限がないプランの最大レベル',
    queries: 'クエリ数',
    pages: 'ページ数',
    reset: '標準のレベルに戻す',
  },
  prices: {
    title: '想定単価',
    description:
      '1回の呼び出しにかかる費用の見積もり(米ドル)です。費用の表示と金額の予算はこの値を使います。プロバイダーの請求額ではありません。空欄は無料です。',
    search: '{provider}の検索呼び出し(米ドル)',
    platform: 'プラットフォームAPIの呼び出し(米ドル)',
    fetch: 'ページの取得(米ドル)',
    extract: 'ページの本文抽出(米ドル)',
    claimCheckDailyCap: '情報源比較モデル：プラットフォームの1日の上限（USD、0＝オフ）',
  },
  plans: {
    title: 'プランごとの上限',
    description:
      '最大レベル、ユーザー1人あたりの月間の深い調査回数、任意の月間予算を設定します。予算を使い切ると、翌月まで簡易検索のみになります。調査を伴う1つのメッセージは、ラウンドごとに1回を使うことがあります。',
    maxDepth: '最大レベル',
    deepRuns: '月間の深い調査回数',
    mediaMinutes: 'リンクされたメディアの月間分数',
    budget: '月間予算(米ドル、空欄は上限なし)',
    remove: '{plan}の上限を削除',
    add: 'プランを追加',
    empty: '個別の上限があるプランはまだありません。',
    needsPlanAccess: 'プランの追加にはプラン管理の権限が必要です。',
  },
  costs: {
    title: '調査の費用',
    description: '結果が得られた呼び出しと想定費用です。月と日はUTCで数えます。',
    byUser: 'ユーザー別',
    byThread: 'スレッド別',
    window: '期間',
    lastDays: '日数:{days}',
    loadFailed: '調査の費用を読み込めませんでした。',
    empty: 'この期間の調査はありません。',
    noPrices: '単価が未設定のため、見積もりはすべて0です。呼び出し回数は正確です。',
    totals:
      '実行:{runs} · 深い調査:{deepRuns} · 検索呼び出し:{searches} · 読んだページ:{pages} · 想定費用:{estimate}',
    owner: 'ユーザー {user}',
    jobRef: 'バックグラウンド処理 {ref}',
    col: {
      user: 'ユーザー',
      thread: 'スレッドまたは処理',
      runs: '実行回数',
      deepRuns: '深い調査',
      searches: '検索回数',
      pages: 'ページ',
      estimate: '想定費用',
    },
  },
  health: {
    title: '検索プロバイダーの状態',
    description:
      '調査サービスが最後に起動してからの件数です。推移はGrafanaの調査ダッシュボードで確認できます。',
    refresh: '更新',
    loadFailed: 'プロバイダーの状態を読み込めませんでした。',
    empty: '検索プロバイダーが設定されていません。',
    breakerOpen: '失敗が続き一時停止中',
    on: '有効',
    off: '無効',
    noCalls: '呼び出しはまだありません',
    col: {
      name: 'プロバイダー',
      state: '状態',
      ok: '成功',
      failed: '失敗',
      timeout: 'タイムアウト',
      skipped: 'スキップ',
      failureRate: '失敗率',
    },
  },
};
