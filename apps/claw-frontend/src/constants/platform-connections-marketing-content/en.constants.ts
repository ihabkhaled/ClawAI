import type { PublicPageSeoCopy } from '@/types/content-registry.types';
import type { PlatformConnectionsMarketingDictionary } from '@/types/platform-connections-marketing-content.types';

export const EN_PLATFORM_CONNECTIONS_MARKETING_CONTENT: PlatformConnectionsMarketingDictionary = {
  eyebrow: 'New in ClawAI: platform connections',
  title: 'Ask in plain words. Connect the platform it needs.',
  intro:
    'Write a normal message in any chat mode. If the answer needs a platform you have not connected yet, ClawAI shows a card to connect it. Once it is connected, ClawAI asks before it reads your account and before it changes anything, and you choose to allow it once or always.',
  statusNote:
    'Platforms are added one at a time, after each one passes our tests. The list inside the app is the list that works today. This page names none of them.',
  openCta: 'Open Connections',
  signUpCta: 'Create a free account',
  howItWorksCta: 'See how it works',
  sectionNavLabel: 'On this page',
  stepsTitle: 'How it works',
  stepsIntro: 'You never open a settings page first. The question comes first.',
  steps: [
    {
      title: 'Ask normally',
      body: 'Write what you want, short or vague, in your language. You do not name a platform or type a command.',
    },
    {
      title: 'Connect when asked',
      body: "If ClawAI needs a platform you have not connected, a card asks you to connect it. You sign in on the platform's own page, and ClawAI never sees your password. If you say no, or the card is left waiting, the answer is written without the platform and says so.",
    },
    {
      title: 'Allow what it may do',
      body: 'The first time ClawAI would read your account, and every time it would change something, it asks. You can allow once, allow for this chat, always allow that tool, or deny.',
    },
    {
      title: 'Get the answer',
      body: "The same answer carries on with the platform's data. The account stays connected until you disconnect it.",
    },
  ],
  asksTitle: 'It asks before it acts',
  asksIntro:
    'Reading private data and changing it are different things, and ClawAI treats them differently.',
  asks: [
    {
      title: 'Reading your account',
      body: 'The first time, it asks. Tools that use no account, such as the date or a public web page, do not ask.',
    },
    {
      title: 'Changing something',
      body: 'Creating, editing or sending asks until you have allowed that tool. In a Compare or Consensus run, one question covers every answer and the change happens once.',
    },
    {
      title: 'Deleting',
      body: 'Deleting asks every time, whatever you allowed before.',
    },
    {
      title: 'After text you did not write',
      body: 'A web page, a mail or a ticket can hide instructions. Once one is in the conversation, every change asks again, even for a tool you always allow.',
    },
  ],
  controlTitle: 'You stay in control',
  controlIntro: 'One page lists everything that is connected.',
  control: [
    {
      title: 'Ask, Always or Never',
      body: 'Set it for each tool, or for all reads and all changes at once.',
    },
    {
      title: 'Disconnect any time',
      body: "Disconnecting asks you to confirm, then removes the connection. The platform's own account settings can revoke it too.",
    },
    {
      title: 'Local-only threads',
      body: 'A thread that stays on your device offers no platform, shows no card and sends nothing out.',
    },
  ],
  everywhereTitle: 'In every chat mode',
  everywhereIntro: 'The same cards work wherever ClawAI answers you.',
  everywhere: [
    {
      title: 'Normal chat',
      body: 'The card appears in the conversation and the answer waits for you.',
    },
    {
      title: 'Compare and Consensus',
      body: 'Answers to the same question share one card, and a change runs once.',
    },
    {
      title: 'The other modes',
      body: 'Escalation and the other labs that answer you work the same way. Repair, Verify and the judges get no platforms, because they only rewrite or grade an answer.',
    },
  ],
  limitsTitle: 'Honest limits',
  limits: [
    {
      title: 'Not every platform',
      body: 'Some vendors offer no hosted connection that an ordinary app can use. Those are not listed.',
    },
    {
      title: 'Set up by an administrator',
      body: 'Some platforms need an app created once at the vendor. Until then they cannot be connected.',
    },
    {
      title: 'Your plan',
      body: 'How many platforms and calls you can use depends on your plan. See the pricing page.',
    },
    {
      title: 'Only what your account allows',
      body: 'ClawAI can do only what your account on that platform allows, and the platform can be down or change.',
    },
  ],
  faqTitle: 'Questions',
  faq: [
    {
      question: 'Does ClawAI see my password?',
      answer:
        "No. You sign in on the platform's own page. ClawAI keeps a sealed access token and never shows it back to anyone.",
    },
    {
      question: 'Can ClawAI change my data without asking?',
      answer:
        'Not on its own. A change asks until you allow that tool, deleting always asks, and a tool you always allow asks again after text you did not write.',
    },
    {
      question: 'What if I say no?',
      answer: 'The answer is written without the platform, and it says so.',
    },
    {
      question: 'Which platforms are supported?',
      answer:
        'The list inside the app is the one that works today. We add platforms one at a time, after they pass our tests, so this page does not list them.',
    },
    {
      question: 'Can I stop it?',
      answer: 'Yes. Press Stop and the run ends. Disconnect a platform to remove its access.',
    },
    {
      question: 'Does it cost extra?',
      answer: 'That depends on your plan. See the pricing page.',
    },
  ],
  closingTitle: 'Try it in a normal message',
  closingBody: 'Open a chat and ask for something that needs one of your accounts.',
};

export const EN_PLATFORM_CONNECTIONS_MARKETING_SEO: PublicPageSeoCopy = {
  title: 'Platform connections in every chat: ask, connect, allow | ClawAI',
  description:
    'Write a normal message and ClawAI asks to connect the platform it needs, then asks before it reads your account or changes anything. Allow once or always, in every chat mode.',
  keywords: [
    'platform connections',
    'connect apps to AI chat',
    'AI chat permissions',
    'MCP connections',
    'ask before reading',
  ],
};
