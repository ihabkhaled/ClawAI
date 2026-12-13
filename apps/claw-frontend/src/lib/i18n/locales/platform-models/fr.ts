import type { PlatformModelsTranslation } from '@/types/platform-models-i18n.types';

export const platformModelsFr: PlatformModelsTranslation = {
  position: 'Modèle {position}',
  placeholder: 'Choisir un modèle',
  unavailableGroup: 'Enregistré, non proposé actuellement',
  unavailableTag: 'Indisponible',
  unavailableNote:
    'Ce modèle enregistré n’est pas proposé actuellement. Il reste enregistré jusqu’à ce que vous en choisissiez un autre.',
  catalogUnknown:
    'La liste des modèles n’a pas pu être chargée. Les modèles enregistrés restent inchangés.',
  visionHint:
    'Uniquement les modèles qui lisent des images, chez les fournisseurs que la plateforme peut appeler. Le format de requête suit le fournisseur.',
  textHint:
    'Uniquement les modèles de texte chez les fournisseurs que la plateforme peut appeler. Le format de requête suit le fournisseur.',
  speechHint:
    'Facultatif. Uniquement les modèles qui entendent l’audio, chez Gemini ou OpenAI. Laissée vide, la liste laisse le service de parole choisir ses modèles.',
  speechClipHint:
    'Facultatif. Utilisé quand un extrait est réécouté pour ses sous-titres. Laissée vide, la liste laisse le service de parole choisir ses modèles.',
  errors: {
    styleMismatch:
      'Un modèle enregistré ne correspond pas à son fournisseur. Choisissez-le de nouveau dans la liste.',
    unknownModel:
      'L’un des modèles choisis n’est pas proposé actuellement. Choisissez-en un autre dans la liste.',
    notVision:
      'Un modèle choisi pour regarder des images ne peut pas les lire. Choisissez un autre modèle.',
    catalogUnavailable:
      'La liste des modèles n’a pas pu être vérifiée : le nouveau modèle n’a pas été enregistré. Réessayez dans un instant. Les changements qui gardent les modèles enregistrés restent possibles.',
  },
};
