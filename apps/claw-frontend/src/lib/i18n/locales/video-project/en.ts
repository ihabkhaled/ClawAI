import type { VideoProjectLocaleTranslation } from '@/types/video-project.types';

export const videoProjectEn: VideoProjectLocaleTranslation = {
  label: 'Video',
  fallbackTitle: 'Your video',
  madeByAi: 'Made by AI',
  kind: {
    filmed: 'Filmed',
    drawn: 'Drawn',
  },
  status: {
    awaitingStart: 'Ready to start',
    queued: 'Waiting',
    running: 'Making it',
    completed: 'Ready',
    failed: 'Did not finish',
    cancelled: 'Stopped',
  },
  queue: {
    position: 'Place {position} in the queue',
    next: 'You are next in the queue',
  },
  progress: {
    label: 'Video progress',
    percent: '{percent}% done',
  },
  steps: {
    storyboard: 'Writing the storyboard',
    pictures: 'Making pictures',
    voice: 'Recording the voice',
    music: 'Adding music',
    shots: 'Filming the shots',
    assemble: 'Putting it together',
    check: 'Checking the result',
  },
  stepStatus: {
    pending: 'Waiting',
    running: 'Working',
    done: 'Done',
    failed: 'Failed',
    skipped: 'Not needed',
  },
  notices: {
    voiceNotInFreeVideo: 'A free video has no voice. On a paid plan it can be read aloud.',
    voiceNotMade: 'This video has no voice: it could not be made. You can ask for the video again.',
  },
  shots: {
    heading: 'Shots',
    shot: 'Shot {number}',
    sourceSize: 'filmed at {height}p',
    drawnInstead: 'drawn instead',
    retry: 'Try shot {number} again',
  },
  price: {
    label: 'Price',
    estimate: 'About {price}',
    included: 'Included in your plan',
  },
  actions: {
    start: 'Start',
    stop: 'Stop',
    retry: 'Try again',
    download: 'Download',
  },
  player: {
    label: 'Your video',
    captions: 'Captions',
    details: '{height}p, {duration}',
    loadFailed: 'The video could not be loaded. Try again in a moment.',
    preparing: 'Getting your video ready…',
  },
  errors: {
    refused: {
      title: 'The request was refused',
      hint: 'The video maker would not make this. Change the request and ask again.',
    },
    vendorFailed: {
      title: 'A shot could not be made',
      hint: 'The video maker had a problem with one shot. Try again.',
    },
    noCredit: {
      title: 'Not enough credit',
      hint: 'Add credit, then ask again.',
    },
    timedOut: {
      title: 'It took too long',
      hint: 'The video maker did not answer in time. Try again.',
    },
    assembleFailed: {
      title: 'The pieces could not be joined',
      hint: 'The shots were made but could not be joined into one video. Try again.',
    },
    unsafe: {
      title: 'This request is not allowed',
      hint: 'Change the request and ask again.',
    },
    unknown: {
      title: 'Something went wrong',
      hint: 'The video could not be finished. Try again in a moment.',
    },
  },
  refund: {
    given: '{amount} was given back to your credit.',
    place: 'Your free video for this month was given back.',
  },
  readFailures: {
    temporary: "This video's status could not be read just now. Try again in a moment.",
    off: 'Videos are switched off for now. Your video will show here again when they are back on.',
    gone: 'This video is no longer available.',
  },
  actionFailures: {
    generic: 'That did not go through. Try again in a moment.',
    quoteExpired: 'This price has expired. Ask for the video again in the chat to get a new price.',
    noCredit: 'You do not have enough credit for this video. Add credit, then press Start again.',
    alreadyRunning:
      'Another video of yours is still being made. Wait for it to finish or stop it, then press Start again.',
  },
  loading: 'Loading your video…',
  pricing: {
    videoCredit:
      'Filmed AI video, paid from your monthly credit. Larger videos show the price and wait for you to press Start.',
    freeVideo: 'A free drawn video each month, with a small ClawAI end card.',
    mediaNote:
      'Read aloud, pictures, short video clips and music are paid from your credit, by use.',
    serviceFee: 'Prices for video, pictures and music already include our service fee.',
    vendorSearchNote:
      'On paid plans, some answers use the AI provider’s own web search or code tools, and each use is charged from your credit.',
    faqQuestion: 'What does a video cost?',
    faqAnswer:
      'Filmed AI video, paid from your monthly credit. Larger videos show the price and wait for you to press Start. Prices for filmed video, pictures and music already include our service fee.',
  },
};
