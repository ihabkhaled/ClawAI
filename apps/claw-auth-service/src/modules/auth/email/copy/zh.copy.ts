import { AuthEmailKind } from '../../enums/auth-email-kind.enum';
import type { AuthEmailDictionary } from '../types/auth-email-copy.type';

// Simplified Chinese (formal register) translation of en.copy.ts, the source of truth
// for auth email copy. Every key, order and null here mirrors the English dictionary.
export const ZH_AUTH_EMAIL_DICTIONARY: AuthEmailDictionary = {
  chrome: {
    greeting: '尊敬的 {value}：',
    greetingFallback: '尊敬的用户：',
    signOff: '顺致敬意，',
    teamName: 'ClawAI 团队',
    footerNote:
      '本邮件为有关您 ClawAI 账户的系统自动通知。请勿回复本邮件，发送至该地址的回复不会被查阅。',
    linkLabel: '打开此链接',
    rightsReserved: '保留所有权利。',
  },
  emails: {
    [AuthEmailKind.VERIFICATION]: {
      subject: '请确认您的邮箱地址以激活 ClawAI 账户',
      preheader: '仅剩一步：确认您的邮箱地址后，账户即可正常使用。',
      heading: '确认您的邮箱地址',
      intro: '感谢您注册 ClawAI 账户。为保障您的账户安全，我们需要确认该邮箱地址确属您本人所有。',
      bodyLines: [
        '您的账户已创建，但尚未激活。在该邮箱地址完成确认之前，您将无法登录。',
        '请点击下方按钮确认您的邮箱地址，并完成账户设置。',
      ],
      actionLabel: '确认我的邮箱地址',
      fallbackNote: '如果按钮无法使用，请复制下方地址并粘贴至您的浏览器中打开。',
      expiryNote: '为保障安全，此确认链接将在 {expiry} 后失效。',
      securityNote:
        '如果您并未注册 ClawAI 账户，可放心忽略本邮件；未经此次确认，任何账户都不会被激活。',
    },
    [AuthEmailKind.PASSWORD_RESET]: {
      subject: '重置您的 ClawAI 密码',
      preheader: '请使用邮件内的安全链接设置新密码。',
      heading: '重置您的密码',
      intro: '我们收到了为与该邮箱地址关联的 ClawAI 账户重置密码的请求。',
      bodyLines: [
        '请点击下方按钮设置新密码。在您完成设置之前，当前密码仍然有效。',
        '为保障您的安全，密码变更后，您在其他设备上可能需要重新登录。',
      ],
      actionLabel: '设置新密码',
      fallbackNote: '如果按钮无法使用，请复制下方地址并粘贴至您的浏览器中打开。',
      expiryNote: '为保障安全，此重置链接将在 {expiry} 后失效，且仅可使用一次。',
      securityNote:
        '如果您并未申请重置密码，则无需进行任何操作，您的密码尚未被更改。如果此类邮件反复出现，请联系我们的支持团队。',
    },
    [AuthEmailKind.TEMPORARY_PASSWORD]: {
      subject: '您的 ClawAI 账户已获发临时密码',
      preheader: '请使用临时密码登录，并立即设置新密码。',
      heading: '您的临时密码',
      intro: '管理员已为您的 ClawAI 账户签发临时密码。您此前使用的密码已不再有效。',
      bodyLines: [
        '您的临时密码为：{value}',
        '使用该密码登录后，系统将立即要求您设置新密码。请勿将此密码透露给任何人。',
      ],
      actionLabel: '登录 ClawAI',
      fallbackNote: '如果按钮无法使用，请复制下方地址并粘贴至您的浏览器中打开。',
      expiryNote: '请尽快登录并更改此密码。',
      securityNote:
        '如果这并非您所预期的操作，请立即联系我们的支持团队：可能有拥有管理员权限的人员更改了您的登录信息。',
    },
    [AuthEmailKind.EMAIL_CHANGE_OTP]: {
      subject: '变更 ClawAI 邮箱地址的验证码',
      preheader: '请输入此验证码，以确认变更您账户的邮箱地址。',
      heading: '确认此次邮箱地址变更',
      intro:
        '我们收到了将您 ClawAI 账户的邮箱地址变更为 {value} 的请求。如需继续，请通过您当前的邮箱地址进行确认。',
      bodyLines: ['请在您发起此次变更的浏览器窗口中输入此验证码。'],
      actionLabel: null,
      fallbackNote: null,
      expiryNote: '此验证码将在 {expiry} 后失效。请勿向任何人透露，包括我们的工作人员。',
      securityNote:
        '如果您并未申请此次变更，请勿输入该验证码。请立即更改您的密码并联系我们的支持团队：可能已有他人能够访问您的账户。',
    },
    [AuthEmailKind.EMAIL_CHANGE_CONFIRM]: {
      subject: '确认您的新 ClawAI 邮箱地址',
      preheader: '确认此邮箱地址，即可完成账户邮箱的迁移。',
      heading: '确认您的新邮箱地址',
      intro:
        '该邮箱地址已被填写为某一 ClawAI 账户的新邮箱地址。只需最后一次确认，即可完成此次变更。',
      bodyLines: [
        '确认完成后，该邮箱地址将成为您登录时使用的地址，我们也会将账户相关通知发送至该地址。',
      ],
      actionLabel: '确认此邮箱地址',
      fallbackNote: '如果按钮无法使用，请复制下方地址并粘贴至您的浏览器中打开。',
      expiryNote: '为保障安全，此确认链接将在 {expiry} 后失效。',
      securityNote: '如果这并非您所预期的操作，请忽略本邮件。未经此次确认，该变更无法完成。',
    },
    [AuthEmailKind.EMAIL_CHANGE_COMPLETED]: {
      subject: '您 ClawAI 账户的邮箱地址已变更',
      preheader: '兹确认您账户的邮箱地址已完成变更。',
      heading: '您的邮箱地址已变更',
      intro:
        '用于登录您 ClawAI 账户的邮箱地址已完成变更。本邮件发送至您此前的邮箱地址，以便您留存记录。',
      bodyLines: ['此后，账户相关通知将发送至新的邮箱地址，登录时亦将使用该地址。'],
      actionLabel: null,
      fallbackNote: null,
      expiryNote: null,
      securityNote:
        '如果此次变更并非由您本人进行，请立即联系我们的支持团队：可能已有他人能够访问您的账户。',
    },
    [AuthEmailKind.THREAD_READY_FOR_REVIEW]: {
      subject: '你的 Thread 草稿已可供审阅',
      preheader: '请先阅读，然后批准发布或提出修改。',
      heading: '你的 Thread 已准备好审阅',
      intro: '作者、Judge 和 Critic 已完成你的 Thread。它以私密方式保存，目前尚未公开任何内容。',
      bodyLines: ['打开即可阅读草稿及其来源。只有你批准后才会发布。'],
      actionLabel: '审阅我的 Thread',
      fallbackNote: '如果按钮无法使用，请复制下方地址并粘贴至您的浏览器中打开。',
      expiryNote: null,
      securityNote:
        '你收到此邮件，是因为你在 ClawAI 上发起了 Thread。你可以在通知设置中关闭这些邮件。',
    },
    [AuthEmailKind.THREAD_PUBLISHED]: {
      subject: '你的 Thread 现已公开',
      preheader: '读者现在即可打开阅读。',
      heading: '你的 Thread 已发布',
      intro: '“{value}”已在 ClawAI 发布。任何拥有链接的人都可以阅读。',
      bodyLines: ['你可以在 Threads 页面分享它、查看有多少人阅读，或随时取消发布。'],
      actionLabel: '打开我的 Thread',
      fallbackNote: '如果按钮无法使用，请复制下方地址并粘贴至您的浏览器中打开。',
      expiryNote: null,
      securityNote:
        '你收到此邮件，是因为你在 ClawAI 上发起了 Thread。你可以在通知设置中关闭这些邮件。',
    },
    [AuthEmailKind.THREAD_FAILED]: {
      subject: '你的 Thread 未能完成',
      preheader: '为其预留的费用已释放。你可以再试一次。',
      heading: '你的 Thread 未能完成',
      intro: '撰写你的 Thread 时出了问题，未能完成。',
      bodyLines: ['为其预留的费用已释放，我们的团队也已收到通知。你可以在 Threads 页面重新开始。'],
      actionLabel: '前往我的 Threads',
      fallbackNote: '如果按钮无法使用，请复制下方地址并粘贴至您的浏览器中打开。',
      expiryNote: null,
      securityNote:
        '你收到此邮件，是因为你在 ClawAI 上发起了 Thread。你可以在通知设置中关闭这些邮件。',
    },
    [AuthEmailKind.THREAD_COMMENTED]: {
      subject: '您的 Thread 有新评论',
      preheader: '有人加入了讨论。',
      heading: '您的 Thread 有新评论',
      intro: '有人评论了“{value}”。',
      bodyLines: ['打开 Thread 阅读并加入讨论。'],
      actionLabel: '打开 Thread',
      fallbackNote: '如果按钮无法使用，请复制下方地址并粘贴至您的浏览器中打开。',
      expiryNote: null,
      securityNote:
        '您收到此邮件，是因为您参与了 ClawAI 上的这个 Thread。您可以在通知设置中关闭这些邮件。',
    },
    [AuthEmailKind.THREAD_COMMENT_REPLIED]: {
      subject: '有人回复了您的评论',
      preheader: '打开对话查看回复。',
      heading: '有人回复了您的评论',
      intro: '您在“{value}”中的评论收到了一条回复。',
      bodyLines: ['打开 Thread 阅读并加入讨论。'],
      actionLabel: '打开 Thread',
      fallbackNote: '如果按钮无法使用，请复制下方地址并粘贴至您的浏览器中打开。',
      expiryNote: null,
      securityNote:
        '您收到此邮件，是因为您参与了 ClawAI 上的这个 Thread。您可以在通知设置中关闭这些邮件。',
    },
    [AuthEmailKind.THREAD_MENTIONED]: {
      subject: '您在评论中被提及',
      preheader: '有人在讨论中标记了您。',
      heading: '您在评论中被提及',
      intro: '您在“{value}”的一条评论中被提及。',
      bodyLines: ['打开 Thread 阅读并加入讨论。'],
      actionLabel: '打开 Thread',
      fallbackNote: '如果按钮无法使用，请复制下方地址并粘贴至您的浏览器中打开。',
      expiryNote: null,
      securityNote:
        '您收到此邮件，是因为您参与了 ClawAI 上的这个 Thread。您可以在通知设置中关闭这些邮件。',
    },
    [AuthEmailKind.THREAD_REACTED]: {
      subject: '您的 Thread 收到了回应',
      preheader: '有读者对您的 Thread 做出了回应。',
      heading: '您的 Thread 收到了回应',
      intro: '有读者回应了“{value}”。',
      bodyLines: ['打开 Thread 阅读并加入讨论。'],
      actionLabel: '打开 Thread',
      fallbackNote: '如果按钮无法使用，请复制下方地址并粘贴至您的浏览器中打开。',
      expiryNote: null,
      securityNote:
        '您收到此邮件，是因为您参与了 ClawAI 上的这个 Thread。您可以在通知设置中关闭这些邮件。',
    },
    [AuthEmailKind.THREAD_COMMENT_REACTED]: {
      subject: '有人赞了您的评论',
      preheader: '您的评论受到了认可。',
      heading: '有人赞了您的评论',
      intro: '您在“{value}”中的评论获得了一个赞。',
      bodyLines: ['打开 Thread 阅读并加入讨论。'],
      actionLabel: '打开 Thread',
      fallbackNote: '如果按钮无法使用，请复制下方地址并粘贴至您的浏览器中打开。',
      expiryNote: null,
      securityNote:
        '您收到此邮件，是因为您参与了 ClawAI 上的这个 Thread。您可以在通知设置中关闭这些邮件。',
    },
    [AuthEmailKind.THREAD_CHANGE_REQUESTED]: {
      subject: '有人为您的 Thread 提出了修改建议',
      preheader: '查看建议，然后接受或拒绝。',
      heading: '有人为您的 Thread 提出了修改建议',
      intro: '有读者对“{value}”提出了修改建议。',
      bodyLines: ['打开 Thread 阅读并加入讨论。'],
      actionLabel: '打开 Thread',
      fallbackNote: '如果按钮无法使用，请复制下方地址并粘贴至您的浏览器中打开。',
      expiryNote: null,
      securityNote:
        '您收到此邮件，是因为您参与了 ClawAI 上的这个 Thread。您可以在通知设置中关闭这些邮件。',
    },
    [AuthEmailKind.THREAD_CHANGE_ACCEPTED]: {
      subject: '您的建议已被采纳',
      preheader: '作者将把它应用到 Thread。',
      heading: '您的建议已被采纳',
      intro: '“{value}”的作者采纳了您提出的修改建议。',
      bodyLines: ['Thread 更新后我们会通知您。'],
      actionLabel: '查看我的建议',
      fallbackNote: '如果按钮无法使用，请复制下方地址并粘贴至您的浏览器中打开。',
      expiryNote: null,
      securityNote:
        '您收到此邮件，是因为您参与了 ClawAI 上的这个 Thread。您可以在通知设置中关闭这些邮件。',
    },
    [AuthEmailKind.THREAD_CHANGE_APPLIED]: {
      subject: '您的建议已加入 Thread',
      preheader: 'Thread 已按您的想法更新。',
      heading: '您的建议已应用',
      intro: '“{value}”已按您提出的修改建议更新。',
      bodyLines: ['感谢您帮助改进。您的名字会显示在 Thread 页面上。'],
      actionLabel: '打开 Thread',
      fallbackNote: '如果按钮无法使用，请复制下方地址并粘贴至您的浏览器中打开。',
      expiryNote: null,
      securityNote:
        '您收到此邮件，是因为您参与了 ClawAI 上的这个 Thread。您可以在通知设置中关闭这些邮件。',
    },
    [AuthEmailKind.THREAD_CHANGE_DECLINED]: {
      subject: '您的建议未被采用',
      preheader: '作者决定不应用它。',
      heading: '您的建议已被拒绝',
      intro: '“{value}”的作者决定不应用您提出的修改建议。',
      bodyLines: ['如有作者的回复，您可以在“我的建议”中查看。'],
      actionLabel: '查看我的建议',
      fallbackNote: '如果按钮无法使用，请复制下方地址并粘贴至您的浏览器中打开。',
      expiryNote: null,
      securityNote:
        '您收到此邮件，是因为您参与了 ClawAI 上的这个 Thread。您可以在通知设置中关闭这些邮件。',
    },
    [AuthEmailKind.MCP_SERVER_APPROVED]: {
      subject: '你的 MCP 服务器已获批准',
      preheader: '现在可以在聊天中使用了。',
      heading: '你的 MCP 服务器已获批准',
      intro: '管理员已批准“{value}”。',
      bodyLines: [
        '它的工具现已在你的聊天中可用。你可以随时在 MCP 服务器页面关闭它或更改其工具权限。',
      ],
      actionLabel: '打开我的 MCP 服务器',
      fallbackNote: '如果按钮无法使用，请复制下方地址并粘贴至您的浏览器中打开。',
      expiryNote: null,
      securityNote:
        '你收到此邮件，是因为你在 ClawAI 上添加了 MCP 服务器。你可以在通知设置中关闭这些邮件。',
    },
    [AuthEmailKind.MCP_SERVER_REJECTED]: {
      subject: '你的 MCP 服务器未获批准',
      preheader: '打开页面查看原因。',
      heading: '你的 MCP 服务器未获批准',
      intro: '管理员未批准“{value}”。',
      bodyLines: ['打开 MCP 服务器页面查看原因。你可以删除该服务器并添加修正后的版本。'],
      actionLabel: '打开我的 MCP 服务器',
      fallbackNote: '如果按钮无法使用，请复制下方地址并粘贴至您的浏览器中打开。',
      expiryNote: null,
      securityNote:
        '你收到此邮件，是因为你在 ClawAI 上添加了 MCP 服务器。你可以在通知设置中关闭这些邮件。',
    },
    [AuthEmailKind.HIGHLIGHTS_READY]: {
      subject: '你的精彩片段已准备好',
      preheader: '请立即下载：它们很快会被删除。想再次获得需要重新付费。',
      heading: '你的精彩片段已准备好',
      intro: 'Highlight Studio 已处理完你的任务。',
      bodyLines: [
        '预览片段、编辑标题和标签，并下载所有想保留的内容。',
        '下载期限结束后，片段、缩略图、字幕、标题、说明和标签会被永久删除。要再次获得它们，必须创建新任务并重新付费。',
      ],
      actionLabel: '打开我的精彩片段',
      fallbackNote: '如果按钮无法使用，请复制下方地址并粘贴至您的浏览器中打开。',
      expiryNote: '请在 {expiry} 之前下载。',
      securityNote:
        '你收到此邮件，是因为你在 ClawAI 的 Highlight Studio 中启动了一个任务。你可以在通知设置中关闭这些邮件。',
    },
    [AuthEmailKind.HIGHLIGHTS_FAILED]: {
      subject: '你的任务没有生成任何片段',
      preheader: '打开任务查看发生了什么。',
      heading: '没有生成片段',
      intro: 'Highlight Studio 无法从你的视频生成片段。',
      bodyLines: ['打开任务查看原因。你可以换一个视频或其他设置重新开始。'],
      actionLabel: '打开任务',
      fallbackNote: '如果按钮无法使用，请复制下方地址并粘贴至您的浏览器中打开。',
      expiryNote: null,
      securityNote:
        '你收到此邮件，是因为你在 ClawAI 的 Highlight Studio 中启动了一个任务。你可以在通知设置中关闭这些邮件。',
    },
    [AuthEmailKind.YOUTUBE_REAUTH_REQUIRED]: {
      subject: '请重新连接你的 YouTube 频道',
      preheader: '在你重新连接之前，上传会暂停。',
      heading: '需要重新连接你的 YouTube 频道',
      intro: 'ClawAI 已无法访问你关联的 YouTube 频道。',
      bodyLines: [
        '等待该频道的上传已暂停。请在 Highlight Studio 中重新连接以继续。你仍然可以下载片段。',
      ],
      actionLabel: '重新连接 YouTube',
      fallbackNote: '如果按钮无法使用，请复制下方地址并粘贴至您的浏览器中打开。',
      expiryNote: null,
      securityNote:
        '你收到此邮件，是因为你在 ClawAI 上将一个 YouTube 频道关联到了 Highlight Studio。你可以在通知设置中关闭这些邮件。',
    },
    [AuthEmailKind.DEEP_RESEARCH_NEEDS_ANSWER]: {
      subject: '您的深度研究正在等您答复',
      preheader: '已达到您设定的消费上限。请在截止时间前追加金额或立即结束。',
      heading: '您的深度研究正在等您答复',
      intro: '您发起的深度研究已达到您设定的消费上限。',
      bodyLines: [
        '打开后可追加金额继续，或立即结束。若截止时间前未答复，我们将根据已找到的内容撰写报告。',
      ],
      actionLabel: '立即答复',
      fallbackNote: '如果按钮无法使用，请复制下方地址并粘贴至您的浏览器中打开。',
      expiryNote: null,
      securityNote:
        '你收到这封邮件是因为你在 ClawAI 上发起了深度研究。可以在通知设置中关闭此类邮件。',
    },
    [AuthEmailKind.DEEP_RESEARCH_EXPIRING]: {
      subject: '你的深度研究报告即将被删除',
      preheader: '请在删除日期前打开并保存一份副本。',
      heading: '你的深度研究报告即将被删除',
      intro: '你的一份深度研究报告即将到达删除日期。',
      bodyLines: ['打开即可查看日期并下载副本。过了该日期，报告及其来源将被永久删除。'],
      actionLabel: '打开我的研究',
      fallbackNote: '如果按钮无法使用，请复制下方地址并粘贴至您的浏览器中打开。',
      expiryNote: null,
      securityNote:
        '你收到这封邮件是因为你在 ClawAI 上发起了深度研究。可以在通知设置中关闭此类邮件。',
    },
    [AuthEmailKind.DEEP_RESEARCH_READY]: {
      subject: '你的深度研究已完成',
      preheader: '打开“深度研究”查看结果。',
      heading: '研究已完成',
      intro: 'ClawAI 已完成你发起的深度研究。',
      bodyLines: ['打开即可阅读结果和来源，或将其添加到对话中。'],
      actionLabel: '打开我的研究',
      fallbackNote: '如果按钮无法使用，请复制下方地址并粘贴至您的浏览器中打开。',
      expiryNote: null,
      securityNote:
        '你收到这封邮件是因为你在 ClawAI 上发起了深度研究。可以在通知设置中关闭此类邮件。',
    },
    [AuthEmailKind.DEEP_RESEARCH_FAILED]: {
      subject: '你的深度研究未能完成',
      preheader: '打开“深度研究”查看原因。',
      heading: '研究未能完成',
      intro: '你发起的深度研究在完成前停止了。',
      bodyLines: ['打开即可查看发生了什么以及已收集到的内容。你可以重新发起。'],
      actionLabel: '打开我的研究',
      fallbackNote: '如果按钮无法使用，请复制下方地址并粘贴至您的浏览器中打开。',
      expiryNote: null,
      securityNote:
        '你收到这封邮件是因为你在 ClawAI 上发起了深度研究。可以在通知设置中关闭此类邮件。',
    },
    [AuthEmailKind.SEARCH_PROVIDER_OUT_OF_CREDIT]: {
      subject: '某个搜索提供商的额度已用完',
      preheader: '打开搜索提供商页面以清除标记。',
      heading: '某个搜索提供商的额度已用完',
      intro: '一个搜索提供商报告其额度已用完，因此 ClawAI 已停止调用它。',
      bodyLines: ['其他提供商会继续响应。请先在提供商处充值，然后在提供商页面清除“额度用完”标记。'],
      actionLabel: '打开搜索提供商',
      fallbackNote: '如果按钮无法使用，请复制下方地址并粘贴至你的浏览器中打开。',
      expiryNote: null,
      securityNote: '你收到此邮件是因为你是 ClawAI 的管理员。你可以在通知设置中关闭这些邮件。',
    },
    [AuthEmailKind.HIGHLIGHT_SOURCE_FETCH_LIMITED]: {
      subject: '视频抓取：已达每月运行次数上限',
      preheader: '升级套餐即可恢复 YouTube 链接。',
      heading: '视频抓取：已达每月运行次数上限',
      intro: '账户套餐已达每月运行次数上限，Apify 拒绝了付费视频抓取。',
      bodyLines: [
        '抓取暂停至明天（UTC）。升级套餐后，在 Highlight 抓取卡片上点击“测试”即可立即恢复。',
      ],
      actionLabel: '打开 Highlight 设置',
      fallbackNote: '如果按钮无法使用，请复制下方地址并粘贴至你的浏览器中打开。',
      expiryNote: null,
      securityNote: '你收到此邮件是因为你是 ClawAI 的管理员。你可以在通知设置中关闭这些邮件。',
    },
  },
};
