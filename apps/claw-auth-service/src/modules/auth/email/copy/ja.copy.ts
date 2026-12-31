import { AuthEmailKind } from '../../enums/auth-email-kind.enum';
import type { AuthEmailDictionary } from '../types/auth-email-copy.type';

// Japanese (敬語) translation of en.copy.ts, the source of truth for auth email copy.
// Every key, order and null here mirrors the English dictionary exactly.
export const JA_AUTH_EMAIL_DICTIONARY: AuthEmailDictionary = {
  chrome: {
    greeting: '{value} 様',
    greetingFallback: 'お客様',
    signOff: '今後ともよろしくお願い申し上げます。',
    teamName: 'ClawAI チーム',
    footerNote:
      '本メールは、お客様の ClawAI アカウントに関する自動配信メールです。本アドレスへのご返信は確認いたしかねますので、ご返信はお控えくださいますようお願い申し上げます。',
    linkLabel: 'このリンクを開く',
    rightsReserved: '全著作権所有。',
  },
  emails: {
    [AuthEmailKind.VERIFICATION]: {
      subject: 'ClawAI アカウントを有効化するため、メールアドレスをご確認ください',
      preheader: 'あと一歩です。メールアドレスをご確認いただくと、アカウントをご利用いただけます。',
      heading: 'メールアドレスのご確認',
      intro:
        'この度は ClawAI アカウントをご登録いただき、誠にありがとうございます。アカウントを保護するため、本メールアドレスがお客様ご本人のものであることを確認させていただく必要がございます。',
      bodyLines: [
        'アカウントは作成されておりますが、まだ有効になっておりません。本メールアドレスのご確認が完了するまで、サインインはできませんのでご了承ください。',
        '下のボタンを選択して本メールアドレスをご確認いただき、アカウントの設定を完了してください。',
      ],
      actionLabel: 'メールアドレスを確認する',
      fallbackNote:
        'ボタンが機能しない場合は、下記のアドレスをコピーしてブラウザーに貼り付けてください。',
      expiryNote: 'セキュリティ保護のため、この確認用リンクは {expiry} で有効期限が切れます。',
      securityNote:
        'ClawAI アカウントの作成にお心当たりがない場合は、本メールを破棄していただいて差し支えありません。このご確認がない限り、アカウントが有効になることはございません。',
    },
    [AuthEmailKind.PASSWORD_RESET]: {
      subject: 'ClawAI のパスワードの再設定について',
      preheader: '本メール内の安全なリンクから、新しいパスワードをご設定ください。',
      heading: 'パスワードの再設定',
      intro:
        '本メールアドレスに紐づく ClawAI アカウントについて、パスワード再設定のご依頼を承りました。',
      bodyLines: [
        '下のボタンを選択して、新しいパスワードをご設定ください。ご設定が完了するまで、現在のパスワードは引き続きご利用いただけます。',
        'セキュリティ保護のため、変更後は他のご利用端末で改めてサインインが必要になる場合がございます。',
      ],
      actionLabel: '新しいパスワードを設定する',
      fallbackNote:
        'ボタンが機能しない場合は、下記のアドレスをコピーしてブラウザーに貼り付けてください。',
      expiryNote:
        'セキュリティ保護のため、この再設定用リンクは {expiry} で有効期限が切れ、一度のみご利用いただけます。',
      securityNote:
        'パスワードの再設定にお心当たりがない場合、お客様側でのお手続きは必要ございません。パスワードは変更されておりません。同様のメールが繰り返し届く場合は、サポートチームまでご連絡ください。',
    },
    [AuthEmailKind.TEMPORARY_PASSWORD]: {
      subject: 'ClawAI アカウントに仮パスワードが発行されました',
      preheader: '仮パスワードでサインインのうえ、速やかに新しいパスワードをご設定ください。',
      heading: '仮パスワードのお知らせ',
      intro:
        '管理者により、お客様の ClawAI アカウントに仮パスワードが発行されました。これまでのパスワードはご利用いただけません。',
      bodyLines: [
        '仮パスワードは次のとおりです: {value}',
        'この仮パスワードでサインインいただくと、直ちに新しいパスワードの設定をご案内いたします。このパスワードは、いかなる方にも共有なさらないでください。',
      ],
      actionLabel: 'ClawAI にサインインする',
      fallbackNote:
        'ボタンが機能しない場合は、下記のアドレスをコピーしてブラウザーに貼り付けてください。',
      expiryNote: 'できる限り速やかにサインインのうえ、このパスワードをご変更ください。',
      securityNote:
        '本メールにお心当たりがない場合は、直ちにサポートチームまでご連絡ください。管理者権限を持つ何者かが、お客様のサインイン情報を変更した可能性がございます。',
    },
    [AuthEmailKind.EMAIL_CHANGE_OTP]: {
      subject: 'ClawAI のメールアドレス変更に関する確認コード',
      preheader: 'アカウントのメールアドレス変更を確定するため、この確認コードをご入力ください。',
      heading: 'メールアドレス変更のご確認',
      intro:
        'お客様の ClawAI アカウントのメールアドレスを {value} に変更するご依頼を承りました。お手続きを続けるには、現在のメールアドレスからご確認をお願いいたします。',
      bodyLines: ['変更のお手続きを開始されたブラウザーの画面で、この確認コードをご入力ください。'],
      actionLabel: null,
      fallbackNote: null,
      expiryNote:
        'この確認コードは {expiry} で有効期限が切れます。当社の担当者を含め、いかなる方にも絶対に共有なさらないでください。',
      securityNote:
        '本変更にお心当たりがない場合は、確認コードを入力なさらないでください。直ちにパスワードを変更のうえ、サポートチームまでご連絡ください。第三者がお客様のアカウントにアクセスしている可能性がございます。',
    },
    [AuthEmailKind.EMAIL_CHANGE_CONFIRM]: {
      subject: '新しい ClawAI メールアドレスのご確認',
      preheader: 'このアドレスをご確認いただくと、アカウントの移行が完了します。',
      heading: '新しいメールアドレスのご確認',
      intro:
        '本メールアドレスが、ClawAI アカウントの新しいメールアドレスとして登録されました。最後にもう一度ご確認いただくことで、変更が完了いたします。',
      bodyLines: [
        'ご確認が完了しますと、本メールアドレスがサインインにご利用いただくアドレスとなり、アカウントに関するご連絡もこちらへお送りいたします。',
      ],
      actionLabel: 'このアドレスを確認する',
      fallbackNote:
        'ボタンが機能しない場合は、下記のアドレスをコピーしてブラウザーに貼り付けてください。',
      expiryNote: 'セキュリティ保護のため、この確認用リンクは {expiry} で有効期限が切れます。',
      securityNote:
        '本メールにお心当たりがない場合は、破棄していただいて差し支えありません。このご確認がない限り、変更が完了することはございません。',
    },
    [AuthEmailKind.EMAIL_CHANGE_COMPLETED]: {
      subject: 'ClawAI アカウントのメールアドレスが変更されました',
      preheader: 'アカウントのメールアドレス変更が完了したことをお知らせいたします。',
      heading: 'メールアドレスが変更されました',
      intro:
        'お客様の ClawAI アカウントへのサインインにご利用いただくメールアドレスが変更されました。記録としてお手元に残していただくため、本メールは変更前のアドレス宛にお送りしております。',
      bodyLines: [
        '今後、アカウントに関するご連絡は新しいメールアドレス宛にお送りし、サインインにも新しいアドレスをご利用いただきます。',
      ],
      actionLabel: null,
      fallbackNote: null,
      expiryNote: null,
      securityNote:
        'この変更にお心当たりがない場合は、直ちにサポートチームまでご連絡ください。第三者がお客様のアカウントにアクセスしている可能性がございます。',
    },
    [AuthEmailKind.THREAD_READY_FOR_REVIEW]: {
      subject: 'Thread の下書きが確認できる状態になりました',
      preheader: '内容を読み、承認して公開するか、修正を依頼してください。',
      heading: 'Thread の確認準備ができました',
      intro:
        '執筆者、Judge、Critic があなたの Thread を仕上げました。非公開で保存されており、まだ何も公開されていません。',
      bodyLines: ['開いて下書きと出典をご確認ください。あなたが承認するまで公開されません。'],
      actionLabel: 'Thread を確認する',
      fallbackNote:
        'ボタンが機能しない場合は、下記のアドレスをコピーしてブラウザーに貼り付けてください。',
      expiryNote: null,
      securityNote:
        'このメールは、ClawAI で Thread を開始したためお送りしています。通知設定でこのメールを停止できます。',
    },
    [AuthEmailKind.THREAD_PUBLISHED]: {
      subject: 'Thread が公開されました',
      preheader: '読者がすぐに開けるようになりました。',
      heading: 'Thread を公開しました',
      intro: '「{value}」が ClawAI で公開されました。リンクを知っている人は誰でも読めます。',
      bodyLines: [
        'Threads ページから、共有したり、読まれた人数を確認したり、いつでも公開を取り下げたりできます。',
      ],
      actionLabel: 'Thread を開く',
      fallbackNote:
        'ボタンが機能しない場合は、下記のアドレスをコピーしてブラウザーに貼り付けてください。',
      expiryNote: null,
      securityNote:
        'このメールは、ClawAI で Thread を開始したためお送りしています。通知設定でこのメールを停止できます。',
    },
    [AuthEmailKind.THREAD_FAILED]: {
      subject: 'Thread を完成できませんでした',
      preheader: '確保していた利用額は解放されました。もう一度お試しください。',
      heading: 'Thread を完成できませんでした',
      intro: 'Thread の作成中に問題が発生し、完了できませんでした。',
      bodyLines: [
        '確保していた利用額は解放され、担当チームにも通知されました。Threads ページからもう一度開始できます。',
      ],
      actionLabel: 'Threads を開く',
      fallbackNote:
        'ボタンが機能しない場合は、下記のアドレスをコピーしてブラウザーに貼り付けてください。',
      expiryNote: null,
      securityNote:
        'このメールは、ClawAI で Thread を開始したためお送りしています。通知設定でこのメールを停止できます。',
    },
    [AuthEmailKind.THREAD_COMMENTED]: {
      subject: 'あなたの Thread に新しいコメントがあります',
      preheader: '誰かが議論に参加しました。',
      heading: 'あなたの Thread に新しいコメントがあります',
      intro: '「{value}」にコメントが付きました。',
      bodyLines: ['Thread を開いて読み、会話に参加しましょう。'],
      actionLabel: 'Thread を開く',
      fallbackNote:
        'ボタンが機能しない場合は、下記のアドレスをコピーしてブラウザーに貼り付けてください。',
      expiryNote: null,
      securityNote:
        'このメールは、ClawAI のこの Thread に参加しているためお送りしています。通知設定からこのメールを停止できます。',
    },
    [AuthEmailKind.THREAD_COMMENT_REPLIED]: {
      subject: 'あなたのコメントに返信がありました',
      preheader: '会話を開いて返信を読みましょう。',
      heading: 'あなたのコメントに返信がありました',
      intro: '「{value}」でのあなたのコメントに返信が追加されました。',
      bodyLines: ['Thread を開いて読み、会話に参加しましょう。'],
      actionLabel: 'Thread を開く',
      fallbackNote:
        'ボタンが機能しない場合は、下記のアドレスをコピーしてブラウザーに貼り付けてください。',
      expiryNote: null,
      securityNote:
        'このメールは、ClawAI のこの Thread に参加しているためお送りしています。通知設定からこのメールを停止できます。',
    },
    [AuthEmailKind.THREAD_MENTIONED]: {
      subject: 'コメントであなたがメンションされました',
      preheader: '誰かが議論であなたをタグ付けしました。',
      heading: 'コメントであなたがメンションされました',
      intro: '「{value}」のコメントであなたがメンションされました。',
      bodyLines: ['Thread を開いて読み、会話に参加しましょう。'],
      actionLabel: 'Thread を開く',
      fallbackNote:
        'ボタンが機能しない場合は、下記のアドレスをコピーしてブラウザーに貼り付けてください。',
      expiryNote: null,
      securityNote:
        'このメールは、ClawAI のこの Thread に参加しているためお送りしています。通知設定からこのメールを停止できます。',
    },
    [AuthEmailKind.THREAD_REACTED]: {
      subject: 'あなたの Thread にリアクションがありました',
      preheader: '読者があなたの Thread に反応しました。',
      heading: 'あなたの Thread にリアクションがありました',
      intro: '読者が「{value}」に反応しました。',
      bodyLines: ['Thread を開いて読み、会話に参加しましょう。'],
      actionLabel: 'Thread を開く',
      fallbackNote:
        'ボタンが機能しない場合は、下記のアドレスをコピーしてブラウザーに貼り付けてください。',
      expiryNote: null,
      securityNote:
        'このメールは、ClawAI のこの Thread に参加しているためお送りしています。通知設定からこのメールを停止できます。',
    },
    [AuthEmailKind.THREAD_COMMENT_REACTED]: {
      subject: 'あなたのコメントに「いいね」がありました',
      preheader: 'あなたのコメントが評価されています。',
      heading: 'あなたのコメントに「いいね」がありました',
      intro: '「{value}」でのあなたのコメントに「いいね」が付きました。',
      bodyLines: ['Thread を開いて読み、会話に参加しましょう。'],
      actionLabel: 'Thread を開く',
      fallbackNote:
        'ボタンが機能しない場合は、下記のアドレスをコピーしてブラウザーに貼り付けてください。',
      expiryNote: null,
      securityNote:
        'このメールは、ClawAI のこの Thread に参加しているためお送りしています。通知設定からこのメールを停止できます。',
    },
    [AuthEmailKind.THREAD_CHANGE_REQUESTED]: {
      subject: 'あなたの Thread に変更の提案がありました',
      preheader: '提案を確認して、承認または却下してください。',
      heading: 'あなたの Thread に変更の提案がありました',
      intro: '読者が「{value}」への変更を提案しました。',
      bodyLines: ['Thread を開いて読み、会話に参加しましょう。'],
      actionLabel: 'Thread を開く',
      fallbackNote:
        'ボタンが機能しない場合は、下記のアドレスをコピーしてブラウザーに貼り付けてください。',
      expiryNote: null,
      securityNote:
        'このメールは、ClawAI のこの Thread に参加しているためお送りしています。通知設定からこのメールを停止できます。',
    },
    [AuthEmailKind.THREAD_CHANGE_ACCEPTED]: {
      subject: 'あなたの提案が承認されました',
      preheader: '作成者が Thread に反映します。',
      heading: 'あなたの提案が承認されました',
      intro: '「{value}」の作成者が、あなたの提案した変更を承認しました。',
      bodyLines: ['Thread が更新されたらお知らせします。'],
      actionLabel: '自分の提案を見る',
      fallbackNote:
        'ボタンが機能しない場合は、下記のアドレスをコピーしてブラウザーに貼り付けてください。',
      expiryNote: null,
      securityNote:
        'このメールは、ClawAI のこの Thread に参加しているためお送りしています。通知設定からこのメールを停止できます。',
    },
    [AuthEmailKind.THREAD_CHANGE_APPLIED]: {
      subject: 'あなたの提案が Thread に反映されました',
      preheader: 'あなたのアイデアで Thread が更新されました。',
      heading: 'あなたの提案が反映されました',
      intro: '「{value}」があなたの提案した変更で更新されました。',
      bodyLines: [
        '改善にご協力いただきありがとうございます。Thread ページにお名前が掲載されます。',
      ],
      actionLabel: 'Thread を開く',
      fallbackNote:
        'ボタンが機能しない場合は、下記のアドレスをコピーしてブラウザーに貼り付けてください。',
      expiryNote: null,
      securityNote:
        'このメールは、ClawAI のこの Thread に参加しているためお送りしています。通知設定からこのメールを停止できます。',
    },
    [AuthEmailKind.THREAD_CHANGE_DECLINED]: {
      subject: 'あなたの提案は採用されませんでした',
      preheader: '作成者は反映しないことにしました。',
      heading: 'あなたの提案は見送られました',
      intro: '「{value}」の作成者は、あなたの提案した変更を反映しないことにしました。',
      bodyLines: ['作成者からの返信は「自分の提案」で確認できます。'],
      actionLabel: '自分の提案を見る',
      fallbackNote:
        'ボタンが機能しない場合は、下記のアドレスをコピーしてブラウザーに貼り付けてください。',
      expiryNote: null,
      securityNote:
        'このメールは、ClawAI のこの Thread に参加しているためお送りしています。通知設定からこのメールを停止できます。',
    },
    [AuthEmailKind.MCP_SERVER_APPROVED]: {
      subject: 'MCP サーバーが承認されました',
      preheader: 'チャットですぐに使えます。',
      heading: 'MCP サーバーが承認されました',
      intro: '管理者が「{value}」を承認しました。',
      bodyLines: [
        'ツールはチャットですぐに使えます。MCP サーバーのページで、いつでもオフにしたり、ツールの権限を変更したりできます。',
      ],
      actionLabel: 'MCP サーバーを開く',
      fallbackNote:
        'ボタンが機能しない場合は、下記のアドレスをコピーしてブラウザーに貼り付けてください。',
      expiryNote: null,
      securityNote:
        'このメールは、ClawAI で MCP サーバーを追加したためお送りしています。通知設定でこのメールを停止できます。',
    },
    [AuthEmailKind.MCP_SERVER_REJECTED]: {
      subject: 'MCP サーバーは承認されませんでした',
      preheader: 'ページを開いて理由をご確認ください。',
      heading: 'MCP サーバーは承認されませんでした',
      intro: '管理者は「{value}」を承認しませんでした。',
      bodyLines: [
        'MCP サーバーのページで理由を確認できます。サーバーを削除して、修正したものを追加できます。',
      ],
      actionLabel: 'MCP サーバーを開く',
      fallbackNote:
        'ボタンが機能しない場合は、下記のアドレスをコピーしてブラウザーに貼り付けてください。',
      expiryNote: null,
      securityNote:
        'このメールは、ClawAI で MCP サーバーを追加したためお送りしています。通知設定でこのメールを停止できます。',
    },
    [AuthEmailKind.HIGHLIGHTS_READY]: {
      subject: 'ハイライトクリップの準備ができました',
      preheader:
        '今すぐダウンロードしてください。まもなく削除されます。再び入手するには再度の支払いが必要です。',
      heading: 'ハイライトの準備ができました',
      intro: 'Highlight Studio があなたのジョブの処理を完了しました。',
      bodyLines: [
        'クリップをプレビューし、タイトルやタグを編集して、残したいものはすべてダウンロードしてください。',
        'ダウンロード期限が過ぎると、クリップ、サムネイル、字幕、タイトル、説明、タグは完全に削除されます。再び入手するには、新しいジョブを開始してもう一度お支払いいただく必要があります。',
      ],
      actionLabel: 'ハイライトを開く',
      fallbackNote:
        'ボタンが機能しない場合は、下記のアドレスをコピーしてブラウザーに貼り付けてください。',
      expiryNote: '{expiry} までにダウンロードしてください。',
      securityNote:
        'このメールは、ClawAI の Highlight Studio でジョブを開始したためお送りしています。通知設定でこのメールを停止できます。',
    },
    [AuthEmailKind.HIGHLIGHTS_FAILED]: {
      subject: 'ハイライトのジョブでクリップが作成されませんでした',
      preheader: 'ジョブを開いて状況を確認してください。',
      heading: 'クリップは作成されませんでした',
      intro: 'Highlight Studio はあなたの動画からクリップを作成できませんでした。',
      bodyLines: ['ジョブを開いて理由を確認してください。別の動画や別の設定で新しくやり直せます。'],
      actionLabel: 'ジョブを開く',
      fallbackNote:
        'ボタンが機能しない場合は、下記のアドレスをコピーしてブラウザーに貼り付けてください。',
      expiryNote: null,
      securityNote:
        'このメールは、ClawAI の Highlight Studio でジョブを開始したためお送りしています。通知設定でこのメールを停止できます。',
    },
    [AuthEmailKind.YOUTUBE_REAUTH_REQUIRED]: {
      subject: 'YouTube チャンネルを再接続してください',
      preheader: '再接続するまでアップロードは保留されます。',
      heading: 'YouTube チャンネルの再接続が必要です',
      intro: 'ClawAI は連携している YouTube チャンネルにアクセスできなくなりました。',
      bodyLines: [
        'このチャンネル宛てのアップロードは保留中です。続けるには Highlight Studio で再接続してください。クリップのダウンロードは引き続き可能です。',
      ],
      actionLabel: 'YouTube を再接続',
      fallbackNote:
        'ボタンが機能しない場合は、下記のアドレスをコピーしてブラウザーに貼り付けてください。',
      expiryNote: null,
      securityNote:
        'このメールは、ClawAI の Highlight Studio に YouTube チャンネルを連携したためお送りしています。通知設定でこのメールを停止できます。',
    },
    [AuthEmailKind.DEEP_RESEARCH_NEEDS_ANSWER]: {
      subject: 'ディープリサーチが回答を待っています',
      preheader: '利用上限に達しました。期限までに追加入金するか、今すぐ終了してください。',
      heading: 'ディープリサーチが回答を待っています',
      intro: '開始したディープリサーチが、設定した利用上限に達しました。',
      bodyLines: [
        '開いて追加入金して続行するか、今すぐ終了してください。期限までに回答がない場合は、見つかった内容からレポートを作成します。',
      ],
      actionLabel: '今すぐ回答',
      fallbackNote:
        'ボタンが機能しない場合は、下記のアドレスをコピーしてブラウザーに貼り付けてください。',
      expiryNote: null,
      securityNote:
        'このメールは、ClawAI で詳細リサーチを開始したためお送りしています。通知設定でこのメールを停止できます。',
    },
    [AuthEmailKind.DEEP_RESEARCH_EXPIRING]: {
      subject: '詳細リサーチのレポートがまもなく削除されます',
      preheader: '削除日までに開いてコピーを保存してください。',
      heading: '詳細リサーチのレポートがまもなく削除されます',
      intro: '作成した詳細リサーチのレポートの削除日が近づいています。',
      bodyLines: [
        '開いて日付を確認し、コピーをダウンロードしてください。その日を過ぎると、レポートと情報源は完全に削除されます。',
      ],
      actionLabel: 'リサーチを開く',
      fallbackNote:
        'ボタンが機能しない場合は、下記のアドレスをコピーしてブラウザーに貼り付けてください。',
      expiryNote: null,
      securityNote:
        'このメールは、ClawAI で詳細リサーチを開始したためお送りしています。通知設定でこのメールを停止できます。',
    },
    [AuthEmailKind.DEEP_RESEARCH_READY]: {
      subject: '詳細リサーチが完了しました',
      preheader: '詳細リサーチを開いて結果を確認してください。',
      heading: 'リサーチが完了しました',
      intro: '開始した詳細リサーチを ClawAI が完了しました。',
      bodyLines: ['開いて結果と情報源を読むか、チャットに追加してください。'],
      actionLabel: 'リサーチを開く',
      fallbackNote:
        'ボタンが機能しない場合は、下記のアドレスをコピーしてブラウザーに貼り付けてください。',
      expiryNote: null,
      securityNote:
        'このメールは、ClawAI で詳細リサーチを開始したためお送りしています。通知設定でこのメールを停止できます。',
    },
    [AuthEmailKind.DEEP_RESEARCH_FAILED]: {
      subject: '詳細リサーチは完了しませんでした',
      preheader: '詳細リサーチを開いて状況を確認してください。',
      heading: 'リサーチは完了しませんでした',
      intro: '開始した詳細リサーチは完了前に停止しました。',
      bodyLines: [
        '開くと、何が起きたかと収集できた内容を確認できます。新しいリサーチも開始できます。',
      ],
      actionLabel: 'リサーチを開く',
      fallbackNote:
        'ボタンが機能しない場合は、下記のアドレスをコピーしてブラウザーに貼り付けてください。',
      expiryNote: null,
      securityNote:
        'このメールは、ClawAI で詳細リサーチを開始したためお送りしています。通知設定でこのメールを停止できます。',
    },
    [AuthEmailKind.SEARCH_PROVIDER_OUT_OF_CREDIT]: {
      subject: '検索プロバイダーのクレジットが尽きました',
      preheader: 'プロバイダー画面を開いて印を解除してください。',
      heading: '検索プロバイダーのクレジットが尽きました',
      intro:
        '検索プロバイダーからクレジット切れの報告があったため、ClawAI は問い合わせを止めました。',
      bodyLines: [
        'ほかのプロバイダーは引き続き応答します。提供元でチャージし、プロバイダー画面でクレジット切れの印を解除してください。',
      ],
      actionLabel: '検索プロバイダーを開く',
      fallbackNote:
        'ボタンが機能しない場合は、下記のアドレスをコピーしてブラウザーに貼り付けてください。',
      expiryNote: null,
      securityNote:
        'このメールは、あなたが ClawAI の管理者であるため送信されています。通知設定でこのメールをオフにできます。',
    },
    [AuthEmailKind.HIGHLIGHT_SOURCE_FETCH_LIMITED]: {
      subject: '動画取得：月間の実行回数の上限に達しました',
      preheader: 'YouTube リンクを再開するにはプランを上げてください。',
      heading: '動画取得：月間の実行回数の上限に達しました',
      intro:
        'アカウントのプランが月間の実行回数の上限に達したため、Apify が有料の動画取得を拒否しました。',
      bodyLines: [
        '取得は明日（UTC）まで停止します。プランを上げた後、Highlight の取得カードで「テスト」を押すとすぐに再開します。',
      ],
      actionLabel: 'Highlight の設定を開く',
      fallbackNote:
        'ボタンが機能しない場合は、下記のアドレスをコピーしてブラウザーに貼り付けてください。',
      expiryNote: null,
      securityNote:
        'このメールは、あなたが ClawAI の管理者であるため送信されています。通知設定でこのメールをオフにできます。',
    },
  },
};
