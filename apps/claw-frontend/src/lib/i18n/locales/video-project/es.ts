import type { VideoProjectLocaleTranslation } from '@/types/video-project.types';

export const videoProjectEs: VideoProjectLocaleTranslation = {
  label: 'Vídeo',
  fallbackTitle: 'Tu vídeo',
  madeByAi: 'Hecho con IA',
  kind: {
    filmed: 'Filmado',
    drawn: 'Dibujado',
  },
  status: {
    awaitingStart: 'Listo para empezar',
    queued: 'En espera',
    running: 'Creándose',
    completed: 'Listo',
    failed: 'No terminó',
    cancelled: 'Detenido',
  },
  queue: {
    position: 'Puesto {position} en la cola',
    next: 'Eres el siguiente en la cola',
  },
  progress: {
    label: 'Progreso del vídeo',
    percent: '{percent} % hecho',
  },
  steps: {
    storyboard: 'Escribiendo el guion gráfico',
    pictures: 'Creando imágenes',
    voice: 'Grabando la voz',
    music: 'Añadiendo música',
    shots: 'Filmando las escenas',
    assemble: 'Uniendo todo',
    check: 'Revisando el resultado',
  },
  stepStatus: {
    pending: 'En espera',
    running: 'En curso',
    done: 'Hecho',
    failed: 'Falló',
    skipped: 'No hace falta',
  },
  notices: {
    voiceNotInFreeVideo:
      'Un vídeo gratis no tiene voz. Con un plan de pago puede incluir narración.',
    voiceNotMade: 'Este vídeo no tiene voz: no se pudo crear. Puedes volver a pedir el vídeo.',
  },
  shots: {
    heading: 'Escenas',
    shot: 'Escena {number}',
    sourceSize: 'filmada en {height}p',
    drawnInstead: 'dibujada en su lugar',
    retry: 'Reintentar la escena {number}',
  },
  price: {
    label: 'Precio',
    estimate: 'Unos {price}',
    included: 'Incluido en tu plan',
  },
  actions: {
    start: 'Empezar',
    stop: 'Detener',
    retry: 'Reintentar',
    download: 'Descargar',
  },
  player: {
    label: 'Tu vídeo',
    captions: 'Subtítulos',
    details: '{height}p, {duration}',
    loadFailed: 'No se pudo cargar el vídeo. Inténtalo de nuevo en un momento.',
    preparing: 'Preparando tu vídeo…',
  },
  errors: {
    refused: {
      title: 'Solicitud rechazada',
      hint: 'El creador de vídeo no quiso hacerlo. Cambia la petición y vuelve a pedirlo.',
    },
    vendorFailed: {
      title: 'No se pudo crear una escena',
      hint: 'El creador de vídeo tuvo un problema con una toma. Inténtalo de nuevo.',
    },
    noCredit: {
      title: 'Crédito insuficiente',
      hint: 'Añade crédito y vuelve a pedirlo.',
    },
    timedOut: {
      title: 'Tardó demasiado',
      hint: 'El creador de vídeo no respondió a tiempo. Inténtalo de nuevo.',
    },
    assembleFailed: {
      title: 'No se pudieron unir las partes',
      hint: 'Las tomas se hicieron, pero no se pudieron unir en un solo vídeo. Inténtalo de nuevo.',
    },
    unsafe: {
      title: 'Esta solicitud no está permitida',
      hint: 'Cambia la petición y vuelve a pedirlo.',
    },
    unknown: {
      title: 'Algo salió mal',
      hint: 'No se pudo terminar el vídeo. Inténtalo de nuevo en un momento.',
    },
  },
  refund: {
    given: 'Se devolvieron {amount} a tu crédito.',
    place: 'Se devolvió tu vídeo gratis de este mes.',
  },
  readFailures: {
    temporary: 'No se pudo leer el estado de este vídeo ahora. Inténtalo de nuevo en un momento.',
    off: 'Los vídeos están desactivados por ahora. Tu vídeo volverá a verse aquí cuando se activen.',
    gone: 'Este vídeo ya no está disponible.',
  },
  actionFailures: {
    generic: 'No se pudo completar. Inténtalo de nuevo en un momento.',
    quoteExpired:
      'Este precio ha caducado. Pide el vídeo otra vez en el chat para obtener un precio nuevo.',
    noCredit:
      'No tienes crédito suficiente para este vídeo. Añade crédito y pulsa Iniciar de nuevo.',
    alreadyRunning:
      'Otro vídeo tuyo todavía se está haciendo. Espera a que termine o detenlo, y pulsa Iniciar de nuevo.',
  },
  loading: 'Cargando tu vídeo…',
  pricing: {
    videoCredit:
      'Vídeo filmado con IA, pagado con tu crédito mensual. Los vídeos más grandes muestran el precio y esperan a que pulses Iniciar.',
    freeVideo: 'Cada mes, un vídeo dibujado gratis, con una pequeña tarjeta final de ClawAI.',
    mediaNote:
      'La lectura en voz alta, las imágenes, los clips de vídeo cortos y la música se pagan con tu crédito, según el uso.',
    serviceFee:
      'Los precios del vídeo, las imágenes y la música ya incluyen nuestra comisión de servicio.',
    vendorSearchNote:
      'En los planes de pago, algunas respuestas usan la búsqueda web o las herramientas de código del propio proveedor de IA, y cada uso se cobra de tu crédito.',
    faqQuestion: '¿Cuánto cuesta un vídeo?',
    faqAnswer:
      'Vídeo filmado con IA, pagado con tu crédito mensual. Los vídeos más grandes muestran el precio y esperan a que pulses Iniciar. Los precios del vídeo filmado, las imágenes y la música ya incluyen nuestra tarifa de servicio.',
  },
};
