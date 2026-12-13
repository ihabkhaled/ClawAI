import type { PlatformModelsTranslation } from '@/types/platform-models-i18n.types';

export const platformModelsPt: PlatformModelsTranslation = {
  position: 'Modelo {position}',
  placeholder: 'Escolha um modelo',
  unavailableGroup: 'Salvo, indisponível agora',
  unavailableTag: 'Indisponível',
  unavailableNote:
    'Este modelo salvo não está disponível agora. Ele continua salvo até você escolher outro.',
  catalogUnknown:
    'Não foi possível carregar a lista de modelos. Os modelos salvos continuam como estão.',
  visionHint:
    'Somente modelos que leem imagens, de provedores que a plataforma consegue chamar. O formato da requisição segue o provedor.',
  textHint:
    'Somente modelos de texto de provedores que a plataforma consegue chamar. O formato da requisição segue o provedor.',
  speechHint:
    'Opcional. Somente modelos que ouvem áudio, do Gemini ou da OpenAI. Se ficar vazio, o serviço de fala escolhe os próprios modelos.',
  speechClipHint:
    'Opcional. Usado quando um clipe é ouvido de novo para as suas legendas. Se ficar vazio, o serviço de fala escolhe os próprios modelos.',
  errors: {
    styleMismatch:
      'Um modelo salvo não corresponde ao provedor dele. Escolha-o novamente na lista.',
    unknownModel: 'Um dos modelos escolhidos não está disponível agora. Escolha outro na lista.',
    notVision: 'Um modelo escolhido para ver imagens não consegue lê-las. Escolha outro modelo.',
    catalogUnavailable:
      'Não foi possível conferir a lista de modelos, então o novo modelo não foi salvo. Tente de novo em instantes. Alterações que mantêm os modelos salvos ainda podem ser salvas.',
  },
};
