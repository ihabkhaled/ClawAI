import type { DeepResearchPlanTranslation } from '@/types/deep-research-plan-i18n.types';

export const deepResearchPlanRu: DeepResearchPlanTranslation = {
  line: {
    limited: 'Задач глубокого исследования в месяц: {count}',
    limitedWithPrice: 'Задач глубокого исследования в месяц: {count}, затем {price} за каждую',
    unlimited: 'Неограниченное глубокое исследование',
  },
  admin: {
    jobsPerMonth: 'Задач глубокого исследования в месяц',
    jobSize: 'Размер задачи глубокого исследования',
    sizeStandard: 'Стандартный',
    sizeLarge: 'Крупный',
    help: 'Пусто — без лимита, 0 — нет. Крупные задачи читают и изучают больше страниц.',
    jobsInvalid: 'Введите целое число от 0 до 100000 или оставьте поле пустым, если лимита нет.',
  },
};
