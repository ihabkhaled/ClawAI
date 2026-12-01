import type { SpeechCostsLocaleTranslation } from '@/types/speech-cost-i18n.types';

export const speechCostsZh: SpeechCostsLocaleTranslation = {
  nav: { adminSpeechCosts: '语音费用' },
  title: '语音转文字费用',
  description:
    '平台为语音转文字支付、但未向任何用户收取的费用。Live Intelligence 和 Highlight Studio 的音频在各自的管理页面中统计，除非回复从未送达它们。',
  periodLabel: '时间范围',
  periodDays: '最近 {days} 天',
  periodNote: '日期按 UTC 计算。',
  loading: '正在加载费用…',
  error: '无法加载费用。',
  empty: '此时间范围内没有平台语音转文字费用。',
  help: '“被截断”“被拦截”“回复未送达”和“其他失败”相加等于全部调用。估算的调用从未得到回复：其费用按可能的最高值计算，并且同时计入上述某一列。',
  totals: {
    cost: '平台费用',
    calls: '调用次数',
    failed: '其他失败',
    cutOff: '被截断',
    blocked: '被拦截',
    undelivered: '回复未送达',
    estimated: '估算',
    estimatedCost: '总额中有 {cost} 为估算',
    unknownCalls: '费用未知的调用：{count}',
  },
  tables: {
    byDay: '按日期',
    bySource: '按来源',
    byProvider: '按服务商',
    byModel: '按模型',
    day: '日期',
    source: '来源',
    provider: '服务商',
    model: '服务商与模型',
  },
  sources: {
    TRANSCRIPTION: '上传文件和视频音频',
    TRANSCRIPTION_READ: '媒体读取',
    LIVE_INTELLIGENCE: 'Live Intelligence 直播分析',
    HIGHLIGHT_STUDIO: 'Highlight Studio 剪辑',
    RESEARCH_MEDIA: '研究录音',
  },
};
