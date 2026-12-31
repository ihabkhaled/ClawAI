import type { DeepResearchChatLocaleTranslation } from '@/types/deep-research-chat-i18n.types';

export const deepResearchChatJa: DeepResearchChatLocaleTranslation = {
  mode: {
    label: 'ディープリサーチ',
    tooltip: '多数の情報源から、出典付きの長いレポートを作ります。バックグラウンドで実行されます。',
  },
  blocked: {
    planOff: 'お使いのプランでは利用できません',
    noCreditOrLimit: 'クレジットも月の上限もありません',
    emailNotVerified: '先にメールアドレスを確認してください',
    accountTooNew: 'アカウント作成から1日後に利用できます',
    planUnreadable: '現在は利用できません',
  },
  gate: {
    paidTitle: '今回はクレジットから{price}かかります',
    paidBody:
      '今月のディープリサーチの回数を使い切りました。このジョブはクレジットから{price}が引かれます（開始された場合のみ）。',
    warnTitle: '開始する前に',
    warnBody: 'このジョブは、月のディープリサーチ回数を1回使います。',
    noCreditTitle: 'クレジットも月の上限もありません',
    noCreditBody:
      '今月のディープリサーチを使い切り、クレジットもありません。もう1回実行するにはクレジットを追加してください。',
    blockedTitle: 'ディープリサーチは利用できません',
    weakModel:
      'このモデルは長いレポートには小さすぎる可能性があります（コンテキストが小さい、出力上限が小さい、または遅い）。より強いモデルのほうが充実したレポートを書きます。',
    allowanceShort:
      '残りのAI利用枠ではレポート全体をまかなえない可能性があります。短いレポートか別のモデルを選ぶか、後でもう一度お試しください。',
    weakModelName: '短いレポートになる可能性があるモデル: {model}',
    smallerReport: '短いレポートを作成',
    slowStreaming: 'このモデルは出力が遅いため、長いレポートの作成には時間がかかります。',
    reportWords: 'レポートは約 {words} 語になります。',
    smallerReportWords: '短いレポートを作成（約 {words} 語）',
    useModel: '{model} で作成',
    topUp: 'クレジットを追加',
    payAndStart: '{price}を支払って開始',
    startAnyway: 'このまま開始',
    smallOutput: 'このモデルは出力上限が小さいため、レポートが短くなる可能性があります。',
    unknownLimits: 'このモデルの上限が不明なため、レポートが短くなる可能性があります。',
  },
  suggestion: {
    title: 'これについてディープリサーチを実行しますか？',
    usesOne: '月のディープリサーチ回数を1回使います。',
    run: 'ディープリサーチを実行',
  },
  card: {
    title: 'ディープリサーチ',
    queuePosition: '順番待ち：{position}番目',
    counters: '検索{searches}回、読み込み{pages}ページ、情報源{sources}件',
    canLeave: 'このページを離れても大丈夫です。完了したらお知らせします。',
    openPage: 'ディープリサーチを開く',
    cancelled: 'このジョブはキャンセルされました。',
    failed: 'このジョブを完了できませんでした。',
    loadFailed: '進行状況を読み込めませんでした。',
    missing: 'このジョブはもう利用できません。',
    stopWriting: '作成を止める',
    stopHint: '完成したセクションは残り、レポートには「一部のみ」と表示されます。',
    stopFailed: 'レポートを止められませんでした。',
    sections: '{total}セクション中{done}セクションを作成済み',
  },
  stage: {
    planning: '質問を計画中',
    searching: '検索中',
    reading: 'ページを読み込み中',
    notes: 'メモを作成中',
    gaps: '不足分を補完中',
    writing: 'レポートを作成中',
    done: '完了',
  },
  cancel: {
    button: 'キャンセル',
    title: 'このジョブをキャンセルしますか？',
    body: 'ジョブはここで停止します。すでに検索を行っている場合、キャンセルしても請求は取り消されません。有料ジョブは課金され、プランに含まれるジョブは回数に数えられます。ご自身で停止したジョブの補償はしません。まだ検索していなければ、何も消費されません。',
    confirm: 'ジョブをキャンセル',
    keep: '続行する',
    failed: 'ジョブをキャンセルできませんでした。',
  },
  report: {
    title: 'ディープリサーチのレポート',
    partial: 'このレポートは予定より短くなっています。見つかった情報源は残っています。',
    coverage:
      '検索{searches}回、リンク{links}件を確認、{pages}ページを読み込み（{notOpened}ページは開けませんでした）。言語：{languages}。',
    coverageReplaced:
      '読み込んだページのうち {replaced} 件は別の方法で読みました。フィード、公開 API、読み取りサービス、アーカイブの写しのいずれかです。',
    notOpened: '開けませんでした',
    sourcesOnly:
      'レポートを書けるモデルがありませんでした。集めた情報源を下に示します。このジョブは数えられず、課金もされていません。',
    noLanguages: '記録なし',
    summarize: '要約',
    sources: '情報源（{count}）',
    showAll: 'すべて表示（{count}）',
    summaryFailed: '要約を作成できませんでした。',
  },
  ownership: {
    state: '国営',
    mainstream: '主要メディア',
    independent: '独立系',
    unknown: 'ラベルなし',
  },
  route: {
    live: 'ライブで読み込み',
    feed: 'フィードから',
    api: '公開APIから',
    vendor: '読み取りサービス経由',
    archive: 'アーカイブのコピーから',
    snippet: '抜粋のみ',
  },
  errors: {
    disclosureConsent:
      'この質問には機微な情報が含まれています。もう一度送信し、送ってよいことを確認してください。',
    disclosureCredential:
      'この質問にはパスワードまたはキーが含まれています。削除してから送信してください。',
    consentRequired:
      '料金または月の回数が変わりました。ディープリサーチを選び直して、もう一度送信してください。',
    refused: 'ディープリサーチはこのジョブを開始できませんでした。',
    unavailable:
      'ジョブが開始されたか確認できませんでした。もう一度押してください。同じリクエストが二重に課金されることはありません。',
    modelRequired: 'レポートを書くモデルを選んでから、もう一度送信してください。',
    modelNotAllowed: 'このモデルはディープリサーチでは利用できません。',
    allowanceTooSmall:
      '残りのAI利用枠ではレポートを書けません。別のモデルを選ぶか、後でお試しください。',
    writerAllowanceExhausted:
      'このモデルのAI利用枠を使い切ったため、レポートを書けません。プランに含まれるモデルを選ぶか、クレジットを追加するか、上限のリセットをお待ちください。料金は発生していません。',
    notAvailableHere: 'ディープリサーチは通常のチャットメッセージからのみ開始できます。',
    rerunNotSupported:
      'ディープリサーチのメッセージは再生成も編集もできません。新しいメッセージを送ってください。',
    reportNotFinished: 'レポートはまだ完成していません。',
    admissionUnavailable:
      'ディープリサーチはプランを確認できませんでした。料金は発生していません。しばらくしてからもう一度お試しください。',
    requestKeyTaken:
      'このリクエストはすでに別のジョブに使われています。新しいメッセージとして送り直してください。',
  },
  summarizePrompt: '上のディープリサーチのレポートを短く要約してください。',
};
