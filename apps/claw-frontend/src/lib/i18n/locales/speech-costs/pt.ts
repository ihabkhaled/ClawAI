import type { SpeechCostsLocaleTranslation } from '@/types/speech-cost-i18n.types';

export const speechCostsPt: SpeechCostsLocaleTranslation = {
  nav: { adminSpeechCosts: 'Custos de voz' },
  title: 'Custos de voz para texto',
  description:
    'O que a plataforma pagou pela conversão de voz em texto sem cobrar de nenhum usuário. O áudio do Live Intelligence e do Highlight Studio é contado nas próprias páginas de administração, a menos que a resposta nunca tenha chegado a eles.',
  periodLabel: 'Período',
  periodDays: 'Últimos {days} dias',
  periodNote: 'Os dias são contados em UTC.',
  loading: 'Carregando custos…',
  error: 'Não foi possível carregar os custos.',
  empty: 'Não há custos de voz para texto da plataforma neste período.',
  help: 'Cortadas, bloqueadas, resposta nunca recebida e outras falhas somam todas as chamadas. Uma chamada estimada nunca respondeu: o custo é o máximo possível, e ela também é contada em uma dessas colunas.',
  totals: {
    cost: 'Custo da plataforma',
    calls: 'Chamadas',
    failed: 'Outras falhas',
    cutOff: 'Cortadas',
    blocked: 'Bloqueadas',
    undelivered: 'Resposta nunca recebida',
    estimated: 'Estimadas',
    estimatedCost: '{cost} do total é estimado',
    unknownCalls: 'Chamadas sem custo conhecido: {count}',
  },
  tables: {
    byDay: 'Por dia',
    bySource: 'Por origem',
    byProvider: 'Por provedor',
    byModel: 'Por modelo',
    day: 'Dia',
    source: 'Origem',
    provider: 'Provedor',
    model: 'Provedor e modelo',
  },
  sources: {
    TRANSCRIPTION: 'Envios e áudio de vídeos',
    TRANSCRIPTION_READ: 'Leituras de mídia',
    LIVE_INTELLIGENCE: 'Live Intelligence',
    HIGHLIGHT_STUDIO: 'Highlight Studio',
    RESEARCH_MEDIA: 'Gravações de pesquisa',
  },
};
