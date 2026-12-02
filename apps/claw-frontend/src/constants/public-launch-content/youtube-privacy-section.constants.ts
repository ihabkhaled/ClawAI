import {
  HIGHLIGHT_GOOGLE_ACCESS_URL,
  HIGHLIGHT_GOOGLE_PRIVACY_URL,
  HIGHLIGHT_YOUTUBE_TERMS_URL,
} from '@/constants/highlight.constants';
import { Locale } from '@/enums/locale.enum';
import type { PublicLaunchSection } from '@/types/public-launch-content.types';

/** The anchor id of the section; the page navigation links to it. */
export const YOUTUBE_PRIVACY_SECTION_ID = 'youtube';

/**
 * The privacy page's section on YouTube and Google sign-in, in every language (Google's OAuth review reads it).
 *
 * It describes only the Google/YouTube connection and the data it touches. It states only what the code does:
 * the two scopes, what the connection stores, the 30-day rule, what Disconnect removes. It deliberately says
 * nothing about the optional experimental download permission (off, unused) or how the service runs. The three
 * links are the ones YouTube API Services policy requires; their addresses are the constants the app already uses.
 * Keep `YouTube API Services`, `youtube.readonly`, `youtube.upload` and `30` as written in every language: the
 * tests look for them.
 */
export const YOUTUBE_PRIVACY_SECTION_BY_LOCALE: Readonly<Record<Locale, PublicLaunchSection>> = {
  [Locale.EN]: {
    id: YOUTUBE_PRIVACY_SECTION_ID,
    title: 'YouTube and Google sign-in',
    body: 'ClawAI uses YouTube API Services. Connecting a YouTube channel is optional and starts only when you start it, from Highlight Studio. By connecting a channel you agree to be bound by the YouTube Terms of Service, and our use of YouTube API Services is also covered by the Google Privacy Policy.',
    items: [
      {
        label: 'Permissions we ask for',
        text: 'Google asks you to approve two permissions. “View your YouTube account” (youtube.readonly) lets us read the id and name of the channel you connect, and whether a video you uploaded was processed or rejected. “Manage your YouTube videos” (youtube.upload) lets us upload a clip you chose to your own channel. We do not use either permission for anything else.',
      },
      {
        label: 'What we store',
        text: 'The id and name of your channel, your Google sign-in token (stored encrypted), the permissions you granted, and for each upload its YouTube video id, its visibility, and the title, description and tags you approved. YouTube data is refreshed or deleted within 30 days.',
      },
      {
        label: 'How we use it',
        text: 'Only to show the channel you connected and to upload the clips you choose. We do not sell this data and we do not use it for advertising.',
      },
      {
        label: 'How to remove access',
        text: 'Choose Disconnect on the YouTube card in Highlight Studio. ClawAI then deletes the stored channel connection and the records of its uploads, and revokes the stored token at Google. You can also remove ClawAI’s access at any time in your Google account, with the last link below. Videos already on YouTube stay there.',
      },
    ],
    links: [
      { label: 'YouTube Terms of Service', href: HIGHLIGHT_YOUTUBE_TERMS_URL },
      { label: 'Google Privacy Policy', href: HIGHLIGHT_GOOGLE_PRIVACY_URL },
      { label: 'Manage access in your Google account', href: HIGHLIGHT_GOOGLE_ACCESS_URL },
    ],
  },
  [Locale.AR]: {
    id: YOUTUBE_PRIVACY_SECTION_ID,
    title: 'YouTube وتسجيل الدخول عبر Google',
    body: 'يستخدم ClawAI خدمات YouTube API Services. ربط قناة YouTube اختياري ولا يبدأ إلا عندما تبدأه أنت من Highlight Studio. بربط قناة فإنك توافق على الالتزام بشروط خدمة YouTube، ويخضع استخدامنا لخدمات YouTube API Services أيضًا لسياسة خصوصية Google.',
    items: [
      {
        label: 'الأذونات التي نطلبها',
        text: 'تطلب منك Google الموافقة على إذنين. إذن «عرض حسابك على YouTube» (youtube.readonly) يتيح لنا قراءة معرّف القناة التي تربطها واسمها، ومعرفة ما إذا كان الفيديو الذي رفعته قد جرت معالجته أو رُفض. وإذن «إدارة فيديوهاتك على YouTube» (youtube.upload) يتيح لنا رفع مقطع اخترته إلى قناتك أنت. لا نستخدم أيًّا من الإذنين لأي غرض آخر.',
      },
      {
        label: 'ما نخزّنه',
        text: 'معرّف قناتك واسمها، ورمز تسجيل الدخول من Google (يُخزَّن مشفّرًا)، والأذونات التي منحتها، ولكل عملية رفع: معرّف الفيديو على YouTube ودرجة ظهوره والعنوان والوصف والوسوم التي وافقت عليها. تُحدَّث بيانات YouTube أو تُحذف خلال 30 يومًا.',
      },
      {
        label: 'كيف نستخدمها',
        text: 'فقط لعرض القناة التي ربطتها ولرفع المقاطع التي تختارها. لا نبيع هذه البيانات ولا نستخدمها في الإعلانات.',
      },
      {
        label: 'كيفية إزالة الوصول',
        text: 'اختر «فصل» في بطاقة YouTube داخل Highlight Studio. عندها يحذف ClawAI اتصال القناة المخزَّن وسجلات عمليات الرفع الخاصة بها، ويلغي الرمز المخزَّن لدى Google. ويمكنك أيضًا إزالة وصول ClawAI في أي وقت من حسابك على Google عبر الرابط الأخير أدناه. تبقى الفيديوهات المرفوعة بالفعل على YouTube.',
      },
    ],
    links: [
      { label: 'بنود خدمة YouTube', href: HIGHLIGHT_YOUTUBE_TERMS_URL },
      { label: 'سياسة خصوصية Google', href: HIGHLIGHT_GOOGLE_PRIVACY_URL },
      { label: 'إدارة الأذونات في حسابك على Google', href: HIGHLIGHT_GOOGLE_ACCESS_URL },
    ],
  },
  [Locale.DE]: {
    id: YOUTUBE_PRIVACY_SECTION_ID,
    title: 'YouTube und Anmeldung mit Google',
    body: 'ClawAI nutzt YouTube API Services. Das Verbinden eines YouTube-Kanals ist freiwillig und beginnt nur, wenn du es in Highlight Studio selbst startest. Mit dem Verbinden eines Kanals erklärst du dich einverstanden, an die YouTube-Nutzungsbedingungen gebunden zu sein, und unsere Nutzung von YouTube API Services unterliegt zusätzlich der Datenschutzerklärung von Google.',
    items: [
      {
        label: 'Berechtigungen, um die wir bitten',
        text: 'Google bittet dich, zwei Berechtigungen zu bestätigen. „YouTube-Konto ansehen“ (youtube.readonly) erlaubt uns, die ID und den Namen des verbundenen Kanals zu lesen und zu sehen, ob ein hochgeladenes Video verarbeitet oder abgelehnt wurde. „YouTube-Videos verwalten“ (youtube.upload) erlaubt uns, einen von dir gewählten Clip auf deinen eigenen Kanal hochzuladen. Keine der beiden Berechtigungen nutzen wir für etwas anderes.',
      },
      {
        label: 'Was wir speichern',
        text: 'Die ID und den Namen deines Kanals, dein Anmelde-Token von Google (verschlüsselt gespeichert), die erteilten Berechtigungen sowie zu jedem Upload die YouTube-Video-ID, die Sichtbarkeit und den von dir freigegebenen Titel, die Beschreibung und die Tags. YouTube-Daten werden innerhalb von 30 Tagen aktualisiert oder gelöscht.',
      },
      {
        label: 'Wie wir sie nutzen',
        text: 'Nur um den verbundenen Kanal anzuzeigen und die von dir gewählten Clips hochzuladen. Wir verkaufen diese Daten nicht und verwenden sie nicht für Werbung.',
      },
      {
        label: 'So entfernst du den Zugriff',
        text: 'Wähle in Highlight Studio auf der YouTube-Karte „Trennen“. ClawAI löscht dann die gespeicherte Kanalverbindung und die Einträge zu den Uploads und widerruft das gespeicherte Token bei Google. Du kannst den Zugriff von ClawAI auch jederzeit in deinem Google-Konto über den letzten Link unten entfernen. Videos, die schon auf YouTube sind, bleiben dort.',
      },
    ],
    links: [
      { label: 'YouTube-Nutzungsbedingungen', href: HIGHLIGHT_YOUTUBE_TERMS_URL },
      { label: 'Datenschutzerklärung von Google', href: HIGHLIGHT_GOOGLE_PRIVACY_URL },
      { label: 'Zugriff im Google-Konto verwalten', href: HIGHLIGHT_GOOGLE_ACCESS_URL },
    ],
  },
  [Locale.ES]: {
    id: YOUTUBE_PRIVACY_SECTION_ID,
    title: 'YouTube e inicio de sesión con Google',
    body: 'ClawAI usa YouTube API Services. Conectar un canal de YouTube es opcional y solo empieza cuando tú lo inicias desde Highlight Studio. Al conectar un canal aceptas quedar sujeto a las Condiciones del Servicio de YouTube, y nuestro uso de YouTube API Services también se rige por la Política de Privacidad de Google.',
    items: [
      {
        label: 'Permisos que pedimos',
        text: 'Google te pide aprobar dos permisos. «Ver tu cuenta de YouTube» (youtube.readonly) nos permite leer el id y el nombre del canal que conectas y saber si un vídeo que subiste se procesó o fue rechazado. «Administrar tus vídeos de YouTube» (youtube.upload) nos permite subir a tu propio canal un clip que tú elegiste. No usamos ninguno de los dos permisos para nada más.',
      },
      {
        label: 'Qué guardamos',
        text: 'El id y el nombre de tu canal, tu token de inicio de sesión de Google (guardado cifrado), los permisos que concediste y, de cada subida, el id del vídeo en YouTube, su visibilidad y el título, la descripción y las etiquetas que aprobaste. Los datos de YouTube se actualizan o se eliminan en un plazo de 30 días.',
      },
      {
        label: 'Cómo los usamos',
        text: 'Solo para mostrar el canal que conectaste y subir los clips que elijas. No vendemos estos datos ni los usamos para publicidad.',
      },
      {
        label: 'Cómo quitar el acceso',
        text: 'Elige «Desconectar» en la tarjeta de YouTube de Highlight Studio. ClawAI elimina entonces la conexión guardada del canal y los registros de sus subidas, y revoca en Google el token guardado. También puedes quitar el acceso de ClawAI en cualquier momento desde tu cuenta de Google, con el último enlace de abajo. Los vídeos que ya están en YouTube se quedan allí.',
      },
    ],
    links: [
      { label: 'Condiciones del Servicio de YouTube', href: HIGHLIGHT_YOUTUBE_TERMS_URL },
      { label: 'Política de Privacidad de Google', href: HIGHLIGHT_GOOGLE_PRIVACY_URL },
      { label: 'Gestionar el acceso en tu cuenta de Google', href: HIGHLIGHT_GOOGLE_ACCESS_URL },
    ],
  },
  [Locale.FA]: {
    id: YOUTUBE_PRIVACY_SECTION_ID,
    title: 'YouTube و ورود با Google',
    body: 'ClawAI از YouTube API Services استفاده می‌کند. اتصال کانال YouTube اختیاری است و فقط وقتی شروع می‌شود که خودتان آن را از Highlight Studio آغاز کنید. با اتصال یک کانال می‌پذیرید که به شرایط خدمات YouTube پایبند باشید، و استفادهٔ ما از YouTube API Services همچنین مشمول سیاست حریم خصوصی Google است.',
    items: [
      {
        label: 'مجوزهایی که درخواست می‌کنیم',
        text: 'Google از شما می‌خواهد دو مجوز را تأیید کنید. مجوز «مشاهدهٔ حساب YouTube» (youtube.readonly) به ما اجازه می‌دهد شناسه و نام کانالی را که وصل می‌کنید بخوانیم و بدانیم ویدیویی که بارگذاری شده پردازش شده یا رد شده است. مجوز «مدیریت ویدیوهای YouTube» (youtube.upload) به ما اجازه می‌دهد کلیپی را که خودتان انتخاب کرده‌اید در کانال خودتان بارگذاری کنیم. هیچ‌یک از این دو مجوز را برای کار دیگری به کار نمی‌بریم.',
      },
      {
        label: 'آنچه ذخیره می‌کنیم',
        text: 'شناسه و نام کانال شما، توکن ورود Google (به‌صورت رمزگذاری‌شده ذخیره می‌شود)، مجوزهایی که داده‌اید و برای هر بارگذاری، شناسهٔ ویدیو در YouTube، میزان نمایش آن و عنوان، توضیحات و برچسب‌هایی که تأیید کرده‌اید. داده‌های YouTube ظرف 30 روز به‌روزرسانی یا حذف می‌شوند.',
      },
      {
        label: 'نحوهٔ استفاده',
        text: 'فقط برای نمایش کانال متصل‌شده و بارگذاری کلیپ‌هایی که شما انتخاب می‌کنید. این داده‌ها را نمی‌فروشیم و برای تبلیغات استفاده نمی‌کنیم.',
      },
      {
        label: 'نحوهٔ حذف دسترسی',
        text: 'در Highlight Studio روی کارت YouTube گزینهٔ «قطع اتصال» را بزنید. ClawAI سپس اتصال ذخیره‌شدهٔ کانال و سوابق بارگذاری‌های آن را حذف می‌کند و توکن ذخیره‌شده را نزد Google ابطال می‌کند. همچنین می‌توانید هر زمان با آخرین پیوند زیر دسترسی ClawAI را از حساب Google خود بردارید. ویدیوهایی که قبلاً در YouTube هستند همان‌جا می‌مانند.',
      },
    ],
    links: [
      { label: 'شرایط خدمات YouTube', href: HIGHLIGHT_YOUTUBE_TERMS_URL },
      { label: 'سیاست حریم خصوصی Google', href: HIGHLIGHT_GOOGLE_PRIVACY_URL },
      { label: 'مدیریت دسترسی در حساب Google', href: HIGHLIGHT_GOOGLE_ACCESS_URL },
    ],
  },
  [Locale.FR]: {
    id: YOUTUBE_PRIVACY_SECTION_ID,
    title: 'YouTube et connexion avec Google',
    body: 'ClawAI utilise YouTube API Services. Connecter une chaîne YouTube est facultatif et ne commence que lorsque vous le lancez vous-même depuis Highlight Studio. En connectant une chaîne, vous acceptez d’être lié par les conditions d’utilisation de YouTube, et notre utilisation de YouTube API Services est également régie par les Règles de confidentialité de Google.',
    items: [
      {
        label: 'Autorisations demandées',
        text: 'Google vous demande d’approuver deux autorisations. « Afficher votre compte YouTube » (youtube.readonly) nous permet de lire l’identifiant et le nom de la chaîne connectée, ainsi que de savoir si une vidéo envoyée a été traitée ou refusée. « Gérer vos vidéos YouTube » (youtube.upload) nous permet d’envoyer sur votre propre chaîne un extrait que vous avez choisi. Nous n’utilisons aucune de ces autorisations pour autre chose.',
      },
      {
        label: 'Ce que nous conservons',
        text: 'L’identifiant et le nom de votre chaîne, votre jeton de connexion Google (conservé chiffré), les autorisations accordées et, pour chaque envoi, l’identifiant de la vidéo sur YouTube, sa visibilité ainsi que le titre, la description et les tags que vous avez approuvés. Les données YouTube sont actualisées ou supprimées sous 30 jours.',
      },
      {
        label: 'Comment nous les utilisons',
        text: 'Uniquement pour afficher la chaîne connectée et envoyer les extraits que vous choisissez. Nous ne vendons pas ces données et ne les utilisons pas à des fins publicitaires.',
      },
      {
        label: 'Comment retirer l’accès',
        text: 'Choisissez « Déconnecter » sur la carte YouTube dans Highlight Studio. ClawAI supprime alors la connexion enregistrée de la chaîne et les enregistrements de ses envois, et révoque chez Google le jeton conservé. Vous pouvez aussi retirer à tout moment l’accès de ClawAI dans votre compte Google, avec le dernier lien ci-dessous. Les vidéos déjà présentes sur YouTube y restent.',
      },
    ],
    links: [
      { label: 'Conditions d’utilisation de YouTube', href: HIGHLIGHT_YOUTUBE_TERMS_URL },
      { label: 'Règles de confidentialité de Google', href: HIGHLIGHT_GOOGLE_PRIVACY_URL },
      { label: 'Gérer les accès dans votre compte Google', href: HIGHLIGHT_GOOGLE_ACCESS_URL },
    ],
  },
  [Locale.HI]: {
    id: YOUTUBE_PRIVACY_SECTION_ID,
    title: 'YouTube और Google से साइन-इन',
    body: 'ClawAI YouTube API Services का उपयोग करता है। YouTube चैनल जोड़ना वैकल्पिक है और तभी शुरू होता है जब आप इसे Highlight Studio से खुद शुरू करें। चैनल जोड़कर आप YouTube की सेवा की शर्तों से बंधे रहने के लिए सहमत होते हैं, और YouTube API Services का हमारा उपयोग Google की निजता नीति के दायरे में भी आता है।',
    items: [
      {
        label: 'हम कौन-सी अनुमतियाँ माँगते हैं',
        text: 'Google आपसे दो अनुमतियाँ स्वीकार करने को कहता है। “अपना YouTube खाता देखें” (youtube.readonly) से हम जोड़े गए चैनल की आईडी और नाम पढ़ सकते हैं, और यह भी कि अपलोड किया गया वीडियो प्रोसेस हुआ या अस्वीकार हुआ। “अपने YouTube वीडियो प्रबंधित करें” (youtube.upload) से हम आपके चुने हुए क्लिप को आपके अपने चैनल पर अपलोड कर सकते हैं। हम इन दोनों में से किसी भी अनुमति का उपयोग किसी और काम के लिए नहीं करते।',
      },
      {
        label: 'हम क्या सहेजते हैं',
        text: 'आपके चैनल की आईडी और नाम, आपका Google साइन-इन टोकन (एन्क्रिप्टेड रूप में सहेजा जाता है), दी गई अनुमतियाँ, और हर अपलोड के लिए YouTube पर वीडियो की आईडी, उसकी दृश्यता, तथा आपके स्वीकृत किए हुए शीर्षक, विवरण और टैग। YouTube का डेटा 30 दिनों के भीतर ताज़ा किया जाता है या हटा दिया जाता है।',
      },
      {
        label: 'हम इसका उपयोग कैसे करते हैं',
        text: 'केवल जोड़ा गया चैनल दिखाने और आपके चुने हुए क्लिप अपलोड करने के लिए। हम यह डेटा बेचते नहीं हैं और विज्ञापन के लिए इसका उपयोग नहीं करते।',
      },
      {
        label: 'पहुँच कैसे हटाएँ',
        text: 'Highlight Studio में YouTube कार्ड पर “अलग करें” चुनें। इसके बाद ClawAI चैनल का सहेजा हुआ कनेक्शन और उसके अपलोड के रिकॉर्ड हटा देता है, और सहेजा गया टोकन Google पर रद्द कर देता है। आप नीचे दिए आख़िरी लिंक से किसी भी समय अपने Google खाते में ClawAI की पहुँच भी हटा सकते हैं। YouTube पर पहले से मौजूद वीडियो वहीं रहते हैं।',
      },
    ],
    links: [
      { label: 'YouTube की सेवा की शर्तें', href: HIGHLIGHT_YOUTUBE_TERMS_URL },
      { label: 'Google की निजता नीति', href: HIGHLIGHT_GOOGLE_PRIVACY_URL },
      { label: 'अपने Google खाते में पहुँच प्रबंधित करें', href: HIGHLIGHT_GOOGLE_ACCESS_URL },
    ],
  },
  [Locale.IT]: {
    id: YOUTUBE_PRIVACY_SECTION_ID,
    title: 'YouTube e accesso con Google',
    body: 'ClawAI usa YouTube API Services. Collegare un canale YouTube è facoltativo e inizia solo quando lo avvii tu da Highlight Studio. Collegando un canale accetti di essere vincolato dai Termini di servizio di YouTube, e il nostro uso di YouTube API Services è disciplinato anche dalle Norme sulla privacy di Google.',
    items: [
      {
        label: 'Autorizzazioni che chiediamo',
        text: 'Google ti chiede di approvare due autorizzazioni. «Visualizzare il tuo account YouTube» (youtube.readonly) ci permette di leggere l’ID e il nome del canale collegato e di sapere se un video caricato è stato elaborato o rifiutato. «Gestire i tuoi video di YouTube» (youtube.upload) ci permette di caricare sul tuo canale una clip che hai scelto. Non usiamo nessuna delle due autorizzazioni per altro.',
      },
      {
        label: 'Cosa conserviamo',
        text: 'L’ID e il nome del tuo canale, il token di accesso di Google (conservato cifrato), le autorizzazioni concesse e, per ogni caricamento, l’ID del video su YouTube, la sua visibilità e il titolo, la descrizione e i tag che hai approvato. I dati di YouTube vengono aggiornati o eliminati entro 30 giorni.',
      },
      {
        label: 'Come li usiamo',
        text: 'Solo per mostrare il canale collegato e caricare le clip che scegli. Non vendiamo questi dati e non li usiamo per la pubblicità.',
      },
      {
        label: 'Come revocare l’accesso',
        text: 'Scegli «Scollega» sulla scheda YouTube in Highlight Studio. ClawAI elimina allora il collegamento salvato del canale e i registri dei suoi caricamenti, e revoca presso Google il token salvato. Puoi anche rimuovere in qualsiasi momento l’accesso di ClawAI dal tuo account Google, con l’ultimo link qui sotto. I video già presenti su YouTube restano lì.',
      },
    ],
    links: [
      { label: 'Termini di servizio di YouTube', href: HIGHLIGHT_YOUTUBE_TERMS_URL },
      { label: 'Norme sulla privacy di Google', href: HIGHLIGHT_GOOGLE_PRIVACY_URL },
      { label: 'Gestisci l’accesso nel tuo account Google', href: HIGHLIGHT_GOOGLE_ACCESS_URL },
    ],
  },
  [Locale.JA]: {
    id: YOUTUBE_PRIVACY_SECTION_ID,
    title: 'YouTube と Google でのログイン',
    body: 'ClawAI は YouTube API Services を使用します。YouTube チャンネルの接続は任意で、Highlight Studio からご自身で開始したときにのみ始まります。チャンネルを接続すると、YouTube 利用規約に拘束されることに同意したものとみなされ、当社による YouTube API Services の使用には Google プライバシー ポリシーも適用されます。',
    items: [
      {
        label: 'お願いする権限',
        text: 'Google は 2 つの権限の承認を求めます。「YouTube アカウントの表示」（youtube.readonly）により、接続したチャンネルの ID と名前、およびアップロードした動画が処理されたか拒否されたかを読み取ります。「YouTube 動画の管理」（youtube.upload）により、ご自身が選んだクリップをご自身のチャンネルにアップロードします。どちらの権限も、それ以外の目的には使用しません。',
      },
      {
        label: '保存する情報',
        text: 'チャンネルの ID と名前、Google ログイン トークン（暗号化して保存）、付与された権限、そしてアップロードごとの YouTube 動画 ID、公開設定、承認いただいたタイトル、説明、タグ。YouTube のデータは 30 日以内に更新または削除されます。',
      },
      {
        label: '利用目的',
        text: '接続したチャンネルの表示と、選んだクリップのアップロードにのみ使用します。このデータを販売することはなく、広告にも使用しません。',
      },
      {
        label: 'アクセス権の削除方法',
        text: 'Highlight Studio の YouTube カードで「接続を解除」を選んでください。ClawAI は保存されたチャンネル接続とそのアップロード記録を削除し、保存されたトークンを Google で取り消します。下の最後のリンクから、Google アカウントでいつでも ClawAI のアクセス権を削除することもできます。すでに YouTube にある動画はそのまま残ります。',
      },
    ],
    links: [
      { label: 'YouTube 利用規約', href: HIGHLIGHT_YOUTUBE_TERMS_URL },
      { label: 'Google プライバシー ポリシー', href: HIGHLIGHT_GOOGLE_PRIVACY_URL },
      { label: 'Google アカウントでアクセス権を管理', href: HIGHLIGHT_GOOGLE_ACCESS_URL },
    ],
  },
  [Locale.PT]: {
    id: YOUTUBE_PRIVACY_SECTION_ID,
    title: 'YouTube e login com o Google',
    body: 'O ClawAI usa o YouTube API Services. Conectar um canal do YouTube é opcional e só começa quando você o inicia no Highlight Studio. Ao conectar um canal, você concorda em ficar vinculado aos Termos de Serviço do YouTube, e o nosso uso do YouTube API Services também é regido pela Política de Privacidade do Google.',
    items: [
      {
        label: 'Permissões que pedimos',
        text: 'O Google pede que você aprove duas permissões. “Ver sua conta do YouTube” (youtube.readonly) nos permite ler o ID e o nome do canal conectado e saber se um vídeo enviado foi processado ou rejeitado. “Gerenciar seus vídeos do YouTube” (youtube.upload) nos permite enviar ao seu próprio canal um clipe que você escolheu. Não usamos nenhuma das duas permissões para outra finalidade.',
      },
      {
        label: 'O que armazenamos',
        text: 'O ID e o nome do seu canal, seu token de login do Google (armazenado criptografado), as permissões concedidas e, de cada envio, o ID do vídeo no YouTube, a visibilidade e o título, a descrição e as tags que você aprovou. Os dados do YouTube são atualizados ou excluídos em até 30 dias.',
      },
      {
        label: 'Como usamos',
        text: 'Somente para mostrar o canal conectado e enviar os clipes que você escolher. Não vendemos esses dados nem os usamos para publicidade.',
      },
      {
        label: 'Como remover o acesso',
        text: 'Escolha “Desconectar” no cartão do YouTube no Highlight Studio. O ClawAI então exclui a conexão salva do canal e os registros dos envios e revoga o token salvo no Google. Você também pode remover o acesso do ClawAI a qualquer momento na sua Conta do Google, pelo último link abaixo. Os vídeos que já estão no YouTube continuam lá.',
      },
    ],
    links: [
      { label: 'Termos de Serviço do YouTube', href: HIGHLIGHT_YOUTUBE_TERMS_URL },
      { label: 'Política de Privacidade do Google', href: HIGHLIGHT_GOOGLE_PRIVACY_URL },
      { label: 'Gerenciar o acesso na sua Conta do Google', href: HIGHLIGHT_GOOGLE_ACCESS_URL },
    ],
  },
  [Locale.RU]: {
    id: YOUTUBE_PRIVACY_SECTION_ID,
    title: 'YouTube и вход через Google',
    body: 'ClawAI использует YouTube API Services. Подключение канала YouTube необязательно и начинается только тогда, когда вы сами запускаете его в Highlight Studio. Подключая канал, вы соглашаетесь соблюдать Условия использования YouTube, а наше использование YouTube API Services также регулируется Политикой конфиденциальности Google.',
    items: [
      {
        label: 'Какие разрешения мы запрашиваем',
        text: 'Google просит вас подтвердить два разрешения. «Просмотр аккаунта YouTube» (youtube.readonly) позволяет нам прочитать идентификатор и название подключённого канала и узнать, обработано ли загруженное видео или отклонено. «Управление видео на YouTube» (youtube.upload) позволяет нам загрузить на ваш собственный канал фрагмент, который вы выбрали. Мы не используем ни одно из этих разрешений ни для чего другого.',
      },
      {
        label: 'Что мы храним',
        text: 'Идентификатор и название вашего канала, токен входа Google (хранится в зашифрованном виде), выданные разрешения и для каждой загрузки — идентификатор видео на YouTube, его видимость, а также заголовок, описание и теги, которые вы утвердили. Данные YouTube обновляются или удаляются в течение 30 дней.',
      },
      {
        label: 'Как мы их используем',
        text: 'Только чтобы показывать подключённый канал и загружать выбранные вами фрагменты. Мы не продаём эти данные и не используем их для рекламы.',
      },
      {
        label: 'Как отозвать доступ',
        text: 'Нажмите «Отключить» на карточке YouTube в Highlight Studio. ClawAI удалит сохранённое подключение канала и записи о его загрузках и отзовёт сохранённый токен в Google. Вы также можете в любой момент убрать доступ ClawAI в аккаунте Google по последней ссылке ниже. Видео, уже загруженные на YouTube, остаются там.',
      },
    ],
    links: [
      { label: 'Условия использования YouTube', href: HIGHLIGHT_YOUTUBE_TERMS_URL },
      { label: 'Политика конфиденциальности Google', href: HIGHLIGHT_GOOGLE_PRIVACY_URL },
      { label: 'Управление доступом в аккаунте Google', href: HIGHLIGHT_GOOGLE_ACCESS_URL },
    ],
  },
  [Locale.TH]: {
    id: YOUTUBE_PRIVACY_SECTION_ID,
    title: 'YouTube และการลงชื่อเข้าใช้ด้วย Google',
    body: 'ClawAI ใช้ YouTube API Services การเชื่อมต่อช่อง YouTube เป็นทางเลือกและจะเริ่มก็ต่อเมื่อคุณเริ่มเองจาก Highlight Studio เมื่อเชื่อมต่อช่อง คุณตกลงที่จะผูกพันตามข้อกำหนดในการให้บริการของ YouTube และการที่เราใช้ YouTube API Services ยังอยู่ภายใต้นโยบายความเป็นส่วนตัวของ Google ด้วย',
    items: [
      {
        label: 'สิทธิ์ที่เราขอ',
        text: 'Google จะขอให้คุณอนุมัติสิทธิ์สองรายการ สิทธิ์ “ดูบัญชี YouTube ของคุณ” (youtube.readonly) ทำให้เราอ่านรหัสและชื่อของช่องที่เชื่อมต่อ รวมถึงดูว่าวิดีโอที่อัปโหลดถูกประมวลผลแล้วหรือถูกปฏิเสธ สิทธิ์ “จัดการวิดีโอ YouTube ของคุณ” (youtube.upload) ทำให้เราอัปโหลดคลิปที่คุณเลือกไปยังช่องของคุณเองได้ เราไม่ใช้สิทธิ์ทั้งสองรายการนี้เพื่อวัตถุประสงค์อื่น',
      },
      {
        label: 'สิ่งที่เราจัดเก็บ',
        text: 'รหัสและชื่อช่องของคุณ โทเค็นการลงชื่อเข้าใช้ของ Google (จัดเก็บแบบเข้ารหัส) สิทธิ์ที่คุณอนุญาต และสำหรับการอัปโหลดแต่ละครั้ง ได้แก่ รหัสวิดีโอบน YouTube การตั้งค่าการมองเห็น รวมถึงชื่อ คำอธิบาย และแท็กที่คุณอนุมัติ ข้อมูลจาก YouTube จะได้รับการรีเฟรชหรือลบภายใน 30 วัน',
      },
      {
        label: 'เราใช้ข้อมูลอย่างไร',
        text: 'เพื่อแสดงช่องที่คุณเชื่อมต่อและอัปโหลดคลิปที่คุณเลือกเท่านั้น เราไม่ขายข้อมูลนี้และไม่ใช้เพื่อการโฆษณา',
      },
      {
        label: 'วิธีเพิกถอนการเข้าถึง',
        text: 'เลือก “ยกเลิกการเชื่อมต่อ” ที่การ์ด YouTube ใน Highlight Studio จากนั้น ClawAI จะลบการเชื่อมต่อช่องที่จัดเก็บไว้และบันทึกการอัปโหลดของช่องนั้น และเพิกถอนโทเค็นที่จัดเก็บไว้ที่ Google คุณยังเพิกถอนการเข้าถึงของ ClawAI ได้ทุกเมื่อในบัญชี Google ของคุณผ่านลิงก์สุดท้ายด้านล่าง วิดีโอที่อยู่บน YouTube แล้วจะยังคงอยู่ที่นั่น',
      },
    ],
    links: [
      { label: 'ข้อกำหนดในการให้บริการของ YouTube', href: HIGHLIGHT_YOUTUBE_TERMS_URL },
      { label: 'นโยบายความเป็นส่วนตัวของ Google', href: HIGHLIGHT_GOOGLE_PRIVACY_URL },
      { label: 'จัดการสิทธิ์เข้าถึงในบัญชี Google', href: HIGHLIGHT_GOOGLE_ACCESS_URL },
    ],
  },
  [Locale.ZH]: {
    id: YOUTUBE_PRIVACY_SECTION_ID,
    title: 'YouTube 与 Google 登录',
    body: 'ClawAI 使用 YouTube API Services。连接 YouTube 频道是可选的，只有你在 Highlight Studio 中主动发起才会开始。连接频道即表示你同意受 YouTube 服务条款约束，我们对 YouTube API Services 的使用同样适用 Google 隐私权政策。',
    items: [
      {
        label: '我们请求的权限',
        text: 'Google 会请你批准两项权限。“查看你的 YouTube 账号”（youtube.readonly）让我们读取所连接频道的 ID 和名称，以及已上传的视频是已处理还是被拒绝。“管理你的 YouTube 视频”（youtube.upload）让我们把你选定的片段上传到你自己的频道。我们不会将这两项权限用于其他任何用途。',
      },
      {
        label: '我们存储什么',
        text: '你的频道 ID 和名称、Google 登录令牌（加密存储）、你授予的权限，以及每次上传的 YouTube 视频 ID、可见性和你确认过的标题、说明和标签。YouTube 数据会在 30 天内刷新或删除。',
      },
      {
        label: '我们如何使用',
        text: '仅用于显示你连接的频道和上传你选择的片段。我们不会出售这些数据，也不会将其用于广告。',
      },
      {
        label: '如何撤销访问权限',
        text: '在 Highlight Studio 的 YouTube 卡片上选择“断开连接”。ClawAI 随即删除已保存的频道连接及其上传记录，并在 Google 撤销已保存的令牌。你也可以随时通过下方最后一个链接，在你的 Google 账号中移除 ClawAI 的访问权限。已在 YouTube 上的视频会保留在那里。',
      },
    ],
    links: [
      { label: 'YouTube 服务条款', href: HIGHLIGHT_YOUTUBE_TERMS_URL },
      { label: 'Google 隐私权政策', href: HIGHLIGHT_GOOGLE_PRIVACY_URL },
      { label: '在 Google 账号中管理访问权限', href: HIGHLIGHT_GOOGLE_ACCESS_URL },
    ],
  },
};
