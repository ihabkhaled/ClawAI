/**
 * What the data engine's refusals say, in all 13 locales. `errorParams.reason` picks the message;
 * limits use the shared LIMIT_EXCEEDED text with its number.
 */
export const DATA_REASON_MESSAGES: Readonly<Record<string, string>> = {
  encoding: 'unreadable',
  binary: 'unreadable',
  syntax: 'unreadable',
  not_a_spreadsheet: 'unreadable',
  archive: 'unreadable',
  workbook: 'unreadable',
  not_parquet: 'unreadable',
  parquet: 'unreadable',
  empty: 'empty',
  active_content: 'unsafe',
  xml_dtd: 'unsafe',
  yaml_tag: 'unsafe',
  column: 'notInFile',
  sheet: 'notInFile',
  comparator: 'notInFile',
  split: 'notInFile',
  merge_order: 'notInFile',
  operation: 'notInFile',
  value_type: 'notInFile',
  toml_shape: 'notInFile',
  empty_result: 'emptyResult',
  choose_sheet: 'chooseSheet',
  no_common_columns: 'noCommonColumns',
  formula_values: 'formulaValues',
  parquet_codec: 'parquetCompression',
};

export const DATA_TRANSLATIONS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  en: {
    unreadable: 'I could not read this file. It looks damaged or is not the type it says it is.',
    empty: 'This file has no data.',
    unsafe: 'This file holds macros, links or definitions I will not open.',
    notInFile: 'This file does not have what that step needs.',
    emptyResult: 'No rows match, so no file was made.',
    chooseSheet: 'This file has several sheets. Which one?',
    noCommonColumns: 'These tables share no column. How should they be joined?',
    formulaValues:
      'This sheet has formulas without saved results. Open it in Excel or LibreOffice, save it and send it again.',
    parquetCompression:
      'This Parquet file uses a compression I cannot open. Save it with Snappy, Gzip or Zstandard.',
  },
  ar: {
    unreadable: 'تعذر عليّ قراءة هذا الملف. يبدو تالفًا أو ليس من النوع الذي يدل عليه.',
    empty: 'لا توجد بيانات في هذا الملف.',
    unsafe: 'يحتوي هذا الملف على وحدات ماكرو أو روابط أو تعريفات لن أفتحها.',
    notInFile: 'لا يحتوي هذا الملف على ما تحتاجه هذه الخطوة.',
    emptyResult: 'لا توجد صفوف مطابقة، لذلك لم يُنشأ أي ملف.',
    chooseSheet: 'في هذا الملف عدة أوراق. أيها تريد؟',
    noCommonColumns: 'لا يوجد عمود مشترك بين هذه الجداول. كيف أدمجها؟',
    formulaValues:
      'في هذه الورقة معادلات لم تُحفظ نتائجها. افتحها في Excel أو LibreOffice واحفظها ثم أرسلها من جديد.',
    parquetCompression:
      'يستخدم ملف Parquet هذا ضغطًا لا أستطيع فتحه. احفظه بضغط Snappy أو Gzip أو Zstandard.',
  },
  de: {
    unreadable: 'Diese Datei lässt sich nicht lesen. Sie ist beschädigt oder hat den falschen Typ.',
    empty: 'Diese Datei enthält keine Daten.',
    unsafe: 'Diese Datei enthält Makros, Verknüpfungen oder Definitionen, die ich nicht öffne.',
    notInFile: 'Dieser Datei fehlt, was der Schritt braucht.',
    emptyResult: 'Keine Zeile passt, daher wurde keine Datei erstellt.',
    chooseSheet: 'Diese Datei hat mehrere Blätter. Welches?',
    noCommonColumns: 'Diese Tabellen haben keine gemeinsame Spalte. Wie soll ich sie verbinden?',
    formulaValues:
      'Diese Tabelle enthält Formeln ohne gespeicherte Ergebnisse. Öffne und speichere sie in Excel oder LibreOffice und sende sie erneut.',
    parquetCompression:
      'Diese Parquet-Datei nutzt eine Komprimierung, die ich nicht öffnen kann. Speichere sie mit Snappy, Gzip oder Zstandard.',
  },
  es: {
    unreadable: 'No pude leer este archivo. Parece dañado o no es del tipo que indica.',
    empty: 'Este archivo no tiene datos.',
    unsafe: 'Este archivo tiene macros, vínculos o definiciones que no abriré.',
    notInFile: 'A este archivo le falta lo que ese paso necesita.',
    emptyResult: 'Ninguna fila coincide, así que no se creó ningún archivo.',
    chooseSheet: 'Este archivo tiene varias hojas. ¿Cuál?',
    noCommonColumns: 'Estas tablas no comparten ninguna columna. ¿Cómo las uno?',
    formulaValues:
      'Esta hoja tiene fórmulas sin resultados guardados. Ábrela en Excel o LibreOffice, guárdala y envíala de nuevo.',
    parquetCompression:
      'Este archivo Parquet usa una compresión que no puedo abrir. Guárdalo con Snappy, Gzip o Zstandard.',
  },
  fa: {
    unreadable: 'نتوانستم این فایل را بخوانم. خراب است یا از نوعی که نشان می‌دهد نیست.',
    empty: 'این فایل داده‌ای ندارد.',
    unsafe: 'این فایل ماکرو، پیوند یا تعریف‌هایی دارد که باز نمی‌کنم.',
    notInFile: 'این فایل چیزی را که این مرحله لازم دارد ندارد.',
    emptyResult: 'هیچ ردیفی مطابقت نداشت، پس فایلی ساخته نشد.',
    chooseSheet: 'این فایل چند برگه دارد. کدام یک؟',
    noCommonColumns: 'این جدول‌ها ستون مشترکی ندارند. چطور ترکیبشان کنم؟',
    formulaValues:
      'این برگه فرمول‌هایی دارد که نتیجه‌شان ذخیره نشده است. آن را در Excel یا LibreOffice باز و ذخیره کنید و دوباره بفرستید.',
    parquetCompression:
      'این فایل Parquet فشرده‌سازی‌ای دارد که نمی‌توانم باز کنم. آن را با Snappy، Gzip یا Zstandard ذخیره کنید.',
  },
  fr: {
    unreadable: 'Impossible de lire ce fichier. Il semble abîmé ou d’un autre type.',
    empty: 'Ce fichier ne contient aucune donnée.',
    unsafe: 'Ce fichier contient des macros, des liens ou des définitions que je n’ouvre pas.',
    notInFile: 'Il manque à ce fichier ce que cette étape demande.',
    emptyResult: 'Aucune ligne ne correspond : aucun fichier n’a été créé.',
    chooseSheet: 'Ce fichier a plusieurs feuilles. Laquelle ?',
    noCommonColumns: 'Ces tableaux n’ont aucune colonne commune. Comment les réunir ?',
    formulaValues:
      'Cette feuille contient des formules sans résultats enregistrés. Ouvrez-la dans Excel ou LibreOffice, enregistrez-la et renvoyez-la.',
    parquetCompression:
      'Ce fichier Parquet utilise une compression que je ne peux pas ouvrir. Enregistrez-le avec Snappy, Gzip ou Zstandard.',
  },
  hi: {
    unreadable: 'यह फ़ाइल पढ़ी नहीं जा सकी। यह खराब है या बताए गए प्रकार की नहीं है।',
    empty: 'इस फ़ाइल में कोई डेटा नहीं है।',
    unsafe: 'इस फ़ाइल में मैक्रो, लिंक या परिभाषाएँ हैं जिन्हें मैं नहीं खोलता।',
    notInFile: 'इस चरण के लिए ज़रूरी चीज़ इस फ़ाइल में नहीं है।',
    emptyResult: 'कोई पंक्ति मेल नहीं खाती, इसलिए कोई फ़ाइल नहीं बनी।',
    chooseSheet: 'इस फ़ाइल में कई शीट हैं। कौन-सी?',
    noCommonColumns: 'इन तालिकाओं में कोई साझा कॉलम नहीं है। इन्हें कैसे जोड़ूँ?',
    formulaValues:
      'इस शीट के सूत्रों के परिणाम सहेजे नहीं गए हैं। इसे Excel या LibreOffice में खोलकर सहेजें और फिर से भेजें।',
    parquetCompression:
      'इस Parquet फ़ाइल का संपीड़न मैं नहीं खोल सकता। इसे Snappy, Gzip या Zstandard के साथ सहेजें।',
  },
  it: {
    unreadable: 'Non riesco a leggere questo file. È danneggiato o non è del tipo indicato.',
    empty: 'Questo file non contiene dati.',
    unsafe: 'Questo file contiene macro, collegamenti o definizioni che non apro.',
    notInFile: 'A questo file manca ciò che serve per questo passaggio.',
    emptyResult: 'Nessuna riga corrisponde, quindi non è stato creato alcun file.',
    chooseSheet: 'Questo file ha più fogli. Quale?',
    noCommonColumns: 'Queste tabelle non hanno colonne in comune. Come le unisco?',
    formulaValues:
      'Questo foglio contiene formule senza risultati salvati. Aprilo in Excel o LibreOffice, salvalo e invialo di nuovo.',
    parquetCompression:
      'Questo file Parquet usa una compressione che non posso aprire. Salvalo con Snappy, Gzip o Zstandard.',
  },
  ja: {
    unreadable: 'このファイルを読み込めませんでした。破損しているか、形式が異なります。',
    empty: 'このファイルにはデータがありません。',
    unsafe: 'このファイルには開けないマクロ、リンク、または定義が含まれています。',
    notInFile: 'この操作に必要なものがファイルにありません。',
    emptyResult: '一致する行がないため、ファイルは作成されませんでした。',
    chooseSheet: 'シートが複数あります。どれにしますか？',
    noCommonColumns: '表に共通の列がありません。どのように結合しますか？',
    formulaValues:
      'このシートには計算結果が保存されていない数式があります。Excel か LibreOffice で開いて保存し、もう一度送ってください。',
    parquetCompression:
      'この Parquet ファイルの圧縮形式は開けません。Snappy、Gzip、Zstandard のいずれかで保存してください。',
  },
  pt: {
    unreadable: 'Não consegui ler este arquivo. Está danificado ou não é do tipo que indica.',
    empty: 'Este arquivo não tem dados.',
    unsafe: 'Este arquivo tem macros, vínculos ou definições que não vou abrir.',
    notInFile: 'Falta neste arquivo o que essa etapa precisa.',
    emptyResult: 'Nenhuma linha corresponde, então nenhum arquivo foi criado.',
    chooseSheet: 'Este arquivo tem várias planilhas. Qual?',
    noCommonColumns: 'Estas tabelas não têm coluna em comum. Como devo juntá-las?',
    formulaValues:
      'Esta planilha tem fórmulas sem resultados salvos. Abra-a no Excel ou no LibreOffice, salve e envie de novo.',
    parquetCompression:
      'Este arquivo Parquet usa uma compressão que não consigo abrir. Salve-o com Snappy, Gzip ou Zstandard.',
  },
  ru: {
    unreadable: 'Не удалось прочитать файл. Он повреждён или это не тот тип.',
    empty: 'В этом файле нет данных.',
    unsafe: 'В файле есть макросы, ссылки или определения, которые я не открываю.',
    notInFile: 'В файле нет того, что нужно для этого шага.',
    emptyResult: 'Подходящих строк нет, поэтому файл не создан.',
    chooseSheet: 'В файле несколько листов. Какой нужен?',
    noCommonColumns: 'У таблиц нет общих столбцов. Как их объединить?',
    formulaValues:
      'На этом листе есть формулы без сохранённых результатов. Откройте его в Excel или LibreOffice, сохраните и отправьте снова.',
    parquetCompression:
      'Этот файл Parquet сжат способом, который я не могу открыть. Сохраните его со сжатием Snappy, Gzip или Zstandard.',
  },
  th: {
    unreadable: 'อ่านไฟล์นี้ไม่ได้ ไฟล์อาจเสียหายหรือไม่ใช่ชนิดที่ระบุ',
    empty: 'ไฟล์นี้ไม่มีข้อมูล',
    unsafe: 'ไฟล์นี้มีมาโคร ลิงก์ หรือคำนิยามที่จะไม่เปิด',
    notInFile: 'ไฟล์นี้ไม่มีสิ่งที่ขั้นตอนนี้ต้องใช้',
    emptyResult: 'ไม่มีแถวที่ตรงกัน จึงไม่ได้สร้างไฟล์',
    chooseSheet: 'ไฟล์นี้มีหลายชีต ต้องการชีตไหน',
    noCommonColumns: 'ตารางเหล่านี้ไม่มีคอลัมน์ร่วมกัน จะให้รวมอย่างไร',
    formulaValues: 'แผ่นงานนี้มีสูตรที่ยังไม่ได้บันทึกผลลัพธ์ เปิดใน Excel หรือ LibreOffice บันทึก แล้วส่งมาอีกครั้ง',
    parquetCompression: 'ไฟล์ Parquet นี้ใช้การบีบอัดที่ฉันเปิดไม่ได้ บันทึกใหม่ด้วย Snappy, Gzip หรือ Zstandard',
  },
  zh: {
    unreadable: '无法读取此文件。它已损坏或类型不符。',
    empty: '此文件没有数据。',
    unsafe: '此文件含有我不会打开的宏、链接或定义。',
    notInFile: '此文件缺少该步骤所需的内容。',
    emptyResult: '没有匹配的行，因此未生成文件。',
    chooseSheet: '此文件有多个工作表。要哪一个？',
    noCommonColumns: '这些表格没有共同的列。应如何合并？',
    formulaValues:
      '此工作表中的公式没有保存计算结果。请用 Excel 或 LibreOffice 打开并保存，然后重新发送。',
    parquetCompression:
      '此 Parquet 文件使用了我无法打开的压缩方式。请用 Snappy、Gzip 或 Zstandard 重新保存。',
  },
};
