import type { ResearchCatalogToolsTranslation } from '@/types/research-catalog-tools-i18n.types';

export const researchCatalogToolsJa: ResearchCatalogToolsTranslation = {
  importer: {
    title: 'プローブ結果のインポート',
    hint: 'プローブツールの結果を貼り付けるか、ファイルを選んでください。1 行に 1 つの JSON オブジェクト、または "sites" リストを持つ 1 つのドキュメントです。最大 500 サイト。内容は読み取りや保存の前にセキュリティスキャンされ、インポートは監査ログに記録されます。',
    pasteLabel: '結果',
    pastePlaceholder: '{"domain":"example.com","verdict":"READ_FEED"}',
    fileLabel: 'またはファイルを選択',
    preview: 'プレビュー',
    importNow: 'インポート',
    clear: 'クリア',
    working: '確認中…',
    summary: '{count} サイトを確認しました: カタログにあるもの {known}、ないもの {unknown}。',
    errorsFound: '{count} 行に問題があります。修正してもう一度プレビューしてください。',
    lineProblem: '{line} 行目: {problem}',
    nothingToRead: 'まだ読み取る内容がありません。',
    done: '{updated} サイトを更新しました。{unknown} サイトはカタログになかったため除外しました。',
    unknownList: 'カタログにないもの: {domains}',
    problems: {
      INVALID_JSON: 'この行は有効な JSON ではありません。',
      NOT_AN_OBJECT: 'この行はサイトのオブジェクトではありません。',
      DOMAIN_MISSING: 'ドメインがないか、ドメイン名ではありません。',
      VERDICT_INVALID: '判定がないか、カタログが知らない値です。',
      DUPLICATE_DOMAIN: 'このドメインは前の行にすでにあります。',
      TOO_MANY_LINES: '500 サイトを超えています。残りは別のインポートで送ってください。',
    },
    failures: {
      REFUSED: 'セキュリティスキャンがこの内容を拒否しました。何も保存されていません。',
      SCANNER_DOWN:
        'セキュリティスキャンが応答できなかったため、何も保存されていません。後でもう一度お試しください。',
      TOO_LARGE: '大きすぎます。小さなインポートに分けてください。',
      FAILED: 'インポートに失敗しました。何も保存されていません。',
    },
  },
  probeRun: {
    title: 'カタログ全体をプローブ',
    description:
      'ワーカーは最も長くプローブされていないサイトから、少数ずつ丁寧に訪れ、読み取れた内容を記録します。上限と夜間オプションは設定のグループ "Source catalogue" にあります。',
    countryLabel: 'この国のみ (任意)',
    start: 'プローブを開始',
    starting: '開始中…',
    cancel: 'プローブをキャンセル',
    progress:
      '{total} サイト中 {done} サイトを訪問: 読み取り可能 {readable}、読み取り不可 {failed}。',
    noRuns: 'まだプローブは実行されていません。',
    startFailed:
      'プローブを開始できませんでした。すでに実行中か、該当するサイトがない可能性があります。',
    nightly: '夜間プローブにより開始',
    stopping: '現在のバッチの後に停止します…',
    statuses: {
      QUEUED: 'ワーカー待ち',
      RUNNING: '実行中',
      COMPLETED: '完了',
      CANCELLED: 'キャンセル済み',
      FAILED: '失敗',
    },
  },
  block: {
    title: 'すべての読み取りをブロック',
    description:
      'ここに追加したドメインは、すべてのサブドメインとともに、すべてのリーダーが直ちに拒否します。削除依頼に使います。カタログの該当行はオフになり、保存済みのページは削除されます。',
    domainLabel: 'ドメイン',
    reasonLabel: '理由',
    referenceLabel: '依頼の参照番号 (任意)',
    add: 'このドメインをブロック',
    remove: 'ブロックを解除',
    empty: 'ブロック中のドメインはありません。',
    loadFailed: 'ブロックリストを読み込めませんでした。',
    exists: 'このドメインはすでにブロックされています。',
    failed: '変更は保存されませんでした。',
    columns: {
      domain: 'ドメイン',
      reason: '理由',
      reference: '参照',
      added: '追加日',
      actions: '操作',
    },
  },
};
