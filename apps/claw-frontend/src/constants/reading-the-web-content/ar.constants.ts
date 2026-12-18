import type { PublicPageSeoCopy } from '@/types/content-registry.types';
import type { ReadingTheWebDictionary } from '@/types/deep-research-marketing-content.types';

/** Public "How we read the web" page copy (ar). Shape and rules: `ReadingTheWebDictionary`. */
export const AR_READING_THE_WEB_CONTENT: ReadingTheWebDictionary = {
  eyebrow: 'قارئنا',
  title: 'كيف نقرأ الويب',
  intro:
    'حين يبحث ClawAI في سؤال، فإنه يقرأ صفحات ويب عامة نيابةً عنك. تبيّن هذه الصفحة كيف يتصرف قارئنا وكيف يستطيع صاحب موقع، أو أي شخص ورد ذكره في صفحة، أن يطلب منا التوقف.',
  sectionNavLabel: 'في هذه الصفحة',
  sections: [
    {
      title: 'من نحن',
      body: 'اسم قارئنا ClawAI-ResearchBot. تحمل طلباته العادية هذا الاسم، فتراه في سجلات خادمك. وتسري عليه القواعد التي تكتبها لـ ClawAI-ResearchBot في ملف robots.txt. تُفتح بعض الصفحات بمتصفح عادي، ولا تحمل تلك الزيارات هذا الاسم؛ ويأتي فحص ملف robots.txt أولًا في الحالتين.',
    },
    {
      title: 'robots.txt',
      body: 'قبل أن يفتح قارئنا صفحة يقرأ ملف robots.txt للموقع ولا يفتح ما يمنعه الملف عنه. ويباعد بين طلباته. استثناء واحد فقط: حين يعطي شخص ClawAI رابطًا واحدًا ويطلب قراءة تلك الصفحة، فإنه يقرأ تلك الصفحة وحدها.',
    },
    {
      title: 'ما الذي يقرؤه',
      body: 'الصفحات العامة فقط. لا يسجّل الدخول، ولا يستخدم حساب أحد، ولا يحاول الالتفاف على تسجيل دخول أو جدار دفع.',
    },
    {
      title: 'اطلب منا التوقف أو إزالة شيء',
      body: 'لتطلب منا ألا نقرأ موقعك، أضف قواعد لـ ClawAI-ResearchBot إلى ملف robots.txt الخاص بك. ولتطلب إزالة صفحة أو منشور لك من نتائج البحث المحفوظة، راسلنا بعنوان الصفحة، وإن أمكن الموقع أو الشخص الذي تعود إليه. سنراجع الطلب ونتصرف بناءً عليه.',
    },
    {
      title: 'طلبات الإزالة',
      body: 'لإزالة صفحة أو منشور أو شيء يخصّك من أبحاثنا، اكتب إلى العنوان أدناه واجعل الموضوع «Removal request». أخبرنا بعنوان الصفحة أو الموقع، وما الذي يجب أن يُزال، وإن كان الأمر يخص شخصاً فمن هو. سنتوقف عن قراءة ذلك الموقع، ونحذف نسخ الصفحات التي نحتفظ بها منه، ونردّ عليك. يراجع شخص كل طلب، ولا يكلّف شيئاً، ولست مضطراً إلى ذكر سبب.',
    },
  ],
  contactLabel: 'راسلنا على',
  featuresCta: 'اطّلع على ما يستطيع ClawAI فعله',
};

export const AR_READING_THE_WEB_SEO: PublicPageSeoCopy = {
  title: 'كيف يقرأ ClawAI الويب: اسم قارئنا وrobots.txt وكيف تطلب منا التوقف',
  description:
    'اسم قارئ البحث في ClawAI، وكيف يلتزم بـ robots.txt، وما يقرؤه، وكيف يستطيع صاحب موقع أو شخص أن يطلب منا التوقف أو إزالة شيء.',
  keywords: [
    'ClawAI-ResearchBot',
    'robots.txt',
    'زاحف ذكاء اصطناعي',
    'إزالة صفحتي من البحث بالذكاء الاصطناعي',
  ],
};
