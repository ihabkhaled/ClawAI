/* oxlint-disable security/detect-object-injection -- indexes are the engine's own positions; keys are read from the object itself */
import { CompareNote, CompareReason } from './compare.enum';
import type { CompareTexts, CompareWords } from './compare.types';

/** `words` follows CompareWords, `notes` CompareNote, `reasons` CompareReason, then the settings. */
function texts(
  words: string,
  notes: readonly string[],
  reasons: readonly string[],
  settings: readonly string[],
): CompareTexts {
  const list = words.split('|');
  const at = (values: readonly string[], index: number): string => values[index] ?? '';
  const keys: readonly (keyof CompareWords)[] = [
    'title',
    'firstFile',
    'secondFile',
    'noDifferences',
    'added',
    'removed',
    'changed',
    'change',
    'where',
    'before',
    'after',
    'page',
    'line',
    'row',
    'column',
    'table',
    'key',
  ];
  return {
    words: Object.fromEntries(keys.map((key, index) => [key, at(list, index)])) as CompareWords,
    notes: Object.fromEntries(
      Object.values(CompareNote).map((note, index) => [note, at(notes, index)]),
    ) as Record<CompareNote, string>,
    reasons: Object.fromEntries(
      Object.values(CompareReason).map((reason, index) => [reason, at(reasons, index)]),
    ),
    settings: {
      enabled: at(settings, 0),
      maxDifferences: at(settings, 1),
      maxLines: at(settings, 2),
      maxTextBytes: at(settings, 3),
    },
  };
}

/** The report, its refusals and the admin labels, in the 13 app languages. */
export const COMPARE_TRANSLATIONS: ReadonlyMap<string, CompareTexts> = new Map([
  [
    'en',
    texts(
      'Comparison report|First file|Second file|No differences found.|Added|Removed|Changed|Change|Where|Before|After|Page|Line|Row|Column|Table|Key',
      [
        'Only the text was compared, not formatting, images or layout.',
        'Line endings and trailing spaces were ignored.',
        'Only cell values were compared, not formulas or formatting.',
        'The columns are in a different order.',
        'The rows are in a different order.',
        'The keys are in a different order.',
      ],
      [
        'Comparing needs exactly two files.',
        'This file has no text to compare. It looks like a scan.',
        'This file could not be read.',
      ],
      [
        'Compare two files and report the differences.',
        'Most differences one report lists; more is refused, never cut.',
        'Longest text or document, in lines, that is compared.',
        'Most text read out of one document.',
      ],
    ),
  ],
  [
    'ar',
    texts(
      'تقرير المقارنة|الملف الأول|الملف الثاني|لا توجد اختلافات.|أُضيف|حُذف|تغيّر|التغيير|الموضع|قبل|بعد|صفحة|سطر|صف|عمود|جدول|المفتاح',
      [
        'تمت مقارنة النص فقط، لا التنسيق ولا الصور ولا التخطيط.',
        'تم تجاهل نهايات الأسطر والمسافات في آخرها.',
        'تمت مقارنة قيم الخلايا فقط، لا الصيغ ولا التنسيق.',
        'ترتيب الأعمدة مختلف.',
        'ترتيب الصفوف مختلف.',
        'ترتيب المفاتيح مختلف.',
      ],
      [
        'تحتاج المقارنة إلى ملفين بالضبط.',
        'لا يحتوي هذا الملف على نص للمقارنة. يبدو أنه ممسوح ضوئيًا.',
        'تعذّرت قراءة هذا الملف.',
      ],
      [
        'مقارنة ملفين وعرض الاختلافات.',
        'أقصى عدد اختلافات في التقرير؛ ما زاد يُرفض ولا يُقتطع.',
        'أطول نص أو مستند يُقارَن، بالأسطر.',
        'أقصى قدر من النص يُقرأ من مستند واحد.',
      ],
    ),
  ],
  [
    'de',
    texts(
      'Vergleichsbericht|Erste Datei|Zweite Datei|Keine Unterschiede gefunden.|Hinzugefügt|Entfernt|Geändert|Änderung|Stelle|Vorher|Nachher|Seite|Zeile|Datenzeile|Spalte|Tabelle|Schlüssel',
      [
        'Nur der Text wurde verglichen, nicht Formatierung, Bilder oder Layout.',
        'Zeilenenden und Leerzeichen am Zeilenende wurden ignoriert.',
        'Nur Zellwerte wurden verglichen, nicht Formeln oder Formatierung.',
        'Die Spalten stehen in anderer Reihenfolge.',
        'Die Zeilen stehen in anderer Reihenfolge.',
        'Die Schlüssel stehen in anderer Reihenfolge.',
      ],
      [
        'Zum Vergleichen sind genau zwei Dateien nötig.',
        'Diese Datei hat keinen Text zum Vergleichen. Sie sieht wie ein Scan aus.',
        'Diese Datei konnte nicht gelesen werden.',
      ],
      [
        'Zwei Dateien vergleichen und die Unterschiede berichten.',
        'Höchstzahl der Unterschiede in einem Bericht; mehr wird abgelehnt, nie gekürzt.',
        'Längster Text oder längstes Dokument, in Zeilen, das verglichen wird.',
        'Höchstmenge an Text, die aus einem Dokument gelesen wird.',
      ],
    ),
  ],
  [
    'es',
    texts(
      'Informe de comparación|Primer archivo|Segundo archivo|No se encontraron diferencias.|Añadido|Eliminado|Cambiado|Cambio|Dónde|Antes|Después|Página|Línea|Fila|Columna|Tabla|Clave',
      [
        'Solo se comparó el texto, no el formato, las imágenes ni el diseño.',
        'Se ignoraron los finales de línea y los espacios finales.',
        'Solo se compararon los valores de las celdas, no las fórmulas ni el formato.',
        'Las columnas están en otro orden.',
        'Las filas están en otro orden.',
        'Las claves están en otro orden.',
      ],
      [
        'Para comparar se necesitan exactamente dos archivos.',
        'Este archivo no tiene texto que comparar. Parece un escaneo.',
        'No se pudo leer este archivo.',
      ],
      [
        'Comparar dos archivos e informar de las diferencias.',
        'Máximo de diferencias en un informe; si hay más se rechaza, nunca se recorta.',
        'Texto o documento más largo, en líneas, que se compara.',
        'Máximo de texto leído de un documento.',
      ],
    ),
  ],
  [
    'fa',
    texts(
      'گزارش مقایسه|پرونده اول|پرونده دوم|هیچ تفاوتی پیدا نشد.|افزوده شد|حذف شد|تغییر کرد|تغییر|محل|قبل|بعد|صفحه|خط|ردیف|ستون|جدول|کلید',
      [
        'فقط متن مقایسه شد، نه قالب‌بندی، تصویرها یا چیدمان.',
        'پایان خط‌ها و فاصله‌های انتهای خط نادیده گرفته شد.',
        'فقط مقدار خانه‌ها مقایسه شد، نه فرمول‌ها یا قالب‌بندی.',
        'ترتیب ستون‌ها فرق دارد.',
        'ترتیب ردیف‌ها فرق دارد.',
        'ترتیب کلیدها فرق دارد.',
      ],
      [
        'برای مقایسه دقیقاً دو پرونده لازم است.',
        'این پرونده متنی برای مقایسه ندارد. به نظر اسکن است.',
        'این پرونده خوانده نشد.',
      ],
      [
        'مقایسه دو پرونده و گزارش تفاوت‌ها.',
        'بیشترین تعداد تفاوت در یک گزارش؛ بیشتر از آن رد می‌شود و بریده نمی‌شود.',
        'بلندترین متن یا سند قابل مقایسه، بر حسب خط.',
        'بیشترین متنی که از یک سند خوانده می‌شود.',
      ],
    ),
  ],
  [
    'fr',
    texts(
      'Rapport de comparaison|Premier fichier|Second fichier|Aucune différence trouvée.|Ajouté|Supprimé|Modifié|Changement|Emplacement|Avant|Après|Page|Ligne|Rangée|Colonne|Tableau|Clé',
      [
        'Seul le texte a été comparé, pas la mise en forme, les images ni la mise en page.',
        'Les fins de ligne et les espaces en fin de ligne ont été ignorés.',
        'Seules les valeurs des cellules ont été comparées, pas les formules ni la mise en forme.',
        'Les colonnes sont dans un ordre différent.',
        'Les rangées sont dans un ordre différent.',
        'Les clés sont dans un ordre différent.',
      ],
      [
        'La comparaison nécessite exactement deux fichiers.',
        "Ce fichier n'a pas de texte à comparer. Il ressemble à un scan.",
        "Ce fichier n'a pas pu être lu.",
      ],
      [
        'Comparer deux fichiers et signaler les différences.',
        'Nombre maximal de différences par rapport ; au-delà, refus, jamais de coupure.',
        'Longueur maximale, en lignes, du texte ou document comparé.',
        'Quantité maximale de texte lue dans un document.',
      ],
    ),
  ],
  [
    'hi',
    texts(
      'तुलना रिपोर्ट|पहली फ़ाइल|दूसरी फ़ाइल|कोई अंतर नहीं मिला।|जोड़ा गया|हटाया गया|बदला गया|बदलाव|कहाँ|पहले|बाद में|पृष्ठ|पंक्ति|रो|कॉलम|तालिका|कुंजी',
      [
        'केवल टेक्स्ट की तुलना की गई, फ़ॉर्मेटिंग, चित्र या लेआउट की नहीं।',
        'पंक्ति के अंत और पीछे के खाली स्थान अनदेखे किए गए।',
        'केवल सेल के मानों की तुलना की गई, सूत्रों या फ़ॉर्मेटिंग की नहीं।',
        'कॉलम का क्रम अलग है।',
        'रो का क्रम अलग है।',
        'कुंजियों का क्रम अलग है।',
      ],
      [
        'तुलना के लिए ठीक दो फ़ाइलें चाहिए।',
        'इस फ़ाइल में तुलना के लिए टेक्स्ट नहीं है। यह स्कैन लगती है।',
        'यह फ़ाइल पढ़ी नहीं जा सकी।',
      ],
      [
        'दो फ़ाइलों की तुलना करें और अंतर बताएँ।',
        'एक रिपोर्ट में अधिकतम अंतर; इससे अधिक होने पर अस्वीकार, काटा नहीं जाता।',
        'तुलना किए जाने वाले टेक्स्ट या दस्तावेज़ की अधिकतम पंक्तियाँ।',
        'एक दस्तावेज़ से पढ़ा जाने वाला अधिकतम टेक्स्ट।',
      ],
    ),
  ],
  [
    'it',
    texts(
      'Rapporto di confronto|Primo file|Secondo file|Nessuna differenza trovata.|Aggiunto|Rimosso|Modificato|Modifica|Posizione|Prima|Dopo|Pagina|Riga|Record|Colonna|Tabella|Chiave',
      [
        'È stato confrontato solo il testo, non la formattazione, le immagini o il layout.',
        'I fine riga e gli spazi finali sono stati ignorati.',
        'Sono stati confrontati solo i valori delle celle, non le formule o la formattazione.',
        'Le colonne sono in un ordine diverso.',
        'Le righe sono in un ordine diverso.',
        'Le chiavi sono in un ordine diverso.',
      ],
      [
        'Per il confronto servono esattamente due file.',
        'Questo file non ha testo da confrontare. Sembra una scansione.',
        'Non è stato possibile leggere questo file.',
      ],
      [
        'Confronta due file e riporta le differenze.',
        'Numero massimo di differenze in un rapporto; oltre viene rifiutato, mai tagliato.',
        'Lunghezza massima, in righe, del testo o documento confrontato.',
        'Quantità massima di testo letta da un documento.',
      ],
    ),
  ],
  [
    'ja',
    texts(
      '比較レポート|1つ目のファイル|2つ目のファイル|違いはありません。|追加|削除|変更|種類|場所|変更前|変更後|ページ|行|レコード|列|表|キー',
      [
        '比較したのは本文のみです。書式、画像、レイアウトは対象外です。',
        '改行コードと行末の空白は無視しました。',
        '比較したのはセルの値のみです。数式と書式は対象外です。',
        '列の順序が異なります。',
        '行の順序が異なります。',
        'キーの順序が異なります。',
      ],
      [
        '比較にはファイルがちょうど2つ必要です。',
        'このファイルには比較できる文字がありません。スキャン画像のようです。',
        'このファイルを読み取れませんでした。',
      ],
      [
        '2つのファイルを比較して違いを報告します。',
        '1件のレポートに載せる違いの上限。超える場合は切り捨てずに拒否します。',
        '比較する文章や文書の最大行数。',
        '1つの文書から読み取る文字の上限。',
      ],
    ),
  ],
  [
    'pt',
    texts(
      'Relatório de comparação|Primeiro arquivo|Segundo arquivo|Nenhuma diferença encontrada.|Adicionado|Removido|Alterado|Alteração|Onde|Antes|Depois|Página|Linha|Registro|Coluna|Tabela|Chave',
      [
        'Apenas o texto foi comparado, não a formatação, as imagens ou o layout.',
        'Fins de linha e espaços finais foram ignorados.',
        'Apenas os valores das células foram comparados, não fórmulas ou formatação.',
        'As colunas estão em outra ordem.',
        'As linhas estão em outra ordem.',
        'As chaves estão em outra ordem.',
      ],
      [
        'Para comparar são necessários exatamente dois arquivos.',
        'Este arquivo não tem texto para comparar. Parece uma digitalização.',
        'Não foi possível ler este arquivo.',
      ],
      [
        'Comparar dois arquivos e relatar as diferenças.',
        'Máximo de diferenças em um relatório; acima disso é recusado, nunca cortado.',
        'Maior texto ou documento comparado, em linhas.',
        'Máximo de texto lido de um documento.',
      ],
    ),
  ],
  [
    'ru',
    texts(
      'Отчёт о сравнении|Первый файл|Второй файл|Различий не найдено.|Добавлено|Удалено|Изменено|Изменение|Где|Было|Стало|Страница|Строка|Запись|Столбец|Таблица|Ключ',
      [
        'Сравнивался только текст, без форматирования, изображений и макета.',
        'Концы строк и пробелы в конце строк не учитывались.',
        'Сравнивались только значения ячеек, без формул и форматирования.',
        'Столбцы идут в другом порядке.',
        'Строки идут в другом порядке.',
        'Ключи идут в другом порядке.',
      ],
      [
        'Для сравнения нужно ровно два файла.',
        'В этом файле нет текста для сравнения. Похоже на скан.',
        'Не удалось прочитать этот файл.',
      ],
      [
        'Сравнивать два файла и показывать различия.',
        'Наибольшее число различий в отчёте; сверх него отказ, отчёт не обрезается.',
        'Наибольшая длина сравниваемого текста или документа в строках.',
        'Наибольший объём текста, читаемый из одного документа.',
      ],
    ),
  ],
  [
    'th',
    texts(
      'รายงานการเปรียบเทียบ|ไฟล์แรก|ไฟล์ที่สอง|ไม่พบความแตกต่าง|เพิ่ม|ลบ|เปลี่ยน|การเปลี่ยนแปลง|ตำแหน่ง|ก่อน|หลัง|หน้า|บรรทัด|แถว|คอลัมน์|ตาราง|คีย์',
      [
        'เปรียบเทียบเฉพาะข้อความ ไม่รวมรูปแบบ รูปภาพ หรือการจัดหน้า',
        'ไม่นับการขึ้นบรรทัดและช่องว่างท้ายบรรทัด',
        'เปรียบเทียบเฉพาะค่าในเซลล์ ไม่รวมสูตรหรือรูปแบบ',
        'ลำดับคอลัมน์ต่างกัน',
        'ลำดับแถวต่างกัน',
        'ลำดับคีย์ต่างกัน',
      ],
      ['การเปรียบเทียบต้องใช้สองไฟล์พอดี', 'ไฟล์นี้ไม่มีข้อความให้เปรียบเทียบ ดูเหมือนภาพสแกน', 'อ่านไฟล์นี้ไม่ได้'],
      [
        'เปรียบเทียบสองไฟล์และรายงานความแตกต่าง',
        'จำนวนความแตกต่างสูงสุดต่อรายงาน หากเกินจะปฏิเสธ ไม่ตัดทอน',
        'ความยาวสูงสุดของข้อความหรือเอกสารที่เปรียบเทียบ (บรรทัด)',
        'ปริมาณข้อความสูงสุดที่อ่านจากเอกสารหนึ่ง',
      ],
    ),
  ],
  [
    'zh',
    texts(
      '比较报告|第一个文件|第二个文件|未发现差异。|新增|删除|修改|变化|位置|修改前|修改后|页|行|记录|列|表|键',
      [
        '仅比较了文字，未比较格式、图片和版式。',
        '已忽略换行符和行尾空格。',
        '仅比较了单元格的值，未比较公式和格式。',
        '列的顺序不同。',
        '行的顺序不同。',
        '键的顺序不同。',
      ],
      ['比较需要正好两个文件。', '此文件没有可比较的文字，看起来是扫描件。', '无法读取此文件。'],
      [
        '比较两个文件并报告差异。',
        '一份报告最多列出的差异数；超出则拒绝，绝不截断。',
        '可比较的文本或文档的最大行数。',
        '从一个文档中读取的最大文字量。',
      ],
    ),
  ],
]);
