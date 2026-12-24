import type { ConfirmationLocale } from '../../chat-messages/types/save-to-context.types';
import type { FileRouteReplies } from '../types/file-route-reply.types';

/** What is said when a request cannot be carried out whole. Placeholders: {name} {format} {what}. */
export const FILE_ROUTE_REPLIES: Readonly<Record<ConfirmationLocale, FileRouteReplies>> = {
  en: {
    cannotDo:
      'I cannot do all of this with {name}. Not possible for {format}: {what}. No file was made.',
    leftOut: '{name} was left out: I cannot make {format} from it.',
    missed: 'Not included: {name}.',
    trackLeftOut:
      'One track in the file could not be read and was left out; the rest was converted.',
    soundUnreadable: 'The sound could not be read, so the new file has the picture only.',
    checkNumbers:
      'Numbers that may be misread: {count}. Please check them against the original: {places}.',
    nextFile: 'I write one file at a time: ask for {name} next.',
    sourceCut:
      '{name} is too long to be written again in full, so no file was made. Ask for a part of it.',
    tooLong:
      'The file grew too long to be finished, so none was made. Ask for a shorter one or for a part.',
    archiveLink:
      'I can only open an archive that is attached here. Download it, attach it and ask again.',
    changes: 'Changes: {what}.',
    unlocked: 'removing the password',
    reworded: 'The content is changed as you asked.',
    rewritten: 'The text was written again with your change; the page layout is not kept.',
    wordsKept: 'The text inside was not changed: ask for that next.',
    subtitleTrack: 'The subtitles are a track in the video: switch them on in your player.',
  },
  ar: {
    cannotDo:
      'لا أستطيع تنفيذ كل هذا على {name}. غير ممكن مع {format}: {what}. لم يتم إنشاء أي ملف.',
    leftOut: 'تم استبعاد {name}: لا أستطيع إنشاء {format} منه.',
    missed: 'غير مضمّن: {name}.',
    trackLeftOut: 'تعذّرت قراءة مسار واحد في الملف فتم تركه، وتم تحويل الباقي.',
    soundUnreadable: 'تعذّرت قراءة الصوت، لذلك يحتوي الملف الجديد على الصورة فقط.',
    checkNumbers: 'أرقام قد تكون قُرئت خطأً: {count}. يُرجى مراجعتها مع الأصل: {places}.',
    nextFile: 'أكتب ملفًا واحدًا في كل مرة: اطلب {name} بعد ذلك.',
    sourceCut: '{name} أطول من أن يُعاد كتابته كاملًا، لذلك لم يتم إنشاء أي ملف. اطلب جزءًا منه.',
    tooLong: 'أصبح الملف أطول من أن يكتمل، لذلك لم يتم إنشاؤه. اطلب ملفًا أقصر أو جزءًا منه.',
    archiveLink: 'أستطيع فتح الأرشيف المرفق هنا فقط. نزّله وأرفقه ثم اطلب مرة أخرى.',
    changes: 'التغييرات: {what}.',
    unlocked: 'إزالة كلمة المرور',
    reworded: 'تم تغيير المحتوى كما طلبت.',
    rewritten: 'أُعيدت كتابة النص مع تغييرك؛ تنسيق الصفحة لم يبقَ كما كان.',
    wordsKept: 'لم يتغير النص داخل الملف: اطلب ذلك بعد هذا.',
    subtitleTrack: 'الترجمة مسار داخل الفيديو: فعّلها من مشغّل الفيديو.',
  },
  de: {
    cannotDo:
      'Ich kann das mit {name} nicht vollständig machen. Bei {format} nicht möglich: {what}. Es wurde keine Datei erstellt.',
    leftOut: '{name} fehlt: Daraus kann ich kein {format} machen.',
    missed: 'Nicht enthalten: {name}.',
    trackLeftOut:
      'Eine Spur in der Datei konnte nicht gelesen werden und wurde ausgelassen; der Rest wurde umgewandelt.',
    soundUnreadable: 'Der Ton konnte nicht gelesen werden, die neue Datei enthält nur das Bild.',
    checkNumbers:
      'Möglicherweise falsch gelesene Zahlen: {count}. Bitte mit dem Original vergleichen: {places}.',
    nextFile: 'Ich schreibe eine Datei nach der anderen: Frag als Nächstes nach {name}.',
    sourceCut:
      '{name} ist zu lang, um vollständig neu geschrieben zu werden. Es wurde keine Datei erstellt. Frag nach einem Teil davon.',
    tooLong:
      'Die Datei wurde zu lang, um fertig zu werden, deshalb gibt es keine. Frag nach einer kürzeren oder nach einem Teil.',
    archiveLink:
      'Ich kann nur ein Archiv öffnen, das hier angehängt ist. Lade es herunter, hänge es an und frag noch einmal.',
    changes: 'Änderungen: {what}.',
    unlocked: 'Passwort entfernen',
    reworded: 'Der Inhalt ist wie gewünscht geändert.',
    rewritten:
      'Der Text wurde mit deiner Änderung neu geschrieben; das Seitenlayout bleibt nicht erhalten.',
    wordsKept: 'Der Text darin wurde nicht geändert: Frag als Nächstes danach.',
    subtitleTrack: 'Die Untertitel sind eine Spur im Video: Schalte sie im Player ein.',
  },
  es: {
    cannotDo:
      'No puedo hacer todo esto con {name}. No es posible en {format}: {what}. No se creó ningún archivo.',
    leftOut: '{name} quedó fuera: no puedo crear {format} a partir de él.',
    missed: 'No incluido: {name}.',
    trackLeftOut: 'Una pista del archivo no se pudo leer y se omitió; el resto se convirtió.',
    soundUnreadable: 'No se pudo leer el sonido, así que el archivo nuevo solo tiene la imagen.',
    checkNumbers:
      'Números que pueden estar mal leídos: {count}. Compáralos con el original: {places}.',
    nextFile: 'Escribo un archivo cada vez: pide {name} después.',
    sourceCut:
      '{name} es demasiado largo para volver a escribirlo entero, así que no se creó ningún archivo. Pide una parte.',
    tooLong:
      'El archivo se hizo demasiado largo para terminarlo, así que no se creó. Pide uno más corto o una parte.',
    archiveLink:
      'Solo puedo abrir un archivo comprimido adjunto aquí. Descárgalo, adjúntalo y vuelve a pedirlo.',
    changes: 'Cambios: {what}.',
    unlocked: 'quitar la contraseña',
    reworded: 'El contenido se cambió como pediste.',
    rewritten:
      'El texto se escribió de nuevo con tu cambio; el diseño de la página no se conserva.',
    wordsKept: 'El texto de dentro no se cambió: pídelo después.',
    subtitleTrack: 'Los subtítulos son una pista del vídeo: actívalos en tu reproductor.',
  },
  fa: {
    cannotDo:
      'نمی‌توانم همهٔ این کار را با {name} انجام دهم. برای {format} ممکن نیست: {what}. هیچ فایلی ساخته نشد.',
    leftOut: '{name} کنار گذاشته شد: نمی‌توانم از آن {format} بسازم.',
    missed: 'شامل نشد: {name}.',
    trackLeftOut: 'یکی از ترک‌های فایل خوانده نشد و کنار گذاشته شد؛ بقیه تبدیل شد.',
    soundUnreadable: 'صدا خوانده نشد، پس فایل جدید فقط تصویر دارد.',
    checkNumbers:
      'عددهایی که شاید اشتباه خوانده شده‌اند: {count}. لطفاً آن‌ها را با اصل مقایسه کنید: {places}.',
    nextFile: 'هر بار یک فایل می‌نویسم: بعد {name} را بخواهید.',
    sourceCut:
      '{name} طولانی‌تر از آن است که کامل دوباره نوشته شود، پس فایلی ساخته نشد. بخشی از آن را بخواهید.',
    tooLong:
      'فایل بیش از حد طولانی شد و کامل نشد، پس ساخته نشد. فایل کوتاه‌تر یا بخشی از آن را بخواهید.',
    archiveLink:
      'فقط آرشیوی را که اینجا پیوست شده باز می‌کنم. آن را دانلود و پیوست کنید و دوباره بخواهید.',
    changes: 'تغییرات: {what}.',
    unlocked: 'برداشتن رمز',
    reworded: 'محتوا همان‌طور که خواستید تغییر کرد.',
    rewritten: 'متن با تغییر شما دوباره نوشته شد؛ چیدمان صفحه حفظ نشده است.',
    wordsKept: 'متن داخل فایل تغییر نکرد: بعد از این آن را بخواهید.',
    subtitleTrack: 'زیرنویس یک ترک داخل ویدیو است: آن را در پخش‌کننده روشن کن.',
  },
  fr: {
    cannotDo:
      "Je ne peux pas faire tout cela avec {name}. Impossible en {format} : {what}. Aucun fichier n'a été créé.",
    leftOut: '{name} a été laissé de côté : je ne peux pas en faire un {format}.',
    missed: 'Non inclus : {name}.',
    trackLeftOut:
      'Une piste du fichier n’a pas pu être lue et a été laissée de côté ; le reste a été converti.',
    soundUnreadable: 'Le son n’a pas pu être lu : le nouveau fichier ne contient que l’image.',
    checkNumbers: 'Nombres peut-être mal lus : {count}. À vérifier avec l’original : {places}.',
    nextFile: "J'écris un fichier à la fois : demandez ensuite {name}.",
    sourceCut:
      "{name} est trop long pour être réécrit en entier, donc aucun fichier n'a été créé. Demandez-en une partie.",
    tooLong:
      "Le fichier est devenu trop long pour être terminé, donc il n'a pas été créé. Demandez-en un plus court ou une partie.",
    archiveLink:
      "Je ne peux ouvrir qu'une archive jointe ici. Téléchargez-la, joignez-la et redemandez.",
    changes: 'Modifications : {what}.',
    unlocked: 'suppression du mot de passe',
    reworded: 'Le contenu a été modifié comme demandé.',
    rewritten:
      "Le texte a été réécrit avec votre modification ; la mise en page n'est pas conservée.",
    wordsKept: "Le texte du fichier n'a pas été modifié : demandez-le ensuite.",
    subtitleTrack: 'Les sous-titres sont une piste de la vidéo : activez-les dans votre lecteur.',
  },
  hi: {
    cannotDo: 'मैं {name} के साथ यह सब नहीं कर सकता। {format} में संभव नहीं: {what}। कोई फ़ाइल नहीं बनी।',
    leftOut: '{name} छोड़ दी गई: मैं उससे {format} नहीं बना सकता।',
    missed: 'शामिल नहीं: {name}।',
    trackLeftOut: 'फ़ाइल का एक ट्रैक पढ़ा नहीं जा सका और छोड़ दिया गया; बाकी बदल दिया गया।',
    soundUnreadable: 'आवाज़ पढ़ी नहीं जा सकी, इसलिए नई फ़ाइल में केवल तस्वीर है।',
    checkNumbers: 'संख्याएँ जो शायद गलत पढ़ी गईं: {count}। कृपया इन्हें मूल से मिलाएँ: {places}।',
    nextFile: 'मैं एक बार में एक फ़ाइल लिखता हूँ: इसके बाद {name} माँगें।',
    sourceCut:
      '{name} इतनी लंबी है कि पूरी दोबारा नहीं लिखी जा सकती, इसलिए कोई फ़ाइल नहीं बनी। उसका एक हिस्सा माँगें।',
    tooLong: 'फ़ाइल पूरी होने के लिए बहुत लंबी हो गई, इसलिए नहीं बनी। छोटी फ़ाइल या एक हिस्सा माँगें।',
    archiveLink: 'मैं केवल यहाँ संलग्न आर्काइव खोल सकता हूँ। उसे डाउनलोड करके संलग्न करें और फिर से माँगें।',
    changes: 'बदलाव: {what}।',
    unlocked: 'पासवर्ड हटाना',
    reworded: 'सामग्री आपके कहे अनुसार बदल दी गई है।',
    rewritten: 'पाठ आपके बदलाव के साथ फिर से लिखा गया; पेज का लेआउट नहीं बचा।',
    wordsKept: 'अंदर का पाठ नहीं बदला गया: इसे इसके बाद माँगें।',
    subtitleTrack: 'उपशीर्षक वीडियो के अंदर एक ट्रैक हैं: इन्हें अपने प्लेयर में चालू करें।',
  },
  it: {
    cannotDo:
      'Non posso fare tutto questo con {name}. Non possibile per {format}: {what}. Nessun file è stato creato.',
    leftOut: '{name} è rimasto fuori: non posso ricavarne un {format}.',
    missed: 'Non incluso: {name}.',
    trackLeftOut:
      'Una traccia del file non si è potuta leggere ed è stata lasciata fuori; il resto è stato convertito.',
    soundUnreadable: 'L’audio non si è potuto leggere, quindi il nuovo file ha solo l’immagine.',
    checkNumbers: 'Numeri forse letti male: {count}. Confrontali con l’originale: {places}.',
    nextFile: 'Scrivo un file alla volta: chiedi poi {name}.',
    sourceCut:
      '{name} è troppo lungo per essere riscritto per intero, quindi nessun file è stato creato. Chiedine una parte.',
    tooLong:
      'Il file è diventato troppo lungo per essere completato, quindi non è stato creato. Chiedine uno più corto o una parte.',
    archiveLink:
      'Posso aprire solo un archivio allegato qui. Scaricalo, allegalo e chiedi di nuovo.',
    changes: 'Modifiche: {what}.',
    unlocked: 'rimozione della password',
    reworded: 'Il contenuto è stato cambiato come richiesto.',
    rewritten:
      'Il testo è stato riscritto con la tua modifica; il layout della pagina non è conservato.',
    wordsKept: "Il testo all'interno non è stato cambiato: chiedilo dopo.",
    subtitleTrack: 'I sottotitoli sono una traccia del video: attivali nel lettore.',
  },
  ja: {
    cannotDo:
      '{name} に対してすべてを行うことはできません。{format} では不可: {what}。ファイルは作成していません。',
    leftOut: '{name} は除外しました。そこから {format} は作成できません。',
    missed: '含まれていません: {name}。',
    trackLeftOut: 'ファイル内の1つのトラックを読み取れなかったため除外し、残りを変換しました。',
    soundUnreadable: '音声を読み取れなかったため、新しいファイルには映像のみが含まれます。',
    checkNumbers:
      '読み間違いの可能性がある数字：{count}件。元の画像と照らし合わせてください：{places}。',
    nextFile: 'ファイルは一度に1つ書きます。次に {name} を頼んでください。',
    sourceCut:
      '{name} は長すぎて全文を書き直せないため、ファイルは作成していません。一部を指定してください。',
    tooLong:
      'ファイルが長くなりすぎて完成できなかったため、作成していません。短いものか一部を頼んでください。',
    archiveLink:
      '開けるのはここに添付されたアーカイブだけです。ダウンロードして添付し、もう一度頼んでください。',
    changes: '変更点：{what}。',
    unlocked: 'パスワードの解除',
    reworded: '内容をご希望どおりに変更しました。',
    rewritten: '変更を加えて本文を書き直しました。ページのレイアウトは保たれません。',
    wordsKept: '中の文章は変更していません。続けてお申し付けください。',
    subtitleTrack: '字幕は動画内のトラックです。プレーヤーでオンにしてください。',
  },
  pt: {
    cannotDo:
      'Não consigo fazer tudo isto com {name}. Não é possível em {format}: {what}. Nenhum arquivo foi criado.',
    leftOut: '{name} ficou de fora: não consigo criar {format} a partir dele.',
    missed: 'Não incluído: {name}.',
    trackLeftOut: 'Uma faixa do arquivo não pôde ser lida e ficou de fora; o resto foi convertido.',
    soundUnreadable: 'Não foi possível ler o som, então o novo arquivo tem só a imagem.',
    checkNumbers:
      'Números que podem ter sido mal lidos: {count}. Confira com o original: {places}.',
    nextFile: 'Escrevo um arquivo de cada vez: peça {name} a seguir.',
    sourceCut:
      '{name} é longo demais para ser reescrito por inteiro, então nenhum arquivo foi criado. Peça uma parte.',
    tooLong:
      'O arquivo ficou longo demais para ser concluído, então não foi criado. Peça um mais curto ou uma parte.',
    archiveLink:
      'Só consigo abrir um arquivo compactado anexado aqui. Baixe-o, anexe-o e peça de novo.',
    changes: 'Alterações: {what}.',
    unlocked: 'remoção da senha',
    reworded: 'O conteúdo foi alterado como você pediu.',
    rewritten:
      'O texto foi escrito de novo com a sua alteração; o layout da página não foi mantido.',
    wordsKept: 'O texto de dentro não foi alterado: peça isso em seguida.',
    subtitleTrack: 'As legendas são uma faixa do vídeo: ative-as no seu player.',
  },
  ru: {
    cannotDo:
      'Я не могу сделать всё это с {name}. Невозможно для {format}: {what}. Файл не создан.',
    leftOut: '{name} пропущен: из него нельзя сделать {format}.',
    missed: 'Не вошло: {name}.',
    trackLeftOut:
      'Одну дорожку файла не удалось прочитать, она пропущена; остальное преобразовано.',
    soundUnreadable: 'Звук не удалось прочитать, поэтому в новом файле только изображение.',
    checkNumbers:
      'Числа, которые могли быть прочитаны неверно: {count}. Сверьте их с оригиналом: {places}.',
    nextFile: 'Я пишу по одному файлу: следующим попросите {name}.',
    sourceCut:
      '{name} слишком длинный, чтобы переписать его целиком, поэтому файл не создан. Попросите часть.',
    tooLong:
      'Файл получился слишком длинным и не был закончен, поэтому он не создан. Попросите короче или часть.',
    archiveLink:
      'Я могу открыть только архив, приложенный здесь. Скачайте его, приложите и попросите снова.',
    changes: 'Изменения: {what}.',
    unlocked: 'снятие пароля',
    reworded: 'Содержимое изменено, как вы просили.',
    rewritten: 'Текст написан заново с вашим изменением; вёрстка страницы не сохранена.',
    wordsKept: 'Текст внутри не изменён: попросите об этом следующим сообщением.',
    subtitleTrack: 'Субтитры добавлены дорожкой: включите их в проигрывателе.',
  },
  th: {
    cannotDo: 'ฉันทำทั้งหมดนี้กับ {name} ไม่ได้ ทำกับ {format} ไม่ได้: {what} ไม่มีการสร้างไฟล์',
    leftOut: 'ไม่รวม {name}: สร้าง {format} จากไฟล์นี้ไม่ได้',
    missed: 'ไม่ได้รวมอยู่: {name}',
    trackLeftOut: 'อ่านแทร็กหนึ่งในไฟล์ไม่ได้จึงข้ามไป ส่วนที่เหลือถูกแปลงแล้ว',
    soundUnreadable: 'อ่านเสียงไม่ได้ ไฟล์ใหม่จึงมีเฉพาะภาพ',
    checkNumbers: 'ตัวเลขที่อาจอ่านผิด: {count} โปรดตรวจเทียบกับต้นฉบับ: {places}',
    nextFile: 'ฉันเขียนทีละไฟล์: ขอ {name} เป็นไฟล์ถัดไป',
    sourceCut: '{name} ยาวเกินกว่าจะเขียนใหม่ทั้งหมด จึงไม่มีการสร้างไฟล์ ขอเพียงบางส่วนได้',
    tooLong: 'ไฟล์ยาวเกินกว่าจะทำให้เสร็จ จึงไม่ได้สร้าง ขอไฟล์ที่สั้นกว่าหรือบางส่วน',
    archiveLink: 'ฉันเปิดได้เฉพาะไฟล์บีบอัดที่แนบที่นี่ ดาวน์โหลด แนบ แล้วขออีกครั้ง',
    changes: 'สิ่งที่เปลี่ยน: {what}',
    unlocked: 'การเอารหัสผ่านออก',
    reworded: 'เปลี่ยนเนื้อหาตามที่คุณขอแล้ว',
    rewritten: 'เขียนข้อความใหม่พร้อมการแก้ไขของคุณแล้ว แต่ไม่ได้คงเค้าโครงหน้าไว้',
    wordsKept: 'ข้อความข้างในยังไม่ได้เปลี่ยน: ขอเรื่องนี้ในข้อความถัดไป',
    subtitleTrack: 'คำบรรยายเป็นแทร็กในวิดีโอ เปิดได้ในโปรแกรมเล่นของคุณ',
  },
  zh: {
    cannotDo: '我无法对 {name} 完成全部要求。{format} 不支持：{what}。没有生成文件。',
    leftOut: '已略过 {name}：无法用它生成 {format}。',
    missed: '未包含：{name}。',
    trackLeftOut: '文件中有一条轨道无法读取，已跳过，其余部分已转换。',
    soundUnreadable: '无法读取声音，所以新文件只有画面。',
    checkNumbers: '可能误读的数字：{count} 个。请与原件核对：{places}。',
    nextFile: '我一次只写一个文件：接下来请要求 {name}。',
    sourceCut: '{name} 太长，无法完整重写，因此没有生成文件。请只要求其中一部分。',
    tooLong: '文件过长，无法写完，因此没有生成。请要求更短的文件或其中一部分。',
    archiveLink: '我只能打开在这里附加的压缩包。请下载后附加，再试一次。',
    changes: '所做更改：{what}。',
    unlocked: '移除密码',
    reworded: '内容已按您的要求更改。',
    rewritten: '文字已按您的更改重新写过；页面版式未保留。',
    wordsKept: '文件里的文字没有更改：请接着提出这个要求。',
    subtitleTrack: '字幕是视频里的一条轨道，请在播放器中打开。',
  },
};
