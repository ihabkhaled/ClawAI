import type { DeepResearchChatLocaleTranslation } from '@/types/deep-research-chat-i18n.types';

export const deepResearchChatEs: DeepResearchChatLocaleTranslation = {
  mode: {
    label: 'Investigación profunda',
    tooltip: 'Un informe largo y citado, de muchas fuentes. Se ejecuta en segundo plano.',
  },
  blocked: {
    planOff: 'No está en tu plan',
    noCreditOrLimit: 'No tienes crédito ni límite mensual',
    emailNotVerified: 'Verifica primero tu correo',
    accountTooNew: 'Disponible cuando tu cuenta tenga un día',
    planUnreadable: 'No disponible ahora',
  },
  gate: {
    paidTitle: 'Este trabajo cuesta {price} de tu crédito',
    paidBody:
      'Has usado tus trabajos de investigación profunda del mes. Este trabajo se cobra {price} de tu crédito, y solo si empieza.',
    warnTitle: 'Antes de empezar',
    warnBody: 'Este trabajo usa uno de tus trabajos de investigación profunda mensuales.',
    noCreditTitle: 'No tienes crédito ni límite mensual',
    noCreditBody:
      'Has usado tus trabajos de investigación profunda del mes y no tienes crédito. Añade crédito para hacer otro.',
    blockedTitle: 'La investigación profunda no está disponible',
    weakModel:
      'Este modelo puede ser pequeño para un informe largo (ventana de contexto pequeña, límite de salida bajo o lentitud). Un modelo más potente escribe un informe más completo.',
    allowanceShort:
      'Tu cupo de IA restante puede no cubrir todo el informe. Elige un informe más corto u otro modelo, o inténtalo más tarde.',
    weakModelName: 'Puede escribir un informe corto: {model}',
    smallerReport: 'Escribir un informe más pequeño',
    slowStreaming:
      'Este modelo transmite despacio, así que un informe largo tardará mucho en escribirse.',
    reportWords: 'El informe tendrá unas {words} palabras.',
    smallerReportWords: 'Escribir un informe más pequeño (unas {words} palabras)',
    useModel: 'Escribirlo con {model}',
    topUp: 'Añadir crédito',
    payAndStart: 'Pagar {price} y empezar',
    startAnyway: 'Empezar de todos modos',
    smallOutput:
      'Este modelo tiene un límite de salida pequeño, así que el informe puede quedar corto.',
    unknownLimits:
      'Se desconocen los límites de este modelo, así que el informe puede quedar corto.',
  },
  suggestion: {
    title: '¿Hacer una investigación profunda de esto?',
    usesOne: 'Usa uno de tus trabajos de investigación profunda mensuales.',
    run: 'Hacer investigación profunda',
  },
  card: {
    title: 'Investigación profunda',
    queuePosition: 'En cola: puesto {position}',
    counters: '{searches} búsquedas, {pages} páginas leídas, {sources} fuentes',
    canLeave: 'Puedes salir de esta página. Te avisaremos cuando termine.',
    openPage: 'Abrir investigación profunda',
    cancelled: 'Este trabajo se canceló.',
    failed: 'No se pudo terminar este trabajo.',
    loadFailed: 'No se pudo cargar el progreso.',
    missing: 'Este trabajo ya no está disponible.',
    stopWriting: 'Dejar de escribir',
    stopHint: 'Las secciones terminadas se conservan y el informe queda marcado como parcial.',
    stopFailed: 'No se pudo detener el informe.',
    sections: '{done} de {total} secciones escritas',
  },
  stage: {
    planning: 'Planificando las preguntas',
    searching: 'Buscando',
    reading: 'Leyendo páginas',
    notes: 'Tomando notas',
    gaps: 'Cubriendo huecos',
    writing: 'Escribiendo el informe',
    done: 'Listo',
  },
  cancel: {
    button: 'Cancelar',
    title: '¿Cancelar este trabajo?',
    body: 'El trabajo se detiene ahora. Si ya ha hecho búsquedas, cancelar no anula el cobro: un trabajo de pago se cobra y uno incluido se descuenta de tu cupo. No compensamos un trabajo que decidas detener. Si aún no ha buscado, no se consume nada.',
    confirm: 'Cancelar trabajo',
    keep: 'Seguir ejecutando',
    failed: 'No se pudo cancelar el trabajo.',
  },
  report: {
    title: 'Informe de investigación profunda',
    partial: 'Este informe es más corto de lo previsto. Conserva las fuentes encontradas.',
    coverage:
      'Se hicieron {searches} búsquedas, se vieron {links} enlaces y se leyeron {pages} páginas ({notOpened} no se pudieron abrir). Idiomas: {languages}.',
    coverageReplaced:
      '{replaced} de las páginas leídas se leyeron de otra forma: un feed, una API abierta, un servicio de lectura o una copia de archivo.',
    notOpened: 'No se pudo abrir',
    sourcesOnly:
      'Ningún modelo pudo escribir el informe. Abajo están las fuentes reunidas. Este trabajo no se contó y no se te cobró.',
    noLanguages: 'sin registrar',
    summarize: 'Resumir',
    sources: 'Fuentes ({count})',
    showAll: 'Mostrar las {count}',
    summaryFailed: 'No se pudo escribir el resumen.',
  },
  ownership: {
    state: 'Estatal',
    mainstream: 'Medios tradicionales',
    independent: 'Independiente',
    unknown: 'Sin etiqueta',
  },
  route: {
    live: 'Leída en directo',
    feed: 'De un feed',
    api: 'De una API abierta',
    vendor: 'Mediante un servicio de lectura',
    archive: 'De una copia de archivo',
    snippet: 'Solo un fragmento',
  },
  errors: {
    disclosureConsent:
      'Esta pregunta contiene datos sensibles. Envíala de nuevo y confirma que se pueden enviar.',
    disclosureCredential:
      'Esta pregunta contiene una contraseña o una clave. Quítala y vuelve a enviar.',
    consentRequired:
      'Cambió el precio o tu contador mensual. Elige investigación profunda y envía de nuevo.',
    refused: 'La investigación profunda no pudo iniciar este trabajo.',
    unavailable:
      'No pudimos confirmar si el trabajo empezó. Pulsa de nuevo: la misma solicitud nunca se cobra dos veces.',
    modelRequired: 'Elige un modelo para escribir el informe y envía de nuevo.',
    modelNotAllowed: 'Este modelo no está disponible para ti en la investigación profunda.',
    allowanceTooSmall:
      'Tu cupo de IA restante es demasiado pequeño para escribir un informe. Elige otro modelo o inténtalo más tarde.',
    writerAllowanceExhausted:
      'Tu cupo de IA para este modelo se ha agotado, así que no se pudo escribir el informe. Elige un modelo incluido, añade crédito o espera a que se reinicie tu límite. No se gastó nada.',
    notAvailableHere:
      'La investigación profunda solo se puede iniciar desde un mensaje de chat normal.',
    rerunNotSupported:
      'Un mensaje de investigación profunda no se puede regenerar ni editar. Envía un mensaje nuevo.',
    reportNotFinished: 'El informe aún no está terminado.',
    admissionUnavailable:
      'La investigación profunda no pudo comprobar tu plan. No se cobró nada. Inténtalo de nuevo en un momento.',
    requestKeyTaken:
      'Esta solicitud ya se usó para otro trabajo. Envíala de nuevo como mensaje nuevo.',
  },
  summarizePrompt: 'Resume brevemente el informe de investigación profunda anterior.',
};
