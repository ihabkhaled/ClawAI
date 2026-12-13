import type { PlatformModelsTranslation } from '@/types/platform-models-i18n.types';

export const platformModelsZh: PlatformModelsTranslation = {
  position: '模型 {position}',
  placeholder: '选择模型',
  unavailableGroup: '已保存，目前未提供',
  unavailableTag: '不可用',
  unavailableNote: '这个已保存的模型目前未提供。在你选择其他模型之前，它会一直保留。',
  catalogUnknown: '无法加载模型列表。已保存的模型保持不变。',
  visionHint: '仅列出平台可调用的提供商中能读取图片的模型。请求格式由提供商决定。',
  textHint: '仅列出平台可调用的提供商中的文本模型。请求格式由提供商决定。',
  speechHint: '可选。仅限 Gemini 或 OpenAI 中能听音频的模型。留空时由语音服务自行选择模型。',
  speechClipHint: '可选。重新听取片段以生成字幕时使用。留空时由语音服务自行选择模型。',
  errors: {
    styleMismatch: '有一个已保存的模型与其提供商不匹配。请从列表中重新选择。',
    unknownModel: '所选模型中有一个目前未提供。请从列表中另选一个。',
    notVision: '用于查看图片的模型中有一个无法读取图片。请另选一个模型。',
    catalogUnavailable:
      '无法核对模型列表，因此新模型未保存。请稍后重试。保留已保存模型的更改仍可保存。',
  },
};
