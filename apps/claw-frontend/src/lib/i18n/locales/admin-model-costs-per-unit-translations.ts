import { Locale } from '@/enums/locale.enum';
import type { AdminModelCostsPerUnitTranslation } from '@/types/i18n.types';

/**
 * The per-unit price fields of the Model Prices form, in all 13 locales. Spread
 * into ADMIN_MODEL_COSTS_TRANSLATIONS so the keys live under
 * `adminModelCosts.perUnit.*`. Amounts are dollars with a decimal POINT in every
 * locale, because that is what the field parses.
 */
export const ADMIN_MODEL_COSTS_PER_UNIT_TRANSLATIONS: Record<
  Locale,
  AdminModelCostsPerUnitTranslation
> = {
  [Locale.EN]: {
    perUnit: {
      title: 'Price per unit',
      help: 'Dollars for one unit, up to 6 decimals. For models that bill by the picture, second, character, search or tool call instead of by token. Leave empty when the model has no price of that kind.',
      image: 'Per picture ($)',
      video: 'Per second of video ($)',
      audio: 'Per second of audio ($)',
      speech: 'Per character of speech ($)',
      search: 'Per search ($)',
      tool: 'Per tool call ($)',
    },
  },
  [Locale.AR]: {
    perUnit: {
      title: 'السعر لكل وحدة',
      help: 'الدولارات لوحدة واحدة، حتى 6 خانات عشرية. للنماذج التي تُحاسَب بالصورة أو الثانية أو الحرف أو البحث أو استدعاء الأداة بدل الرموز. اتركه فارغًا إذا لم يكن للنموذج سعر من هذا النوع.',
      image: 'لكل صورة ($)',
      video: 'لكل ثانية فيديو ($)',
      audio: 'لكل ثانية صوت ($)',
      speech: 'لكل حرف كلام ($)',
      search: 'لكل بحث ($)',
      tool: 'لكل استدعاء أداة ($)',
    },
  },
  [Locale.DE]: {
    perUnit: {
      title: 'Preis pro Einheit',
      help: 'Dollar für eine Einheit, bis zu 6 Nachkommastellen. Für Modelle, die pro Bild, Sekunde, Zeichen, Suche oder Werkzeugaufruf statt pro Token abrechnen. Leer lassen, wenn das Modell keinen solchen Preis hat.',
      image: 'Pro Bild ($)',
      video: 'Pro Sekunde Video ($)',
      audio: 'Pro Sekunde Audio ($)',
      speech: 'Pro Sprachzeichen ($)',
      search: 'Pro Suche ($)',
      tool: 'Pro Werkzeugaufruf ($)',
    },
  },
  [Locale.ES]: {
    perUnit: {
      title: 'Precio por unidad',
      help: 'Dólares por una unidad, hasta 6 decimales. Para modelos que cobran por imagen, segundo, carácter, búsqueda o llamada a herramienta en vez de por token. Déjalo vacío si el modelo no tiene un precio de ese tipo.',
      image: 'Por imagen ($)',
      video: 'Por segundo de vídeo ($)',
      audio: 'Por segundo de audio ($)',
      speech: 'Por carácter de voz ($)',
      search: 'Por búsqueda ($)',
      tool: 'Por llamada a herramienta ($)',
    },
  },
  [Locale.FA]: {
    perUnit: {
      title: 'قیمت هر واحد',
      help: 'دلار برای یک واحد، تا ۶ رقم اعشار. برای مدل‌هایی که به‌جای توکن بر اساس تصویر، ثانیه، نویسه، جست‌وجو یا فراخوانی ابزار محاسبه می‌شوند. اگر مدل چنین قیمتی ندارد، خالی بگذارید.',
      image: 'برای هر تصویر ($)',
      video: 'برای هر ثانیه ویدیو ($)',
      audio: 'برای هر ثانیه صدا ($)',
      speech: 'برای هر نویسه گفتار ($)',
      search: 'برای هر جست‌وجو ($)',
      tool: 'برای هر فراخوانی ابزار ($)',
    },
  },
  [Locale.FR]: {
    perUnit: {
      title: 'Prix par unité',
      help: "Dollars pour une unité, jusqu'à 6 décimales. Pour les modèles facturés à l'image, à la seconde, au caractère, à la recherche ou à l'appel d'outil plutôt qu'au jeton. Laissez vide si le modèle n'a pas de prix de ce type.",
      image: 'Par image ($)',
      video: 'Par seconde de vidéo ($)',
      audio: 'Par seconde d’audio ($)',
      speech: 'Par caractère de voix ($)',
      search: 'Par recherche ($)',
      tool: 'Par appel d’outil ($)',
    },
  },
  [Locale.HI]: {
    perUnit: {
      title: 'प्रति इकाई कीमत',
      help: 'एक इकाई के डॉलर, 6 दशमलव तक। उन मॉडलों के लिए जो टोकन की जगह तस्वीर, सेकंड, अक्षर, खोज या टूल कॉल पर बिल करते हैं। अगर मॉडल की ऐसी कोई कीमत नहीं है तो खाली छोड़ें।',
      image: 'प्रति तस्वीर ($)',
      video: 'प्रति वीडियो सेकंड ($)',
      audio: 'प्रति ऑडियो सेकंड ($)',
      speech: 'प्रति बोले गए अक्षर ($)',
      search: 'प्रति खोज ($)',
      tool: 'प्रति टूल कॉल ($)',
    },
  },
  [Locale.IT]: {
    perUnit: {
      title: 'Prezzo per unità',
      help: 'Dollari per una unità, fino a 6 decimali. Per i modelli fatturati a immagine, secondo, carattere, ricerca o chiamata a strumento invece che a token. Lascia vuoto se il modello non ha un prezzo di quel tipo.',
      image: 'Per immagine ($)',
      video: 'Per secondo di video ($)',
      audio: 'Per secondo di audio ($)',
      speech: 'Per carattere di voce ($)',
      search: 'Per ricerca ($)',
      tool: 'Per chiamata a strumento ($)',
    },
  },
  [Locale.JA]: {
    perUnit: {
      title: '単位あたりの料金',
      help: '1単位あたりのドル（小数点以下6桁まで）。トークンではなく、画像・秒・文字・検索・ツール呼び出し単位で課金されるモデル向けです。そのような料金がない場合は空欄にしてください。',
      image: '画像1枚あたり（$）',
      video: '動画1秒あたり（$）',
      audio: '音声1秒あたり（$）',
      speech: '音声合成1文字あたり（$）',
      search: '検索1回あたり（$）',
      tool: 'ツール呼び出し1回あたり（$）',
    },
  },
  [Locale.PT]: {
    perUnit: {
      title: 'Preço por unidade',
      help: 'Dólares por uma unidade, até 6 casas decimais. Para modelos cobrados por imagem, segundo, caractere, pesquisa ou chamada de ferramenta em vez de por token. Deixe vazio se o modelo não tiver preço desse tipo.',
      image: 'Por imagem ($)',
      video: 'Por segundo de vídeo ($)',
      audio: 'Por segundo de áudio ($)',
      speech: 'Por caractere de fala ($)',
      search: 'Por pesquisa ($)',
      tool: 'Por chamada de ferramenta ($)',
    },
  },
  [Locale.RU]: {
    perUnit: {
      title: 'Цена за единицу',
      help: 'Доллары за одну единицу, до 6 знаков после запятой. Для моделей, которые тарифицируются за изображение, секунду, символ, поиск или вызов инструмента, а не за токены. Оставьте пустым, если у модели нет такой цены.',
      image: 'За изображение ($)',
      video: 'За секунду видео ($)',
      audio: 'За секунду аудио ($)',
      speech: 'За символ озвучки ($)',
      search: 'За поиск ($)',
      tool: 'За вызов инструмента ($)',
    },
  },
  [Locale.TH]: {
    perUnit: {
      title: 'ราคาต่อหน่วย',
      help: 'ดอลลาร์ต่อหนึ่งหน่วย ทศนิยมได้ถึง 6 ตำแหน่ง สำหรับโมเดลที่คิดเงินตามภาพ วินาที ตัวอักษร การค้นหา หรือการเรียกเครื่องมือ แทนการคิดตามโทเคน เว้นว่างไว้หากโมเดลไม่มีราคาประเภทนั้น',
      image: 'ต่อภาพ ($)',
      video: 'ต่อวินาทีของวิดีโอ ($)',
      audio: 'ต่อวินาทีของเสียง ($)',
      speech: 'ต่อตัวอักษรของเสียงพูด ($)',
      search: 'ต่อการค้นหา ($)',
      tool: 'ต่อการเรียกเครื่องมือ ($)',
    },
  },
  [Locale.ZH]: {
    perUnit: {
      title: '每单位价格',
      help: '一个单位的美元价格，最多 6 位小数。适用于按图片、秒、字符、搜索或工具调用计费而非按令牌计费的模型。如果模型没有此类价格，请留空。',
      image: '每张图片（$）',
      video: '每秒视频（$）',
      audio: '每秒音频（$）',
      speech: '每个语音字符（$）',
      search: '每次搜索（$）',
      tool: '每次工具调用（$）',
    },
  },
};
