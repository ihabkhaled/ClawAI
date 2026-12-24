import type { PublicPageSeoCopy } from '@/types/content-registry.types';
import type { PlatformConnectionsMarketingDictionary } from '@/types/platform-connections-marketing-content.types';

export const ZH_PLATFORM_CONNECTIONS_MARKETING_CONTENT: PlatformConnectionsMarketingDictionary = {
  eyebrow: 'ClawAI 新功能：平台连接',
  title: '用平常的话提问，连接它需要的平台。',
  intro:
    '在任何聊天模式里写一条普通消息。如果回答需要你还没连接的平台，ClawAI 会显示一张卡片让你连接。连接之后，ClawAI 会在读取你的账号之前、以及更改任何内容之前先询问，你可以选择允许一次或始终允许。',
  statusNote:
    '平台是一个一个添加的，每个都要先通过我们的测试。应用内的列表就是今天能用的平台。本页不点名其中任何一个。',
  openCta: '打开连接',
  signUpCta: '创建免费账号',
  howItWorksCta: '了解它如何运作',
  sectionNavLabel: '本页内容',
  stepsTitle: '它如何运作',
  stepsIntro: '你不必先打开设置页面。先有问题，再有连接。',
  steps: [
    {
      title: '像平常一样提问',
      body: '用你的语言写下想要的，简短或含糊都可以。不需要说出平台名称，也不需要输入命令。',
    },
    {
      title: '被问到时再连接',
      body: '如果 ClawAI 需要一个尚未连接的平台，会有卡片请你连接。登录在平台自己的页面完成，ClawAI 永远看不到你的密码。如果你拒绝，或卡片一直没有回应，回答会在没有该平台的情况下写出，并如实说明。',
    },
    {
      title: '允许它可以做的事',
      body: 'ClawAI 第一次要读取你的账号时，以及每次要更改内容时，都会先询问。你可以允许一次、仅限本次聊天、始终允许该工具，或者拒绝。',
    },
    {
      title: '得到回答',
      body: '同一个回答会带着平台的数据继续。账号会一直保持连接，直到你断开。',
    },
  ],
  asksTitle: '先询问，再行动',
  asksIntro: '读取私人数据和更改数据是两回事，ClawAI 对它们区别对待。',
  asks: [
    {
      title: '读取你的账号',
      body: '第一次会询问。不使用账号的工具，比如日期或公开网页，不会询问。',
    },
    {
      title: '更改内容',
      body: '创建、编辑或发送会一直询问，直到你允许该工具。在对比或共识运行中，一个问题涵盖所有回答，更改只执行一次。',
    },
    {
      title: '删除',
      body: '无论你之前允许过什么，删除每次都会询问。',
    },
    {
      title: '在出现不是你写的文字之后',
      body: '网页、邮件或工单可能藏有指令。一旦这样的内容进入对话，每次更改都会再次询问，即使是你始终允许的工具。',
    },
  ],
  controlTitle: '控制权在你手里',
  controlIntro: '一个页面列出所有已连接的内容。',
  control: [
    {
      title: '询问、始终或从不',
      body: '可以按工具设置，也可以一次性设置所有读取和所有更改。',
    },
    {
      title: '随时断开',
      body: '断开前会请你确认，然后移除连接。平台自己的账号设置也可以撤销它。',
    },
    {
      title: '仅本地的会话',
      body: '只保留在你设备上的会话不会提供平台、不会显示卡片，也不会向外发送任何内容。',
    },
  ],
  everywhereTitle: '在每一种聊天模式里',
  everywhereIntro: '只要 ClawAI 回答你，同样的卡片就会出现。',
  everywhere: [
    {
      title: '普通聊天',
      body: '卡片出现在对话中，回答等待你的决定。',
    },
    {
      title: '对比与共识',
      body: '同一个问题的各个回答共用一张卡片，更改只执行一次。',
    },
    {
      title: '其他模式',
      body: '升级模式和其他给你回答的实验室也是同样的方式。修复、核验和评审不会获得平台，因为它们只是改写或评分一个回答。',
    },
  ],
  limitsTitle: '坦率的限制',
  limits: [
    {
      title: '并非所有平台',
      body: '有些厂商没有普通应用可以使用的托管连接。这些不会列出。',
    },
    {
      title: '由管理员设置',
      body: '有些平台需要先在厂商那里创建一次应用。在此之前无法连接它们。',
    },
    {
      title: '你的套餐',
      body: '可用的平台数量和调用次数取决于你的套餐。请查看价格页面。',
    },
    {
      title: '仅限你的账号允许的范围',
      body: 'ClawAI 只能做你在该平台上的账号允许的事，而平台本身也可能出现故障或发生变化。',
    },
  ],
  faqTitle: '常见问题',
  faq: [
    {
      question: 'ClawAI 会看到我的密码吗？',
      answer: '不会。你在平台自己的页面登录。ClawAI 保存一个加密封存的访问令牌，不会向任何人展示。',
    },
    {
      question: 'ClawAI 会不经询问就更改我的数据吗？',
      answer:
        '不会自行更改。更改会询问，直到你允许该工具；删除总是询问；始终允许的工具在出现不是你写的文字之后也会再次询问。',
    },
    {
      question: '如果我拒绝呢？',
      answer: '回答会在没有该平台的情况下写出，并如实说明。',
    },
    {
      question: '支持哪些平台？',
      answer:
        '应用内的列表就是今天能用的平台。我们在平台通过测试后才逐个添加，所以本页不列出它们。',
    },
    {
      question: '我可以停止吗？',
      answer: '可以。按停止后运行结束。断开某个平台即可移除它的访问权限。',
    },
    {
      question: '需要额外付费吗？',
      answer: '取决于你的套餐。请查看价格页面。',
    },
  ],
  closingTitle: '在普通消息里试试',
  closingBody: '打开聊天，提出一个需要你某个账号的请求。',
};

export const ZH_PLATFORM_CONNECTIONS_MARKETING_SEO: PublicPageSeoCopy = {
  title: '每个聊天里的平台连接：询问、连接、允许 | ClawAI',
  description:
    '写一条普通消息，ClawAI 会请你连接所需的平台，并在读取账号或更改任何内容之前先询问。可以允许一次或始终允许。',
  keywords: ['平台连接', '将应用连接到 AI 聊天', 'AI 聊天权限', 'MCP 连接', '读取前先询问'],
};
