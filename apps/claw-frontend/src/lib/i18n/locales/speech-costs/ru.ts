import type { SpeechCostsLocaleTranslation } from '@/types/speech-cost-i18n.types';

export const speechCostsRu: SpeechCostsLocaleTranslation = {
  nav: { adminSpeechCosts: 'Расходы на речь' },
  title: 'Расходы на распознавание речи',
  description:
    'Что платформа заплатила за распознавание речи, не списывая это ни с одного пользователя. Аудио Live Intelligence и Highlight Studio учитывается на их собственных страницах администратора, кроме случаев, когда ответ до них так и не дошёл.',
  periodLabel: 'Период',
  periodDays: 'Последние {days} дней',
  periodNote: 'Дни считаются по UTC.',
  loading: 'Загрузка расходов…',
  error: 'Не удалось загрузить расходы.',
  empty: 'За этот период у платформы нет расходов на распознавание речи.',
  help: 'Обрезанные, заблокированные, с недоставленным ответом и прочие сбои в сумме дают все вызовы. Оценочный вызов так и не получил ответа: его стоимость — максимально возможная, и он также учтён в одном из этих столбцов.',
  totals: {
    cost: 'Расходы платформы',
    calls: 'Вызовы',
    failed: 'Прочие сбои',
    cutOff: 'Обрезанные',
    blocked: 'Заблокированные',
    undelivered: 'Ответ не доставлен',
    estimated: 'Оценочные',
    estimatedCost: '{cost} из общей суммы — оценка',
    unknownCalls: 'Вызовы с неизвестной стоимостью: {count}',
  },
  tables: {
    byDay: 'По дням',
    bySource: 'По источникам',
    byProvider: 'По провайдерам',
    byModel: 'По моделям',
    day: 'День',
    source: 'Источник',
    provider: 'Провайдер',
    model: 'Провайдер и модель',
  },
  sources: {
    TRANSCRIPTION: 'Загрузки и звук из видео',
    TRANSCRIPTION_READ: 'Чтение медиафайлов',
    LIVE_INTELLIGENCE: 'Live Intelligence',
    HIGHLIGHT_STUDIO: 'Highlight Studio',
    RESEARCH_MEDIA: 'Записи для исследований',
  },
};
