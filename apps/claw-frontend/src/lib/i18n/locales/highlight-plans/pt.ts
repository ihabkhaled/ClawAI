import type { HighlightPlansLocaleTranslation } from '@/types/highlight-plans-i18n.types';
import { fillPluralForms } from '@/utilities/plural-forms.utility';

export const highlightPlansPt: HighlightPlansLocaleTranslation = {
  jobsPerMonth: fillPluralForms({
    one: '{count} trabalho de cortes por mês',
    other: '{count} trabalhos de cortes por mês',
  }),
  unlimitedJobsPerMonth: 'Trabalhos de cortes ilimitados por mês',
  pricingLine: '{jobs}, vídeos de até {duration}',
  marketing: {
    title: 'Os limites do Highlight Studio em cada plano',
    intro:
      'O que cada plano pode fazer no Highlight Studio. Estes números são lidos ao vivo das configurações atuais da ClawAI, então são sempre os que valem hoje.',
    note: 'Cada número é um teto, não uma promessa: um vídeo pode ter menos momentos fortes do que o limite de clipes. Os preços não aparecem aqui: você vê uma estimativa antes de cada trabalho começar.',
    pricingCta: 'Ver planos e preços',
    jobsPerMonth: 'Trabalhos por mês',
    jobsPerDay: 'Trabalhos por dia',
    longestVideo: 'Vídeo mais longo',
    clipsPerJob: 'Clipes por trabalho',
    outputQuality: 'Qualidade do clipe até',
    unlimited: 'Ilimitado',
  },
  app: {
    title: 'Seus limites de cortes',
    jobsUsed: fillPluralForms({
      one: '{used} de {count} trabalho de cortes usado neste mês',
      other: '{used} de {count} trabalhos de cortes usados neste mês',
    }),
    jobsUsedUnlimited: fillPluralForms({
      one: '{count} trabalho de cortes usado neste mês, sem limite mensal',
      other: '{count} trabalhos de cortes usados neste mês, sem limite mensal',
    }),
    longestVideo: 'Vídeo mais longo: {duration}',
    clipsPerJob: fillPluralForms({
      one: 'Até {count} clipe por trabalho',
      other: 'Até {count} clipes por trabalho',
    }),
    jobsPerDay: fillPluralForms({
      one: 'Até {count} trabalho por dia',
      other: 'Até {count} trabalhos por dia',
    }),
    comparedToggle: 'Comparar planos',
    comparedIntro: 'Os limites de cortes de cada plano. O seu plano está marcado.',
    comparedCaption: 'Limites de cortes por plano',
    columnPlan: 'Plano',
    columnJobs: 'Trabalhos por mês',
    columnVideo: 'Vídeo mais longo',
    columnClips: 'Clipes por trabalho',
    unlimited: 'Ilimitado',
    yourPlan: 'Seu plano',
    loading: 'Carregando os planos…',
    error: 'Não foi possível carregar a comparação de planos agora.',
    planLink: 'Ver seu plano e as opções de upgrade',
  },
};
