import { Locale } from '@/enums/locale.enum';
import type {
  RegistrySettingLocaleTexts,
  RegistrySettingTextDictionary,
} from '@/types/registry-settings-i18n.types';

/** The report retention of each system plan (auth-service): one sentence per locale, `{plan}` is the plan's name. */
const PLANS = ['Starter', 'Plus', 'Pro', 'Team', 'Scale', 'Unlimited'];

const TITLE: RegistrySettingLocaleTexts = {
  en: 'Deep research report days on {plan}',
  ar: 'أيام الاحتفاظ بتقرير البحث المعمّق في خطة {plan}',
  de: 'Aufbewahrungstage für Tiefenrecherche-Berichte: {plan}',
  es: 'Días que se guarda el informe de investigación en {plan}',
  fa: 'روزهای نگهداری گزارش پژوهش عمیق در طرح {plan}',
  fr: 'Jours de conservation des rapports de recherche : {plan}',
  hi: '{plan} प्लान में गहन शोध रिपोर्ट रखने के दिन',
  it: 'Giorni di conservazione dei rapporti di ricerca: {plan}',
  ja: '{plan} プランのディープリサーチレポート保存日数',
  pt: 'Dias de retenção do relatório de pesquisa no {plan}',
  ru: 'Сколько дней хранить отчёт исследования: {plan}',
  th: 'จำนวนวันที่เก็บรายงานการค้นคว้าเชิงลึกในแพ็กเกจ {plan}',
  zh: '{plan} 套餐深度研究报告保留天数',
};

const DESCRIPTION: RegistrySettingLocaleTexts = {
  en: 'Days a Deep research report is kept on the {plan} plan when the plan itself states none. 0 means it is never deleted. A change touches only jobs started after it. Nothing reads it until the new price rule is released.',
  ar: 'عدد الأيام التي يُحتفظ فيها بتقرير البحث المعمّق في خطة {plan} عندما لا تحدد الخطة نفسها عددًا. القيمة 0 تعني أنه لا يُحذف أبدًا. يسري التغيير على المهام التي تبدأ بعده فقط. لا يقرأ أي شيء هذه القيمة حتى تُطلق قاعدة السعر الجديدة.',
  de: 'So viele Tage wird ein Tiefenrecherche-Bericht im Tarif {plan} aufbewahrt, wenn der Tarif selbst nichts vorgibt. 0 bedeutet, er wird nie gelöscht. Eine Änderung gilt nur für danach gestartete Aufträge. Der Wert wird erst gelesen, wenn die neue Preisregel veröffentlicht ist.',
  es: 'Días que se conserva un informe de investigación profunda en el plan {plan} cuando el propio plan no indica ninguno. 0 significa que nunca se borra. Un cambio solo afecta a los trabajos iniciados después. Nada lo lee hasta que se publique la nueva regla de precios.',
  fa: 'تعداد روزهایی که گزارش پژوهش عمیق در طرح {plan} نگه داشته می‌شود، وقتی خود طرح عددی تعیین نکرده باشد. مقدار 0 یعنی هرگز حذف نمی‌شود. تغییر فقط بر کارهایی که پس از آن شروع شوند اثر دارد. تا زمان انتشار قاعدهٔ قیمت‌گذاری جدید هیچ چیز این مقدار را نمی‌خواند.',
  fr: "Nombre de jours pendant lesquels un rapport de recherche approfondie est conservé avec le forfait {plan} quand le forfait lui-même n'en indique aucun. 0 signifie qu'il n'est jamais supprimé. Une modification ne concerne que les tâches lancées ensuite. Rien ne lit cette valeur tant que la nouvelle règle de prix n'est pas publiée.",
  hi: 'जब {plan} प्लान में खुद कोई संख्या न हो, तब गहन शोध रिपोर्ट इतने दिन रखी जाती है। 0 का अर्थ है कि वह कभी नहीं हटाई जाती। बदलाव केवल उसके बाद शुरू हुए कार्यों पर लागू होता है। नया मूल्य नियम जारी होने तक इसे कुछ भी नहीं पढ़ता।',
  it: 'Giorni per cui un rapporto di ricerca approfondita viene conservato nel piano {plan} quando il piano stesso non ne indica. 0 significa che non viene mai eliminato. Una modifica vale solo per i lavori avviati dopo. Nulla legge questo valore finché la nuova regola di prezzo non è rilasciata.',
  ja: '{plan} プランで、プラン自体に指定がない場合にディープリサーチのレポートを保存する日数です。0 は削除しないことを意味します。変更はその後に開始したジョブにのみ適用されます。新しい料金ルールが公開されるまで、この値はどこからも読まれません。',
  pt: 'Dias em que um relatório de pesquisa aprofundada é mantido no plano {plan} quando o próprio plano não define nenhum. 0 significa que ele nunca é apagado. Uma mudança vale só para trabalhos iniciados depois dela. Nada lê este valor até que a nova regra de preço seja lançada.',
  ru: 'Сколько дней хранится отчёт глубокого исследования в тарифе {plan}, если сам тариф срок не задаёт. 0 означает, что отчёт не удаляется никогда. Изменение касается только задач, запущенных после него. Значение нигде не читается, пока не выпущено новое правило цены.',
  th: 'จำนวนวันที่เก็บรายงานการค้นคว้าเชิงลึกในแพ็กเกจ {plan} เมื่อแพ็กเกจเองไม่ได้กำหนดไว้ 0 หมายถึงไม่ถูกลบเลย การเปลี่ยนค่ามีผลเฉพาะงานที่เริ่มหลังจากนั้น ยังไม่มีส่วนใดอ่านค่านี้จนกว่าจะเปิดใช้กฎราคาใหม่',
  zh: '当 {plan} 套餐本身未指定时，深度研究报告保留的天数。0 表示永不删除。修改只影响之后开始的任务。在新的定价规则发布之前，没有任何功能读取此值。',
};

function forPlan(texts: RegistrySettingLocaleTexts, plan: string): RegistrySettingLocaleTexts {
  const filled = { ...texts };
  for (const locale of Object.values(Locale)) {
    filled[locale] = texts[locale].replaceAll('{plan}', plan);
  }
  return filled;
}

export const AUTH_DEEP_RESEARCH_RETENTION_SETTING_TEXT: RegistrySettingTextDictionary =
  Object.fromEntries(
    PLANS.map((plan) => [
      `auth.deepResearchRetentionDays${plan}`,
      { title: forPlan(TITLE, plan), description: forPlan(DESCRIPTION, plan) },
    ]),
  );
