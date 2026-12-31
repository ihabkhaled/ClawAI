import type { PublicPageSeoCopy } from '@/types/content-registry.types';
import type { DeepResearchMarketingDictionary } from '@/types/deep-research-marketing-content.types';

/** Public Deep research page copy (en). Shape and rules: `DeepResearchMarketingDictionary`. */
export const EN_DEEP_RESEARCH_MARKETING_CONTENT: DeepResearchMarketingDictionary = {
  eyebrow: 'Deep research',
  title: 'Long, cited research reports from many sources, in many languages',
  intro:
    'Ask a big question and ClawAI works on it in the background: it searches widely, reads what it can open, and writes a long report with its sources listed, while you carry on with your day. Start it from a chat or from its own page.',
  scopeNote:
    'It reads the public web: news in many languages, forums, blogs and public social posts. It cannot open private pages, pages behind a login or paywall, or anything a site does not let it read, and the report tells you what it could not open.',
  openCta: 'Open Deep research',
  signUpCta: 'Create a free account',
  howWeReadCta: 'How we read the web',
  getsCta: 'See what you get',
  teaserCta: 'See how Deep research works',
  teaserBody:
    'Ask a big question and get a long report with its sources listed, researched in the background across many sources and languages.',
  sectionNavLabel: 'On this page',
  getsTitle: 'What you get',
  getsIntro: 'A research assistant that keeps working after you look away.',
  gets: [
    {
      title: 'A long report, with sources',
      body: 'Not a short answer: a structured report that goes through the findings theme by theme. Every part points back to the sources it came from, so you can check it yourself.',
    },
    {
      title: 'Many sources, many languages',
      body: 'It looks past the first page of results and past English: news outlets, forums, blogs and public social posts, in the languages the topic is discussed in.',
    },
    {
      title: 'It works in the background',
      body: 'A run can take minutes. You keep chatting or working, you can see its progress, and you are told when the report is ready.',
    },
    {
      title: 'Start from chat or from its own page',
      body: 'Pick Deep research in the chat menu, or open the Deep research page and see all your runs in one table.',
    },
    {
      title: 'Kept, searchable and exportable',
      body: 'Finished reports stay on your Deep research page. Search them, filter them, open the one you need and export it.',
    },
    {
      title: 'Written by the chat model you choose',
      body: 'The report is written by the chat model you picked, the same way you choose a model for any chat.',
    },
  ],
  anatomyTitle: 'What a report looks like',
  anatomyIntro: 'Every report follows the same outline, so you always know where to look.',
  anatomyLabel: 'Example outline, not a real report',
  anatomy: [
    {
      title: 'The report',
      body: 'A long, sectioned write-up that goes through the topic theme by theme, with the sources behind each part.',
    },
    {
      title: 'A coverage line',
      body: 'How many sources were searched and read, so you can judge how much ground the research covered.',
    },
    {
      title: 'Sources by type and language',
      body: 'Every source is listed with its kind and its language. Where a source’s ownership is known from a named public record it is labelled, for example state-run or independent; where we are not sure, the label is left off.',
    },
    {
      title: 'What could not be opened',
      body: 'Pages that were blocked, private or gone are listed, so a gap in the report is never hidden.',
    },
  ],
  sourcesTitle: 'Where it looks',
  sourcesIntro: 'The public web, not a closed network.',
  sources: [
    {
      title: 'News in many languages',
      body: 'Outlets and agencies from many countries, including independent ones.',
    },
    {
      title: 'Forums and discussion sites',
      body: 'Public threads where people compare notes and argue.',
    },
    {
      title: 'Blogs and small sites',
      body: 'Personal and independent writing that rarely reaches the first page of a search.',
    },
    {
      title: 'Public social posts',
      body: 'Posts anyone can read without logging in. Private accounts and closed groups are never read.',
    },
  ],
  sourcesNote:
    'We do not claim to read everything. Some sites refuse automated readers and some content sits behind a login. The report lists what could not be opened.',
  honestTitle: 'Honest limits',
  honest: [
    {
      title: 'Public content only',
      body: 'No logins, no private messages, no closed groups, and no way around a paywall.',
    },
    {
      title: 'Some pages cannot be opened',
      body: 'A site may block automated reading or may be offline. Those pages are listed in the report instead of being passed over in silence.',
    },
    {
      title: 'A report is a starting point',
      body: 'It can contain mistakes, like any writing. Open the sources before you rely on a claim that matters.',
    },
  ],
  plansTitle: 'Your plan and Deep research',
  plansIntro: 'How many runs each plan includes a month, read live from our plans.',
  plansJobs: '{count} a month',
  plansUnlimited: 'No monthly limit',
  plansNone: 'Not included',
  plansOverage:
    'After the included runs, buy a further run with a budget you choose; the listed price is {price}, and what it does not spend comes back.',
  plansPricingCta: 'See plans and prices',
  faqTitle: 'Questions',
  faq: [
    {
      question: 'What is Deep research?',
      answer:
        'A mode that researches a question across many public sources in the background and writes a long report with its sources listed.',
    },
    {
      question: 'How long does a run take?',
      answer:
        'Usually minutes, not seconds. You can keep using ClawAI meanwhile, and the finished report stays on your Deep research page.',
    },
    {
      question: 'Does it read every website?',
      answer:
        'No. It reads the public web: news in many languages, forums, blogs and public social posts. Private or login-only content is out of reach, and the report lists what could not be opened.',
    },
    {
      question: 'Which model writes the report?',
      answer: 'The chat model you picked. You choose it the same way as for any chat.',
    },
    {
      question: 'Can I find my old reports?',
      answer:
        'Yes. They stay on the Deep research page, where you can search, filter, open and export them.',
    },
    {
      question: 'What does it cost?',
      answer:
        'Each plan includes a number of runs a month, shown live in the plans section of this page and on the pricing page. You are told the price before any run that is not included.',
    },
  ],
  costAnswerPaid:
    'Each report is paid from your credit on a paid plan, up to a limit you accept before it starts. The current amounts and what a cancel costs are shown on this page.',
  closingTitle: 'Ask the question that needs more than one search',
  closingBody:
    'Start a Deep research run from a chat or from its own page, then get on with your day.',
};

export const EN_DEEP_RESEARCH_MARKETING_SEO: PublicPageSeoCopy = {
  title: 'Deep research in ClawAI: long reports with sources, in many languages',
  description:
    'Ask a big question and ClawAI researches it in the background across many public sources and languages, then writes a long report with its sources listed and what it could not open.',
  keywords: [
    'deep research',
    'AI research report',
    'cited research report',
    'multilingual research',
  ],
};
