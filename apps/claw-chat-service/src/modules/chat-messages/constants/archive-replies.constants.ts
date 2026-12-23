import type { ArchiveReplyTemplates } from '../types/archive-reply.types';
import type { ConfirmationLocale } from '../types/save-to-context.types';

/**
 * Every sentence an archive request can end in (ADR-312), in the 13 UI languages. Written from
 * file-service's result alone, so a file is named only when it exists, and never a password. The
 * interface translates the same result from `metadata.archiveResult`; this text is what other
 * clients and later turns read. A sentence for an account that may not use files is
 * `LINK_FILE_REPLIES[locale].NOT_ALLOWED`.
 * Placeholders: {source} {names} {count} {files} {reason}.
 */
export const ARCHIVE_REPLIES: Readonly<Record<ConfirmationLocale, ArchiveReplyTemplates>> = {
  en: {
    results: {
      DELIVERED: 'Here is {names}. Files from {source}, copied byte for byte: {count}.',
      UNLOCKED: '{source} is open.',
      PASSWORD_REQUIRED:
        '{source} is password-protected. Send me its password and I will open it. No file was made yet.',
      WRONG_PASSWORD:
        'That password does not open {source}. Check it and send it again. No file was made.',
      NEW_PASSWORD_NEEDED:
        'Which password should the new archive have? Send it and I will make the file. No file was made yet.',
      NEW_PASSWORD_UNSUPPORTED:
        'A ZIP password can use only English letters, digits and symbols, up to 99 characters. Send another one, or ask for a 7z, which takes any characters. No file was made.',
      STILL_PROCESSING:
        '{source} is still being scanned and unpacked. Ask again in a moment. No file was made yet.',
      TOO_LARGE:
        'The files in {source} are too large to pack into one new archive. No file was made.',
      TOO_MANY_FILES:
        '{source} holds too many files to pack into one new archive. No file was made.',
      NOTHING_TO_PACK:
        'No file in {source} could be taken out safely, so there is nothing to send.',
      SCANNER_UNAVAILABLE:
        'The virus scanner is not available, so {source} was not opened. No file was made. Try again shortly.',
      REFUSED: '{source} was refused by the safety checks{reason}. No file was made.',
      OUTPUT_FORMAT_UNSUPPORTED:
        'I can create only ZIP or 7z files, not RAR or any other format. Should I make a 7z or a ZIP? No file was made.',
      FAILED: 'Working on {source} failed{reason}. No file was made. Try again.',
    },
    deliveredMany: 'Here are the {files} from {source}, byte for byte: {names}.',
    deliveredArchive: 'Here is {names}: {files} from {source}, copied byte for byte.',
    deliveredFile: 'Here is {names}, taken from {source} byte for byte.',
    fileOne: '1 file',
    fileMany: '{count} files',
    encryptedNote:
      'It is protected with AES-256 using your password; open it with 7-Zip or WinRAR, because the built-in Windows unzip cannot.',
    weakEncryptionNote:
      'It is protected with classic ZipCrypto so Windows Explorer can open it. This protection is weak and can be broken; ask for AES-256 for anything sensitive.',
    noPasswordNote: 'It has no password.',
    skippedNote: 'Left out (unsafe, too large or unreadable): {count}',
    permissionsUnread:
      'I could not check your plan just now, so nothing was started. No file was made. Try again in a moment.',
  },
  ar: {
    results: {
      DELIVERED: 'إليك {names}. عدد الملفات من {source}، منسوخة بايتًا ببايت: {count}.',
      UNLOCKED: 'تم فتح {source}.',
      PASSWORD_REQUIRED:
        'الملف {source} محمي بكلمة مرور. أرسل كلمة المرور وسيتم فتحه. لم يُنشأ أي ملف بعد.',
      WRONG_PASSWORD:
        'كلمة المرور هذه لا تفتح {source}. تحقق منها وأرسلها مرة أخرى. لم يُنشأ أي ملف.',
      NEW_PASSWORD_NEEDED:
        'ما كلمة المرور التي تريدها للملف المضغوط الجديد؟ أرسلها وسيتم إنشاء الملف. لم يُنشأ أي ملف بعد.',
      NEW_PASSWORD_UNSUPPORTED:
        'كلمة مرور ZIP تقبل الحروف الإنجليزية والأرقام والرموز فقط، حتى 99 حرفًا. أرسل كلمة أخرى أو اطلب ملف 7z فهو يقبل أي حروف. لم يُنشأ أي ملف.',
      STILL_PROCESSING:
        'لا يزال {source} قيد الفحص وفك الضغط. أعد الطلب بعد لحظات. لم يُنشأ أي ملف بعد.',
      TOO_LARGE: 'ملفات {source} أكبر من أن تُجمع في ملف مضغوط جديد واحد. لم يُنشأ أي ملف.',
      TOO_MANY_FILES:
        'يحتوي {source} على ملفات أكثر من أن تُجمع في ملف مضغوط جديد واحد. لم يُنشأ أي ملف.',
      NOTHING_TO_PACK: 'لم يمكن استخراج أي ملف من {source} بأمان، فلا يوجد ما يُرسل.',
      SCANNER_UNAVAILABLE:
        'ماسح الفيروسات غير متاح، لذلك لم يُفتح {source}. لم يُنشأ أي ملف. حاول بعد قليل.',
      REFUSED: 'رفضت فحوص الأمان الملف {source}. لم يُنشأ أي ملف.',
      OUTPUT_FORMAT_UNSUPPORTED:
        'يمكن إنشاء ملفات ZIP أو 7z فقط، وليس RAR أو أي تنسيق آخر. هل تريده 7z أم ZIP؟ لم يُنشأ أي ملف.',
      FAILED: 'تعذر العمل على {source}. لم يُنشأ أي ملف. حاول مرة أخرى.',
    },
    encryptedNote:
      'محمي بتشفير AES-256 بكلمة المرور التي اخترتها. افتحه باستخدام 7-Zip أو WinRAR؛ أداة ويندوز المدمجة لا تستطيع ذلك.',
    weakEncryptionNote:
      'محمي بتشفير ZipCrypto القديم ليتمكن مستكشف ويندوز من فتحه. هذه الحماية ضعيفة ويمكن كسرها؛ اطلب AES-256 للملفات الحساسة.',
    noPasswordNote: 'هذه النسخة بلا كلمة مرور.',
    skippedNote: 'لم تُضمَّن (غير آمنة أو كبيرة جدًا أو غير قابلة للقراءة): {count}',
    permissionsUnread:
      'تعذّر التحقق من باقتك الآن، لذلك لم يبدأ أي عمل. لم يُنشأ أي ملف. حاول بعد قليل.',
  },
  de: {
    results: {
      DELIVERED: 'Hier ist {names}. Dateien aus {source}, Byte für Byte kopiert: {count}.',
      UNLOCKED: '{source} ist geöffnet.',
      PASSWORD_REQUIRED:
        '{source} ist passwortgeschützt. Sende das Passwort, dann wird das Archiv geöffnet. Es wurde noch keine Datei erstellt.',
      WRONG_PASSWORD:
        'Dieses Passwort öffnet {source} nicht. Prüfe es und sende es erneut. Es wurde keine Datei erstellt.',
      NEW_PASSWORD_NEEDED:
        'Welches Passwort soll das neue Archiv haben? Sende es, dann wird die Datei erstellt. Es wurde noch keine Datei erstellt.',
      NEW_PASSWORD_UNSUPPORTED:
        'Ein ZIP-Passwort darf nur lateinische Buchstaben ohne Umlaute, Ziffern und Zeichen enthalten, höchstens 99. Sende ein anderes oder wünsche ein 7z, das jedes Zeichen erlaubt. Es wurde keine Datei erstellt.',
      STILL_PROCESSING:
        '{source} wird noch geprüft und entpackt. Frag gleich noch einmal. Es wurde noch keine Datei erstellt.',
      TOO_LARGE:
        'Die Dateien in {source} sind zu groß für ein neues Archiv. Es wurde keine Datei erstellt.',
      TOO_MANY_FILES:
        '{source} enthält zu viele Dateien für ein neues Archiv. Es wurde keine Datei erstellt.',
      NOTHING_TO_PACK:
        'Aus {source} konnte keine Datei sicher entnommen werden, daher gibt es nichts zu senden.',
      SCANNER_UNAVAILABLE:
        'Der Virenscanner ist nicht verfügbar, daher wurde {source} nicht geöffnet. Es wurde keine Datei erstellt. Versuche es gleich noch einmal.',
      REFUSED:
        '{source} wurde von den Sicherheitsprüfungen abgelehnt. Es wurde keine Datei erstellt.',
      OUTPUT_FORMAT_UNSUPPORTED:
        'Es können nur ZIP- oder 7z-Dateien erstellt werden, kein RAR oder anderes Format. Soll es 7z oder ZIP sein? Es wurde keine Datei erstellt.',
      FAILED:
        'Die Bearbeitung von {source} ist fehlgeschlagen. Es wurde keine Datei erstellt. Versuche es erneut.',
    },
    encryptedNote:
      'Mit AES-256 und deinem Passwort geschützt. Öffne es mit 7-Zip oder WinRAR; die integrierte Windows-Funktion kann das nicht.',
    weakEncryptionNote:
      'Mit dem alten ZipCrypto geschützt, damit der Windows-Explorer die Datei öffnen kann. Dieser Schutz ist schwach und kann gebrochen werden; verlange AES-256 für Vertrauliches.',
    noPasswordNote: 'Diese Kopie hat kein Passwort.',
    skippedNote: 'Weggelassen (unsicher, zu groß oder unlesbar): {count}',
    permissionsUnread:
      'Dein Tarif konnte gerade nicht geprüft werden, daher wurde nichts gestartet. Es wurde keine Datei erstellt. Versuche es gleich noch einmal.',
  },
  es: {
    results: {
      DELIVERED: 'Aquí tienes {names}. Archivos de {source}, copiados byte a byte: {count}.',
      UNLOCKED: '{source} está abierto.',
      PASSWORD_REQUIRED:
        '{source} está protegido con contraseña. Envía la contraseña y se abrirá. Todavía no se ha creado ningún archivo.',
      WRONG_PASSWORD:
        'Esa contraseña no abre {source}. Compruébala y envíala de nuevo. No se ha creado ningún archivo.',
      NEW_PASSWORD_NEEDED:
        '¿Qué contraseña debe tener el nuevo archivo comprimido? Envíala y se creará. Todavía no se ha creado ningún archivo.',
      NEW_PASSWORD_UNSUPPORTED:
        'La contraseña de un ZIP solo admite letras sin acentos, números y símbolos, hasta 99 caracteres. Envía otra o pide un 7z, que admite cualquier carácter. No se ha creado ningún archivo.',
      STILL_PROCESSING:
        '{source} todavía se está analizando y descomprimiendo. Vuelve a pedirlo en un momento. Todavía no se ha creado ningún archivo.',
      TOO_LARGE:
        'Los archivos de {source} son demasiado grandes para un nuevo archivo comprimido. No se ha creado ningún archivo.',
      TOO_MANY_FILES:
        '{source} contiene demasiados archivos para un nuevo archivo comprimido. No se ha creado ningún archivo.',
      NOTHING_TO_PACK:
        'No se pudo extraer con seguridad ningún archivo de {source}, así que no hay nada que enviar.',
      SCANNER_UNAVAILABLE:
        'El antivirus no está disponible, así que {source} no se abrió. No se ha creado ningún archivo. Inténtalo en unos instantes.',
      REFUSED:
        'Las comprobaciones de seguridad rechazaron {source}. No se ha creado ningún archivo.',
      OUTPUT_FORMAT_UNSUPPORTED:
        'Solo se pueden crear archivos ZIP o 7z, no RAR ni otro formato. ¿Lo quieres en 7z o en ZIP? No se ha creado ningún archivo.',
      FAILED:
        'No se pudo trabajar con {source}. No se ha creado ningún archivo. Inténtalo de nuevo.',
    },
    encryptedNote:
      'Protegido con AES-256 y tu contraseña. Ábrelo con 7-Zip o WinRAR; la función integrada de Windows no puede.',
    weakEncryptionNote:
      'Protegido con el antiguo ZipCrypto para que el Explorador de Windows pueda abrirlo. Esta protección es débil y se puede romper; pide AES-256 para datos sensibles.',
    noPasswordNote: 'Esta copia no tiene contraseña.',
    skippedNote: 'Omitidos (no seguros, demasiado grandes o ilegibles): {count}',
    permissionsUnread:
      'No pude comprobar tu plan en este momento, así que no se inició nada. No se creó ningún archivo. Inténtalo en un momento.',
  },
  fa: {
    results: {
      DELIVERED: 'این {names} است. تعداد فایل‌های {source} که بایت‌به‌بایت کپی شدند: {count}.',
      UNLOCKED: '{source} باز شد.',
      PASSWORD_REQUIRED:
        '{source} با گذرواژه محافظت شده است. گذرواژه را بفرستید تا باز شود. هنوز فایلی ساخته نشده است.',
      WRONG_PASSWORD:
        'این گذرواژه {source} را باز نمی‌کند. آن را بررسی کنید و دوباره بفرستید. فایلی ساخته نشد.',
      NEW_PASSWORD_NEEDED:
        'بایگانی جدید چه گذرواژه‌ای داشته باشد؟ آن را بفرستید تا فایل ساخته شود. هنوز فایلی ساخته نشده است.',
      NEW_PASSWORD_UNSUPPORTED:
        'گذرواژهٔ ZIP فقط حروف انگلیسی، رقم و نماد می‌پذیرد، حداکثر ۹۹ نویسه. گذرواژهٔ دیگری بفرستید یا 7z بخواهید که هر نویسه‌ای را می‌پذیرد. فایلی ساخته نشد.',
      STILL_PROCESSING:
        '{source} هنوز در حال بررسی و باز شدن است. کمی بعد دوباره درخواست دهید. هنوز فایلی ساخته نشده است.',
      TOO_LARGE:
        'فایل‌های {source} برای بسته‌بندی در یک بایگانی جدید بیش از حد بزرگ‌اند. فایلی ساخته نشد.',
      TOO_MANY_FILES:
        '{source} برای بسته‌بندی در یک بایگانی جدید فایل‌های بیش از حدی دارد. فایلی ساخته نشد.',
      NOTHING_TO_PACK:
        'هیچ فایلی از {source} را نمی‌شد با ایمنی بیرون آورد، پس چیزی برای ارسال نیست.',
      SCANNER_UNAVAILABLE:
        'پویشگر ویروس در دسترس نیست، بنابراین {source} باز نشد. فایلی ساخته نشد. کمی بعد دوباره تلاش کنید.',
      REFUSED: 'بررسی‌های ایمنی {source} را رد کردند. فایلی ساخته نشد.',
      OUTPUT_FORMAT_UNSUPPORTED:
        'فقط فایل ZIP یا 7z ساخته می‌شود، نه RAR یا قالب دیگر. 7z باشد یا ZIP؟ فایلی ساخته نشد.',
      FAILED: 'کار روی {source} ناموفق بود. فایلی ساخته نشد. دوباره تلاش کنید.',
    },
    encryptedNote:
      'با AES-256 و گذرواژهٔ شما محافظت شده است. آن را با 7-Zip یا WinRAR باز کنید؛ ابزار داخلی ویندوز نمی‌تواند.',
    weakEncryptionNote:
      'با ZipCrypto قدیمی محافظت شده تا کاوشگر ویندوز بتواند آن را باز کند. این محافظت ضعیف است و شکسته می‌شود؛ برای موارد حساس AES-256 بخواهید.',
    noPasswordNote: 'این نسخه رمز ندارد.',
    skippedNote: 'کنار گذاشته‌شده (ناامن، بیش از حد بزرگ یا ناخوانا): {count}',
    permissionsUnread:
      'اکنون نتوانستم طرح شما را بررسی کنم، پس کاری شروع نشد. فایلی ساخته نشد. کمی بعد دوباره تلاش کنید.',
  },
  fr: {
    results: {
      DELIVERED: 'Voici {names}. Fichiers de {source}, copiés octet par octet : {count}.',
      UNLOCKED: '{source} est ouvert.',
      PASSWORD_REQUIRED:
        '{source} est protégé par un mot de passe. Envoyez-le et l’archive sera ouverte. Aucun fichier n’a encore été créé.',
      WRONG_PASSWORD:
        'Ce mot de passe n’ouvre pas {source}. Vérifiez-le et renvoyez-le. Aucun fichier n’a été créé.',
      NEW_PASSWORD_NEEDED:
        'Quel mot de passe pour la nouvelle archive ? Envoyez-le et le fichier sera créé. Aucun fichier n’a encore été créé.',
      NEW_PASSWORD_UNSUPPORTED:
        'Un mot de passe ZIP n’accepte que des lettres sans accent, des chiffres et des symboles, 99 caractères au plus. Envoyez-en un autre ou demandez un 7z, qui accepte tout caractère. Aucun fichier n’a été créé.',
      STILL_PROCESSING:
        '{source} est encore en cours d’analyse et de décompression. Redemandez dans un instant. Aucun fichier n’a encore été créé.',
      TOO_LARGE:
        'Les fichiers de {source} sont trop volumineux pour une nouvelle archive. Aucun fichier n’a été créé.',
      TOO_MANY_FILES:
        '{source} contient trop de fichiers pour une nouvelle archive. Aucun fichier n’a été créé.',
      NOTHING_TO_PACK:
        'Aucun fichier de {source} n’a pu être extrait sans risque : il n’y a rien à envoyer.',
      SCANNER_UNAVAILABLE:
        'L’antivirus n’est pas disponible, {source} n’a donc pas été ouvert. Aucun fichier n’a été créé. Réessayez sous peu.',
      REFUSED: '{source} a été refusé par les contrôles de sécurité. Aucun fichier n’a été créé.',
      OUTPUT_FORMAT_UNSUPPORTED:
        'Seuls des fichiers ZIP ou 7z peuvent être créés, pas de RAR ni d’autre format. En 7z ou en ZIP ? Aucun fichier n’a été créé.',
      FAILED: 'Le traitement de {source} a échoué. Aucun fichier n’a été créé. Réessayez.',
    },
    encryptedNote:
      'Protégé en AES-256 avec votre mot de passe. Ouvrez-le avec 7-Zip ou WinRAR ; la fonction intégrée de Windows ne le peut pas.',
    weakEncryptionNote:
      'Protégé avec l’ancien ZipCrypto pour que l’Explorateur Windows puisse l’ouvrir. Cette protection est faible et peut être cassée ; demandez AES-256 pour les données sensibles.',
    noPasswordNote: 'Cette copie n’a pas de mot de passe.',
    skippedNote: 'Laissés de côté (dangereux, trop volumineux ou illisibles) : {count}',
    permissionsUnread:
      "Je n'ai pas pu vérifier votre forfait à l'instant, donc rien n'a été lancé. Aucun fichier n'a été créé. Réessayez dans un instant.",
  },
  hi: {
    results: {
      DELIVERED: 'यह रही {names}। {source} से बाइट-दर-बाइट कॉपी की गई फ़ाइलें: {count}।',
      UNLOCKED: '{source} खुल गया है।',
      PASSWORD_REQUIRED:
        '{source} पासवर्ड से सुरक्षित है। उसका पासवर्ड भेजें, वह खोल दिया जाएगा। अभी कोई फ़ाइल नहीं बनी है।',
      WRONG_PASSWORD: 'इस पासवर्ड से {source} नहीं खुलता। जाँचकर दोबारा भेजें। कोई फ़ाइल नहीं बनी।',
      NEW_PASSWORD_NEEDED:
        'नए आर्काइव का पासवर्ड क्या होना चाहिए? भेजें, फ़ाइल बना दी जाएगी। अभी कोई फ़ाइल नहीं बनी है।',
      NEW_PASSWORD_UNSUPPORTED:
        'ZIP पासवर्ड में केवल अंग्रेज़ी अक्षर, अंक और चिह्न हो सकते हैं, अधिकतम 99। दूसरा भेजें या 7z माँगें, जिसमें कोई भी अक्षर चलता है। कोई फ़ाइल नहीं बनी।',
      STILL_PROCESSING:
        '{source} की अभी जाँच और अनपैकिंग हो रही है। थोड़ी देर में फिर पूछें। अभी कोई फ़ाइल नहीं बनी है।',
      TOO_LARGE: '{source} की फ़ाइलें एक नए आर्काइव के लिए बहुत बड़ी हैं। कोई फ़ाइल नहीं बनी।',
      TOO_MANY_FILES: '{source} में एक नए आर्काइव के लिए बहुत अधिक फ़ाइलें हैं। कोई फ़ाइल नहीं बनी।',
      NOTHING_TO_PACK:
        '{source} से कोई भी फ़ाइल सुरक्षित रूप से नहीं निकाली जा सकी, इसलिए भेजने को कुछ नहीं है।',
      SCANNER_UNAVAILABLE:
        'वायरस स्कैनर उपलब्ध नहीं है, इसलिए {source} नहीं खोला गया। कोई फ़ाइल नहीं बनी। थोड़ी देर में फिर कोशिश करें।',
      REFUSED: 'सुरक्षा जाँच ने {source} को अस्वीकार कर दिया। कोई फ़ाइल नहीं बनी।',
      OUTPUT_FORMAT_UNSUPPORTED:
        'केवल ZIP या 7z फ़ाइलें बनाई जा सकती हैं, RAR या कोई और प्रारूप नहीं। 7z चाहिए या ZIP? कोई फ़ाइल नहीं बनी।',
      FAILED: '{source} पर काम विफल रहा। कोई फ़ाइल नहीं बनी। फिर कोशिश करें।',
    },
    encryptedNote:
      'आपके पासवर्ड के साथ AES-256 से सुरक्षित। इसे 7-Zip या WinRAR से खोलें; Windows का अंतर्निहित टूल नहीं खोल सकता।',
    weakEncryptionNote:
      'पुराने ZipCrypto से सुरक्षित, ताकि Windows Explorer इसे खोल सके। यह सुरक्षा कमज़ोर है और तोड़ी जा सकती है; संवेदनशील चीज़ों के लिए AES-256 माँगें।',
    noPasswordNote: 'इस कॉपी पर कोई पासवर्ड नहीं है।',
    skippedNote: 'छोड़ी गई (असुरक्षित, बहुत बड़ी या अपठनीय): {count}',
    permissionsUnread:
      'अभी आपके प्लान की जाँच नहीं हो सकी, इसलिए कुछ शुरू नहीं हुआ। कोई फ़ाइल नहीं बनी। थोड़ी देर बाद फिर कोशिश करें।',
  },
  it: {
    results: {
      DELIVERED: 'Ecco {names}. File di {source}, copiati byte per byte: {count}.',
      UNLOCKED: '{source} è aperto.',
      PASSWORD_REQUIRED:
        '{source} è protetto da password. Invia la password e verrà aperto. Nessun file è stato ancora creato.',
      WRONG_PASSWORD:
        'Questa password non apre {source}. Controllala e inviala di nuovo. Nessun file è stato creato.',
      NEW_PASSWORD_NEEDED:
        'Quale password deve avere il nuovo archivio? Inviala e il file verrà creato. Nessun file è stato ancora creato.',
      NEW_PASSWORD_UNSUPPORTED:
        'La password di uno ZIP ammette solo lettere senza accenti, numeri e simboli, fino a 99 caratteri. Inviane un’altra o chiedi un 7z, che accetta qualsiasi carattere. Nessun file è stato creato.',
      STILL_PROCESSING:
        '{source} è ancora in fase di scansione ed estrazione. Richiedilo tra poco. Nessun file è stato ancora creato.',
      TOO_LARGE:
        'I file in {source} sono troppo grandi per un nuovo archivio. Nessun file è stato creato.',
      TOO_MANY_FILES:
        '{source} contiene troppi file per un nuovo archivio. Nessun file è stato creato.',
      NOTHING_TO_PACK:
        'Nessun file di {source} si è potuto estrarre in sicurezza, quindi non c’è nulla da inviare.',
      SCANNER_UNAVAILABLE:
        'L’antivirus non è disponibile, quindi {source} non è stato aperto. Nessun file è stato creato. Riprova tra poco.',
      REFUSED: '{source} è stato rifiutato dai controlli di sicurezza. Nessun file è stato creato.',
      OUTPUT_FORMAT_UNSUPPORTED:
        'Si possono creare solo file ZIP o 7z, non RAR né altri formati. Lo vuoi in 7z o in ZIP? Nessun file è stato creato.',
      FAILED: 'L’elaborazione di {source} non è riuscita. Nessun file è stato creato. Riprova.',
    },
    encryptedNote:
      'Protetto con AES-256 e la tua password. Aprilo con 7-Zip o WinRAR; la funzione integrata di Windows non può.',
    weakEncryptionNote:
      'Protetto con il vecchio ZipCrypto perché Esplora file di Windows possa aprirlo. Questa protezione è debole e si può violare; chiedi AES-256 per i dati sensibili.',
    noPasswordNote: 'Questa copia non ha password.',
    skippedNote: 'Esclusi (non sicuri, troppo grandi o illeggibili): {count}',
    permissionsUnread:
      'Non sono riuscito a verificare il tuo piano in questo momento, quindi non è partito nulla. Nessun file è stato creato. Riprova tra un momento.',
  },
  ja: {
    results: {
      DELIVERED:
        '{names} をどうぞ。{source} からバイト単位でそのままコピーしたファイル数: {count}。',
      UNLOCKED: '{source} を開きました。',
      PASSWORD_REQUIRED:
        '{source} はパスワードで保護されています。パスワードを送ると開きます。ファイルはまだ作成されていません。',
      WRONG_PASSWORD:
        'そのパスワードでは {source} を開けません。確認してもう一度送ってください。ファイルは作成されていません。',
      NEW_PASSWORD_NEEDED:
        '新しいアーカイブのパスワードは何にしますか。送るとファイルを作成します。ファイルはまだ作成されていません。',
      NEW_PASSWORD_UNSUPPORTED:
        'ZIP のパスワードに使えるのは半角英数字と記号のみで、最大 99 文字です。別のものを送るか、どの文字でも使える 7z を指定してください。ファイルは作成されていません。',
      STILL_PROCESSING:
        '{source} はまだ検査と展開の途中です。少し待ってからもう一度依頼してください。ファイルはまだ作成されていません。',
      TOO_LARGE:
        '{source} 内のファイルは大きすぎて新しいアーカイブにまとめられません。ファイルは作成されていません。',
      TOO_MANY_FILES:
        '{source} のファイル数が多すぎて新しいアーカイブにまとめられません。ファイルは作成されていません。',
      NOTHING_TO_PACK:
        '{source} から安全に取り出せるファイルがなかったため、送るものがありません。',
      SCANNER_UNAVAILABLE:
        'ウイルススキャナーが利用できないため、{source} は開いていません。ファイルは作成されていません。少し待ってから再試行してください。',
      REFUSED: '{source} は安全性チェックで拒否されました。ファイルは作成されていません。',
      OUTPUT_FORMAT_UNSUPPORTED:
        '作成できるのは ZIP か 7z だけで、RAR などの形式は作成できません。7z と ZIP のどちらにしますか。ファイルは作成されていません。',
      FAILED:
        '{source} の処理に失敗しました。ファイルは作成されていません。もう一度お試しください。',
    },
    encryptedNote:
      '指定のパスワードで AES-256 暗号化されています。7-Zip または WinRAR で開いてください。Windows 標準の機能では開けません。',
    weakEncryptionNote:
      'Windows のエクスプローラーで開けるよう、従来の ZipCrypto で保護しています。この保護は弱く、破られる可能性があります。機密データには AES-256 を指定してください。',
    noPasswordNote: 'このコピーにはパスワードがありません。',
    skippedNote: '除外 (安全でない、大きすぎる、または読み取れない): {count}',
    permissionsUnread:
      'いまプランを確認できなかったため、何も開始していません。ファイルは作成していません。少ししてからもう一度お試しください。',
  },
  pt: {
    results: {
      DELIVERED: 'Aqui está {names}. Arquivos de {source}, copiados byte a byte: {count}.',
      UNLOCKED: '{source} está aberto.',
      PASSWORD_REQUIRED:
        '{source} é protegido por senha. Envie a senha e ele será aberto. Nenhum arquivo foi criado ainda.',
      WRONG_PASSWORD:
        'Essa senha não abre {source}. Confira e envie novamente. Nenhum arquivo foi criado.',
      NEW_PASSWORD_NEEDED:
        'Qual senha o novo arquivo compactado deve ter? Envie e ele será criado. Nenhum arquivo foi criado ainda.',
      NEW_PASSWORD_UNSUPPORTED:
        'A senha de um ZIP aceita apenas letras sem acento, números e símbolos, até 99 caracteres. Envie outra ou peça um 7z, que aceita qualquer caractere. Nenhum arquivo foi criado.',
      STILL_PROCESSING:
        '{source} ainda está sendo verificado e descompactado. Peça de novo em instantes. Nenhum arquivo foi criado ainda.',
      TOO_LARGE:
        'Os arquivos em {source} são grandes demais para um novo arquivo compactado. Nenhum arquivo foi criado.',
      TOO_MANY_FILES:
        '{source} tem arquivos demais para um novo arquivo compactado. Nenhum arquivo foi criado.',
      NOTHING_TO_PACK:
        'Nenhum arquivo de {source} pôde ser extraído com segurança, então não há nada para enviar.',
      SCANNER_UNAVAILABLE:
        'O antivírus não está disponível, por isso {source} não foi aberto. Nenhum arquivo foi criado. Tente novamente em instantes.',
      REFUSED: '{source} foi recusado pelas verificações de segurança. Nenhum arquivo foi criado.',
      OUTPUT_FORMAT_UNSUPPORTED:
        'Só é possível criar arquivos ZIP ou 7z, não RAR nem outro formato. Quer em 7z ou em ZIP? Nenhum arquivo foi criado.',
      FAILED: 'Não foi possível processar {source}. Nenhum arquivo foi criado. Tente novamente.',
    },
    encryptedNote:
      'Protegido com AES-256 e a sua senha. Abra com 7-Zip ou WinRAR; o recurso nativo do Windows não consegue.',
    weakEncryptionNote:
      'Protegido com o antigo ZipCrypto para o Explorador do Windows conseguir abrir. Essa proteção é fraca e pode ser quebrada; peça AES-256 para dados sensíveis.',
    noPasswordNote: 'Esta cópia não tem senha.',
    skippedNote: 'Deixados de fora (inseguros, grandes demais ou ilegíveis): {count}',
    permissionsUnread:
      'Não consegui verificar seu plano agora, então nada foi iniciado. Nenhum arquivo foi criado. Tente novamente em instantes.',
  },
  ru: {
    results: {
      DELIVERED: 'Вот {names}. Файлов из {source}, скопированных байт в байт: {count}.',
      UNLOCKED: '{source} открыт.',
      PASSWORD_REQUIRED:
        '{source} защищён паролем. Отправьте пароль, и архив будет открыт. Файл ещё не создан.',
      WRONG_PASSWORD:
        'Этот пароль не открывает {source}. Проверьте его и отправьте снова. Файл не создан.',
      NEW_PASSWORD_NEEDED:
        'Какой пароль задать новому архиву? Отправьте его, и файл будет создан. Файл ещё не создан.',
      NEW_PASSWORD_UNSUPPORTED:
        'Пароль ZIP может содержать только латинские буквы, цифры и знаки, не более 99 символов. Отправьте другой или попросите 7z: он принимает любые символы. Файл не создан.',
      STILL_PROCESSING:
        '{source} всё ещё проверяется и распаковывается. Повторите запрос чуть позже. Файл ещё не создан.',
      TOO_LARGE: 'Файлы в {source} слишком велики для нового архива. Файл не создан.',
      TOO_MANY_FILES: 'В {source} слишком много файлов для нового архива. Файл не создан.',
      NOTHING_TO_PACK:
        'Из {source} не удалось безопасно извлечь ни одного файла, поэтому отправлять нечего.',
      SCANNER_UNAVAILABLE:
        'Антивирус недоступен, поэтому {source} не открывался. Файл не создан. Повторите чуть позже.',
      REFUSED: '{source} отклонён проверками безопасности. Файл не создан.',
      OUTPUT_FORMAT_UNSUPPORTED:
        'Можно создать только ZIP или 7z, но не RAR и не другой формат. Сделать 7z или ZIP? Файл не создан.',
      FAILED: 'Не удалось обработать {source}. Файл не создан. Попробуйте ещё раз.',
    },
    encryptedNote:
      'Защищён AES-256 с вашим паролем. Открывайте в 7-Zip или WinRAR: встроенный архиватор Windows не сможет.',
    weakEncryptionNote:
      'Защищён старым ZipCrypto, чтобы его открыл Проводник Windows. Эта защита слабая и взламывается; для важных данных просите AES-256.',
    noPasswordNote: 'У этой копии нет пароля.',
    skippedNote: 'Не включены (небезопасны, слишком велики или не читаются): {count}',
    permissionsUnread:
      'Сейчас не удалось проверить ваш тариф, поэтому ничего не запущено. Файл не создан. Повторите через минуту.',
  },
  th: {
    results: {
      DELIVERED: 'นี่คือ {names} ไฟล์จาก {source} ที่คัดลอกแบบตรงทุกไบต์: {count}',
      UNLOCKED: 'เปิด {source} แล้ว',
      PASSWORD_REQUIRED: '{source} มีรหัสผ่านป้องกันอยู่ ส่งรหัสผ่านมาแล้วระบบจะเปิดให้ ยังไม่มีการสร้างไฟล์',
      WRONG_PASSWORD: 'รหัสผ่านนี้เปิด {source} ไม่ได้ ตรวจสอบแล้วส่งอีกครั้ง ไม่มีการสร้างไฟล์',
      NEW_PASSWORD_NEEDED: 'ต้องการให้ไฟล์บีบอัดใหม่ใช้รหัสผ่านอะไร ส่งมาแล้วระบบจะสร้างไฟล์ ยังไม่มีการสร้างไฟล์',
      NEW_PASSWORD_UNSUPPORTED:
        'รหัสผ่าน ZIP ใช้ได้เฉพาะตัวอักษรภาษาอังกฤษ ตัวเลข และสัญลักษณ์ ไม่เกิน 99 ตัว โปรดส่งรหัสใหม่ หรือขอเป็น 7z ซึ่งใช้อักขระใดก็ได้ ไม่มีการสร้างไฟล์',
      STILL_PROCESSING: '{source} ยังอยู่ระหว่างการสแกนและแตกไฟล์ ลองขออีกครั้งในอีกสักครู่ ยังไม่มีการสร้างไฟล์',
      TOO_LARGE: 'ไฟล์ใน {source} ใหญ่เกินกว่าจะรวมเป็นไฟล์บีบอัดใหม่ ไม่มีการสร้างไฟล์',
      TOO_MANY_FILES: '{source} มีไฟล์มากเกินกว่าจะรวมเป็นไฟล์บีบอัดใหม่ ไม่มีการสร้างไฟล์',
      NOTHING_TO_PACK: 'ไม่สามารถดึงไฟล์ใดจาก {source} ได้อย่างปลอดภัย จึงไม่มีอะไรให้ส่ง',
      SCANNER_UNAVAILABLE:
        'ตัวสแกนไวรัสใช้งานไม่ได้ จึงยังไม่ได้เปิด {source} ไม่มีการสร้างไฟล์ โปรดลองใหม่ในอีกสักครู่',
      REFUSED: 'การตรวจสอบความปลอดภัยปฏิเสธ {source} ไม่มีการสร้างไฟล์',
      OUTPUT_FORMAT_UNSUPPORTED:
        'สร้างได้เฉพาะไฟล์ ZIP หรือ 7z เท่านั้น ไม่รองรับ RAR หรือรูปแบบอื่น ต้องการ 7z หรือ ZIP ไม่มีการสร้างไฟล์',
      FAILED: 'ดำเนินการกับ {source} ไม่สำเร็จ ไม่มีการสร้างไฟล์ โปรดลองอีกครั้ง',
    },
    encryptedNote:
      'ป้องกันด้วย AES-256 โดยใช้รหัสผ่านของคุณ เปิดด้วย 7-Zip หรือ WinRAR เครื่องมือในตัวของ Windows เปิดไม่ได้',
    weakEncryptionNote:
      'ป้องกันด้วย ZipCrypto แบบเดิมเพื่อให้ Windows Explorer เปิดได้ การป้องกันนี้อ่อนและถูกถอดได้ หากเป็นข้อมูลสำคัญให้ขอ AES-256',
    noPasswordNote: 'สำเนานี้ไม่มีรหัสผ่าน',
    skippedNote: 'รายการที่ไม่ได้รวม (ไม่ปลอดภัย ใหญ่เกินไป หรืออ่านไม่ได้): {count}',
    permissionsUnread:
      'ตรวจสอบแพ็กเกจของคุณไม่ได้ในตอนนี้ จึงยังไม่ได้เริ่มงาน ไม่ได้สร้างไฟล์ โปรดลองอีกครั้งในอีกสักครู่',
  },
  zh: {
    results: {
      DELIVERED: '这是 {names}。从 {source} 逐字节复制的文件数：{count}。',
      UNLOCKED: '{source} 已打开。',
      PASSWORD_REQUIRED: '{source} 受密码保护。请发送密码，即可打开。尚未生成任何文件。',
      WRONG_PASSWORD: '该密码无法打开 {source}。请核对后重新发送。未生成任何文件。',
      NEW_PASSWORD_NEEDED: '新的压缩包要使用什么密码？请发送，随后生成文件。尚未生成任何文件。',
      NEW_PASSWORD_UNSUPPORTED:
        'ZIP 密码只能使用英文字母、数字和符号，最多 99 个字符。请换一个，或改要 7z（支持任意字符）。未生成任何文件。',
      STILL_PROCESSING: '{source} 仍在扫描和解压中。请稍后再试。尚未生成任何文件。',
      TOO_LARGE: '{source} 中的文件过大，无法打包成一个新的压缩包。未生成任何文件。',
      TOO_MANY_FILES: '{source} 中的文件过多，无法打包成一个新的压缩包。未生成任何文件。',
      NOTHING_TO_PACK: '无法从 {source} 中安全取出任何文件，因此没有可发送的内容。',
      SCANNER_UNAVAILABLE: '病毒扫描器不可用，因此未打开 {source}。未生成任何文件。请稍后重试。',
      REFUSED: '{source} 未通过安全检查，已被拒绝。未生成任何文件。',
      OUTPUT_FORMAT_UNSUPPORTED:
        '只能生成 ZIP 或 7z 文件，无法生成 RAR 或其他格式。要 7z 还是 ZIP？未生成任何文件。',
      FAILED: '处理 {source} 失败。未生成任何文件。请重试。',
    },
    encryptedNote:
      '已使用您的密码进行 AES-256 加密。请用 7-Zip 或 WinRAR 打开；Windows 自带解压功能无法打开。',
    weakEncryptionNote:
      '已使用传统 ZipCrypto 加密，以便 Windows 资源管理器打开。这种保护很弱，可被破解；敏感内容请要求 AES-256。',
    noPasswordNote: '此副本没有密码。',
    skippedNote: '未包含（不安全、过大或无法读取）：{count}',
    permissionsUnread: '刚才无法核对你的套餐，因此没有开始任何操作。没有生成文件。请稍后再试。',
  },
};

/**
 * Words of an archive request that tell a Latin-script language apart from English when routing read
 * no language (the general detector only knows "remember this" words). Words that are also English
 * ("archive", "file", "password") are left out.
 */
export const ARCHIVE_LATIN_HINTS: ReadonlyArray<{ locale: ConfirmationLocale; test: RegExp }> = [
  {
    locale: 'fr',
    test: /\b(?:extrais|extraire|décompress\w*|dézipp\w*|fichiers|mot de passe|merci|s'il (?:te|vous) plaît)\b/iu,
  },
  {
    locale: 'es',
    test: /\b(?:extrae|extraer|descomprim\w*|archivos|contraseña|gracias)\b/iu,
  },
  {
    locale: 'de',
    test: /\b(?:entpack\w*|extrahier\w*|dateien|passwort|kennwort|bitte|danke)\b/iu,
  },
  {
    locale: 'it',
    test: /\b(?:estra\w*|decomprim\w*|archivio|grazie|per favore)\b/iu,
  },
  {
    locale: 'pt',
    test: /\b(?:extraia|extrair|descompact\w*|arquivos|senha|obrigad[oa])\b/iu,
  },
];

/** `SECRET_n`: a password hidden from the planner, never a word of the user's language. */
export const ARCHIVE_SECRET_MARK = /SECRET_\d+/gu;

/** Why file-service refused an account that may not work on its archives (its `ArchiveBarReason`). */
export const ARCHIVE_BAR_FILES_NOT_ALLOWED = 'FILES_NOT_ALLOWED';
export const ARCHIVE_BAR_PERMISSIONS_UNREAD = 'PERMISSIONS_UNREAD';
