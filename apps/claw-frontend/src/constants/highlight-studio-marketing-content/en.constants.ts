import type { PublicPageSeoCopy } from '@/types/content-registry.types';
import type { HighlightStudioMarketingDictionary } from '@/types/highlight-studio-marketing-content.types';

/**
 * The English source of truth for the public Highlight Studio page.
 *
 * Every claim was checked against the code and the owner decisions on 2026-11-30: a link to a long
 * recorded video (YouTube or another supported platform; the code sets no minimum and the longest
 * video is the plan's limit, so no length is written here); 3 to 5 picked models (Free picks 3), none
 * of which has to see images (2026-12-01); the servers scan every frame and the sound, and the picked
 * models judge the strongest moments with web research about the topic; as many clips as the plan allows (no
 * number is written here), kinds of moments, portrait, landscape or both; a title, a description and one line of comma-separated tags per clip in the
 * chosen language, with copy buttons and downloads; results downloadable for 4 hours, then deleted (ADR-249); priced per source minute, per
 * rendered clip version and for model use, with an estimate (or "ClawAI covers it") before the
 * start, a pause at the approved cap and the real wallet charge on the job page; ClawAI pays the
 * model calls of a Free video from its own daily budget. A clip whose shape differs from the source
 * keeps the whole picture over a blurred copy of it (never cropped). `launchNote` is the app's own
 * narrated-video label, word for word. YouTube upload is NOT available (no Google keys): only one
 * answer mentions it, to say so. Never write a price, a plan allowance (jobs a month, longest video,
 * clips per job: the live per-plan section shows them), a video length or a model
 * name here, and never say that every frame is shown to an AI model.
 */
export const EN_HIGHLIGHT_STUDIO_MARKETING_CONTENT: HighlightStudioMarketingDictionary = {
  eyebrow: 'New in ClawAI: Highlight Studio',
  title: 'From a long video to its best short clips',
  intro:
    'Paste a link to a long recorded video, from YouTube or one of the many other platforms we support. ClawAI’s servers scan every frame and the whole soundtrack, and the AI models you pick study the strongest moments, helped by web research about the topic. You get short clips, each with a title, a description and tags in your language, ready to copy and download.',
  launchNote:
    'Clips work best on narrated video. In unscripted talk, such as interviews, podcasts or live shows, a clip can start or end in the middle of a sentence.',
  heroAlt:
    'A finished job in ClawAI: three clips, each with a download button and a title, a description and tags with their own copy buttons.',
  screenshotNote:
    'Real screenshots of the app in English, from test runs on a science video. Video footage: NASA Science. NASA does not endorse ClawAI.',
  openCta: 'Open Highlight Studio',
  signUpCta: 'Create a free account',
  howItWorksCta: 'See how it works',
  teaserCta: 'See how Highlight Studio works',
  teaserBody:
    'Paste a link to a long video, pick your AI judges and get short clips, each with a title, a description and tags in your language, ready to copy and download.',
  sectionNavLabel: 'On this page',
  stepsTitle: 'How it works, in five steps',
  stepsIntro:
    'From one pasted link to clips you can post. The pictures are real screenshots of the app.',
  steps: [
    {
      title: 'Paste a link to a long video',
      body: 'Use a recorded video from YouTube or another platform we support. The longest video you can use depends on your plan, and you see that limit before you start. ClawAI checks that it can read the video before anything starts.',
    },
    {
      title: 'Pick 3 to 5 AI models',
      body: 'Choose the models that will judge your video, from the ones your plan offers. Any of them will do: models that can see images are marked in the list and are also sent pictures of the strongest moments. On the Free plan you pick 3.',
    },
    {
      title: 'Choose your clips',
      body: 'Say how many clips you want, up to your plan’s limit, which kinds of moments to look for, portrait, landscape or both, and the language of the titles. Before you start, you see a cost estimate, or that ClawAI covers the video.',
    },
    {
      title: 'Let ClawAI find the moments',
      body: 'Our servers scan every frame and the sound from start to end. Your models then study the strongest moments, with web research about the topic, and their judgements are combined into one ranking.',
    },
    {
      title: 'Copy, download and post',
      body: 'Every clip comes with a title, a description and a line of comma-separated tags, each with a copy button. Download the clips and post them yourself.',
    },
  ],
  platformsCta: 'See the platforms we support',
  momentsTitle: 'Choose what counts as a highlight',
  momentsIntro:
    'Mix the kinds of moments that suit your video, and add a set made for gaming, sport, news, tech, talk shows or live performances.',
  moments: [
    {
      title: 'Best plays and best scenes',
      body: 'The standout action, the big finish and the scenes people talk about afterwards.',
    },
    {
      title: 'Funniest moments',
      body: 'Jokes, reactions, fails and the moments nobody saw coming.',
    },
    {
      title: 'Most viral potential',
      body: 'The moments the models judge most likely to grab attention on their own. It is their opinion, not a forecast of views.',
    },
    {
      title: 'Coolest and most intense',
      body: 'Clutch plays, close calls and confident moves under pressure.',
    },
    {
      title: 'Emotional and surprising',
      body: 'Big reactions, reveals and twists that change the story.',
    },
    {
      title: 'Informative and quotable',
      body: 'Key points, quotes worth sharing and practical tips from talks, news and tech videos.',
    },
  ],
  momentsNote:
    'A video may not hold enough strong moments of every kind you choose, so you can get fewer clips than you asked for. ClawAI never pads the set with weak ones.',
  analysisTitle: 'How it reads a long video',
  analysisIntro: 'Three things happen before a single clip is cut.',
  analysis: [
    {
      title: 'Every frame and the whole soundtrack, on our servers',
      body: 'ClawAI’s servers go through every frame of the video and its sound from start to end, looking for movement, scene changes and changes in the sound, and the speech is written out.',
    },
    {
      title: 'Web research about the topic',
      body: 'ClawAI searches the web about what the video covers, such as the game, the match, the event or the product, so the models know who is who and what a great moment looks like.',
    },
    {
      title: 'Your models judge the strongest moments',
      body: 'The strongest candidates go to the 3 to 5 models you picked. Each one judges them on its own, from what is said, ClawAI’s notes about the picture and the research (a model that can see images also gets pictures), and ClawAI combines their scores into one ranking.',
    },
  ],
  analysisNote:
    'The AI models do not look at every frame: they study the strongest moments the scan finds. A very short or quiet moment can still be missed, and web results can be wrong or out of date, so check names and facts before you post.',
  outputTitle: 'Every clip comes ready to post',
  outputIntro: 'Each clip is a short video with everything you need to publish it.',
  output: [
    {
      title: 'Portrait, landscape or both',
      body: 'Get 9:16 clips for phones, 16:9 clips for wide screens, or both versions of each clip. When the shape differs from the source, the whole picture stays in view over a blurred background, so it can look small on a phone: check each clip before you post.',
    },
    {
      title: 'A title and a description in your language',
      body: 'Written from what really happens in the clip and from the research about the topic, in the language you pick from the 13 languages of the app.',
    },
    {
      title: 'Tags ready to paste',
      body: 'One line of tags separated by commas, ready to paste into YouTube or wherever you post.',
    },
    {
      title: 'Copy buttons and downloads',
      body: 'Copy each title, description and tag line with one click, and download every clip to keep it or post it yourself.',
    },
  ],
  limitsTitle: 'Good to know',
  limits: [
    {
      title: 'Made for long recordings',
      body: 'How long a video can be depends on your plan. What your plan allows, such as the longest video, the number of clips and how many jobs you can run, is shown before you start.',
    },
    {
      title: 'Public videos the server can read',
      body: 'Private videos cannot be read, and a platform can refuse a server even for a public video. ClawAI checks the link and tells you before anything starts.',
    },
    {
      title: 'Download within 4 hours',
      body: 'Your clips, thumbnails, captions, titles, descriptions and tags can be downloaded for 4 hours after the job finishes. Then they are permanently deleted, and getting them again means a new job that you pay for again. The copy of the source video is deleted from our servers by then too.',
    },
    {
      title: 'Long videos take time',
      body: 'This is not instant. A long video takes a while to process, and you can follow each stage of the job while it runs.',
    },
    {
      title: 'Read before you post',
      body: 'AI can be wrong: a cut can start a little early or late, a moment can be missed and a title can get a name wrong. Check every clip and every line of text before you post.',
    },
    {
      title: 'Priced by video length, clips made and model use',
      body: 'The price depends on the length of the source video, on how many clip versions are made and on the models you pick. Before you start, you see a cost estimate, or that ClawAI covers the video, and a job that would cost more than you approved pauses and asks you first. The job page shows what was taken from your wallet.',
    },
    {
      title: 'On the Free plan',
      body: 'ClawAI pays for the AI models that judge your video and write its text. Free videos have smaller limits and share a daily budget set by ClawAI: when it is used up, you may have to try again another day.',
    },
  ],
  faqTitle: 'Questions people ask',
  faq: [
    {
      question: 'What is Highlight Studio?',
      answer:
        'A ClawAI tool that turns a long recorded video into short highlight clips, each with a suggested title, description and tags in your language, ready to copy and download.',
    },
    {
      question: 'Which videos can I use?',
      answer:
        'A recorded video from YouTube or one of the many other platforms we support. The longest video you can use depends on your plan. ClawAI checks the link before the job starts, and private videos cannot be read. You can also upload a video file from your computer.',
    },
    {
      question: 'Does an AI model look at every frame?',
      answer:
        'No. Our servers scan every frame and the whole soundtrack to find the moments that stand out. The 3 to 5 models you pick then study those strongest moments closely, with research about the topic.',
    },
    {
      question: 'How many clips do I get?',
      answer:
        'You choose, up to your plan’s limit. If the video does not hold enough strong moments of the kinds you chose, you get fewer clips rather than weak ones.',
    },
    {
      question: 'In which languages are the titles, descriptions and tags?',
      answer:
        'In the language you pick: English, Arabic, German, Spanish, Persian, French, Hindi, Italian, Japanese, Portuguese, Russian, Thai or Chinese. Each one comes with a copy button.',
    },
    {
      question: 'Can ClawAI upload the clips to my YouTube channel?',
      answer:
        'Not yet. Uploading to your own YouTube channel is not available today. Download your clips and post them yourself. When uploading opens, you will also be able to schedule your clips to go public one after another. Posting them to TikTok is not available yet either.',
    },
    {
      question: 'Do I need to own the video?',
      answer:
        'You need the right to use it. Being able to paste a link does not give you the right to reuse a video, so use only videos you own or have permission to use.',
    },
    {
      question: 'How long can I download my clips?',
      answer:
        'For 4 hours after the job finishes. Then the clips and their text are permanently deleted, and to get them again you start a new job and pay again. On the Free plan, a new job also uses one of your monthly jobs. The copy of the source video is deleted from our servers within the same time.',
    },
    {
      question: 'How much does it cost?',
      answer:
        'The price has three parts: each minute of source video, each clip version that is made, and the use of the models you pick. Before the job starts, you see a cost estimate, or that ClawAI covers the video. On the Free plan, ClawAI pays for the AI models. The job page then shows what was really taken from your wallet.',
    },
    {
      question: 'Will my clips go viral?',
      answer:
        'Nobody can promise that. “Most viral potential” is the models’ opinion of which moments stand out; the views depend on your audience and the platform.',
    },
  ],
  closingTitle: 'Your next long video, in short clips',
  closingBody:
    'Paste a link, pick your models and the moments you want, and get clips with titles, descriptions and tags that are ready to post.',
};

/** English SEO copy for the page. */
export const EN_HIGHLIGHT_STUDIO_MARKETING_SEO: PublicPageSeoCopy = {
  title: 'Highlight Studio: AI highlight clips from long videos',
  description:
    'Paste a link to a long video and get its best moments as short portrait or landscape clips, each with a title, a description and tags in your language, ready to copy and download.',
  keywords: [
    'AI highlight clips',
    'long video to short clips',
    'video highlight maker',
    'vertical clips from long videos',
    'AI video titles and tags',
  ],
};
