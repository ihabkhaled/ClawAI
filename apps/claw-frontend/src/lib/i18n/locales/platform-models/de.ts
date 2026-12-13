import type { PlatformModelsTranslation } from '@/types/platform-models-i18n.types';

export const platformModelsDe: PlatformModelsTranslation = {
  position: 'Modell {position}',
  placeholder: 'Modell wählen',
  unavailableGroup: 'Gespeichert, derzeit nicht angeboten',
  unavailableTag: 'Nicht verfügbar',
  unavailableNote:
    'Dieses gespeicherte Modell wird derzeit nicht angeboten. Es bleibt gespeichert, bis Sie ein anderes wählen.',
  catalogUnknown:
    'Die Modellliste konnte nicht geladen werden. Gespeicherte Modelle bleiben unverändert.',
  visionHint:
    'Nur Modelle, die Bilder lesen, bei Anbietern, die die Plattform aufrufen kann. Das Anfrageformat folgt dem Anbieter.',
  textHint:
    'Nur Textmodelle bei Anbietern, die die Plattform aufrufen kann. Das Anfrageformat folgt dem Anbieter.',
  speechHint:
    'Optional. Nur Modelle, die Audio verstehen, bei Gemini oder OpenAI. Bleibt die Liste leer, wählt der Sprachdienst selbst.',
  speechClipHint:
    'Optional. Wird verwendet, wenn ein Clip für seine Untertitel erneut abgehört wird. Bleibt die Liste leer, wählt der Sprachdienst selbst.',
  errors: {
    styleMismatch:
      'Ein gespeichertes Modell passt nicht zu seinem Anbieter. Wählen Sie es erneut aus der Liste.',
    unknownModel:
      'Eines der gewählten Modelle wird derzeit nicht angeboten. Wählen Sie ein anderes aus der Liste.',
    notVision:
      'Ein für Bilder gewähltes Modell kann keine Bilder lesen. Wählen Sie ein anderes Modell.',
    catalogUnavailable:
      'Die Modellliste konnte nicht geprüft werden, daher wurde das neue Modell nicht gespeichert. Versuchen Sie es gleich erneut. Änderungen mit den gespeicherten Modellen lassen sich weiter speichern.',
  },
};
