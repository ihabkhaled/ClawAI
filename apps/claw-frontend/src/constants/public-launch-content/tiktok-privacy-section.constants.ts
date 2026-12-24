import {
  HIGHLIGHT_TIKTOK_PRIVACY_URL,
  HIGHLIGHT_TIKTOK_TERMS_URL,
} from '@/constants/highlight-tiktok.constants';
import { Locale } from '@/enums/locale.enum';
import type { PublicLaunchSection } from '@/types/public-launch-content.types';

/** The anchor id of the section; the page navigation links to it. */
export const TIKTOK_PRIVACY_SECTION_ID = 'tiktok';

/**
 * The privacy page's section on posting to TikTok, in every language (TikTok's app review reads it).
 *
 * It states only what the code does (ADR-314): the two scopes, what the connection and a post store,
 * how long the held video copy lives at most, and what Disconnect removes and keeps.
 * Keep `user.info.basic`, `video.publish` and `7` as written in every language: the tests look for them.
 */
export const TIKTOK_PRIVACY_SECTION_BY_LOCALE: Readonly<Record<Locale, PublicLaunchSection>> = {
  [Locale.EN]: {
    id: TIKTOK_PRIVACY_SECTION_ID,
    title: 'Posting to TikTok',
    body: 'Connecting a TikTok account is optional and starts only when you start it, from Highlight Studio. Nothing is sent to TikTok until you choose a clip and agree on the posting form.',
    items: [
      {
        label: 'Permissions we ask for',
        text: 'TikTok asks you to approve two permissions. Basic account information (user.info.basic) lets us know which account you connected and show its nickname. Posting videos (video.publish) lets us post a clip you chose to that account. We do not use either permission for anything else.',
      },
      {
        label: 'What we store',
        text: 'The TikTok id and nickname of your account, your TikTok sign-in token (stored encrypted), and for each post its caption, who can watch it, your comment, duet, stitch and commercial content choices, when you agreed, its posting time, its result and the post id TikTok gives.',
      },
      {
        label: 'How we use it',
        text: 'Only to show your account and to post the clips you choose at the time you chose. TikTok downloads each clip through a private link that expires. The copy kept for a waiting post is deleted once it is posted, fails or is cancelled, and after 7 days at the latest. We do not sell this data and we do not use it for advertising.',
      },
      {
        label: 'How to remove access',
        text: 'Choose Disconnect on the TikTok card in Highlight Studio. Waiting posts are cancelled, the stored sign-in is deleted and we ask TikTok to revoke it. The records of your earlier posts remain. You can also remove ClawAI in the security settings of the TikTok app. Videos already on TikTok stay there.',
      },
    ],
    links: [
      { label: 'TikTok Terms of Service', href: HIGHLIGHT_TIKTOK_TERMS_URL },
      { label: 'TikTok Privacy Policy', href: HIGHLIGHT_TIKTOK_PRIVACY_URL },
    ],
  },
  [Locale.AR]: {
    id: TIKTOK_PRIVACY_SECTION_ID,
    title: 'النشر على TikTok',
    body: 'ربط حساب TikTok اختياري ولا يبدأ إلا عندما تبدأه أنت من Highlight Studio. ولا يُرسل أي شيء إلى TikTok حتى تختار مقطعًا وتوافق في نموذج النشر.',
    items: [
      {
        label: 'الصلاحيات التي نطلبها',
        text: 'يطلب منك TikTok الموافقة على صلاحيتين. معلومات الحساب الأساسية (user.info.basic) لنعرف أي حساب ربطت ونعرض اسمه المستعار، ونشر الفيديو (video.publish) لننشر المقطع الذي تختاره على ذلك الحساب. لا نستخدم أيًّا منهما لشيء آخر.',
      },
      {
        label: 'ما نخزّنه',
        text: 'معرّف حسابك على TikTok واسمه المستعار، ورمز تسجيل الدخول (مشفّرًا)، ولكل منشور: وصفه ومن يمكنه مشاهدته واختياراتك للتعليق والدويتو والدمج والمحتوى الدعائي ووقت موافقتك وموعد نشره ونتيجته ومعرّف المنشور الذي يعطيه TikTok.',
      },
      {
        label: 'كيف نستخدمه',
        text: 'فقط لعرض حسابك ولنشر المقاطع التي تختارها في الوقت الذي حددته. ينزّل TikTok كل مقطع عبر رابط خاص تنتهي صلاحيته. تُحذف النسخة المحفوظة لمنشور منتظر بعد نشره أو فشله أو إلغائه، وبعد 7 أيام على الأكثر. لا نبيع هذه البيانات ولا نستخدمها للإعلانات.',
      },
      {
        label: 'كيف تلغي الوصول',
        text: 'اختر إلغاء الربط في بطاقة TikTok داخل Highlight Studio. تُلغى المنشورات المنتظرة ويُحذف تسجيل الدخول المخزَّن ونطلب من TikTok إبطاله. تبقى سجلات منشوراتك السابقة. ويمكنك أيضًا إزالة ClawAI من إعدادات الأمان في تطبيق TikTok. تبقى الفيديوهات المنشورة على TikTok.',
      },
    ],
    links: [
      { label: 'شروط خدمة TikTok', href: HIGHLIGHT_TIKTOK_TERMS_URL },
      { label: 'سياسة خصوصية TikTok', href: HIGHLIGHT_TIKTOK_PRIVACY_URL },
    ],
  },
  [Locale.DE]: {
    id: TIKTOK_PRIVACY_SECTION_ID,
    title: 'Auf TikTok posten',
    body: 'Die Verbindung mit einem TikTok-Konto ist freiwillig und beginnt nur, wenn du sie im Highlight-Studio startest. An TikTok wird nichts gesendet, bevor du einen Clip auswählst und im Posting-Formular zustimmst.',
    items: [
      {
        label: 'Berechtigungen, die wir anfragen',
        text: 'TikTok bittet dich, zwei Berechtigungen zu erlauben. Mit den Basisinformationen zum Konto (user.info.basic) erkennen wir das verbundene Konto und zeigen seinen Spitznamen. Mit dem Posten von Videos (video.publish) posten wir einen von dir gewählten Clip auf diesem Konto. Für anderes nutzen wir sie nicht.',
      },
      {
        label: 'Was wir speichern',
        text: 'Die TikTok-Kennung und den Spitznamen deines Kontos, dein TikTok-Anmeldetoken (verschlüsselt) und je Post: Bildunterschrift, Sichtbarkeit, deine Wahl zu Kommentaren, Duett, Stitch und Werbeinhalt, den Zeitpunkt deiner Zustimmung, die Posting-Zeit, das Ergebnis und die Post-ID von TikTok.',
      },
      {
        label: 'Wie wir es nutzen',
        text: 'Nur um dein Konto anzuzeigen und die gewählten Clips zur gewählten Zeit zu posten. TikTok lädt jeden Clip über einen privaten, ablaufenden Link. Die Kopie für einen wartenden Post wird gelöscht, sobald er gepostet, fehlgeschlagen oder abgebrochen ist, spätestens nach 7 Tagen. Wir verkaufen diese Daten nicht und nutzen sie nicht für Werbung.',
      },
      {
        label: 'Zugriff entfernen',
        text: 'Wähle „Trennen“ auf der TikTok-Karte im Highlight-Studio. Wartende Posts werden abgebrochen, die gespeicherte Anmeldung wird gelöscht und wir bitten TikTok, sie zu widerrufen. Aufzeichnungen früherer Posts bleiben. Du kannst ClawAI auch in den Sicherheitseinstellungen der TikTok-App entfernen. Videos auf TikTok bleiben dort.',
      },
    ],
    links: [
      { label: 'Nutzungsbedingungen von TikTok', href: HIGHLIGHT_TIKTOK_TERMS_URL },
      { label: 'Datenschutzerklärung von TikTok', href: HIGHLIGHT_TIKTOK_PRIVACY_URL },
    ],
  },
  [Locale.ES]: {
    id: TIKTOK_PRIVACY_SECTION_ID,
    title: 'Publicación en TikTok',
    body: 'Conectar una cuenta de TikTok es opcional y solo empieza cuando tú lo inicias desde Highlight Studio. No se envía nada a TikTok hasta que eliges un clip y aceptas en el formulario de publicación.',
    items: [
      {
        label: 'Permisos que pedimos',
        text: 'TikTok te pide aprobar dos permisos. La información básica de la cuenta (user.info.basic) nos permite saber qué cuenta conectaste y mostrar su apodo. Publicar videos (video.publish) nos permite publicar en esa cuenta un clip que elijas. No usamos ninguno para otra cosa.',
      },
      {
        label: 'Lo que guardamos',
        text: 'El id y el apodo de tu cuenta de TikTok, tu token de acceso de TikTok (cifrado) y, por cada publicación, su texto, quién puede verla, tus opciones de comentarios, Dúo, Pegar y contenido comercial, cuándo aceptaste, su hora, su resultado y el id de publicación que da TikTok.',
      },
      {
        label: 'Cómo lo usamos',
        text: 'Solo para mostrar tu cuenta y publicar los clips que elijas a la hora elegida. TikTok descarga cada clip mediante un enlace privado que caduca. La copia guardada para una publicación en espera se borra al publicarse, fallar o cancelarse, y como máximo a los 7 días. No vendemos estos datos ni los usamos para publicidad.',
      },
      {
        label: 'Cómo quitar el acceso',
        text: 'Elige Desconectar en la tarjeta de TikTok de Highlight Studio. Se cancelan las publicaciones en espera, se borra el acceso guardado y pedimos a TikTok que lo revoque. Los registros de tus publicaciones anteriores permanecen. También puedes quitar ClawAI en los ajustes de seguridad de la app de TikTok. Los videos ya publicados siguen en TikTok.',
      },
    ],
    links: [
      { label: 'Condiciones del servicio de TikTok', href: HIGHLIGHT_TIKTOK_TERMS_URL },
      { label: 'Política de privacidad de TikTok', href: HIGHLIGHT_TIKTOK_PRIVACY_URL },
    ],
  },
  [Locale.FA]: {
    id: TIKTOK_PRIVACY_SECTION_ID,
    title: 'انتشار در TikTok',
    body: 'اتصال حساب TikTok اختیاری است و فقط وقتی آغاز می‌شود که خودتان از Highlight Studio شروعش کنید. تا کلیپی انتخاب نکنید و در فرم انتشار موافقت نکنید، چیزی به TikTok فرستاده نمی‌شود.',
    items: [
      {
        label: 'مجوزهایی که می‌خواهیم',
        text: 'TikTok از شما دو مجوز می‌خواهد. اطلاعات پایه حساب (user.info.basic) برای اینکه بدانیم کدام حساب را وصل کرده‌اید و نام مستعارش را نشان دهیم، و انتشار ویدیو (video.publish) برای انتشار کلیپ انتخابی شما در همان حساب. از هیچ‌کدام برای کار دیگری استفاده نمی‌کنیم.',
      },
      {
        label: 'آنچه ذخیره می‌کنیم',
        text: 'شناسه و نام مستعار حساب TikTok شما، نشانه ورود TikTok (رمزگذاری‌شده) و برای هر پست: متن آن، چه کسی می‌بیند، انتخاب‌های نظر و دوئت و Stitch و محتوای تبلیغاتی، زمان موافقت، زمان انتشار، نتیجه و شناسه پستی که TikTok می‌دهد.',
      },
      {
        label: 'چگونه استفاده می‌کنیم',
        text: 'فقط برای نمایش حساب شما و انتشار کلیپ‌های انتخابی در زمان تعیین‌شده. TikTok هر کلیپ را از یک پیوند خصوصی منقضی‌شونده دانلود می‌کند. نسخه نگه‌داشته‌شده برای پست در انتظار پس از انتشار، شکست یا لغو پاک می‌شود و حداکثر پس از 7 روز. این داده‌ها را نمی‌فروشیم و برای تبلیغات به کار نمی‌بریم.',
      },
      {
        label: 'حذف دسترسی',
        text: 'در کارت TikTok در Highlight Studio گزینه قطع اتصال را بزنید. پست‌های در انتظار لغو، ورود ذخیره‌شده پاک و از TikTok خواسته می‌شود آن را باطل کند. سابقه پست‌های پیشین باقی می‌ماند. می‌توانید ClawAI را در تنظیمات امنیت برنامه TikTok هم حذف کنید. ویدیوهای منتشرشده در TikTok می‌مانند.',
      },
    ],
    links: [
      { label: 'شرایط خدمات TikTok', href: HIGHLIGHT_TIKTOK_TERMS_URL },
      { label: 'سیاست حریم خصوصی TikTok', href: HIGHLIGHT_TIKTOK_PRIVACY_URL },
    ],
  },
  [Locale.FR]: {
    id: TIKTOK_PRIVACY_SECTION_ID,
    title: 'Publication sur TikTok',
    body: 'La connexion d’un compte TikTok est facultative et ne commence que lorsque vous la lancez depuis Highlight Studio. Rien n’est envoyé à TikTok avant que vous choisissiez un clip et acceptiez dans le formulaire de publication.',
    items: [
      {
        label: 'Autorisations demandées',
        text: 'TikTok vous demande d’approuver deux autorisations. Les informations de base du compte (user.info.basic) nous indiquent quel compte vous avez connecté et affichent son pseudo. La publication de vidéos (video.publish) nous permet de publier sur ce compte un clip choisi par vous. Nous n’en faisons rien d’autre.',
      },
      {
        label: 'Ce que nous conservons',
        text: 'L’identifiant et le pseudo de votre compte TikTok, votre jeton de connexion TikTok (chiffré) et, pour chaque publication, sa légende, sa visibilité, vos choix de commentaires, Duo, Coller et contenu commercial, la date de votre accord, son heure, son résultat et l’identifiant donné par TikTok.',
      },
      {
        label: 'Comment nous l’utilisons',
        text: 'Uniquement pour afficher votre compte et publier les clips choisis à l’heure choisie. TikTok télécharge chaque clip par un lien privé qui expire. La copie gardée pour une publication en attente est supprimée dès publication, échec ou annulation, et au plus tard après 7 jours. Nous ne vendons pas ces données et ne les utilisons pas pour la publicité.',
      },
      {
        label: 'Comment retirer l’accès',
        text: 'Choisissez Déconnecter sur la carte TikTok de Highlight Studio. Les publications en attente sont annulées, la connexion enregistrée est supprimée et nous demandons à TikTok de la révoquer. L’historique de vos anciennes publications est conservé. Vous pouvez aussi retirer ClawAI dans les réglages de sécurité de l’application TikTok. Les vidéos déjà en ligne restent sur TikTok.',
      },
    ],
    links: [
      { label: 'Conditions d’utilisation de TikTok', href: HIGHLIGHT_TIKTOK_TERMS_URL },
      { label: 'Politique de confidentialité de TikTok', href: HIGHLIGHT_TIKTOK_PRIVACY_URL },
    ],
  },
  [Locale.HI]: {
    id: TIKTOK_PRIVACY_SECTION_ID,
    title: 'TikTok पर पोस्ट करना',
    body: 'TikTok खाता जोड़ना वैकल्पिक है और तभी शुरू होता है जब आप Highlight Studio से इसे शुरू करें। जब तक आप कोई क्लिप चुनकर पोस्ट फ़ॉर्म में सहमति न दें, TikTok को कुछ नहीं भेजा जाता।',
    items: [
      {
        label: 'हम कौन सी अनुमतियाँ माँगते हैं',
        text: 'TikTok आपसे दो अनुमतियाँ माँगता है। खाते की बुनियादी जानकारी (user.info.basic) से हमें पता चलता है कि आपने कौन सा खाता जोड़ा और उसका उपनाम दिखता है। वीडियो पोस्ट करना (video.publish) से आपकी चुनी क्लिप उसी खाते पर पोस्ट होती है। इनका और कोई उपयोग नहीं होता।',
      },
      {
        label: 'हम क्या रखते हैं',
        text: 'आपके TikTok खाते की पहचान और उपनाम, TikTok साइन-इन टोकन (एन्क्रिप्टेड), और हर पोस्ट का कैप्शन, कौन देख सकता है, टिप्पणी, डुएट, स्टिच और प्रचार सामग्री के चुनाव, सहमति का समय, पोस्ट का समय, परिणाम और TikTok की दी पोस्ट आईडी।',
      },
      {
        label: 'हम इसका उपयोग कैसे करते हैं',
        text: 'केवल आपका खाता दिखाने और चुनी क्लिप चुने समय पर पोस्ट करने के लिए। TikTok हर क्लिप एक निजी, समाप्त होने वाले लिंक से डाउनलोड करता है। रुकी पोस्ट के लिए रखी प्रति पोस्ट होने, विफल होने या रद्द होने पर, और ज़्यादा से ज़्यादा 7 दिन में मिटा दी जाती है। हम यह डेटा न बेचते हैं, न विज्ञापन में लगाते हैं।',
      },
      {
        label: 'पहुँच कैसे हटाएँ',
        text: 'Highlight Studio के TikTok कार्ड पर डिस्कनेक्ट चुनें। रुकी पोस्ट रद्द होती हैं, रखा हुआ साइन-इन मिटता है और हम TikTok से उसे रद्द करने को कहते हैं। पुरानी पोस्ट के रिकॉर्ड बने रहते हैं। TikTok ऐप की सुरक्षा सेटिंग में भी ClawAI हटा सकते हैं। TikTok पर पड़े वीडियो वहीं रहते हैं।',
      },
    ],
    links: [
      { label: 'TikTok की सेवा शर्तें', href: HIGHLIGHT_TIKTOK_TERMS_URL },
      { label: 'TikTok की गोपनीयता नीति', href: HIGHLIGHT_TIKTOK_PRIVACY_URL },
    ],
  },
  [Locale.IT]: {
    id: TIKTOK_PRIVACY_SECTION_ID,
    title: 'Pubblicazione su TikTok',
    body: 'Collegare un account TikTok è facoltativo e inizia solo quando lo avvii tu da Highlight Studio. Nulla viene inviato a TikTok finché non scegli una clip e accetti nel modulo di pubblicazione.',
    items: [
      {
        label: 'Permessi che chiediamo',
        text: 'TikTok ti chiede di approvare due permessi. Le informazioni di base dell’account (user.info.basic) ci dicono quale account hai collegato e ne mostrano il nickname. La pubblicazione di video (video.publish) ci permette di pubblicare su quell’account una clip che scegli. Non li usiamo per altro.',
      },
      {
        label: 'Cosa conserviamo',
        text: 'L’id e il nickname del tuo account TikTok, il token di accesso TikTok (cifrato) e, per ogni post, didascalia, chi può vederlo, le scelte su commenti, Duetto, Stitch e contenuto commerciale, quando hai accettato, l’orario, l’esito e l’id del post dato da TikTok.',
      },
      {
        label: 'Come li usiamo',
        text: 'Solo per mostrare il tuo account e pubblicare le clip scelte all’orario scelto. TikTok scarica ogni clip tramite un link privato con scadenza. La copia conservata per un post in attesa viene eliminata dopo la pubblicazione, l’errore o l’annullamento, e al massimo dopo 7 giorni. Non vendiamo questi dati e non li usiamo per la pubblicità.',
      },
      {
        label: 'Come revocare l’accesso',
        text: 'Scegli Scollega nella scheda TikTok di Highlight Studio. I post in attesa sono annullati, l’accesso salvato è eliminato e chiediamo a TikTok di revocarlo. Le registrazioni dei post precedenti restano. Puoi rimuovere ClawAI anche dalle impostazioni di sicurezza dell’app TikTok. I video già su TikTok restano lì.',
      },
    ],
    links: [
      { label: 'Termini di servizio di TikTok', href: HIGHLIGHT_TIKTOK_TERMS_URL },
      { label: 'Informativa sulla privacy di TikTok', href: HIGHLIGHT_TIKTOK_PRIVACY_URL },
    ],
  },
  [Locale.JA]: {
    id: TIKTOK_PRIVACY_SECTION_ID,
    title: 'TikTok への投稿',
    body: 'TikTok アカウントの接続は任意で、Highlight Studio からご自身が開始したときにのみ行われます。クリップを選び投稿フォームで同意するまで、TikTok には何も送信されません。',
    items: [
      {
        label: '求める権限',
        text: 'TikTok は2つの権限の許可を求めます。アカウントの基本情報（user.info.basic）は接続されたアカウントの識別とニックネーム表示に、動画の投稿（video.publish）は選んだクリップをそのアカウントに投稿するために使います。それ以外には使いません。',
      },
      {
        label: '保存する情報',
        text: 'TikTok アカウントの ID とニックネーム、暗号化した TikTok のサインイントークン、各投稿のキャプション、公開範囲、コメント・デュエット・Stitch・商用コンテンツの選択、同意した日時、投稿日時、結果、TikTok が発行する投稿 ID。',
      },
      {
        label: '利用方法',
        text: 'アカウントの表示と、選んだ時刻に選んだクリップを投稿するためだけに使います。TikTok は期限付きの非公開リンクから各クリップを取得します。待機中の投稿用の複製は投稿・失敗・キャンセル後、遅くとも 7 日後に削除します。この情報を販売せず、広告にも使いません。',
      },
      {
        label: 'アクセスの取り消し方',
        text: 'Highlight Studio の TikTok カードで接続解除を選びます。待機中の投稿はキャンセルされ、保存したサインインは削除され、TikTok に失効を依頼します。過去の投稿の記録は残ります。TikTok アプリのセキュリティ設定からも ClawAI を削除できます。TikTok 上の動画は残ります。',
      },
    ],
    links: [
      { label: 'TikTok の利用規約', href: HIGHLIGHT_TIKTOK_TERMS_URL },
      { label: 'TikTok のプライバシーポリシー', href: HIGHLIGHT_TIKTOK_PRIVACY_URL },
    ],
  },
  [Locale.PT]: {
    id: TIKTOK_PRIVACY_SECTION_ID,
    title: 'Publicação no TikTok',
    body: 'Conectar uma conta do TikTok é opcional e só começa quando você inicia pelo Highlight Studio. Nada é enviado ao TikTok até você escolher um clipe e concordar no formulário de publicação.',
    items: [
      {
        label: 'Permissões que pedimos',
        text: 'O TikTok pede que você aprove duas permissões. As informações básicas da conta (user.info.basic) nos dizem qual conta você conectou e mostram o apelido. Publicar vídeos (video.publish) nos permite publicar nessa conta um clipe que você escolher. Não usamos para mais nada.',
      },
      {
        label: 'O que guardamos',
        text: 'O id e o apelido da sua conta do TikTok, o token de login do TikTok (criptografado) e, para cada publicação, a legenda, quem pode ver, as escolhas de comentários, dueto, costura e conteúdo comercial, quando você concordou, o horário, o resultado e o id da publicação dado pelo TikTok.',
      },
      {
        label: 'Como usamos',
        text: 'Somente para mostrar sua conta e publicar os clipes escolhidos no horário escolhido. O TikTok baixa cada clipe por um link privado que expira. A cópia guardada para uma publicação em espera é apagada ao publicar, falhar ou cancelar, e no máximo após 7 dias. Não vendemos esses dados nem os usamos para publicidade.',
      },
      {
        label: 'Como remover o acesso',
        text: 'Escolha Desconectar no cartão do TikTok no Highlight Studio. As publicações em espera são canceladas, o login guardado é apagado e pedimos ao TikTok que o revogue. Os registros das publicações anteriores permanecem. Você também pode remover o ClawAI nas configurações de segurança do app do TikTok. Os vídeos já publicados continuam no TikTok.',
      },
    ],
    links: [
      { label: 'Termos de Serviço do TikTok', href: HIGHLIGHT_TIKTOK_TERMS_URL },
      { label: 'Política de Privacidade do TikTok', href: HIGHLIGHT_TIKTOK_PRIVACY_URL },
    ],
  },
  [Locale.RU]: {
    id: TIKTOK_PRIVACY_SECTION_ID,
    title: 'Публикация в TikTok',
    body: 'Подключать аккаунт TikTok необязательно, и это начинается только по вашему действию в Highlight Studio. В TikTok ничего не отправляется, пока вы не выберете клип и не согласитесь в форме публикации.',
    items: [
      {
        label: 'Какие разрешения мы просим',
        text: 'TikTok просит одобрить два разрешения. Основные сведения об аккаунте (user.info.basic) позволяют узнать подключённый аккаунт и показать его имя. Публикация видео (video.publish) позволяет выложить выбранный вами клип в этот аккаунт. Для другого мы их не используем.',
      },
      {
        label: 'Что мы храним',
        text: 'Идентификатор и имя вашего аккаунта TikTok, токен входа TikTok (в зашифрованном виде), а для каждой публикации — подпись, кто может смотреть, ваш выбор по комментариям, дуэту, склейке и рекламному контенту, время согласия, время публикации, результат и идентификатор от TikTok.',
      },
      {
        label: 'Как мы это используем',
        text: 'Только чтобы показать ваш аккаунт и опубликовать выбранные клипы в выбранное время. TikTok скачивает каждый клип по закрытой ссылке с ограниченным сроком. Копия для ожидающей публикации удаляется после публикации, ошибки или отмены и не позднее чем через 7 дней. Мы не продаём эти данные и не используем их для рекламы.',
      },
      {
        label: 'Как отозвать доступ',
        text: 'Нажмите «Отключить» на карточке TikTok в Highlight Studio. Ожидающие публикации отменяются, сохранённый вход удаляется, и мы просим TikTok отозвать его. Записи о прошлых публикациях остаются. ClawAI можно удалить и в настройках безопасности приложения TikTok. Видео, уже вышедшие в TikTok, остаются там.',
      },
    ],
    links: [
      { label: 'Условия использования TikTok', href: HIGHLIGHT_TIKTOK_TERMS_URL },
      { label: 'Политика конфиденциальности TikTok', href: HIGHLIGHT_TIKTOK_PRIVACY_URL },
    ],
  },
  [Locale.TH]: {
    id: TIKTOK_PRIVACY_SECTION_ID,
    title: 'การโพสต์ลง TikTok',
    body: 'การเชื่อมต่อบัญชี TikTok เป็นทางเลือก และเริ่มเมื่อคุณเริ่มเองจาก Highlight Studio เท่านั้น จะไม่มีการส่งอะไรไป TikTok จนกว่าคุณจะเลือกคลิปและยินยอมในแบบฟอร์มการโพสต์',
    items: [
      {
        label: 'สิทธิ์ที่เราขอ',
        text: 'TikTok ขอให้คุณอนุมัติสองสิทธิ์ ข้อมูลบัญชีพื้นฐาน (user.info.basic) เพื่อรู้ว่าคุณเชื่อมต่อบัญชีใดและแสดงชื่อเล่น และการโพสต์วิดีโอ (video.publish) เพื่อโพสต์คลิปที่คุณเลือกลงบัญชีนั้น เราไม่ใช้เพื่ออย่างอื่น',
      },
      {
        label: 'สิ่งที่เราเก็บ',
        text: 'รหัสและชื่อเล่นของบัญชี TikTok โทเค็นลงชื่อเข้าใช้ TikTok (เข้ารหัส) และของแต่ละโพสต์ ได้แก่ คำบรรยาย ใครดูได้ ตัวเลือกความคิดเห็น ดูเอ็ท สติตช์ และเนื้อหาเชิงพาณิชย์ เวลาที่ยินยอม เวลาโพสต์ ผลลัพธ์ และรหัสโพสต์จาก TikTok',
      },
      {
        label: 'วิธีที่เราใช้',
        text: 'ใช้เพื่อแสดงบัญชีของคุณและโพสต์คลิปที่เลือกตามเวลาที่เลือกเท่านั้น TikTok ดาวน์โหลดคลิปผ่านลิงก์ส่วนตัวที่มีวันหมดอายุ สำเนาที่เก็บให้โพสต์ที่รออยู่จะถูกลบเมื่อโพสต์ ล้มเหลว หรือยกเลิก และช้าสุดภายใน 7 วัน เราไม่ขายข้อมูลนี้และไม่ใช้เพื่อโฆษณา',
      },
      {
        label: 'วิธีถอนสิทธิ์',
        text: 'เลือกยกเลิกการเชื่อมต่อที่การ์ด TikTok ใน Highlight Studio โพสต์ที่รออยู่จะถูกยกเลิก การลงชื่อเข้าใช้ที่เก็บไว้จะถูกลบ และเราขอให้ TikTok เพิกถอน บันทึกโพสต์ก่อนหน้ายังคงอยู่ คุณลบ ClawAI ได้ในการตั้งค่าความปลอดภัยของแอป TikTok ด้วย วิดีโอบน TikTok ยังอยู่',
      },
    ],
    links: [
      { label: 'ข้อกำหนดการให้บริการของ TikTok', href: HIGHLIGHT_TIKTOK_TERMS_URL },
      { label: 'นโยบายความเป็นส่วนตัวของ TikTok', href: HIGHLIGHT_TIKTOK_PRIVACY_URL },
    ],
  },
  [Locale.ZH]: {
    id: TIKTOK_PRIVACY_SECTION_ID,
    title: '发布到 TikTok',
    body: '连接 TikTok 账号是可选的，只有当你在 Highlight Studio 中主动发起时才会进行。在你选择片段并在发布表单中同意之前，不会向 TikTok 发送任何内容。',
    items: [
      {
        label: '我们请求的权限',
        text: 'TikTok 会请你批准两项权限。账号基本信息（user.info.basic）用于识别你连接的账号并显示其昵称；发布视频（video.publish）用于把你选择的片段发布到该账号。除此之外不作他用。',
      },
      {
        label: '我们保存什么',
        text: '你的 TikTok 账号标识和昵称、TikTok 登录令牌（加密保存），以及每条发布的文案、观看范围、评论、合拍、拼接和商业内容选项、同意时间、发布时间、结果和 TikTok 给出的发布编号。',
      },
      {
        label: '我们如何使用',
        text: '仅用于显示你的账号，并在你选定的时间发布你选定的片段。TikTok 通过会过期的私密链接下载每个片段。为待发布任务保留的副本在发布、失败或取消后删除，最迟 7 天后删除。我们不出售这些数据，也不用于广告。',
      },
      {
        label: '如何移除访问权限',
        text: '在 Highlight Studio 的 TikTok 卡片上选择断开连接。待发布任务会被取消，保存的登录信息会被删除，我们也会请求 TikTok 撤销。以往发布的记录会保留。你也可以在 TikTok 应用的安全设置中移除 ClawAI。已发布到 TikTok 的视频仍保留。',
      },
    ],
    links: [
      { label: 'TikTok 服务条款', href: HIGHLIGHT_TIKTOK_TERMS_URL },
      { label: 'TikTok 隐私政策', href: HIGHLIGHT_TIKTOK_PRIVACY_URL },
    ],
  },
};
