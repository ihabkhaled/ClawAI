import type { PublicPageSeoCopy } from '@/types/content-registry.types';
import type { DeepResearchMarketingDictionary } from '@/types/deep-research-marketing-content.types';

/** Public Deep research page copy (zh). Shape and rules: `DeepResearchMarketingDictionary`. */
export const ZH_DEEP_RESEARCH_MARKETING_CONTENT: DeepResearchMarketingDictionary = {
  eyebrow: '深度研究',
  title: '来自众多来源和语言、附带引用的长篇研究报告',
  intro:
    '提出一个大问题，ClawAI 就在后台处理它：广泛搜索，阅读能打开的内容，写出一份列明来源的长篇报告，而你继续做自己的事。可以从聊天中开始，也可以从它自己的页面开始。',
  scopeNote:
    '它读取的是公开网络：多种语言的新闻、论坛、博客和公开的社交帖子。它无法打开私人页面、需要登录或付费的页面，以及网站不允许读取的内容，报告会告诉你哪些内容没能打开。',
  openCta: '打开深度研究',
  signUpCta: '创建免费账户',
  howWeReadCta: '我们如何读取网络',
  getsCta: '查看你能得到什么',
  teaserCta: '了解深度研究如何运作',
  teaserBody: '提出一个大问题，获得一份列明来源的长篇报告，由后台从众多来源和语言中研究而成。',
  sectionNavLabel: '本页内容',
  getsTitle: '你能得到什么',
  getsIntro: '一位在你移开视线后仍继续工作的研究助手。',
  gets: [
    {
      title: '附带来源的长篇报告',
      body: '不是简短的回答，而是一份结构化报告，按主题逐一梳理所发现的内容。每个部分都指向它的来源，你可以自己核实。',
    },
    {
      title: '众多来源，多种语言',
      body: '它不止看搜索结果第一页，也不止看英文：新闻媒体、论坛、博客和公开帖子，使用该话题被讨论时所用的语言。',
    },
    {
      title: '在后台运行',
      body: '一个任务可能需要几分钟。你可以继续聊天或工作，查看进度，报告就绪时会通知你。',
    },
    {
      title: '从聊天或它自己的页面开始',
      body: '在聊天菜单中选择深度研究，或打开它的页面，在一张表中查看你所有的任务。',
    },
    {
      title: '可保存、可搜索、可导出',
      body: '完成的报告保留在你的深度研究页面。可以搜索、筛选，打开需要的那份并导出。',
    },
    {
      title: '由你选择的聊天模型撰写',
      body: '报告由你选择的聊天模型撰写，就像你为任何聊天选择模型一样。',
    },
  ],
  anatomyTitle: '报告是什么样子',
  anatomyIntro: '每份报告都遵循同一提纲，所以你总是知道该看哪里。',
  anatomyLabel: '示例提纲，并非真实报告',
  anatomy: [
    { title: '报告正文', body: '一篇分节的长文，按主题逐一梳理，每个部分背后都有对应来源。' },
    { title: '覆盖范围概览', body: '搜索并阅读了多少来源，帮助你判断这次研究覆盖了多大范围。' },
    {
      title: '按类型和语言列出的来源',
      body: '每个来源都会列出它的类型和语言。当某个来源的所有权可由指明出处的公开记录得知时，会加上标签，例如国营或独立；不确定时则不加标签。',
    },
    {
      title: '没能打开的内容',
      body: '被屏蔽、私有或已消失的页面都会列出，因此报告中的缺口不会被隐藏。',
    },
  ],
  sourcesTitle: '它去哪里查找',
  sourcesIntro: '公开网络，而不是封闭网络。',
  sources: [
    { title: '多种语言的新闻', body: '来自许多国家的媒体和通讯社，包括独立媒体。' },
    { title: '论坛和讨论网站', body: '人们交流看法、展开争论的公开帖子。' },
    { title: '博客和小型网站', body: '个人和独立的写作，很少出现在搜索结果第一页。' },
    {
      title: '公开的社交帖子',
      body: '任何人无需登录就能阅读的帖子。私人账户和封闭群组绝不会被读取。',
    },
  ],
  sourcesNote:
    '我们不声称读遍一切。有些网站拒绝自动读取，有些内容在登录之后。报告会列出没能打开的内容。',
  honestTitle: '坦诚的局限',
  honest: [
    { title: '仅限公开内容', body: '不登录，不读私信，不进封闭群组，也不绕过付费墙。' },
    {
      title: '有些页面打不开',
      body: '网站可能屏蔽自动读取，也可能已下线。这些页面会列在报告中，而不是被悄悄略过。',
    },
    {
      title: '报告只是起点',
      body: '和任何文字一样，它可能有错误。在依赖重要结论之前，请先打开来源核对。',
    },
  ],
  plansTitle: '你的套餐与深度研究',
  plansIntro: '每个套餐每月包含多少个任务，实时读取自我们的套餐。',
  plansJobs: '每月 {count} 次',
  plansUnlimited: '每月不限次数',
  plansNone: '不包含',
  plansOverage:
    '包含的任务用完后，可以按你选定的预算再购买一个任务；标价为 {price}，未用完的部分会退还。',
  plansPricingCta: '查看套餐和价格',
  faqTitle: '常见问题',
  faq: [
    {
      question: '什么是深度研究？',
      answer: '一种模式：在后台跨众多公开来源研究一个问题，并写出一份列明来源的长篇报告。',
    },
    {
      question: '一个任务要多久？',
      answer:
        '通常是几分钟，而不是几秒。期间你可以继续使用 ClawAI，完成的报告保留在你的深度研究页面。',
    },
    {
      question: '它会读取所有网站吗？',
      answer:
        '不会。它读取公开网络：多种语言的新闻、论坛、博客和公开帖子。私人内容或需要登录的内容无法触及，报告会列出没能打开的内容。',
    },
    { question: '由哪个模型撰写报告？', answer: '由你选择的聊天模型。选择方式和任何聊天一样。' },
    {
      question: '能找到以前的报告吗？',
      answer: '可以。它们保留在深度研究页面，你可以在那里搜索、筛选、打开和导出。',
    },
    {
      question: '费用是多少？',
      answer:
        '每个套餐每月包含一定数量的任务，实时显示在本页的套餐部分和定价页。对于不包含在内的任务，我们会在开始前告知价格。',
    },
  ],
  costAnswerPaid:
    '每份报告在付费套餐中从您的额度支付，不超过您在开始前接受的上限。当前金额和取消费用显示在本页面。',
  closingTitle: '提出一个一次搜索不够的问题',
  closingBody: '从聊天或它自己的页面开始一次深度研究，然后继续你的一天。',
};

export const ZH_DEEP_RESEARCH_MARKETING_SEO: PublicPageSeoCopy = {
  title: 'ClawAI 深度研究：多语言、附来源的长篇报告',
  description:
    '提出一个大问题，ClawAI 会在后台从众多公开来源、多种语言的新闻、论坛和博客中研究它，然后写出一份列明来源和未能打开内容的长篇报告。报告完成前你可以继续聊天或做别的事，可从聊天或专用页面开始。',
  keywords: ['深度研究', 'AI 研究报告', '带引用的研究报告', '多语言研究'],
};
