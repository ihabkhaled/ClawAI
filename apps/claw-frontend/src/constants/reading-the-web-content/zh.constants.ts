import type { PublicPageSeoCopy } from '@/types/content-registry.types';
import type { ReadingTheWebDictionary } from '@/types/deep-research-marketing-content.types';

/** Public "How we read the web" page copy (zh). Shape and rules: `ReadingTheWebDictionary`. */
export const ZH_READING_THE_WEB_CONTENT: ReadingTheWebDictionary = {
  eyebrow: '我们的读取器',
  title: '我们如何读取网络',
  intro:
    'ClawAI 研究一个问题时，会代你读取公开网页。本页说明我们的读取器如何行事，以及网站所有者或页面上被提到的任何人如何要求我们停止。',
  sectionNavLabel: '本页内容',
  sections: [
    {
      title: '我们是谁',
      body: '我们的读取器名为 ClawAI-ResearchBot。它的普通请求带有这个名称，因此你能在服务器日志中看到。你在 robots.txt 中为 ClawAI-ResearchBot 写的规则对它生效。有些页面是用普通浏览器打开的，这类访问不带有这个名称；两种情况下都会先检查 robots.txt。',
    },
    {
      title: 'robots.txt',
      body: '打开页面之前，我们的读取器会先读取该网站的 robots.txt，不打开文件对它禁止的内容。它会拉开请求的间隔。唯一的例外：当有人给 ClawAI 一个具体链接并要求读取该页面时，它只读取那一个页面。',
    },
    {
      title: '它读取什么',
      body: '只读公开页面。它不登录，不使用任何人的账户，也不试图绕过登录或付费墙。',
    },
    {
      title: '要求我们停止或删除',
      body: '如果希望我们不要读取你的网站，请在 robots.txt 中添加针对 ClawAI-ResearchBot 的规则。如果希望我们把你的页面或帖子从已保存的研究结果中删除，请把页面地址告诉我们，并尽可能附上它所属的网站或人。我们会审核并处理。',
    },
    {
      title: '删除请求',
      body: '如果希望把某个页面、帖子或与你有关的内容从我们的研究中移除，请写信到下方地址，邮件主题写“Removal request”。请告诉我们页面或站点的地址、需要移除的内容，如果涉及某个人，请说明是谁。我们会停止读取该站点，删除我们保存的它的页面副本，并回复你。每个请求都由人工审核，不收取任何费用，也无需说明理由。',
    },
  ],
  contactLabel: '联系邮箱',
  featuresCta: '了解 ClawAI 能做什么',
};

export const ZH_READING_THE_WEB_SEO: PublicPageSeoCopy = {
  title: 'ClawAI 如何读取网络：读取器名称、robots.txt 以及如何要求我们停止',
  description:
    '了解 ClawAI 研究读取器的名称、它如何遵守网站的 robots.txt、为什么只读取公开页面，以及网站所有者或页面上被提到的个人如何要求我们停止读取或删除已保存的内容。',
  keywords: ['ClawAI-ResearchBot', 'robots.txt', 'AI 爬虫', '从 AI 研究中删除我的页面'],
};
