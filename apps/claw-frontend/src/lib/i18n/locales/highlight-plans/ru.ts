import type { HighlightPlansLocaleTranslation } from '@/types/highlight-plans-i18n.types';
import { fillPluralForms } from '@/utilities/plural-forms.utility';

export const highlightPlansRu: HighlightPlansLocaleTranslation = {
  jobsPerMonth: fillPluralForms({
    one: '{count} задача хайлайтов в месяц',
    few: '{count} задачи хайлайтов в месяц',
    many: '{count} задач хайлайтов в месяц',
    other: '{count} задачи хайлайтов в месяц',
  }),
  unlimitedJobsPerMonth: 'Неограниченно задач хайлайтов в месяц',
  pricingLine: '{jobs}, видео до {duration}',
  marketing: {
    title: 'Ограничения Highlight Studio на каждом тарифе',
    intro:
      'Что может каждый тариф в Highlight Studio. Эти цифры читаются вживую из текущих настроек ClawAI, поэтому всегда совпадают с теми, что действуют сегодня.',
    note: 'Каждая цифра — потолок, а не обещание: в видео может оказаться меньше сильных моментов, чем позволяет лимит клипов. Цен здесь нет: перед запуском каждой задачи вы видите оценку.',
    pricingCta: 'Смотреть тарифы и цены',
    jobsPerMonth: 'Задач в месяц',
    jobsPerDay: 'Задач в день',
    longestVideo: 'Самое длинное видео',
    clipsPerJob: 'Клипов в задаче',
    outputQuality: 'Качество клипа до',
    unlimited: 'Без ограничений',
  },
  app: {
    title: 'Ваши ограничения хайлайтов',
    jobsUsed: fillPluralForms({
      one: 'В этом месяце использована {used} из {count} задачи хайлайтов',
      few: 'В этом месяце использовано {used} из {count} задач хайлайтов',
      many: 'В этом месяце использовано {used} из {count} задач хайлайтов',
      other: 'В этом месяце использовано {used} из {count} задач хайлайтов',
    }),
    jobsUsedUnlimited: fillPluralForms({
      one: 'В этом месяце использована {count} задача хайлайтов, без месячного лимита',
      few: 'В этом месяце использовано {count} задачи хайлайтов, без месячного лимита',
      many: 'В этом месяце использовано {count} задач хайлайтов, без месячного лимита',
      other: 'В этом месяце использовано {count} задачи хайлайтов, без месячного лимита',
    }),
    longestVideo: 'Самое длинное видео: {duration}',
    clipsPerJob: fillPluralForms({
      one: 'До {count} клипа в задаче',
      few: 'До {count} клипов в задаче',
      many: 'До {count} клипов в задаче',
      other: 'До {count} клипов в задаче',
    }),
    jobsPerDay: fillPluralForms({
      one: 'До {count} задачи в день',
      few: 'До {count} задач в день',
      many: 'До {count} задач в день',
      other: 'До {count} задач в день',
    }),
    comparedToggle: 'Сравнить тарифы',
    comparedIntro: 'Ограничения хайлайтов на каждом тарифе. Ваш тариф отмечен.',
    comparedCaption: 'Ограничения хайлайтов по тарифам',
    columnPlan: 'Тариф',
    columnJobs: 'Задач в месяц',
    columnVideo: 'Самое длинное видео',
    columnClips: 'Клипов в задаче',
    unlimited: 'Без ограничений',
    yourPlan: 'Ваш тариф',
    loading: 'Загрузка тарифов…',
    error: 'Сейчас не удалось загрузить сравнение тарифов.',
    planLink: 'Посмотреть ваш тариф и варианты повышения',
  },
};
