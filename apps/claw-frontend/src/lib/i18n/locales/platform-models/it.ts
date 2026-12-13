import type { PlatformModelsTranslation } from '@/types/platform-models-i18n.types';

export const platformModelsIt: PlatformModelsTranslation = {
  position: 'Modello {position}',
  placeholder: 'Scegli un modello',
  unavailableGroup: 'Salvato, non disponibile ora',
  unavailableTag: 'Non disponibile',
  unavailableNote:
    'Questo modello salvato non è disponibile ora. Resta salvato finché non ne scegli un altro.',
  catalogUnknown: 'Impossibile caricare l’elenco dei modelli. I modelli salvati restano invariati.',
  visionHint:
    'Solo modelli che leggono immagini, di provider che la piattaforma può chiamare. Il formato della richiesta dipende dal provider.',
  textHint:
    'Solo modelli di testo di provider che la piattaforma può chiamare. Il formato della richiesta dipende dal provider.',
  speechHint:
    'Facoltativo. Solo modelli che ascoltano l’audio, di Gemini o OpenAI. Se resta vuoto, il servizio vocale sceglie i propri modelli.',
  speechClipHint:
    'Facoltativo. Usato quando una clip viene riascoltata per i suoi sottotitoli. Se resta vuoto, il servizio vocale sceglie i propri modelli.',
  errors: {
    styleMismatch:
      'Un modello salvato non corrisponde al suo provider. Sceglilo di nuovo dall’elenco.',
    unknownModel: 'Uno dei modelli scelti non è disponibile ora. Scegline un altro dall’elenco.',
    notVision: 'Un modello scelto per guardare immagini non sa leggerle. Scegli un altro modello.',
    catalogUnavailable:
      'Impossibile verificare l’elenco dei modelli, quindi il nuovo modello non è stato salvato. Riprova tra poco. Le modifiche che mantengono i modelli salvati si possono salvare.',
  },
};
