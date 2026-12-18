import type { PublicPageSeoCopy } from '@/types/content-registry.types';
import type { ReadingTheWebDictionary } from '@/types/deep-research-marketing-content.types';

/** Public "How we read the web" page copy (en). Shape and rules: `ReadingTheWebDictionary`. */
export const EN_READING_THE_WEB_CONTENT: ReadingTheWebDictionary = {
  eyebrow: 'Our reader',
  title: 'How we read the web',
  intro:
    'When ClawAI researches a question, it reads public web pages on your behalf. This page says how our reader behaves and how a site owner, or anyone mentioned on a page, can ask us to stop.',
  sectionNavLabel: 'On this page',
  sections: [
    {
      title: 'Who we are',
      body: 'Our reader is called ClawAI-ResearchBot. Its plain requests carry that name, so you can see it in your server logs. The rules you write for ClawAI-ResearchBot in a robots.txt file apply to it. Some pages are opened with an ordinary browser, and those visits do not carry this name; the robots.txt check comes first either way.',
    },
    {
      title: 'robots.txt',
      body: 'Before it opens a page, our reader reads the site’s robots.txt and does not open what the file disallows for it. It spaces its requests out. The one exception: when a person gives ClawAI a single link and asks it to read that page, it reads that one page.',
    },
    {
      title: 'What it reads',
      body: 'Public pages only. It does not log in, it does not use anyone’s account, and it does not try to get around a login or a paywall.',
    },
    {
      title: 'Asking us to stop or to remove something',
      body: 'To ask us not to read your site, add rules for ClawAI-ResearchBot to your robots.txt. To ask us to remove a page or a post of yours from stored research results, write to us with the address of the page and, if you can, the site or person it belongs to. We will review it and act on it.',
    },
    {
      title: 'Removal requests',
      body: 'To have a page, a post or something about you taken out of our research, write to the address below with the subject “Removal request”. Tell us the address of the page or the site, what should go, and, if it is about a person, who they are. We stop reading that site, delete the page copies we keep of it, and write back to you. A person reviews every request, it costs nothing, and you do not have to give a reason.',
    },
  ],
  contactLabel: 'Write to',
  featuresCta: 'See what ClawAI can do',
};

export const EN_READING_THE_WEB_SEO: PublicPageSeoCopy = {
  title: 'How ClawAI reads the web: our reader’s name, robots.txt and how to ask us to stop',
  description:
    'The name of ClawAI’s research reader, how it follows robots.txt, what it reads and how a site owner or a person can ask us to stop or to remove something.',
  keywords: ['ClawAI-ResearchBot', 'robots.txt', 'AI crawler', 'remove my page from AI research'],
};
