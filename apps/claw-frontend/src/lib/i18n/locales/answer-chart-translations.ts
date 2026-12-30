import { Locale } from '@/enums/locale.enum';
import type { AnswerChartLocaleTranslation } from '@/types/answer-chart.types';

/** Words around a chart drawn from a ```chart block of an answer. */
export const ANSWER_CHART_TRANSLATIONS: Record<Locale, AnswerChartLocaleTranslation> = {
  [Locale.EN]: {
    label: 'Chart',
    value: 'Value',
    showValues: 'Show values',
    copySource: 'Copy chart source',
  },
  [Locale.AR]: {
    label: 'مخطط بياني',
    value: 'القيمة',
    showValues: 'عرض القيم',
    copySource: 'نسخ مصدر المخطط',
  },
  [Locale.DE]: {
    label: 'Diagramm',
    value: 'Wert',
    showValues: 'Werte anzeigen',
    copySource: 'Diagrammquelle kopieren',
  },
  [Locale.ES]: {
    label: 'Gráfico',
    value: 'Valor',
    showValues: 'Mostrar valores',
    copySource: 'Copiar el código del gráfico',
  },
  [Locale.FA]: {
    label: 'نمودار',
    value: 'مقدار',
    showValues: 'نمایش مقادیر',
    copySource: 'کپی متن منبع نمودار',
  },
  [Locale.FR]: {
    label: 'Graphique',
    value: 'Valeur',
    showValues: 'Afficher les valeurs',
    copySource: 'Copier la source du graphique',
  },
  [Locale.HI]: {
    label: 'चार्ट',
    value: 'मान',
    showValues: 'मान दिखाएँ',
    copySource: 'चार्ट का स्रोत कॉपी करें',
  },
  [Locale.IT]: {
    label: 'Grafico',
    value: 'Valore',
    showValues: 'Mostra valori',
    copySource: 'Copia il sorgente del grafico',
  },
  [Locale.JA]: {
    label: 'グラフ',
    value: '値',
    showValues: '値を表示',
    copySource: 'グラフのソースをコピー',
  },
  [Locale.PT]: {
    label: 'Gráfico',
    value: 'Valor',
    showValues: 'Mostrar valores',
    copySource: 'Copiar o código do gráfico',
  },
  [Locale.RU]: {
    label: 'Диаграмма',
    value: 'Значение',
    showValues: 'Показать значения',
    copySource: 'Копировать исходник диаграммы',
  },
  [Locale.TH]: {
    label: 'แผนภูมิ',
    value: 'ค่า',
    showValues: 'แสดงค่า',
    copySource: 'คัดลอกซอร์สของแผนภูมิ',
  },
  [Locale.ZH]: {
    label: '图表',
    value: '数值',
    showValues: '显示数值',
    copySource: '复制图表源码',
  },
};
