import type { SpeechCostsLocaleTranslation } from '@/types/speech-cost-i18n.types';

export const speechCostsEs: SpeechCostsLocaleTranslation = {
  nav: { adminSpeechCosts: 'Costes de voz' },
  title: 'Costes de voz a texto',
  description:
    'Lo que la plataforma pagó por convertir voz en texto sin cobrárselo a ningún usuario. El audio de Live Intelligence y Highlight Studio se cuenta en sus propias páginas de administración, salvo que la respuesta nunca les haya llegado.',
  periodLabel: 'Periodo',
  periodDays: 'Últimos {days} días',
  periodNote: 'Los días se cuentan en UTC.',
  loading: 'Cargando costes…',
  error: 'No se pudieron cargar los costes.',
  empty: 'No hay costes de voz a texto de la plataforma en este periodo.',
  help: 'Cortadas, bloqueadas, respuesta no recibida y otros fallos suman todas las llamadas. Una llamada estimada nunca respondió: su coste es el máximo posible y además se cuenta en una de esas columnas.',
  totals: {
    cost: 'Coste de la plataforma',
    calls: 'Llamadas',
    failed: 'Otros fallos',
    cutOff: 'Cortadas',
    blocked: 'Bloqueadas',
    undelivered: 'Respuesta no recibida',
    estimated: 'Estimadas',
    estimatedCost: '{cost} del total es estimado',
    unknownCalls: 'Llamadas sin coste conocido: {count}',
  },
  tables: {
    byDay: 'Por día',
    bySource: 'Por origen',
    byProvider: 'Por proveedor',
    byModel: 'Por modelo',
    day: 'Día',
    source: 'Origen',
    provider: 'Proveedor',
    model: 'Proveedor y modelo',
  },
  sources: {
    TRANSCRIPTION: 'Archivos subidos y audio de vídeo',
    TRANSCRIPTION_READ: 'Lecturas de contenido multimedia',
    LIVE_INTELLIGENCE: 'Live Intelligence',
    HIGHLIGHT_STUDIO: 'Highlight Studio',
    RESEARCH_MEDIA: 'Grabaciones de investigación',
  },
};
