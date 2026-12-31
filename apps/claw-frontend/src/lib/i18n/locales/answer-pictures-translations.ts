import { Locale } from '@/enums/locale.enum';
import type { AnswerPicturesTranslation } from '@/types/answer-pictures-i18n.types';

/** The picture cards under an answer that used web pages. All 13 locales. */
export const ANSWER_PICTURES_TRANSLATIONS: Record<Locale, AnswerPicturesTranslation> = {
  [Locale.EN]: {
    title: 'Pictures from the pages used',
    enlarge: 'Enlarge picture',
    download: 'Download picture',
    openPage: 'Open the page',
    rights: 'Pictures belong to their owners. Check the page before you reuse one.',
    unavailable: 'This picture is no longer available.',
  },
  [Locale.AR]: {
    title: 'صور من الصفحات المستخدمة',
    enlarge: 'تكبير الصورة',
    download: 'تنزيل الصورة',
    openPage: 'فتح الصفحة',
    rights: 'الصور ملك لأصحابها. راجع الصفحة قبل إعادة استخدام أي صورة.',
    unavailable: 'لم تعد هذه الصورة متاحة.',
  },
  [Locale.DE]: {
    title: 'Bilder von den verwendeten Seiten',
    enlarge: 'Bild vergrößern',
    download: 'Bild herunterladen',
    openPage: 'Seite öffnen',
    rights:
      'Die Bilder gehören ihren Eigentümern. Sieh auf der Seite nach, bevor du eines weiterverwendest.',
    unavailable: 'Dieses Bild ist nicht mehr verfügbar.',
  },
  [Locale.ES]: {
    title: 'Imágenes de las páginas usadas',
    enlarge: 'Ampliar imagen',
    download: 'Descargar imagen',
    openPage: 'Abrir la página',
    rights:
      'Las imágenes pertenecen a sus propietarios. Consulta la página antes de reutilizar una.',
    unavailable: 'Esta imagen ya no está disponible.',
  },
  [Locale.FA]: {
    title: 'تصویرهایی از صفحه‌های استفاده‌شده',
    enlarge: 'بزرگ‌کردن تصویر',
    download: 'دانلود تصویر',
    openPage: 'بازکردن صفحه',
    rights: 'تصویرها متعلق به صاحبانشان هستند. پیش از استفادهٔ دوباره، صفحه را بررسی کنید.',
    unavailable: 'این تصویر دیگر در دسترس نیست.',
  },
  [Locale.FR]: {
    title: 'Images des pages utilisées',
    enlarge: 'Agrandir l’image',
    download: 'Télécharger l’image',
    openPage: 'Ouvrir la page',
    rights:
      'Les images appartiennent à leurs propriétaires. Consultez la page avant d’en réutiliser une.',
    unavailable: 'Cette image n’est plus disponible.',
  },
  [Locale.HI]: {
    title: 'इस्तेमाल किए गए पेजों की तस्वीरें',
    enlarge: 'तस्वीर बड़ी करें',
    download: 'तस्वीर डाउनलोड करें',
    openPage: 'पेज खोलें',
    rights: 'तस्वीरें उनके मालिकों की हैं। दोबारा इस्तेमाल करने से पहले पेज देखें।',
    unavailable: 'यह तस्वीर अब उपलब्ध नहीं है।',
  },
  [Locale.IT]: {
    title: 'Immagini dalle pagine usate',
    enlarge: 'Ingrandisci immagine',
    download: 'Scarica immagine',
    openPage: 'Apri la pagina',
    rights:
      'Le immagini appartengono ai rispettivi proprietari. Controlla la pagina prima di riutilizzarne una.',
    unavailable: 'Questa immagine non è più disponibile.',
  },
  [Locale.JA]: {
    title: '参照したページの画像',
    enlarge: '画像を拡大',
    download: '画像をダウンロード',
    openPage: 'ページを開く',
    rights: '画像の権利は各所有者にあります。再利用する前にページを確認してください。',
    unavailable: 'この画像はもう利用できません。',
  },
  [Locale.PT]: {
    title: 'Imagens das páginas usadas',
    enlarge: 'Ampliar imagem',
    download: 'Baixar imagem',
    openPage: 'Abrir a página',
    rights: 'As imagens pertencem aos seus donos. Consulte a página antes de reutilizar uma.',
    unavailable: 'Esta imagem não está mais disponível.',
  },
  [Locale.RU]: {
    title: 'Изображения с использованных страниц',
    enlarge: 'Увеличить изображение',
    download: 'Скачать изображение',
    openPage: 'Открыть страницу',
    rights:
      'Изображения принадлежат их владельцам. Проверьте страницу, прежде чем использовать их снова.',
    unavailable: 'Это изображение больше недоступно.',
  },
  [Locale.TH]: {
    title: 'รูปภาพจากหน้าเว็บที่ใช้',
    enlarge: 'ขยายรูปภาพ',
    download: 'ดาวน์โหลดรูปภาพ',
    openPage: 'เปิดหน้าเว็บ',
    rights: 'รูปภาพเป็นของเจ้าของแต่ละราย โปรดตรวจสอบหน้าเว็บก่อนนำไปใช้ต่อ',
    unavailable: 'รูปภาพนี้ไม่พร้อมใช้งานแล้ว',
  },
  [Locale.ZH]: {
    title: '所用网页中的图片',
    enlarge: '放大图片',
    download: '下载图片',
    openPage: '打开网页',
    rights: '图片归其所有者所有。再次使用前请查看原网页。',
    unavailable: '此图片已不可用。',
  },
};
