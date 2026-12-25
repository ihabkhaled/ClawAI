import { MarketingSceneId } from '@/enums/marketing-scene-id.enum';
import type { MarketingScenesLocaleContent } from '@/types/marketing-scenes.types';

export const EN_MARKETING_SCENES_CONTENT: MarketingScenesLocaleContent = {
  heading: 'See it in the app',
  scenes: {
    [MarketingSceneId.CHAT_CONVERSATION]: {
      alt: 'A ClawAI chat with a question, the written answer, a badge naming the model that replied and the routing details under the reply.',
      caption: 'Every answer shows which model wrote it and why.',
    },
    [MarketingSceneId.CHAT_MODEL_PICKER]: {
      alt: 'The ClawAI message box with the model picker open, listing the models you can choose from.',
      caption: 'Pick a model yourself, or let AUTO choose.',
    },
    [MarketingSceneId.CHAT_RESEARCH_ROUNDS]: {
      alt: 'A ClawAI chat showing the research work log: several rounds of searching with the number of searches, the languages and the source types, then a cited answer.',
      caption: 'Research works in rounds and says what it searched.',
    },
    [MarketingSceneId.CHAT_RESEARCH]: {
      alt: 'The message box with the web research menu open, listing the ways to search before answering.',
      caption: 'Turn on web research and choose how it searches.',
    },
    [MarketingSceneId.CHAT_CONTEXT_MENU]: {
      alt: 'The message box with the Context menu open, offering your memory and your context packs.',
      caption: 'Bring your memory and context packs into any chat.',
    },
    [MarketingSceneId.CHAT_SHARE_DIALOG]: {
      alt: 'The Share this chat dialog open over a conversation, with the choices for how to share it.',
      caption: 'Share a chat with a link, on your terms.',
    },
    [MarketingSceneId.COMPARE_SETUP]: {
      alt: 'The Compare page with its list of models to pick from and the box for your prompt.',
      caption: 'Pick the models and ask them all the same question.',
    },
    [MarketingSceneId.LABS_CONSENSUS]: {
      alt: 'The Consensus page, where several models answer the same question and work towards one agreed result.',
      caption: 'Let several models answer, then reach one agreed answer.',
    },
    [MarketingSceneId.FILES]: {
      alt: 'The Files page listing the files you uploaded and the files ClawAI made for you.',
      caption: 'Your uploads and generated files, in one place.',
    },
    [MarketingSceneId.MEMORY]: {
      alt: 'The Memory page showing what ClawAI remembers about you, which you can review and edit.',
      caption: 'See and control what ClawAI remembers.',
    },
    [MarketingSceneId.CONTEXT_PACKS]: {
      alt: 'The Context page listing reusable context packs that you can attach to chats.',
      caption: 'Reusable context packs for the work you repeat.',
    },
    [MarketingSceneId.CONNECTORS]: {
      alt: 'The Connectors page listing AI providers, each with its health and number of models.',
      caption: 'See every AI provider and its health in one place.',
    },
    [MarketingSceneId.SETTINGS]: {
      alt: 'The Settings page scrolled down to the notifications card, with its switches.',
      caption: 'Choose which notifications you get.',
    },
    [MarketingSceneId.THREADS_LIST]: {
      alt: 'The Threads page listing your Threads, each with its status.',
      caption: 'All your Threads, and where each one stands.',
    },
    [MarketingSceneId.THREAD_REVIEW]: {
      alt: 'A Thread draft open on the review page, before it is published.',
      caption: 'Review a draft before anything goes public.',
    },
    [MarketingSceneId.NOTIFICATIONS_PANEL]: {
      alt: 'The notifications panel opened from the bell, saying a deep research job is ready.',
      caption: 'Know the moment something is ready.',
    },
    [MarketingSceneId.TOUR_CARD]: {
      alt: 'A short product tour card open on the chat page, pointing at a feature.',
      caption: 'A short tour shows you around.',
    },
    [MarketingSceneId.MOBILE_CHAT]: {
      alt: 'A ClawAI chat conversation on a phone screen.',
      caption: 'The same chat, on your phone.',
    },
    [MarketingSceneId.LINKS_WATCHED_VIDEO]: {
      alt: 'A ClawAI chat with a pasted YouTube link to a NASA eclipse video, its thumbnail and length, a work log of reading, downloading and transcribing it, and an answer describing the animations with times.',
      caption:
        'Asked what is on screen, ClawAI downloads the video, watches it and answers with times.',
    },
    [MarketingSceneId.LINKS_CAPTIONS_ANSWER]: {
      alt: 'A ClawAI chat with a pasted YouTube link and a timed summary of how a lunar eclipse works, which says the video was not downloaded and the text comes from its transcript and description.',
      caption:
        'A summary can come from the captions and description, without downloading the video.',
    },
    [MarketingSceneId.FILES_CONVERTED]: {
      alt: 'A ClawAI chat where two PDF files are attached to the request “merge both” and the reply is a single finished PDF with Open and Download buttons.',
      caption: 'Attach two PDFs, ask to merge them, and get one file back.',
    },
    [MarketingSceneId.FILES_SCAN_TO_SHEET]: {
      alt: 'A ClawAI chat where a photo of a printed table is attached to the request “to excel” and the reply is the finished spreadsheet with a Download button and a note naming the cells to check.',
      caption: 'Photograph a table, ask for Excel, and see which cells to check.',
    },
  },
};
