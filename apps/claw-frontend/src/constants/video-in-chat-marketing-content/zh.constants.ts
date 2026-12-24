import type { PublicPageSeoCopy } from '@/types/content-registry.types';
import type { VideoInChatMarketingDictionary } from '@/types/video-in-chat-marketing-content.types';

/** Public "Voice and video in chat" page copy (zh). Shape and rules: `VideoInChatMarketingDictionary`. */
export const ZH_VIDEO_IN_CHAT_MARKETING_CONTENT: VideoInChatMarketingDictionary = {
  eyebrow: '聊天中的语音与视频',
  title: '在聊天里要一段视频或配音，直接拿到文件',
  intro:
    '在普通聊天里描述你想要的内容。你选择的模型，例如 Claude、GPT 或 Gemini，负责编写脚本和场景列表并指导整个制作，合作伙伴的视频和语音模型负责生成画面和语音。你会得到一段最长 60 秒的视频，如果你要求了配音，还会带有声音。',
  scopeNote:
    '目前最长 60 秒，这个上限以后可以调高。拍摄类场景由合作伙伴的模型生成，所以某个场景可能不理想，部分请求会被拒绝。',
  openCta: '打开聊天',
  signUpCta: '创建免费账户',
  getsCta: '看看你能得到什么',
  pricingCta: '查看套餐与价格',
  teaserCta: '了解聊天中的语音与视频如何运作',
  teaserBody:
    '在聊天里要一段视频。你选择的模型负责编写和指导，合作伙伴的模型负责拍摄和配音，你会得到一个最长 60 秒的文件。',
  sectionNavLabel: '本页内容',
  getsTitle: '你能得到什么',
  getsIntro: '用平常的话提出要求，得到一段短视频和一个声音。',
  gets: [
    {
      title: '你选择的模型负责编写并导演',
      body: '你选择的模型，例如 Claude、GPT 或 Gemini，会把你的请求变成脚本和场景列表，决定每个场景的样子，并让各个部分从头到尾保持一致。',
    },
    {
      title: '合作伙伴的模型负责拍摄',
      body: '对于需要看起来像实拍的场景，合作伙伴的视频模型会按照你所选模型的指示生成素材。ClawAI 为这项任务挑选合作伙伴模型。',
    },
    {
      title: '为视频配上声音',
      body: '要求旁白后，合作伙伴的语音模型会朗读脚本，在该声音支持的前提下使用你要求的语言，并叠加到视频上。',
    },
    {
      title: '也有绘制的视频',
      body: '对于讲解、图表或标题加文字的内容，ClawAI 可以自己用文字、图片和图表绘制视频，有配音时还会加字幕。',
    },
    {
      title: '横屏、竖屏或方形',
      body: '按视频的用途要求横屏、竖屏或方形，前提是生成它的模型支持该画幅。',
    },
  ],
  stepsTitle: '视频是怎么做出来的',
  stepsIntro: '四个步骤，全部在聊天里完成。',
  steps: [
    { title: '你提出要求', body: '写下视频讲什么、给谁看、多长，就像对一个人说话那样。' },
    { title: '模型做规划', body: '你选择的模型编写脚本和场景，并决定哪些实拍、哪些绘制。' },
    {
      title: '生成场景',
      body: '合作伙伴的模型生成拍摄类场景，ClawAI 生成绘制类场景，如果你要求，还会生成声音。',
    },
    {
      title: '合成并交付',
      body: '场景、声音和音乐（如果有）被合成为一个文件，你可以在聊天里播放和下载。',
    },
  ],
  kindsTitle: '拍摄与绘制',
  kindsIntro: '两种视频，你可以任选其一。',
  kinds: [
    {
      title: '拍摄类',
      body: '看起来像实拍的场景，由合作伙伴的视频模型生成。“做一个关于……的视频”默认得到的就是这种。',
    },
    {
      title: '绘制类',
      body: '由 ClawAI 制作动画的文字、图片和图表。在你要求时、免费套餐中，或无法拍摄时使用。',
    },
  ],
  honestTitle: '坦率的限制',
  honest: [
    {
      title: '最长 60 秒',
      body: '这是目前最长的视频。这个上限是一项设置，以后可以调高，到时我们会更新本页。',
    },
    {
      title: '并非每个场景都成功',
      body: '拍摄类场景来自合作伙伴的模型，模型可能在某个细节上出错。发布前请先查看结果。',
    },
    {
      title: '部分请求会被拒绝',
      body: '我们拒绝涉及真实人物的色情内容，也拒绝任何涉及未成年人的色情、虐待或剥削内容。合作伙伴的模型还会另外应用它们自己的过滤规则。',
    },
    {
      title: '免费视频带有我们的片尾卡',
      body: '在免费套餐中生成的视频会以一张简短的 ClawAI 卡片结尾。',
    },
  ],
  costTitle: '费用',
  costIntro:
    '付费套餐用自己的额度支付视频费用。免费套餐每月的一段绘制视频已包含在内。具体价格和各套餐额度见价格页面。',
  cost: [
    {
      title: '按时长和质量定价',
      body: '更长或更清晰的视频价格更高。较大的任务在开始前会显示价格，由你决定是否继续。',
    },
    {
      title: '付费套餐使用额度',
      body: '每个付费套餐都可以用自己的额度生成视频。免费套餐每月包含一个小型绘制视频。',
    },
    {
      title: '失败的场景可以重试',
      body: '如果某个场景失败，ClawAI 可以自费重试，但受我们设定的限制约束，其中包括每日上限。',
    },
  ],
  faqTitle: '常见问题',
  faq: [
    {
      question: '聊天中的语音与视频是什么？',
      answer:
        '在普通聊天里请求一段短视频的方式，可带或不带配音。你选择的模型负责编写和指导，合作伙伴的模型负责生成画面和语音。',
    },
    {
      question: '视频最长可以多长？',
      answer: '目前最长 60 秒。如果你没有说明时长，ClawAI 会做一段较短的。',
    },
    {
      question: '谁来拍摄视频？',
      answer: '合作伙伴的视频模型按照你所选模型的指示拍摄场景。ClawAI 为这项任务选择模型。',
    },
    {
      question: '不拍摄也能得到视频吗？',
      answer: '可以。要求绘制类视频，ClawAI 会自己为文字、图片和图表制作动画。',
    },
    {
      question: '哪些套餐可以生成视频？',
      answer:
        '付费套餐用自己的额度生成视频，免费套餐每月包含一个小型绘制视频。当前数字见价格页面。',
    },
    {
      question: '额度不够会怎样？',
      answer: '视频不会开始生成，聊天会明确告诉你需要充值后再提出要求。',
    },
  ],
  demoTitle: '在 ClawAI 聊天中做出的视频',
  demoIntro: '两段视频都是在聊天中提出要求后生成的，按原样展示，包含声音和字幕。',
  filmedDemoTitle: '实拍风格，两个场景，阿拉伯语配音',
  filmedDemoBody: '日落时的大海和桌上的一杯咖啡，配有简短的埃及阿拉伯语旁白和字幕。',
  drawnDemoTitle: '绘制，15 秒，英语配音',
  drawnDemoBody: '用文字和图形绘制的降雨成因讲解，带配音、音乐和字幕。',
  transcriptLabel: '旁白内容',
  shotsTitle: '聊天中的视频卡片',
  filmedShotAlt:
    'ClawAI 聊天中标注“实拍”和“已完成”的视频卡片：播放器显示日落海滩，有下载按钮，所有步骤均已完成。',
  filmedShotCaption: '实拍风格视频：可以看到每个步骤和每个镜头，然后播放或下载。',
  drawnShotAlt:
    'ClawAI 聊天中标注“绘制”和“已完成”的视频卡片：播放器显示标题 How Rain Forms，有下载按钮和各步骤。',
  drawnShotCaption: '绘制视频：同样的卡片，没有拍摄步骤。',
  closingTitle: '告诉聊天要拍什么',
  closingBody: '描述你想要的视频，以文件形式拿到它，最长 60 秒。',
};

export const ZH_VIDEO_IN_CHAT_MARKETING_SEO: PublicPageSeoCopy = {
  title: 'ClawAI 聊天中的语音与视频：要一段最长 60 秒的视频',
  description:
    '在聊天里要一段视频或配音。你选择的模型负责编写脚本并指导制作，合作伙伴的模型负责拍摄和配音，你会得到一个最长 60 秒、可以直接在聊天里播放和下载的视频文件，有配音时还会加上字幕。',
  keywords: ['聊天生成AI视频', 'AI配音', '文字转视频'],
};
