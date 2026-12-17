import type { PublicPageSeoCopy } from '@/types/content-registry.types';
import type { ReadingTheWebDictionary } from '@/types/deep-research-marketing-content.types';

/** Public "How we read the web" page copy (fa). Shape and rules: `ReadingTheWebDictionary`. */
export const FA_READING_THE_WEB_CONTENT: ReadingTheWebDictionary = {
  eyebrow: 'خوانندهٔ ما',
  title: 'ما وب را چگونه می‌خوانیم',
  intro:
    'وقتی ClawAI دربارهٔ یک پرسش پژوهش می‌کند، صفحه‌های عمومی وب را از طرف شما می‌خواند. این صفحه می‌گوید خوانندهٔ ما چگونه رفتار می‌کند و صاحب یک سایت، یا هر کسی که در صفحه‌ای از او نام رفته، چگونه می‌تواند از ما بخواهد متوقف شویم.',
  sectionNavLabel: 'در این صفحه',
  sections: [
    {
      title: 'ما که هستیم',
      body: 'خوانندهٔ ما ClawAI-ResearchBot نام دارد. درخواست‌های ساده‌اش این نام را دارند، پس آن را در گزارش‌های (لاگ) سرورتان می‌بینید. قواعدی که در فایل robots.txt برای ClawAI-ResearchBot می‌نویسید دربارهٔ او اعمال می‌شود. بعضی صفحه‌ها با یک مرورگر معمولی باز می‌شوند و آن بازدیدها این نام را ندارند؛ بررسی robots.txt در هر دو حالت اول انجام می‌شود.',
    },
    {
      title: 'robots.txt',
      body: 'خوانندهٔ ما پیش از باز کردن یک صفحه، robots.txt سایت را می‌خواند و آنچه را فایل برایش ممنوع کرده باز نمی‌کند. درخواست‌هایش را با فاصله می‌فرستد. فقط یک استثنا: وقتی کسی یک پیوند مشخص به ClawAI می‌دهد و می‌خواهد همان صفحه خوانده شود، فقط همان یک صفحه را می‌خواند.',
    },
    {
      title: 'چه می‌خواند',
      body: 'فقط صفحه‌های عمومی. وارد حساب نمی‌شود، از حساب کسی استفاده نمی‌کند و تلاش نمی‌کند ورود یا دیوار پرداخت را دور بزند.',
    },
    {
      title: 'درخواست توقف یا حذف',
      body: 'برای اینکه از ما بخواهید سایتتان را نخوانیم، در robots.txt قواعدی برای ClawAI-ResearchBot اضافه کنید. برای اینکه از ما بخواهید صفحه یا پستی از شما را از نتایج پژوهش ذخیره‌شده حذف کنیم، نشانی صفحه و در صورت امکان سایت یا شخصِ صاحبش را برایمان بنویسید. بررسی می‌کنیم و اقدام می‌کنیم.',
    },
  ],
  contactLabel: 'نامه به',
  featuresCta: 'ببینید ClawAI چه می‌تواند',
};

export const FA_READING_THE_WEB_SEO: PublicPageSeoCopy = {
  title: 'ClawAI وب را چگونه می‌خواند: نام خواننده، robots.txt و راه درخواست توقف از ما',
  description:
    'نام خوانندهٔ پژوهشی ClawAI، چگونگی پیروی‌اش از robots.txt، آنچه می‌خواند و اینکه صاحب سایت یا یک شخص چگونه می‌تواند از ما بخواهد متوقف شویم یا چیزی را حذف کنیم.',
  keywords: [
    'ClawAI-ResearchBot',
    'robots.txt',
    'خزندهٔ هوش مصنوعی',
    'حذف صفحه‌ام از پژوهش هوش مصنوعی',
  ],
};
