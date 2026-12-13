import type { PlatformModelsTranslation } from '@/types/platform-models-i18n.types';

export const platformModelsEn: PlatformModelsTranslation = {
  position: 'Model {position}',
  placeholder: 'Choose a model',
  unavailableGroup: 'Saved, not offered now',
  unavailableTag: 'Unavailable',
  unavailableNote:
    'This saved model is not offered right now. It stays saved until you choose another one.',
  catalogUnknown: 'The model list could not be loaded. Saved models stay as they are.',
  visionHint:
    'Only models that read images, on providers the platform can call. The request style follows the provider.',
  textHint:
    'Only text models on providers the platform can call. The request style follows the provider.',
  speechHint:
    'Optional. Only models that hear audio, on Gemini or OpenAI. Left empty, the speech service picks its own models.',
  speechClipHint:
    'Optional. Used when a clip is heard again for its captions. Left empty, the speech service picks its own models.',
  errors: {
    styleMismatch: 'A saved model does not match its provider. Choose it again from the list.',
    unknownModel:
      'One of the chosen models is not offered right now. Choose another model from the list.',
    notVision: 'A model chosen to look at images cannot read images. Choose another model.',
    catalogUnavailable:
      'The model list could not be checked, so the new model was not saved. Try again in a moment. Changes that keep the saved models can still be saved.',
  },
};
