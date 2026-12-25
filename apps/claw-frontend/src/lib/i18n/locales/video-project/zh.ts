import type { VideoProjectLocaleTranslation } from '@/types/video-project.types';

export const videoProjectZh: VideoProjectLocaleTranslation = {
  label: '视频',
  fallbackTitle: '你的视频',
  madeByAi: '由 AI 制作',
  kind: {
    filmed: '实拍',
    drawn: '绘制',
  },
  status: {
    awaitingStart: '可以开始',
    queued: '等待中',
    running: '制作中',
    completed: '已完成',
    failed: '未完成',
    cancelled: '已停止',
  },
  queue: {
    position: '排队第 {position} 位',
    next: '下一个就轮到你',
  },
  progress: {
    label: '视频进度',
    percent: '已完成 {percent}%',
  },
  steps: {
    storyboard: '正在编写分镜',
    pictures: '正在制作图片',
    voice: '正在录制配音',
    music: '正在添加音乐',
    shots: '正在拍摄镜头',
    assemble: '正在合成',
    check: '正在检查结果',
  },
  stepStatus: {
    pending: '等待中',
    running: '进行中',
    done: '完成',
    failed: '失败',
    skipped: '无需',
  },
  notices: {
    voiceNotInFreeVideo: '免费视频不带配音。付费套餐可以添加旁白。',
    voiceNotMade: '此视频没有配音，因为配音未能生成。您可以重新请求制作视频。',
  },
  shots: {
    heading: '镜头',
    shot: '镜头 {number}',
    sourceSize: '以 {height}p 拍摄',
    drawnInstead: '改为绘制',
    retry: '重试镜头 {number}',
  },
  price: {
    label: '价格',
    estimate: '约 {price}',
    included: '已包含在你的套餐中',
  },
  actions: {
    start: '开始',
    stop: '停止',
    retry: '重试',
    download: '下载',
  },
  player: {
    label: '你的视频',
    captions: '字幕',
    details: '{height}p，{duration}',
    loadFailed: '视频无法加载。请稍后再试。',
    preparing: '正在准备您的视频…',
  },
  errors: {
    refused: {
      title: '请求被拒绝',
      hint: '视频生成器不愿制作此内容。请修改请求后重新提出。',
    },
    vendorFailed: {
      title: '有一个镜头无法制作',
      hint: '视频制作工具在某个镜头上出了问题。请重试。',
    },
    noCredit: {
      title: '额度不足',
      hint: '请充值后重新提出。',
    },
    timedOut: {
      title: '耗时过长',
      hint: '视频生成器未及时响应。请重试。',
    },
    assembleFailed: {
      title: '无法合并各部分',
      hint: '镜头已制作完成，但无法合成为一个视频。请重试。',
    },
    unsafe: {
      title: '此请求不被允许',
      hint: '请修改请求后重新提出。',
    },
    unknown: {
      title: '出了点问题',
      hint: '视频未能完成。请稍后再试。',
    },
  },
  refund: {
    given: '已将 {amount} 退回您的额度。',
    place: '已退回您本月的免费视频名额。',
  },
  readFailures: {
    temporary: '暂时无法读取该视频的状态。请稍后再试。',
    off: '视频功能目前已关闭。重新开启后，你的视频会再次显示在这里。',
    gone: '该视频已不可用。',
  },
  actionFailures: {
    generic: '未能完成。请稍后再试。',
    quoteExpired: '此价格已过期。请在聊天中再次请求该视频，以获得新价格。',
    noCredit: '你的额度不足以制作此视频。请充值后再次点击“开始”。',
    alreadyRunning: '你的另一个视频仍在制作中。请等它完成或将其停止，然后再次点击“开始”。',
  },
  loading: '正在加载您的视频…',
  pricing: {
    videoCredit:
      '由 AI 实拍生成的视频,从您的每月额度中扣费。较大的视频会显示价格,并等您点击“开始”。',
    freeVideo: '每月免费生成一条绘制视频,片尾带有小型 ClawAI 结束卡。',
    mediaNote: '朗读、图片、短视频片段和音乐按实际用量从你的额度中支付。',
    serviceFee: '视频、图片和音乐的价格已包含我们的服务费。',
    vendorSearchNote:
      '在付费套餐中，部分回答会使用 AI 提供商自带的网页搜索或代码工具，每次使用从你的额度中扣费。',
    faqQuestion: '一条视频多少钱?',
    faqAnswer:
      '由 AI 实拍生成的视频,从您的每月额度中扣费。较大的视频会显示价格,并等您点击“开始”。实拍视频、图片和音乐的价格已包含我们的服务费。',
  },
};
