import type { VideoProjectLocaleTranslation } from '@/types/video-project.types';

export const videoProjectJa: VideoProjectLocaleTranslation = {
  label: '動画',
  fallbackTitle: 'あなたの動画',
  madeByAi: 'AI で作成',
  kind: {
    filmed: '撮影',
    drawn: '描画',
  },
  status: {
    awaitingStart: '開始できます',
    queued: '待機中',
    running: '作成中',
    completed: '完成',
    failed: '完了しませんでした',
    cancelled: '停止しました',
  },
  queue: {
    position: '待ち順 {position} 番',
    next: '次があなたの番です',
  },
  progress: {
    label: '動画の進み具合',
    percent: '{percent}% 完了',
  },
  steps: {
    storyboard: '絵コンテを作成中',
    pictures: '画像を作成中',
    voice: '音声を録音中',
    music: '音楽を追加中',
    shots: 'シーンを撮影中',
    assemble: '組み立て中',
    check: '結果を確認中',
  },
  stepStatus: {
    pending: '待機中',
    running: '処理中',
    done: '完了',
    failed: '失敗',
    skipped: '不要',
  },
  notices: {
    voiceNotInFreeVideo:
      '無料の動画にはナレーションが付きません。有料プランでは音声を付けられます。',
    voiceNotMade:
      '音声を作成できなかったため、この動画に音声はありません。もう一度動画をリクエストできます。',
  },
  shots: {
    heading: 'シーン',
    shot: 'シーン {number}',
    sourceSize: '{height}p で撮影',
    drawnInstead: '代わりに描画',
    retry: 'シーン {number} をやり直す',
  },
  price: {
    label: '料金',
    estimate: '約 {price}',
    included: 'ご利用のプランに含まれます',
  },
  actions: {
    start: '開始',
    stop: '停止',
    retry: 'やり直す',
    download: 'ダウンロード',
  },
  player: {
    label: 'あなたの動画',
    captions: '字幕',
    details: '{height}p、{duration}',
    loadFailed: '動画を読み込めませんでした。しばらくしてからもう一度お試しください。',
    preparing: '動画を準備しています…',
  },
  errors: {
    refused: {
      title: 'リクエストが拒否されました',
      hint: '動画作成ツールがこの内容を作成しませんでした。内容を変えてもう一度お試しください。',
    },
    vendorFailed: {
      title: 'シーンを作成できませんでした',
      hint: '動画の作成で、1つのショットに問題が起きました。もう一度お試しください。',
    },
    noCredit: {
      title: 'クレジットが足りません',
      hint: 'クレジットを追加してから、もう一度お試しください。',
    },
    timedOut: {
      title: '時間がかかりすぎました',
      hint: '動画作成ツールから時間内に応答がありませんでした。もう一度お試しください。',
    },
    assembleFailed: {
      title: 'パーツをつなげられませんでした',
      hint: 'ショットは作成されましたが、1本の動画につなげられませんでした。もう一度お試しください。',
    },
    unsafe: {
      title: 'このリクエストは許可されていません',
      hint: '内容を変えてもう一度お試しください。',
    },
    unknown: {
      title: '問題が発生しました',
      hint: '動画を完成できませんでした。しばらくしてからもう一度お試しください。',
    },
  },
  refund: {
    given: '{amount} をクレジットに戻しました。',
    place: '今月の無料動画の枠を戻しました。',
  },
  readFailures: {
    temporary: 'この動画の状態を今は読み込めませんでした。少し待ってからもう一度お試しください。',
    off: '現在、動画機能は停止中です。再開されると、動画はここに再び表示されます。',
    gone: 'この動画は利用できなくなりました。',
  },
  actionFailures: {
    generic: '処理できませんでした。しばらくしてからもう一度お試しください。',
    quoteExpired:
      'この価格は有効期限が切れました。新しい価格を得るには、チャットでもう一度動画を依頼してください。',
    noCredit:
      'この動画に必要なクレジットが足りません。クレジットを追加してから、もう一度「開始」を押してください。',
    alreadyRunning:
      '別の動画がまだ作成中です。完了するまで待つか停止してから、もう一度「開始」を押してください。',
  },
  loading: '動画を読み込んでいます…',
  pricing: {
    videoCredit:
      'AI が実写風に撮影する動画を、毎月のクレジットで支払えます。大きな動画は料金を表示し、「開始」を押すまで待ちます。',
    freeVideo: '毎月、描画動画を 1 本無料で作れます(小さな ClawAI のエンドカード付き)。',
    mediaNote:
      '読み上げ、画像、短い動画クリップ、音楽は、利用した分だけクレジットから支払われます。',
    serviceFee: '動画、画像、音楽の価格には当社のサービス料があらかじめ含まれています。',
    vendorSearchNote:
      '有料プランでは、一部の回答で AI プロバイダー独自のウェブ検索やコード実行ツールを使い、利用のたびにクレジットから差し引かれます。',
    faqQuestion: '動画の料金はいくらですか?',
    faqAnswer:
      'AI が実写風に撮影する動画を、毎月のクレジットで支払えます。大きな動画は料金を表示し、「開始」を押すまで待ちます。撮影動画・画像・音楽の料金には、当社のサービス手数料がすでに含まれています。',
  },
};
