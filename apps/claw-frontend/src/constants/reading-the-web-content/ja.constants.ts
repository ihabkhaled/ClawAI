import type { PublicPageSeoCopy } from '@/types/content-registry.types';
import type { ReadingTheWebDictionary } from '@/types/deep-research-marketing-content.types';

/** Public "How we read the web" page copy (ja). Shape and rules: `ReadingTheWebDictionary`. */
export const JA_READING_THE_WEB_CONTENT: ReadingTheWebDictionary = {
  eyebrow: '当社のリーダー',
  title: 'ウェブの読み方',
  intro:
    'ClawAI が問いを調べるとき、あなたに代わって公開されたウェブページを読みます。このページでは、当社のリーダーがどう振る舞うか、そしてサイトの運営者やページに名前が載った人が、どのように停止を求められるかを説明します。',
  sectionNavLabel: 'このページの内容',
  sections: [
    {
      title: '私たちについて',
      body: '当社のリーダーの名前は ClawAI-ResearchBot です。通常のリクエストにはこの名前が付くので、サーバーのログで確認できます。robots.txt に ClawAI-ResearchBot 向けに書いたルールが適用されます。一部のページは通常のブラウザで開かれ、その訪問にはこの名前は付きません。どちらの場合も、robots.txt の確認が先に行われます。',
    },
    {
      title: 'robots.txt',
      body: 'ページを開く前に、リーダーはそのサイトの robots.txt を読み、ファイルが禁止しているものは開きません。リクエストの間隔も空けます。例外は1つだけ。ユーザーが ClawAI に特定のリンクを渡してそのページを読むよう頼んだときは、そのページだけを読みます。',
    },
    {
      title: '読むもの',
      body: '公開されているページだけです。ログインせず、誰かのアカウントを使わず、ログインや有料の壁を回避しようともしません。',
    },
    {
      title: '停止や削除のお願い',
      body: 'サイトを読まないよう求めるには、robots.txt に ClawAI-ResearchBot 向けのルールを追加してください。保存された調査結果からあなたのページや投稿の削除を求めるには、ページのアドレスと、分かればそのサイトや人物を添えてご連絡ください。内容を確認し、対応します。',
    },
    {
      title: '削除のご依頼',
      body: 'ページ、投稿、またはあなたに関することを当社のリサーチから外したい場合は、件名を「Removal request」として、下のアドレスまでご連絡ください。ページまたはサイトのアドレス、外してほしい内容、そして人物に関することであればその人物が誰かをお知らせください。当社はそのサイトの読み取りを止め、保存しているページのコピーを削除し、ご連絡に返信します。すべての依頼は担当者が確認し、費用はかからず、理由を伝える必要もありません。',
    },
  ],
  contactLabel: '連絡先',
  featuresCta: 'ClawAI でできること',
};

export const JA_READING_THE_WEB_SEO: PublicPageSeoCopy = {
  title: 'ClawAI のウェブの読み方：リーダーの名前、robots.txt、停止の求め方',
  description:
    'ClawAI の調査リーダーの名前、robots.txt への従い方、公開ページだけを読むという方針、そしてサイトの運営者や個人が停止や削除を求める方法を説明します。',
  keywords: [
    'ClawAI-ResearchBot',
    'robots.txt',
    'AI クローラー',
    'AI の調査から自分のページを削除',
  ],
};
