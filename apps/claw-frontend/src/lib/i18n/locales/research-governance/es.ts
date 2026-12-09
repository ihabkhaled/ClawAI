import type { ResearchGovernanceLocaleTranslation } from '@/types/research-governance-i18n.types';

export const researchGovernanceEs: ResearchGovernanceLocaleTranslation = {
  title: 'Presupuestos de investigación',
  description:
    'Hasta qué profundidad puede llegar la investigación, cuánto puede gastar cada plan, cuánto ha costado y cómo van los proveedores de búsqueda.',
  loadFailed: 'No se pudieron cargar los ajustes de investigación.',
  saved: 'Guardado.',
  saving: 'Guardando…',
  saveSettings: 'Guardar profundidad y precios',
  levelName: 'Nivel {level}',
  errors: {
    invalid:
      'Revisa los números. Un nivel más profundo no puede tener menos consultas o páginas que el anterior.',
    saveFailed: 'No se pudo guardar el cambio. Inténtalo de nuevo.',
  },
  depth: {
    title: 'Niveles de profundidad',
    description:
      'Lo que puede hacer una ejecución de investigación en cada nivel. Los niveles 4 y 5 son los profundos: cada una cuenta contra las ejecuciones profundas mensuales del plan.',
    level5: 'Permitir el nivel 5',
    level5Hint:
      'Desactivado por defecto. Mientras esté desactivado, el nivel 5 funciona como nivel 4 para todos, incluidos los administradores.',
    speech: 'Transcribir audio y vídeo enlazados',
    speechHint:
      'Cuando un usuario enlaza un archivo de audio o vídeo, la investigación puede leerlo con voz a texto. Lo pagas tú; al usuario no se le cobra. Límites: 10 minutos y 20 MB por archivo, 0,15 $ por archivo y 1 $ al día entre todos, y los minutos del plan de arriba.',
    platformContent: 'Leer páginas públicas de plataformas conocidas',
    platformContentHint:
      'Cuando un usuario enlaza una página pública de una plataforma compatible, o la investigación encuentra una, se lee con el adaptador propio de la plataforma. Desactivado: esas páginas se leen como cualquier otra.',
    fallback: 'Nivel máximo para un plan sin límites propios',
    queries: 'Consultas',
    pages: 'Páginas',
    reset: 'Restaurar los niveles integrados',
  },
  prices: {
    title: 'Precios estimados',
    description:
      'Tu estimación de lo que cuesta una llamada, en dólares estadounidenses. Las cifras de coste y los presupuestos usan estos valores; no son facturas de los proveedores. Vacío significa gratis.',
    search: 'Llamada de búsqueda {provider} (USD)',
    platform: 'Llamada a la API de una plataforma (USD)',
    fetch: 'Descarga de página (USD)',
    extract: 'Extracción de página (USD)',
    claimCheckDailyCap:
      'Modelo de comparación de fuentes: límite diario de la plataforma (USD, 0 = desactivado)',
  },
  plans: {
    title: 'Límites por plan',
    description:
      'Nivel máximo, ejecuciones profundas por usuario al mes y un presupuesto mensual opcional por usuario. Cuando se agota, ese usuario solo hace búsquedas rápidas hasta el mes siguiente. Un mensaje con investigación puede usar una ejecución por ronda.',
    maxDepth: 'Nivel máximo',
    deepRuns: 'Ejecuciones profundas al mes',
    mediaMinutes: 'Minutos de medios enlazados al mes',
    budget: 'Presupuesto mensual (USD, vacío = sin tope)',
    remove: 'Quitar los límites de {plan}',
    add: 'Añadir un plan',
    empty: 'Ningún plan tiene límites propios todavía.',
    needsPlanAccess: 'Para añadir un plan se necesita permiso para gestionar planes.',
  },
  costs: {
    title: 'Coste de la investigación',
    description:
      'Llamadas que dieron resultado y su coste estimado. Los meses y los días se cuentan en UTC.',
    byUser: 'Por usuario',
    byThread: 'Por Thread',
    window: 'Periodo',
    lastDays: 'Días: {days}',
    loadFailed: 'No se pudo cargar el coste de la investigación.',
    empty: 'No hubo investigación en este periodo.',
    noPrices:
      'No hay ningún precio definido, así que toda estimación es cero. El recuento de llamadas es exacto.',
    totals:
      'Ejecuciones: {runs} · Profundas: {deepRuns} · Llamadas de búsqueda: {searches} · Páginas leídas: {pages} · Coste estimado: {estimate}',
    owner: 'Usuario {user}',
    jobRef: 'Tarea en segundo plano {ref}',
    col: {
      user: 'Usuario',
      thread: 'Thread o tarea',
      runs: 'Ejecuciones',
      deepRuns: 'Profundas',
      searches: 'Búsquedas',
      pages: 'Páginas',
      estimate: 'Coste estimado',
    },
  },
  health: {
    title: 'Estado de los proveedores de búsqueda',
    description:
      'Recuentos desde el último arranque del servicio de investigación. El historial está en el panel de investigación de Grafana.',
    refresh: 'Actualizar',
    loadFailed: 'No se pudo cargar el estado de los proveedores.',
    empty: 'No hay proveedores de búsqueda configurados.',
    breakerOpen: 'En pausa tras fallos',
    on: 'Activo',
    off: 'Apagado',
    noCalls: 'Sin llamadas aún',
    col: {
      name: 'Proveedor',
      state: 'Estado',
      ok: 'Correctas',
      failed: 'Fallidas',
      timeout: 'Tiempo agotado',
      skipped: 'Omitidas',
      failureRate: 'Tasa de fallos',
    },
  },
};
