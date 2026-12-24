/**
 * Why an Office edit was refused, keyed on `errorParams.reason` (EditReason), for the 13 UI locales.
 * The host or the frontend locale index picks these up; the worker itself sends only codes.
 */
export const officeEditTranslations = {
  en: {
    macro_or_active_content:
      'This file contains macros or other active content, so I will not edit it.',
    external_link: 'This file is linked to content outside it, so I will not edit it.',
    signed_document: 'This file is digitally signed. Editing it would break the signature.',
    encrypted:
      'This file is password protected or in the old Office format. Send an unprotected DOCX, XLSX or PPTX.',
    unreadable_package: 'This file is damaged or is not really an Office document.',
    empty: 'This file has no data.',
    bad_plan: 'I could not turn that request into a change. Please say what to change.',
    nothing_to_change: 'There was nothing to change, so no new file was made.',
    target_not_found: 'I could not find what you asked me to change.',
    target_ambiguous: 'More than one place matches. Say which one.',
    wrong_document_type: 'That change does not apply to this kind of file.',
    unsupported_structure:
      'I cannot make that change here without damaging the layout or the formulas.',
    unsafe_formula: 'That formula is not allowed.',
  },
  ar: {
    macro_or_active_content: 'يحتوي هذا الملف على وحدات ماكرو أو محتوى نشط، لذلك لن أعدّله.',
    external_link: 'هذا الملف مرتبط بمحتوى خارجه، لذلك لن أعدّله.',
    signed_document: 'هذا الملف موقّع رقمياً، وتعديله سيبطل التوقيع.',
    encrypted:
      'الملف محمي بكلمة مرور أو بصيغة Office القديمة. أرسل ملف DOCX أو XLSX أو PPTX غير محمي.',
    unreadable_package: 'هذا الملف تالف أو ليس مستند Office فعلياً.',
    empty: 'لا توجد بيانات في هذا الملف.',
    bad_plan: 'لم أستطع تحويل الطلب إلى تعديل. وضّح ما تريد تغييره.',
    nothing_to_change: 'لا يوجد ما يتغير، لذلك لم أنشئ ملفاً جديداً.',
    target_not_found: 'لم أجد ما طلبت تغييره.',
    target_ambiguous: 'يوجد أكثر من موضع مطابق. حدّد أيها تقصد.',
    wrong_document_type: 'هذا التعديل لا ينطبق على هذا النوع من الملفات.',
    unsupported_structure: 'لا يمكنني إجراء هذا التعديل هنا دون إفساد التنسيق أو المعادلات.',
    unsafe_formula: 'هذه المعادلة غير مسموح بها.',
  },
  de: {
    macro_or_active_content:
      'Die Datei enthält Makros oder andere aktive Inhalte, deshalb bearbeite ich sie nicht.',
    external_link:
      'Die Datei ist mit externen Inhalten verknüpft, deshalb bearbeite ich sie nicht.',
    signed_document:
      'Die Datei ist digital signiert. Eine Änderung würde die Signatur ungültig machen.',
    encrypted:
      'Die Datei ist passwortgeschützt oder im alten Office-Format. Sende eine ungeschützte DOCX-, XLSX- oder PPTX-Datei.',
    unreadable_package: 'Die Datei ist beschädigt oder kein echtes Office-Dokument.',
    empty: 'Diese Datei enthält keine Daten.',
    bad_plan: 'Daraus konnte ich keine Änderung ableiten. Sag bitte, was geändert werden soll.',
    nothing_to_change: 'Es gab nichts zu ändern, daher wurde keine neue Datei erstellt.',
    target_not_found: 'Die zu ändernde Stelle wurde nicht gefunden.',
    target_ambiguous: 'Mehrere Stellen passen. Sag, welche gemeint ist.',
    wrong_document_type: 'Diese Änderung passt nicht zu diesem Dateityp.',
    unsupported_structure:
      'Diese Änderung ist hier nicht möglich, ohne Layout oder Formeln zu beschädigen.',
    unsafe_formula: 'Diese Formel ist nicht erlaubt.',
  },
  es: {
    macro_or_active_content:
      'El archivo contiene macros u otro contenido activo, así que no lo editaré.',
    external_link: 'El archivo está vinculado a contenido externo, así que no lo editaré.',
    signed_document: 'El archivo está firmado digitalmente. Editarlo invalidaría la firma.',
    encrypted:
      'El archivo tiene contraseña o usa el formato antiguo de Office. Envía un DOCX, XLSX o PPTX sin protección.',
    unreadable_package: 'El archivo está dañado o no es realmente un documento de Office.',
    empty: 'Este archivo no tiene datos.',
    bad_plan: 'No pude convertir la petición en un cambio. Indica qué quieres cambiar.',
    nothing_to_change: 'No había nada que cambiar, así que no se creó ningún archivo.',
    target_not_found: 'No encontré lo que pediste cambiar.',
    target_ambiguous: 'Coincide más de un lugar. Indica cuál.',
    wrong_document_type: 'Ese cambio no se aplica a este tipo de archivo.',
    unsupported_structure: 'No puedo hacer ese cambio sin dañar el diseño o las fórmulas.',
    unsafe_formula: 'Esa fórmula no está permitida.',
  },
  fa: {
    macro_or_active_content: 'این فایل ماکرو یا محتوای فعال دارد، بنابراین آن را ویرایش نمی‌کنم.',
    external_link: 'این فایل به محتوای بیرونی پیوند دارد، بنابراین آن را ویرایش نمی‌کنم.',
    signed_document: 'این فایل امضای دیجیتال دارد و ویرایش آن امضا را باطل می‌کند.',
    encrypted: 'فایل رمز دارد یا قالب قدیمی Office است. یک DOCX، XLSX یا PPTX بدون رمز بفرستید.',
    unreadable_package: 'این فایل خراب است یا واقعاً سند Office نیست.',
    empty: 'این فایل داده‌ای ندارد.',
    bad_plan: 'نتوانستم درخواست را به یک تغییر تبدیل کنم. بگویید چه چیزی عوض شود.',
    nothing_to_change: 'چیزی برای تغییر نبود، بنابراین فایل تازه‌ای ساخته نشد.',
    target_not_found: 'چیزی که خواستید تغییر دهم پیدا نشد.',
    target_ambiguous: 'بیش از یک مورد مطابقت دارد. بگویید کدام.',
    wrong_document_type: 'این تغییر برای این نوع فایل کاربرد ندارد.',
    unsupported_structure: 'بدون آسیب به چیدمان یا فرمول‌ها نمی‌توانم این تغییر را اعمال کنم.',
    unsafe_formula: 'این فرمول مجاز نیست.',
  },
  fr: {
    macro_or_active_content:
      'Ce fichier contient des macros ou du contenu actif, je ne le modifierai donc pas.',
    external_link: 'Ce fichier est lié à du contenu externe, je ne le modifierai donc pas.',
    signed_document: 'Ce fichier est signé numériquement. Le modifier annulerait la signature.',
    encrypted:
      'Ce fichier est protégé par mot de passe ou utilise l’ancien format Office. Envoyez un DOCX, XLSX ou PPTX non protégé.',
    unreadable_package: 'Ce fichier est endommagé ou n’est pas un vrai document Office.',
    empty: 'Ce fichier ne contient aucune donnée.',
    bad_plan: 'Je n’ai pas pu traduire la demande en modification. Précisez quoi changer.',
    nothing_to_change: 'Il n’y avait rien à changer, aucun fichier n’a été créé.',
    target_not_found: 'Je n’ai pas trouvé ce que vous voulez modifier.',
    target_ambiguous: 'Plusieurs endroits correspondent. Précisez lequel.',
    wrong_document_type: 'Cette modification ne s’applique pas à ce type de fichier.',
    unsupported_structure:
      'Impossible de faire ce changement ici sans abîmer la mise en page ou les formules.',
    unsafe_formula: 'Cette formule n’est pas autorisée.',
  },
  hi: {
    macro_or_active_content: 'इस फ़ाइल में मैक्रो या सक्रिय सामग्री है, इसलिए मैं इसे संपादित नहीं करूँगा।',
    external_link: 'यह फ़ाइल बाहरी सामग्री से जुड़ी है, इसलिए मैं इसे संपादित नहीं करूँगा।',
    signed_document: 'इस फ़ाइल पर डिजिटल हस्ताक्षर है। संपादन से हस्ताक्षर टूट जाएगा।',
    encrypted:
      'फ़ाइल पासवर्ड से सुरक्षित है या पुराने Office प्रारूप में है। बिना सुरक्षा वाली DOCX, XLSX या PPTX भेजें।',
    unreadable_package: 'फ़ाइल खराब है या वास्तव में Office दस्तावेज़ नहीं है।',
    empty: 'इस फ़ाइल में कोई डेटा नहीं है।',
    bad_plan: 'मैं इस अनुरोध को बदलाव में नहीं बदल सका। बताइए क्या बदलना है।',
    nothing_to_change: 'बदलने के लिए कुछ नहीं था, इसलिए नई फ़ाइल नहीं बनी।',
    target_not_found: 'जिसे बदलने को कहा गया, वह नहीं मिला।',
    target_ambiguous: 'एक से अधिक जगह मेल खाती हैं। बताइए कौन सी।',
    wrong_document_type: 'यह बदलाव इस तरह की फ़ाइल पर लागू नहीं होता।',
    unsupported_structure: 'लेआउट या सूत्र बिगाड़े बिना यह बदलाव यहाँ नहीं हो सकता।',
    unsafe_formula: 'इस सूत्र की अनुमति नहीं है।',
  },
  it: {
    macro_or_active_content:
      'Il file contiene macro o altri contenuti attivi, quindi non lo modifico.',
    external_link: 'Il file è collegato a contenuti esterni, quindi non lo modifico.',
    signed_document: 'Il file è firmato digitalmente. Modificarlo invaliderebbe la firma.',
    encrypted:
      'Il file è protetto da password o nel vecchio formato Office. Invia un DOCX, XLSX o PPTX non protetto.',
    unreadable_package: 'Il file è danneggiato o non è davvero un documento Office.',
    empty: 'Questo file non contiene dati.',
    bad_plan: 'Non sono riuscito a trasformare la richiesta in una modifica. Dimmi cosa cambiare.',
    nothing_to_change: 'Non c’era nulla da cambiare, quindi non è stato creato alcun file.',
    target_not_found: 'Non ho trovato ciò che hai chiesto di modificare.',
    target_ambiguous: 'Corrispondono più punti. Indica quale.',
    wrong_document_type: 'Questa modifica non si applica a questo tipo di file.',
    unsupported_structure:
      'Non posso fare questa modifica senza rovinare l’impaginazione o le formule.',
    unsafe_formula: 'Questa formula non è consentita.',
  },
  ja: {
    macro_or_active_content:
      'このファイルにはマクロなどのアクティブコンテンツが含まれるため、編集しません。',
    external_link: 'このファイルは外部のコンテンツにリンクしているため、編集しません。',
    signed_document: 'このファイルには電子署名があります。編集すると署名が無効になります。',
    encrypted:
      'パスワード保護されているか旧形式のOfficeファイルです。保護のないDOCX、XLSX、PPTXを送ってください。',
    unreadable_package: 'ファイルが破損しているか、Office文書ではありません。',
    empty: 'このファイルにはデータがありません。',
    bad_plan: '依頼を変更内容にできませんでした。何を変えるか教えてください。',
    nothing_to_change: '変更する箇所がないため、新しいファイルは作成していません。',
    target_not_found: '変更対象が見つかりませんでした。',
    target_ambiguous: '該当する箇所が複数あります。どれか指定してください。',
    wrong_document_type: 'この変更はこの種類のファイルには適用できません。',
    unsupported_structure: 'レイアウトや数式を壊さずにこの変更を行うことはできません。',
    unsafe_formula: 'この数式は使用できません。',
  },
  pt: {
    macro_or_active_content:
      'O ficheiro tem macros ou outro conteúdo ativo, por isso não o vou editar.',
    external_link: 'O ficheiro está ligado a conteúdo externo, por isso não o vou editar.',
    signed_document: 'O ficheiro está assinado digitalmente. Editá-lo quebraria a assinatura.',
    encrypted:
      'O ficheiro tem palavra-passe ou usa o formato antigo do Office. Envie um DOCX, XLSX ou PPTX sem proteção.',
    unreadable_package: 'O ficheiro está danificado ou não é realmente um documento do Office.',
    empty: 'Este arquivo não tem dados.',
    bad_plan: 'Não consegui transformar o pedido numa alteração. Diga o que mudar.',
    nothing_to_change: 'Não havia nada para mudar, por isso não foi criado um ficheiro.',
    target_not_found: 'Não encontrei o que pediu para alterar.',
    target_ambiguous: 'Há mais do que um local correspondente. Diga qual.',
    wrong_document_type: 'Essa alteração não se aplica a este tipo de ficheiro.',
    unsupported_structure:
      'Não consigo fazer essa alteração sem estragar o formato ou as fórmulas.',
    unsafe_formula: 'Essa fórmula não é permitida.',
  },
  ru: {
    macro_or_active_content:
      'В файле есть макросы или другое активное содержимое, поэтому я не буду его редактировать.',
    external_link: 'Файл связан с внешним содержимым, поэтому я не буду его редактировать.',
    signed_document: 'Файл подписан цифровой подписью. Изменение нарушит подпись.',
    encrypted:
      'Файл защищён паролем или имеет старый формат Office. Отправьте DOCX, XLSX или PPTX без защиты.',
    unreadable_package: 'Файл повреждён или не является документом Office.',
    empty: 'В этом файле нет данных.',
    bad_plan: 'Не удалось превратить запрос в изменение. Напишите, что изменить.',
    nothing_to_change: 'Менять было нечего, новый файл не создан.',
    target_not_found: 'Не нашёл то, что нужно изменить.',
    target_ambiguous: 'Подходит несколько мест. Уточните, какое.',
    wrong_document_type: 'Это изменение не подходит для такого типа файла.',
    unsupported_structure: 'Здесь это нельзя сделать, не повредив оформление или формулы.',
    unsafe_formula: 'Такая формула не разрешена.',
  },
  th: {
    macro_or_active_content: 'ไฟล์นี้มีมาโครหรือเนื้อหาที่ทำงานได้ จึงจะไม่แก้ไข',
    external_link: 'ไฟล์นี้เชื่อมกับเนื้อหาภายนอก จึงจะไม่แก้ไข',
    signed_document: 'ไฟล์นี้ลงลายมือชื่อดิจิทัลไว้ การแก้ไขจะทำให้ลายมือชื่อใช้ไม่ได้',
    encrypted: 'ไฟล์มีรหัสผ่านหรือเป็นรูปแบบ Office รุ่นเก่า โปรดส่ง DOCX, XLSX หรือ PPTX ที่ไม่ได้ป้องกัน',
    unreadable_package: 'ไฟล์เสียหายหรือไม่ใช่เอกสาร Office จริง',
    empty: 'ไฟล์นี้ไม่มีข้อมูล',
    bad_plan: 'ไม่สามารถแปลงคำขอเป็นการแก้ไขได้ โปรดบอกว่าต้องการเปลี่ยนอะไร',
    nothing_to_change: 'ไม่มีอะไรต้องเปลี่ยน จึงไม่ได้สร้างไฟล์ใหม่',
    target_not_found: 'ไม่พบสิ่งที่ขอให้เปลี่ยน',
    target_ambiguous: 'มีหลายตำแหน่งที่ตรงกัน โปรดระบุว่าตำแหน่งใด',
    wrong_document_type: 'การเปลี่ยนนี้ใช้กับไฟล์ประเภทนี้ไม่ได้',
    unsupported_structure: 'เปลี่ยนตรงนี้ไม่ได้โดยไม่ทำให้รูปแบบหรือสูตรเสีย',
    unsafe_formula: 'ไม่อนุญาตให้ใช้สูตรนี้',
  },
  zh: {
    macro_or_active_content: '该文件包含宏或其他活动内容，因此不会编辑。',
    external_link: '该文件链接到外部内容，因此不会编辑。',
    signed_document: '该文件带有数字签名，编辑会使签名失效。',
    encrypted: '该文件受密码保护或为旧版 Office 格式。请发送未加密的 DOCX、XLSX 或 PPTX。',
    unreadable_package: '该文件已损坏或并非真正的 Office 文档。',
    empty: '此文件没有数据。',
    bad_plan: '无法把该请求转为修改，请说明要改什么。',
    nothing_to_change: '没有可修改的内容，因此未生成新文件。',
    target_not_found: '未找到要修改的内容。',
    target_ambiguous: '有多处匹配，请指明是哪一处。',
    wrong_document_type: '此修改不适用于这类文件。',
    unsupported_structure: '无法在不破坏版式或公式的情况下完成此修改。',
    unsafe_formula: '不允许使用该公式。',
  },
};

/** What `info.notes` says beside a finished book, for the 13 UI locales. */
export const EBOOK_NOTES: Readonly<Record<string, Record<string, string>>> = {
  en: { ebookPicturesLeftOut: 'Some pictures or charts could not be put in the book.' },
  ar: { ebookPicturesLeftOut: 'تعذر وضع بعض الصور أو المخططات في الكتاب.' },
  de: {
    ebookPicturesLeftOut: 'Einige Bilder oder Diagramme konnten nicht ins Buch übernommen werden.',
  },
  es: { ebookPicturesLeftOut: 'Algunas imágenes o gráficos no se pudieron incluir en el libro.' },
  fa: { ebookPicturesLeftOut: 'برخی تصاویر یا نمودارها در کتاب قرار نگرفتند.' },
  fr: {
    ebookPicturesLeftOut:
      'Certaines images ou certains graphiques n’ont pas pu être mis dans le livre.',
  },
  hi: { ebookPicturesLeftOut: 'कुछ चित्र या चार्ट किताब में नहीं डाले जा सके।' },
  it: {
    ebookPicturesLeftOut: 'Alcune immagini o alcuni grafici non sono stati inseriti nel libro.',
  },
  ja: { ebookPicturesLeftOut: '一部の画像やグラフは本に入れられませんでした。' },
  pt: { ebookPicturesLeftOut: 'Algumas imagens ou gráficos não puderam ser colocados no livro.' },
  ru: { ebookPicturesLeftOut: 'Некоторые изображения или диаграммы не удалось поместить в книгу.' },
  th: { ebookPicturesLeftOut: 'ใส่รูปภาพหรือแผนภูมิบางส่วนลงในหนังสือไม่ได้' },
  zh: { ebookPicturesLeftOut: '部分图片或图表无法放入电子书。' },
};
