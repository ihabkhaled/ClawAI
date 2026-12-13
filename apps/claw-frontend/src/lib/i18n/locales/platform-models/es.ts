import type { PlatformModelsTranslation } from '@/types/platform-models-i18n.types';

export const platformModelsEs: PlatformModelsTranslation = {
  position: 'Modelo {position}',
  placeholder: 'Elige un modelo',
  unavailableGroup: 'Guardado, no disponible ahora',
  unavailableTag: 'No disponible',
  unavailableNote:
    'Este modelo guardado no está disponible ahora. Sigue guardado hasta que elijas otro.',
  catalogUnknown:
    'No se pudo cargar la lista de modelos. Los modelos guardados se mantienen igual.',
  visionHint:
    'Solo modelos que leen imágenes, de proveedores que la plataforma puede llamar. El formato de petición depende del proveedor.',
  textHint:
    'Solo modelos de texto de proveedores que la plataforma puede llamar. El formato de petición depende del proveedor.',
  speechHint:
    'Opcional. Solo modelos que entienden audio, de Gemini u OpenAI. Si se deja vacío, el servicio de voz elige sus propios modelos.',
  speechClipHint:
    'Opcional. Se usa cuando se vuelve a escuchar un clip para sus subtítulos. Si se deja vacío, el servicio de voz elige sus propios modelos.',
  errors: {
    styleMismatch: 'Un modelo guardado no coincide con su proveedor. Elígelo de nuevo en la lista.',
    unknownModel: 'Uno de los modelos elegidos no está disponible ahora. Elige otro de la lista.',
    notVision: 'Un modelo elegido para ver imágenes no puede leerlas. Elige otro modelo.',
    catalogUnavailable:
      'No se pudo comprobar la lista de modelos, así que el modelo nuevo no se guardó. Inténtalo en un momento. Los cambios que conservan los modelos guardados sí se pueden guardar.',
  },
};
