import type { PublicPageSeoCopy } from '@/types/content-registry.types';
import type { VideoInChatMarketingDictionary } from '@/types/video-in-chat-marketing-content.types';

/** Public "Voice and video in chat" page copy (en). Shape and rules: `VideoInChatMarketingDictionary`. */
export const EN_VIDEO_IN_CHAT_MARKETING_CONTENT: VideoInChatMarketingDictionary = {
  eyebrow: 'Voice and video in chat',
  title: 'Ask for a video or a voice-over in a chat and get a file back',
  intro:
    'Describe what you want in a normal chat. The model you choose, such as Claude, GPT or Gemini, writes the script and the scene list and directs the work, and partner video and voice models make the pictures and the speech. You get a video of up to 60 seconds, with a voice if you asked for one.',
  scopeNote:
    'Up to 60 seconds today, a limit that can be raised later. Filmed scenes are made by partner models, so a scene can come out wrong and some requests are refused.',
  openCta: 'Open a chat',
  signUpCta: 'Create a free account',
  getsCta: 'See what you get',
  pricingCta: 'See plans and prices',
  teaserCta: 'See how voice and video in chat work',
  teaserBody:
    'Ask for a video in a chat. The model you choose writes and directs it, partner models film it and speak it, and you get a file of up to 60 seconds.',
  sectionNavLabel: 'On this page',
  getsTitle: 'What you get',
  getsIntro: 'A short video and a voice, made from a request in plain words.',
  gets: [
    {
      title: 'The model you choose writes and directs',
      body: 'The model you choose, such as Claude, GPT or Gemini, turns your request into a script and a list of scenes, decides how each scene should look and keeps the pieces consistent from start to end.',
    },
    {
      title: 'Partner models film it',
      body: 'For scenes that should look filmed, partner video models make the footage from the directions of the model you choose. ClawAI picks a partner model for the job.',
    },
    {
      title: 'A voice for your video',
      body: 'Ask for a narrator and a partner voice model speaks the script, in the language you ask for where that voice supports it, and it is laid over the video.',
    },
    {
      title: 'Drawn videos too',
      body: 'For an explainer, a chart or a title-and-text piece, ClawAI can draw the video itself from text, pictures and charts, with captions when it has a voice.',
    },
    {
      title: 'Wide, vertical or square',
      body: 'Ask for the shape your video is going to, wide, vertical or square, wherever the model making it supports that shape.',
    },
  ],
  stepsTitle: 'How a video is made',
  stepsIntro: 'Four steps, all inside the chat.',
  steps: [
    {
      title: 'You ask',
      body: 'Write what the video is about, who it is for and how long it should be, as you would tell a person.',
    },
    {
      title: 'The model plans',
      body: 'The model you choose writes the script and the scenes and chooses what to film and what to draw.',
    },
    {
      title: 'The scenes are made',
      body: 'Partner models film the filmed scenes, ClawAI draws the drawn ones, and a voice is made if you asked for one.',
    },
    {
      title: 'It is joined and delivered',
      body: 'The scenes, the voice and any music are joined into one file that you can play and download in the chat.',
    },
  ],
  kindsTitle: 'Filmed and drawn',
  kindsIntro: 'Two kinds of video, and you can ask for either.',
  kinds: [
    {
      title: 'Filmed',
      body: 'Scenes that look like footage, made by partner video models. This is what “make a video about…” gives you by default.',
    },
    {
      title: 'Drawn',
      body: 'Text, pictures and charts animated by ClawAI. Use it when you ask for it, on the Free plan, or when filming is not possible.',
    },
  ],
  honestTitle: 'Honest limits',
  honest: [
    {
      title: 'Up to 60 seconds',
      body: 'That is the longest video today. The limit is a setting we can raise later; we will update this page when we do.',
    },
    {
      title: 'Not every scene works',
      body: 'Filmed scenes come from partner models, and a model can get a detail wrong. Look at the result before you publish it.',
    },
    {
      title: 'Some requests are refused',
      body: 'We refuse sexual content involving real people, and any sexual, abusive or exploitative content involving minors. Partner models apply their own filters on top.',
    },
    {
      title: 'Free videos carry our end card',
      body: 'A video made on the Free plan ends with a short ClawAI card.',
    },
  ],
  costTitle: 'What it costs',
  costIntro:
    'Paid plans pay for video from their credit. The Free plan’s monthly drawn video is included. Exact prices and plan allowances are on the pricing page.',
  cost: [
    {
      title: 'Priced by length and quality',
      body: 'A longer or sharper video costs more. A bigger job shows its price before it starts, and you decide whether to go ahead.',
    },
    {
      title: 'Paid plans use credit',
      body: 'Every paid plan can make video from its credit. The Free plan includes a small monthly drawn video.',
    },
    {
      title: 'A failed scene can be tried again',
      body: 'If a scene fails, ClawAI can try it again at its own cost, within limits we set, including a daily limit.',
    },
  ],
  faqTitle: 'Questions',
  faq: [
    {
      question: 'What is voice and video in chat?',
      answer:
        'A way to ask for a short video, with or without a voice, in a normal chat. The model you choose writes and directs it and partner models make the footage and the speech.',
    },
    {
      question: 'How long can a video be?',
      answer: 'Up to 60 seconds today. If you do not say how long, ClawAI makes a short one.',
    },
    {
      question: 'Who films the video?',
      answer:
        'Partner video models film the scenes from the directions of the model you choose. ClawAI chooses the model for the job.',
    },
    {
      question: 'Can I get a video without filming?',
      answer: 'Yes. Ask for a drawn video and ClawAI animates text, pictures and charts itself.',
    },
    {
      question: 'Which plans can make video?',
      answer:
        'Paid plans make video from their credit and the Free plan includes a small monthly drawn video. See the pricing page for the current figures.',
    },
    {
      question: 'What happens if I do not have enough credit?',
      answer:
        'The video is not started, and the chat tells you in plain words that you need to add credit and ask again.',
    },
  ],
  demoTitle: 'Videos made in ClawAI chat',
  demoIntro:
    'Both were made by asking in a chat. They are shown as they came out, with their sound and captions.',
  filmedDemoTitle: 'Filmed, two scenes, Arabic voice',
  filmedDemoBody:
    'A sea at sunset and a cup of coffee on a table, with a short voice-over in Egyptian Arabic and captions.',
  drawnDemoTitle: 'Drawn, 15 seconds, English voice',
  drawnDemoBody:
    'An explainer on how rain forms, drawn from text and shapes, with a voice, music and captions.',
  transcriptLabel: 'What is said',
  shotsTitle: 'The video card in chat',
  filmedShotAlt:
    'Video card in a ClawAI chat marked Filmed and Ready, with a player showing a sunset beach, a download button and every step ticked.',
  filmedShotCaption: 'A filmed video: you see each step and each shot, then play or download it.',
  drawnShotAlt:
    'Video card in a ClawAI chat marked Drawn and Ready, with a player showing the title How Rain Forms, a download button and the steps.',
  drawnShotCaption: 'A drawn video: the same card, with no filming step.',
  closingTitle: 'Tell a chat what to film',
  closingBody: 'Describe the video you want and get it back as a file, up to 60 seconds.',
};

export const EN_VIDEO_IN_CHAT_MARKETING_SEO: PublicPageSeoCopy = {
  title: 'Voice and video in ClawAI chat: ask for a video of up to 60 seconds',
  description:
    'Ask for a video or a voice-over in a chat. The model you choose writes and directs it, partner models film and speak it, and you get a file of up to 60 seconds.',
  keywords: ['AI video from chat', 'AI voice-over', 'text to video', 'AI video maker'],
};
