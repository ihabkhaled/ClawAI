/**
 * Why a mail merge was refused or a row skipped, keyed on `errorParams.reason` (MailMergeReason),
 * for the 13 UI locales. The client fills `{{row}}`, `{{field}}`, `{{max}}`, `{{fields}}` and
 * `{{columns}}` from `errorParams`; `{{Name}}` is literal example text.
 */
export const mailMergeTranslations = {
  en: {
    needs_template_and_table:
      'Send one template (DOCX, TXT, MD or HTML) and one table (CSV, XLSX or JSON).',
    no_placeholders:
      'The template has no fields to fill. Write them like {{Name}}, matching a column.',
    unknown_field:
      'The template uses fields the table does not have: {{fields}}. Columns: {{columns}}.',
    empty_value: 'Row {{row}} was skipped: "{{field}}" is empty.',
    value_too_long: 'Row {{row}}: the value of "{{field}}" is too long (limit {{max}} characters).',
    no_rows: 'The table has no rows.',
    bad_table: 'I could not read that table. It needs a header row and one record per row.',
    bad_template: 'I cannot combine this template into one document.',
    broken_placeholder: 'A field in the template is not closed properly. Write it like {{Name}}.',
    placeholder_in_markup: 'A field sits inside HTML code. Put it in the visible text.',
    field_rule:
      'The template uses a Word rule (such as If or Next Record), which I cannot apply. Replace it with a plain field like {{Name}}.',
    combined_header_field:
      'A field in the header or footer changes per row, so I cannot make one combined file. Ask for one file per row.',
    combined_off: 'A combined file is not available here. Ask for one file per row.',
  },
  ar: {
    needs_template_and_table:
      'أرسل قالباً واحداً (DOCX أو TXT أو MD أو HTML) وجدولاً واحداً (CSV أو XLSX أو JSON).',
    no_placeholders: 'لا توجد حقول في القالب. اكتبها هكذا {{Name}} بحيث تطابق اسم عمود.',
    unknown_field: 'القالب يستخدم حقولاً غير موجودة في الجدول: {{fields}}. الأعمدة: {{columns}}.',
    empty_value: 'تم تخطي الصف {{row}}: الحقل «{{field}}» فارغ.',
    value_too_long: 'الصف {{row}}: قيمة «{{field}}» طويلة جداً (الحد {{max}} حرفاً).',
    no_rows: 'الجدول لا يحتوي على صفوف.',
    bad_table: 'تعذرت قراءة الجدول. يلزم صف عناوين وسجل واحد في كل صف.',
    bad_template: 'لا يمكنني دمج هذا القالب في مستند واحد.',
    broken_placeholder: 'أحد الحقول في القالب غير مغلق بشكل صحيح. اكتبه هكذا {{Name}}.',
    placeholder_in_markup: 'يوجد حقل داخل شيفرة HTML. ضعه في النص الظاهر.',
    field_rule:
      'القالب يستخدم قاعدة من Word (مثل If أو Next Record) لا يمكنني تطبيقها. استبدلها بحقل عادي مثل {{Name}}.',
    combined_header_field:
      'يوجد حقل في الرأس أو التذييل يختلف من صف لآخر، لذا لا يمكن إنشاء ملف واحد. اطلب ملفاً لكل صف.',
    combined_off: 'الملف المدمج غير متاح هنا. اطلب ملفاً لكل صف.',
  },
  de: {
    needs_template_and_table:
      'Sende eine Vorlage (DOCX, TXT, MD oder HTML) und eine Tabelle (CSV, XLSX oder JSON).',
    no_placeholders:
      'Die Vorlage hat keine Felder. Schreibe sie wie {{Name}}, passend zu einer Spalte.',
    unknown_field:
      'Die Vorlage nutzt Felder, die in der Tabelle fehlen: {{fields}}. Spalten: {{columns}}.',
    empty_value: 'Zeile {{row}} wurde ausgelassen: „{{field}}“ ist leer.',
    value_too_long:
      'Zeile {{row}}: Der Wert von „{{field}}“ ist zu lang (höchstens {{max}} Zeichen).',
    no_rows: 'Die Tabelle hat keine Zeilen.',
    bad_table:
      'Ich konnte die Tabelle nicht lesen. Sie braucht eine Kopfzeile und einen Datensatz pro Zeile.',
    bad_template: 'Diese Vorlage kann ich nicht zu einem Dokument zusammenfügen.',
    broken_placeholder:
      'Ein Feld in der Vorlage ist nicht richtig geschlossen. Schreibe es wie {{Name}}.',
    placeholder_in_markup: 'Ein Feld steht im HTML-Code. Setze es in den sichtbaren Text.',
    field_rule:
      'Die Vorlage nutzt eine Word-Regel (etwa If oder Next Record), die ich nicht anwenden kann. Ersetze sie durch ein einfaches Feld wie {{Name}}.',
    combined_header_field:
      'Ein Feld in Kopf- oder Fußzeile ändert sich je Zeile, daher geht keine Sammeldatei. Bitte eine Datei pro Zeile.',
    combined_off: 'Eine Sammeldatei ist hier nicht verfügbar. Bitte eine Datei pro Zeile.',
  },
  es: {
    needs_template_and_table:
      'Envía una plantilla (DOCX, TXT, MD o HTML) y una tabla (CSV, XLSX o JSON).',
    no_placeholders:
      'La plantilla no tiene campos. Escríbelos como {{Name}}, igual que una columna.',
    unknown_field:
      'La plantilla usa campos que la tabla no tiene: {{fields}}. Columnas: {{columns}}.',
    empty_value: 'Se omitió la fila {{row}}: «{{field}}» está vacío.',
    value_too_long:
      'Fila {{row}}: el valor de «{{field}}» es demasiado largo (máximo {{max}} caracteres).',
    no_rows: 'La tabla no tiene filas.',
    bad_table: 'No pude leer la tabla. Necesita una fila de encabezados y un registro por fila.',
    bad_template: 'No puedo combinar esta plantilla en un solo documento.',
    broken_placeholder: 'Un campo de la plantilla no está bien cerrado. Escríbelo como {{Name}}.',
    placeholder_in_markup: 'Hay un campo dentro del código HTML. Ponlo en el texto visible.',
    field_rule:
      'La plantilla usa una regla de Word (como If o Next Record) que no puedo aplicar. Cámbiala por un campo simple como {{Name}}.',
    combined_header_field:
      'Un campo del encabezado o pie cambia en cada fila, así que no puedo crear un solo archivo. Pide un archivo por fila.',
    combined_off: 'Aquí no se puede crear un archivo combinado. Pide un archivo por fila.',
  },
  fa: {
    needs_template_and_table:
      'یک الگو (DOCX، TXT، MD یا HTML) و یک جدول (CSV، XLSX یا JSON) بفرستید.',
    no_placeholders: 'الگو هیچ فیلدی ندارد. آن‌ها را مثل {{Name}} و هم‌نام ستون‌ها بنویسید.',
    unknown_field: 'الگو فیلدهایی دارد که در جدول نیست: {{fields}}. ستون‌ها: {{columns}}.',
    empty_value: 'ردیف {{row}} رد شد: «{{field}}» خالی است.',
    value_too_long: 'ردیف {{row}}: مقدار «{{field}}» خیلی طولانی است (حداکثر {{max}} نویسه).',
    no_rows: 'جدول هیچ ردیفی ندارد.',
    bad_table: 'نتوانستم جدول را بخوانم. یک ردیف عنوان و در هر ردیف یک رکورد لازم است.',
    bad_template: 'نمی‌توانم این الگو را در یک سند ادغام کنم.',
    broken_placeholder: 'یکی از فیلدهای الگو درست بسته نشده است. آن را مثل {{Name}} بنویسید.',
    placeholder_in_markup: 'یک فیلد داخل کد HTML است. آن را در متن قابل‌مشاهده بگذارید.',
    field_rule:
      'الگو از یک قاعدهٔ Word (مانند If یا Next Record) استفاده می‌کند که نمی‌توانم اجرا کنم. آن را با یک فیلد ساده مثل {{Name}} جایگزین کنید.',
    combined_header_field:
      'فیلدی در سرصفحه یا پاصفحه در هر ردیف تغییر می‌کند، پس یک فایل واحد ممکن نیست. برای هر ردیف یک فایل بخواهید.',
    combined_off: 'فایل ادغام‌شده اینجا در دسترس نیست. برای هر ردیف یک فایل بخواهید.',
  },
  fr: {
    needs_template_and_table:
      'Envoyez un modèle (DOCX, TXT, MD ou HTML) et un tableau (CSV, XLSX ou JSON).',
    no_placeholders: 'Le modèle n’a aucun champ. Écrivez-les comme {{Name}}, comme une colonne.',
    unknown_field:
      'Le modèle utilise des champs absents du tableau : {{fields}}. Colonnes : {{columns}}.',
    empty_value: 'Ligne {{row}} ignorée : « {{field}} » est vide.',
    value_too_long:
      'Ligne {{row}} : la valeur de « {{field}} » est trop longue ({{max}} caractères maximum).',
    no_rows: 'Le tableau n’a aucune ligne.',
    bad_table:
      'Je n’ai pas pu lire ce tableau. Il faut une ligne d’en-têtes et un enregistrement par ligne.',
    bad_template: 'Je ne peux pas réunir ce modèle en un seul document.',
    broken_placeholder: 'Un champ du modèle n’est pas bien fermé. Écrivez-le comme {{Name}}.',
    placeholder_in_markup: 'Un champ se trouve dans le code HTML. Placez-le dans le texte visible.',
    field_rule:
      'Le modèle utilise une règle Word (comme If ou Next Record) que je ne peux pas appliquer. Remplacez-la par un champ simple comme {{Name}}.',
    combined_header_field:
      'Un champ de l’en-tête ou du pied de page change à chaque ligne : impossible de faire un seul fichier. Demandez un fichier par ligne.',
    combined_off: 'Le fichier combiné n’est pas disponible ici. Demandez un fichier par ligne.',
  },
  hi: {
    needs_template_and_table:
      'एक टेम्पलेट (DOCX, TXT, MD या HTML) और एक तालिका (CSV, XLSX या JSON) भेजें।',
    no_placeholders: 'टेम्पलेट में कोई फ़ील्ड नहीं है। इन्हें {{Name}} जैसे, कॉलम के नाम से लिखें।',
    unknown_field: 'टेम्पलेट में ऐसे फ़ील्ड हैं जो तालिका में नहीं हैं: {{fields}}। कॉलम: {{columns}}।',
    empty_value: 'पंक्ति {{row}} छोड़ी गई: "{{field}}" खाली है।',
    value_too_long: 'पंक्ति {{row}}: "{{field}}" का मान बहुत लंबा है (सीमा {{max}} अक्षर)।',
    no_rows: 'तालिका में कोई पंक्ति नहीं है।',
    bad_table: 'मैं तालिका नहीं पढ़ सका। एक शीर्षक पंक्ति और हर पंक्ति में एक रिकॉर्ड चाहिए।',
    bad_template: 'मैं इस टेम्पलेट को एक दस्तावेज़ में नहीं जोड़ सकता।',
    broken_placeholder: 'टेम्पलेट का कोई फ़ील्ड ठीक से बंद नहीं है। उसे {{Name}} जैसे लिखें।',
    placeholder_in_markup: 'एक फ़ील्ड HTML कोड के अंदर है। उसे दिखने वाले टेक्स्ट में रखें।',
    field_rule:
      'टेम्पलेट में Word का एक नियम (जैसे If या Next Record) है जिसे मैं लागू नहीं कर सकता। उसकी जगह {{Name}} जैसा सादा फ़ील्ड रखें।',
    combined_header_field:
      'हेडर या फ़ुटर का फ़ील्ड हर पंक्ति में बदलता है, इसलिए एक संयुक्त फ़ाइल नहीं बन सकती। हर पंक्ति के लिए एक फ़ाइल माँगें।',
    combined_off: 'संयुक्त फ़ाइल यहाँ उपलब्ध नहीं है। हर पंक्ति के लिए एक फ़ाइल माँगें।',
  },
  it: {
    needs_template_and_table:
      'Invia un modello (DOCX, TXT, MD o HTML) e una tabella (CSV, XLSX o JSON).',
    no_placeholders: 'Il modello non ha campi. Scrivili come {{Name}}, uguali a una colonna.',
    unknown_field: 'Il modello usa campi che la tabella non ha: {{fields}}. Colonne: {{columns}}.',
    empty_value: 'Riga {{row}} saltata: «{{field}}» è vuoto.',
    value_too_long:
      'Riga {{row}}: il valore di «{{field}}» è troppo lungo (massimo {{max}} caratteri).',
    no_rows: 'La tabella non ha righe.',
    bad_table:
      'Non riesco a leggere la tabella. Serve una riga di intestazione e un record per riga.',
    bad_template: 'Non posso unire questo modello in un unico documento.',
    broken_placeholder: 'Un campo del modello non è chiuso bene. Scrivilo come {{Name}}.',
    placeholder_in_markup: 'Un campo è dentro il codice HTML. Mettilo nel testo visibile.',
    field_rule:
      'Il modello usa una regola di Word (come If o Next Record) che non posso applicare. Sostituiscila con un campo semplice come {{Name}}.',
    combined_header_field:
      'Un campo nell’intestazione o nel piè di pagina cambia a ogni riga, quindi non posso creare un unico file. Chiedi un file per riga.',
    combined_off: 'Qui non è disponibile un file unico. Chiedi un file per riga.',
  },
  ja: {
    needs_template_and_table:
      'テンプレート（DOCX、TXT、MD、HTML）と表（CSV、XLSX、JSON）を1つずつ送ってください。',
    no_placeholders:
      'テンプレートに差し込み項目がありません。列名と同じ名前で {{Name}} のように書いてください。',
    unknown_field: '表にない項目がテンプレートで使われています：{{fields}}。列：{{columns}}。',
    empty_value: '{{row}}行目を省きました：「{{field}}」が空です。',
    value_too_long: '{{row}}行目：「{{field}}」の値が長すぎます（上限 {{max}} 文字）。',
    no_rows: '表にデータ行がありません。',
    bad_table: '表を読み取れませんでした。見出し行と、1行につき1件のデータが必要です。',
    bad_template: 'このテンプレートは1つの文書にまとめられません。',
    broken_placeholder:
      'テンプレートの項目が正しく閉じられていません。{{Name}} のように書いてください。',
    placeholder_in_markup: '項目がHTMLコードの中にあります。表示される本文に置いてください。',
    field_rule:
      'テンプレートに適用できない Word のルール(If や Next Record など)があります。{{Name}} のような通常の項目に置き換えてください。',
    combined_header_field:
      'ヘッダーやフッターの項目が行ごとに変わるため、1つのファイルにできません。行ごとのファイルを指定してください。',
    combined_off: 'ここでは1つにまとめたファイルは作れません。行ごとのファイルを指定してください。',
  },
  pt: {
    needs_template_and_table:
      'Envie um modelo (DOCX, TXT, MD ou HTML) e uma tabela (CSV, XLSX ou JSON).',
    no_placeholders: 'O modelo não tem campos. Escreva-os como {{Name}}, igual a uma coluna.',
    unknown_field: 'O modelo usa campos que a tabela não tem: {{fields}}. Colunas: {{columns}}.',
    empty_value: 'A linha {{row}} foi ignorada: "{{field}}" está vazio.',
    value_too_long:
      'Linha {{row}}: o valor de "{{field}}" é longo demais (máximo de {{max}} caracteres).',
    no_rows: 'A tabela não tem linhas.',
    bad_table:
      'Não consegui ler a tabela. É preciso uma linha de cabeçalho e um registro por linha.',
    bad_template: 'Não consigo juntar este modelo em um único documento.',
    broken_placeholder: 'Um campo do modelo não está bem fechado. Escreva-o como {{Name}}.',
    placeholder_in_markup: 'Há um campo dentro do código HTML. Coloque-o no texto visível.',
    field_rule:
      'O modelo usa uma regra do Word (como If ou Next Record) que não consigo aplicar. Troque-a por um campo simples como {{Name}}.',
    combined_header_field:
      'Um campo no cabeçalho ou rodapé muda a cada linha, então não dá para criar um só arquivo. Peça um arquivo por linha.',
    combined_off: 'O arquivo único não está disponível aqui. Peça um arquivo por linha.',
  },
  ru: {
    needs_template_and_table:
      'Отправьте один шаблон (DOCX, TXT, MD или HTML) и одну таблицу (CSV, XLSX или JSON).',
    no_placeholders: 'В шаблоне нет полей. Напишите их как {{Name}}, по названию столбца.',
    unknown_field: 'В шаблоне есть поля, которых нет в таблице: {{fields}}. Столбцы: {{columns}}.',
    empty_value: 'Строка {{row}} пропущена: поле «{{field}}» пустое.',
    value_too_long:
      'Строка {{row}}: значение «{{field}}» слишком длинное (не более {{max}} знаков).',
    no_rows: 'В таблице нет строк.',
    bad_table: 'Не удалось прочитать таблицу. Нужна строка заголовков и по одной записи в строке.',
    bad_template: 'Этот шаблон нельзя объединить в один документ.',
    broken_placeholder: 'Поле в шаблоне закрыто неправильно. Напишите его как {{Name}}.',
    placeholder_in_markup: 'Поле находится внутри HTML-кода. Поместите его в видимый текст.',
    field_rule:
      'В шаблоне есть правило Word (например, If или Next Record), которое я не могу применить. Замените его обычным полем вида {{Name}}.',
    combined_header_field:
      'Поле в колонтитуле меняется от строки к строке, поэтому один файл сделать нельзя. Попросите по файлу на строку.',
    combined_off: 'Объединённый файл здесь недоступен. Попросите по файлу на строку.',
  },
  th: {
    needs_template_and_table:
      'ส่งแม่แบบหนึ่งไฟล์ (DOCX, TXT, MD หรือ HTML) และตารางหนึ่งไฟล์ (CSV, XLSX หรือ JSON)',
    no_placeholders: 'แม่แบบไม่มีช่องให้กรอก ให้เขียนแบบ {{Name}} ตรงกับชื่อคอลัมน์',
    unknown_field: 'แม่แบบใช้ช่องที่ตารางไม่มี: {{fields}} คอลัมน์: {{columns}}',
    empty_value: 'ข้ามแถว {{row}}: "{{field}}" ว่างอยู่',
    value_too_long: 'แถว {{row}}: ค่าของ "{{field}}" ยาวเกินไป (สูงสุด {{max}} อักขระ)',
    no_rows: 'ตารางไม่มีแถวข้อมูล',
    bad_table: 'อ่านตารางไม่ได้ ต้องมีแถวหัวตารางและหนึ่งรายการต่อแถว',
    bad_template: 'รวมแม่แบบนี้เป็นเอกสารเดียวไม่ได้',
    broken_placeholder: 'มีช่องในแม่แบบที่ปิดไม่ถูกต้อง ให้เขียนแบบ {{Name}}',
    placeholder_in_markup: 'มีช่องอยู่ในโค้ด HTML ให้ย้ายไปไว้ในข้อความที่มองเห็น',
    field_rule:
      'แม่แบบใช้กฎของ Word (เช่น If หรือ Next Record) ซึ่งใช้ที่นี่ไม่ได้ ให้เปลี่ยนเป็นช่องธรรมดาแบบ {{Name}}',
    combined_header_field:
      'ช่องในหัวกระดาษหรือท้ายกระดาษเปลี่ยนตามแถว จึงรวมเป็นไฟล์เดียวไม่ได้ ให้ขอหนึ่งไฟล์ต่อแถว',
    combined_off: 'ที่นี่สร้างไฟล์รวมไม่ได้ ให้ขอหนึ่งไฟล์ต่อแถว',
  },
  zh: {
    needs_template_and_table:
      '请发送一个模板（DOCX、TXT、MD 或 HTML）和一个表格（CSV、XLSX 或 JSON）。',
    no_placeholders: '模板中没有要填写的字段。请按列名写成 {{Name}} 的形式。',
    unknown_field: '模板使用了表格中没有的字段：{{fields}}。现有列：{{columns}}。',
    empty_value: '已跳过第 {{row}} 行：“{{field}}”为空。',
    value_too_long: '第 {{row}} 行：“{{field}}”的内容过长（上限 {{max}} 个字符）。',
    no_rows: '表格中没有数据行。',
    bad_table: '无法读取该表格。需要一行表头，之后每行一条记录。',
    bad_template: '无法把这个模板合并成一个文档。',
    broken_placeholder: '模板中有字段没有正确闭合。请写成 {{Name}} 的形式。',
    placeholder_in_markup: '有字段位于 HTML 代码内部。请放到可见文字中。',
    field_rule:
      '模板使用了我无法执行的 Word 规则(例如 If 或 Next Record)。请改用 {{Name}} 这样的普通字段。',
    combined_header_field: '页眉或页脚中的字段每行不同，无法生成一个合并文件。请改为每行一个文件。',
    combined_off: '这里无法生成合并文件。请改为每行一个文件。',
  },
};
