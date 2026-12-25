import { MarketingSceneId } from '@/enums/marketing-scene-id.enum';
import type { MarketingScenesLocaleContent } from '@/types/marketing-scenes.types';

export const JA_MARKETING_SCENES_CONTENT: MarketingScenesLocaleContent = {
  heading: 'アプリで見る',
  scenes: {
    [MarketingSceneId.CHAT_CONVERSATION]: {
      alt: '質問、文章での回答、回答したモデル名のバッジ、回答の下のルーティング情報が表示されたClawAIのチャット。',
      caption: 'すべての回答に、どのモデルが、なぜ答えたかが表示されます。',
    },
    [MarketingSceneId.CHAT_MODEL_PICKER]: {
      alt: '選べるモデルの一覧を表示したモデル選択を開いた状態のClawAIのメッセージ欄。',
      caption: 'モデルは自分で選ぶことも、AUTOに任せることもできます。',
    },
    [MarketingSceneId.CHAT_RESEARCH_ROUNDS]: {
      alt: 'ClawAI のチャット画面に表示された調査ログ。検索回数・言語・情報源の種類を示す複数ラウンドの検索と、出典付きの回答。',
      caption: '調査はラウンドごとに進み、何を検索したかを示します。',
    },
    [MarketingSceneId.CHAT_RESEARCH]: {
      alt: 'Webリサーチのメニューを開き、回答前の検索方法が並んでいるメッセージ欄。',
      caption: 'Webリサーチをオンにして、検索方法を選べます。',
    },
    [MarketingSceneId.CHAT_CONTEXT_MENU]: {
      alt: 'コンテキストメニューを開き、メモリとコンテキストパックが表示されているメッセージ欄。',
      caption: 'メモリとコンテキストパックをどのチャットにも持ち込めます。',
    },
    [MarketingSceneId.CHAT_SHARE_DIALOG]: {
      alt: '会話の上に開いた「このチャットを共有」ダイアログと、共有方法の選択肢。',
      caption: 'リンクでチャットを、自分の条件で共有できます。',
    },
    [MarketingSceneId.COMPARE_SETUP]: {
      alt: '比較ページ。選べるモデルの一覧と、プロンプトの入力欄があります。',
      caption: 'モデルを選んで、すべてに同じ質問をします。',
    },
    [MarketingSceneId.LABS_CONSENSUS]: {
      alt: '複数のモデルが同じ質問に答え、1つの合意した結果に近づくコンセンサスのページ。',
      caption: '複数のモデルに答えさせ、合意した1つの答えを得ます。',
    },
    [MarketingSceneId.FILES]: {
      alt: 'アップロードしたファイルと、ClawAIが作成したファイルが一覧で並ぶファイルページ。',
      caption: 'アップロードも生成されたファイルも、1か所に。',
    },
    [MarketingSceneId.MEMORY]: {
      alt: 'ClawAIがあなたについて覚えている内容を表示し、確認や編集ができるメモリページ。',
      caption: 'ClawAIが覚えている内容を確認し、管理できます。',
    },
    [MarketingSceneId.CONTEXT_PACKS]: {
      alt: 'チャットに添付できる再利用可能なコンテキストパックを一覧にしたコンテキストページ。',
      caption: '繰り返す作業のための、再利用できるコンテキストパック。',
    },
    [MarketingSceneId.CONNECTORS]: {
      alt: 'AIプロバイダーを状態とモデル数とともに一覧にしたコネクターページ。',
      caption: 'すべてのAIプロバイダーとその状態を一か所で確認できます。',
    },
    [MarketingSceneId.SETTINGS]: {
      alt: '通知カードとそのスイッチまでスクロールした設定ページ。',
      caption: '受け取る通知を選べます。',
    },
    [MarketingSceneId.THREADS_LIST]: {
      alt: 'Threadの一覧と、それぞれの状態を表示したThreadsページ。',
      caption: 'すべてのThreadと、それぞれの進み具合。',
    },
    [MarketingSceneId.THREAD_REVIEW]: {
      alt: '公開前のThreadの下書きを開いたレビューページ。',
      caption: '何かを公開する前に、下書きを確認できます。',
    },
    [MarketingSceneId.NOTIFICATIONS_PANEL]: {
      alt: 'ベルから開いた通知パネル。詳細リサーチの完了が表示されています。',
      caption: '準備ができた瞬間にわかります。',
    },
    [MarketingSceneId.TOUR_CARD]: {
      alt: 'チャットページで開いた、機能を指し示す短いプロダクトツアーのカード。',
      caption: '短いツアーがアプリを案内します。',
    },
    [MarketingSceneId.MOBILE_CHAT]: {
      alt: 'スマートフォンの画面に表示されたClawAIのチャットの会話。',
      caption: '同じチャットを、スマートフォンで。',
    },
    [MarketingSceneId.LINKS_WATCHED_VIDEO]: {
      alt: 'ClawAIのチャット画面。日食と月食に関するNASA動画のYouTubeリンク、サムネイルと長さ、読み取り・ダウンロード・文字起こしの作業ログ、アニメーションを時刻付きで説明する回答が表示されている。',
      caption: '画面の内容を尋ねると、ClawAIは動画をダウンロードして視聴し、時刻付きで答えます。',
    },
    [MarketingSceneId.LINKS_CAPTIONS_ANSWER]: {
      alt: 'ClawAIのチャット画面。YouTubeリンクと月食の仕組みを時刻付きでまとめた回答があり、動画はダウンロードせず、文字起こしと説明文に基づくと書かれている。',
      caption: '動画をダウンロードせず、字幕と説明文から要約できることもあります。',
    },
    [MarketingSceneId.FILES_CONVERTED]: {
      alt: 'ClawAIのチャット。依頼「merge both」に2つのPDFファイルが添付され、返信は「開く」と「ダウンロード」ボタン付きの完成した1つのPDFです。',
      caption: '2つのPDFを添付して結合を頼むと、1つのファイルが返ってきます。',
    },
    [MarketingSceneId.FILES_SCAN_TO_SHEET]: {
      alt: 'ClawAIのチャット。依頼「to excel」に印刷された表の写真が添付され、返信は「ダウンロード」ボタンと確認が必要なセルを示すメモが付いた完成したスプレッドシートです。',
      caption: '表を撮影してExcelを頼むと、確認すべきセルが分かります。',
    },
  },
};
