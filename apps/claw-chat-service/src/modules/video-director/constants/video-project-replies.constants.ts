import type { ConfirmationLocale } from '../../chat-messages/types/save-to-context.types';
import type { VideoProjectReplies } from '../types/video-project-replies.types';

// invariant(format): one cent in micro-dollars; a price is shown rounded up to it
export const MICRO_USD_PER_CENT = 10_000;

/** The 13 UI languages, written by the platform: no model, no tokens. */
export const VIDEO_PROJECT_REPLIES: Readonly<Record<ConfirmationLocale, VideoProjectReplies>> = {
  en: {
    planned: 'Your video is planned. Check the card below.',
    notAvailable: 'Making videos from a story is not available right now.',
    tooLong: 'That video is longer than the maximum of {max} seconds. Ask for a shorter one.',
    noCredit: 'Making this video needs credit. Add credit and ask again.',
    noCreditPriced: 'This video costs {price}. Add credit and ask again.',
    freeUsed: "You have used this month's free video.",
    freeNeedsDrawn: 'Filmed video needs a paid plan. The Free plan makes drawn videos.',
    unpriced: 'I cannot price this video right now, so I did not start it.',
    couldNotWrite: 'I could not plan that video. Try describing it in a different way.',
    refused: 'I cannot help with that video request.',
    failed: 'The video could not be started. Nothing was charged.',
    chargedOverLimit:
      'I could not make that video. Too many videos failed this hour, so the writing of this one was charged.',
    storyCost:
      'Writing the story used your chosen model and is charged like a chat message, on top of the video price.',
    unconfirmed:
      'I could not confirm that your video was created, so I did not start another one. Please wait a minute before asking again.',
  },
  ar: {
    planned: 'تم تخطيط الفيديو. تابع البطاقة أدناه.',
    notAvailable: 'إنشاء الفيديو من قصة غير متاح الآن.',
    tooLong: 'هذا الفيديو أطول من الحد الأقصى وهو {max} ثانية. اطلب فيديو أقصر.',
    noCredit: 'إنشاء هذا الفيديو يحتاج إلى رصيد. أضف رصيدًا واطلب مرة أخرى.',
    noCreditPriced: 'سعر هذا الفيديو \u2066{price}\u2069. أضف رصيدًا واطلب مرة أخرى.',
    freeUsed: 'لقد استخدمت فيديو هذا الشهر المجاني.',
    freeNeedsDrawn: 'الفيديو المصوَّر يحتاج إلى خطة مدفوعة. الخطة المجانية تصنع فيديوهات مرسومة.',
    unpriced: 'لا أستطيع تسعير هذا الفيديو الآن، لذلك لم أبدأه.',
    couldNotWrite: 'لم أستطع تخطيط هذا الفيديو. جرّب وصفه بطريقة مختلفة.',
    refused: 'لا أستطيع المساعدة في طلب الفيديو هذا.',
    failed: 'تعذّر بدء الفيديو. لم يتم خصم أي مبلغ.',
    chargedOverLimit:
      'لم أستطع إنشاء هذا الفيديو. فشلت فيديوهات كثيرة خلال هذه الساعة، لذلك تم خصم تكلفة كتابة هذا الفيديو.',
    storyCost:
      'تمت كتابة القصة بالنموذج الذي اخترته، وتُحتسب تكلفتها مثل رسالة دردشة، إضافةً إلى سعر الفيديو.',
    unconfirmed:
      'لم أتمكن من التأكد من إنشاء الفيديو، لذلك لم أبدأ فيديو آخر. انتظر دقيقة قبل أن تطلبه مرة أخرى.',
  },
  de: {
    planned: 'Dein Video ist geplant. Sieh dir die Karte unten an.',
    notAvailable: 'Videos aus einer Geschichte zu erstellen ist gerade nicht verfügbar.',
    tooLong: 'Das Video ist länger als das Maximum von {max} Sekunden. Bitte ein kürzeres.',
    noCredit: 'Für dieses Video brauchst du Guthaben. Lade Guthaben auf und frage erneut.',
    noCreditPriced: 'Dieses Video kostet {price}. Lade Guthaben auf und frage erneut.',
    freeUsed: 'Du hast das kostenlose Video dieses Monats schon genutzt.',
    freeNeedsDrawn:
      'Ein gefilmtes Video braucht einen kostenpflichtigen Tarif. Der Free-Tarif erstellt gezeichnete Videos.',
    unpriced: 'Ich kann dieses Video gerade nicht berechnen und habe es nicht gestartet.',
    couldNotWrite: 'Ich konnte das Video nicht planen. Beschreibe es bitte anders.',
    refused: 'Bei dieser Videoanfrage kann ich nicht helfen.',
    failed: 'Das Video konnte nicht gestartet werden. Es wurde nichts berechnet.',
    chargedOverLimit:
      'Ich konnte das Video nicht erstellen. In dieser Stunde sind zu viele Videos fehlgeschlagen, daher wurde das Schreiben dieses Videos berechnet.',
    storyCost:
      'Die Geschichte wurde mit deinem gewählten Modell geschrieben und wird wie eine Chatnachricht berechnet, zusätzlich zum Videopreis.',
    unconfirmed:
      'Ich konnte nicht bestätigen, dass dein Video angelegt wurde, deshalb habe ich kein zweites gestartet. Bitte warte eine Minute, bevor du erneut fragst.',
  },
  es: {
    planned: 'Tu vídeo está planeado. Mira la tarjeta de abajo.',
    notAvailable: 'Crear vídeos a partir de una historia no está disponible ahora.',
    tooLong: 'Ese vídeo supera el máximo de {max} segundos. Pide uno más corto.',
    noCredit: 'Este vídeo necesita crédito. Añade crédito y vuelve a pedirlo.',
    noCreditPriced: 'Este vídeo cuesta {price}. Añade crédito y vuelve a pedirlo.',
    freeUsed: 'Ya usaste el vídeo gratuito de este mes.',
    freeNeedsDrawn:
      'El vídeo filmado necesita un plan de pago. El plan gratuito crea vídeos dibujados.',
    unpriced: 'Ahora no puedo calcular el precio de este vídeo, así que no lo inicié.',
    couldNotWrite: 'No pude planear ese vídeo. Prueba a describirlo de otra forma.',
    refused: 'No puedo ayudar con esa petición de vídeo.',
    failed: 'No se pudo iniciar el vídeo. No se cobró nada.',
    chargedOverLimit:
      'No pude crear ese vídeo. En esta hora han fallado demasiados vídeos, así que se cobró la escritura de este.',
    storyCost:
      'La historia se escribió con el modelo que elegiste y se cobra como un mensaje de chat, además del precio del vídeo.',
    unconfirmed:
      'No pude confirmar que tu vídeo se haya creado, así que no inicié otro. Espera un minuto antes de pedirlo de nuevo.',
  },
  fa: {
    planned: 'ویدیوی شما برنامه‌ریزی شد. کارت زیر را ببینید.',
    notAvailable: 'ساخت ویدیو از روی یک داستان در حال حاضر در دسترس نیست.',
    tooLong: 'این ویدیو از حداکثر {max} ثانیه طولانی‌تر است. ویدیوی کوتاه‌تری بخواهید.',
    noCredit: 'ساخت این ویدیو اعتبار لازم دارد. اعتبار اضافه کنید و دوباره بخواهید.',
    noCreditPriced: 'قیمت این ویدیو \u2066{price}\u2069 است. اعتبار اضافه کنید و دوباره بخواهید.',
    freeUsed: 'ویدیوی رایگان این ماه را استفاده کرده‌اید.',
    freeNeedsDrawn:
      'ویدیوی فیلم‌برداری‌شده به طرح پولی نیاز دارد. طرح رایگان ویدیوی نقاشی‌شده می‌سازد.',
    unpriced: 'اکنون نمی‌توانم قیمت این ویدیو را حساب کنم، پس آن را شروع نکردم.',
    couldNotWrite: 'نتوانستم این ویدیو را برنامه‌ریزی کنم. آن را به شکل دیگری توضیح دهید.',
    refused: 'نمی‌توانم در این درخواست ویدیو کمک کنم.',
    failed: 'ویدیو شروع نشد. هیچ مبلغی کسر نشد.',
    chargedOverLimit:
      'نتوانستم این ویدیو را بسازم. در این ساعت ویدیوهای زیادی ناموفق شدند، بنابراین هزینه نوشتن این ویدیو کسر شد.',
    storyCost:
      'داستان با مدل انتخابی شما نوشته شد و هزینه‌اش مانند یک پیام گفتگو، جدا از قیمت ویدیو، حساب می‌شود.',
    unconfirmed:
      'نتوانستم مطمئن شوم که ویدیو ساخته شده است، بنابراین ویدیوی دیگری شروع نکردم. لطفاً یک دقیقه صبر کنید و دوباره درخواست دهید.',
  },
  fr: {
    planned: 'Votre vidéo est planifiée. Regardez la carte ci-dessous.',
    notAvailable: "Créer des vidéos à partir d'une histoire n'est pas disponible pour le moment.",
    tooLong: 'Cette vidéo dépasse le maximum de {max} secondes. Demandez-en une plus courte.',
    noCredit: 'Cette vidéo nécessite du crédit. Ajoutez du crédit et redemandez.',
    noCreditPriced: 'Cette vidéo coûte {price}. Ajoutez du crédit et redemandez.',
    freeUsed: 'Vous avez déjà utilisé la vidéo gratuite de ce mois.',
    freeNeedsDrawn:
      'Une vidéo filmée nécessite un forfait payant. Le forfait gratuit crée des vidéos dessinées.',
    unpriced: "Je ne peux pas chiffrer cette vidéo pour le moment, je ne l'ai donc pas lancée.",
    couldNotWrite: "Je n'ai pas pu planifier cette vidéo. Essayez de la décrire autrement.",
    refused: 'Je ne peux pas aider pour cette demande de vidéo.',
    failed: "La vidéo n'a pas pu démarrer. Rien n'a été facturé.",
    chargedOverLimit:
      'Je n’ai pas pu créer cette vidéo. Trop de vidéos ont échoué cette heure-ci, l’écriture de celle-ci a donc été facturée.',
    storyCost:
      "L'histoire a été écrite par le modèle que vous avez choisi et elle est facturée comme un message de chat, en plus du prix de la vidéo.",
    unconfirmed:
      "Je n'ai pas pu confirmer que votre vidéo a été créée, je n'en ai donc pas lancé une autre. Attendez une minute avant de la redemander.",
  },
  hi: {
    planned: 'आपका वीडियो तैयार किया गया है। नीचे का कार्ड देखें।',
    notAvailable: 'कहानी से वीडियो बनाना अभी उपलब्ध नहीं है।',
    tooLong: 'यह वीडियो {max} सेकंड की अधिकतम सीमा से लंबा है। छोटा वीडियो मांगें।',
    noCredit: 'इस वीडियो के लिए क्रेडिट चाहिए। क्रेडिट जोड़ें और फिर मांगें।',
    noCreditPriced: 'इस वीडियो की कीमत {price} है। क्रेडिट जोड़ें और फिर मांगें।',
    freeUsed: 'आप इस महीने का मुफ़्त वीडियो इस्तेमाल कर चुके हैं।',
    freeNeedsDrawn:
      'फ़िल्माए गए वीडियो के लिए सशुल्क प्लान चाहिए। मुफ़्त प्लान में बनाए गए (ड्रॉन) वीडियो मिलते हैं।',
    unpriced: 'मैं अभी इस वीडियो की कीमत नहीं बता सकता, इसलिए इसे शुरू नहीं किया।',
    couldNotWrite: 'मैं इस वीडियो की योजना नहीं बना सका। इसे किसी और तरह से बताएं।',
    refused: 'मैं इस वीडियो अनुरोध में मदद नहीं कर सकता।',
    failed: 'वीडियो शुरू नहीं हो सका। कुछ भी चार्ज नहीं हुआ।',
    chargedOverLimit:
      'मैं वह वीडियो नहीं बना सका। इस घंटे बहुत सारे वीडियो विफल हुए, इसलिए इस वीडियो की कहानी लिखने का शुल्क लिया गया।',
    storyCost:
      'कहानी आपके चुने हुए मॉडल ने लिखी है और उसका शुल्क चैट संदेश की तरह लगता है, जो वीडियो की कीमत से अलग है।',
    unconfirmed:
      'मैं पक्का नहीं कर सका कि आपका वीडियो बना है, इसलिए मैंने दूसरा शुरू नहीं किया। दोबारा माँगने से पहले एक मिनट रुकें।',
  },
  it: {
    planned: 'Il tuo video è pianificato. Guarda la scheda qui sotto.',
    notAvailable: 'Creare video da una storia non è disponibile in questo momento.',
    tooLong: 'Quel video supera il massimo di {max} secondi. Chiedine uno più corto.',
    noCredit: 'Questo video richiede credito. Aggiungi credito e richiedilo di nuovo.',
    noCreditPriced: 'Questo video costa {price}. Aggiungi credito e richiedilo di nuovo.',
    freeUsed: 'Hai già usato il video gratuito di questo mese.',
    freeNeedsDrawn:
      'Un video girato richiede un piano a pagamento. Il piano gratuito crea video disegnati.',
    unpriced: 'Non riesco a calcolare il prezzo di questo video ora, quindi non l’ho avviato.',
    couldNotWrite:
      'Non sono riuscito a pianificare quel video. Prova a descriverlo in un altro modo.',
    refused: 'Non posso aiutarti con questa richiesta di video.',
    failed: 'Non è stato possibile avviare il video. Non è stato addebitato nulla.',
    chargedOverLimit:
      'Non sono riuscito a creare quel video. In quest’ora sono falliti troppi video, quindi la scrittura di questo è stata addebitata.',
    storyCost:
      'La storia è stata scritta con il modello che hai scelto ed è addebitata come un messaggio di chat, oltre al prezzo del video.',
    unconfirmed:
      'Non ho potuto confermare che il video sia stato creato, quindi non ne ho avviato un altro. Attendi un minuto prima di richiederlo.',
  },
  ja: {
    planned: '動画の構成ができました。下のカードをご覧ください。',
    notAvailable: 'ストーリーからの動画作成は現在ご利用いただけません。',
    tooLong: 'その動画は最長 {max} 秒を超えています。もっと短くお願いします。',
    noCredit: 'この動画にはクレジットが必要です。クレジットを追加してからもう一度お願いします。',
    noCreditPriced: 'この動画の料金は {price} です。クレジットを追加してからもう一度お願いします。',
    freeUsed: '今月の無料動画はすでに使用済みです。',
    freeNeedsDrawn:
      '実写風の動画には有料プランが必要です。無料プランではイラスト動画を作成します。',
    unpriced: '現在この動画の料金を計算できないため、開始しませんでした。',
    couldNotWrite: 'その動画を構成できませんでした。別の言い方でお試しください。',
    refused: 'この動画のご依頼にはお応えできません。',
    failed: '動画を開始できませんでした。料金は請求されていません。',
    chargedOverLimit:
      'その動画を作成できませんでした。この1時間に失敗した動画が多すぎるため、今回の台本作成は課金されました。',
    storyCost:
      'ストーリーは選択中のモデルで作成され、動画の料金とは別にチャットメッセージと同じように課金されます。',
    unconfirmed:
      '動画が作成されたか確認できなかったため、別の動画は開始していません。1分ほど待ってからもう一度お試しください。',
  },
  pt: {
    planned: 'Seu vídeo está planejado. Veja o cartão abaixo.',
    notAvailable: 'Criar vídeos a partir de uma história não está disponível agora.',
    tooLong: 'Esse vídeo passa do máximo de {max} segundos. Peça um mais curto.',
    noCredit: 'Este vídeo precisa de crédito. Adicione crédito e peça de novo.',
    noCreditPriced: 'Este vídeo custa {price}. Adicione crédito e peça de novo.',
    freeUsed: 'Você já usou o vídeo grátis deste mês.',
    freeNeedsDrawn:
      'Vídeo filmado precisa de um plano pago. O plano gratuito cria vídeos desenhados.',
    unpriced: 'Não consigo calcular o preço deste vídeo agora, então não o iniciei.',
    couldNotWrite: 'Não consegui planejar esse vídeo. Tente descrevê-lo de outra forma.',
    refused: 'Não posso ajudar com esse pedido de vídeo.',
    failed: 'Não foi possível iniciar o vídeo. Nada foi cobrado.',
    chargedOverLimit:
      'Não consegui criar esse vídeo. Muitos vídeos falharam nesta hora, por isso a escrita deste foi cobrada.',
    storyCost:
      'A história foi escrita pelo modelo que você escolheu e é cobrada como uma mensagem de chat, além do preço do vídeo.',
    unconfirmed:
      'Não consegui confirmar que o seu vídeo foi criado, por isso não iniciei outro. Aguarde um minuto antes de pedir novamente.',
  },
  ru: {
    planned: 'Видео спланировано. Смотрите карточку ниже.',
    notAvailable: 'Создание видео по истории сейчас недоступно.',
    tooLong: 'Это видео длиннее максимума в {max} секунд. Попросите покороче.',
    noCredit: 'Для этого видео нужен кредит. Пополните кредит и повторите запрос.',
    noCreditPriced: 'Это видео стоит {price}. Пополните кредит и повторите запрос.',
    freeUsed: 'Вы уже использовали бесплатное видео этого месяца.',
    freeNeedsDrawn:
      'Для снятого видео нужен платный тариф. Бесплатный тариф делает нарисованные видео.',
    unpriced: 'Сейчас я не могу рассчитать цену этого видео, поэтому не запустил его.',
    couldNotWrite: 'Не удалось спланировать это видео. Опишите его иначе.',
    refused: 'Я не могу помочь с этим запросом на видео.',
    failed: 'Не удалось запустить видео. Ничего не списано.',
    chargedOverLimit:
      'Не удалось создать это видео. За этот час было слишком много неудачных видео, поэтому написание сценария этого видео оплачено.',
    storyCost:
      'Сценарий написан выбранной вами моделью и оплачивается как сообщение в чате, дополнительно к цене видео.',
    unconfirmed:
      'Не удалось подтвердить, что видео создано, поэтому новое я не запускал. Подождите минуту, прежде чем просить снова.',
  },
  th: {
    planned: 'วางแผนวิดีโอของคุณแล้ว ดูการ์ดด้านล่าง',
    notAvailable: 'การสร้างวิดีโอจากเรื่องราวยังใช้งานไม่ได้ในตอนนี้',
    tooLong: 'วิดีโอนี้ยาวเกินสูงสุด {max} วินาที ขอแบบที่สั้นกว่านี้',
    noCredit: 'วิดีโอนี้ต้องใช้เครดิต เติมเครดิตแล้วขออีกครั้ง',
    noCreditPriced: 'วิดีโอนี้ราคา {price} เติมเครดิตแล้วขออีกครั้ง',
    freeUsed: 'คุณใช้วิดีโอฟรีของเดือนนี้ไปแล้ว',
    freeNeedsDrawn: 'วิดีโอแบบถ่ายทำต้องใช้แพ็กเกจแบบชำระเงิน แพ็กเกจฟรีทำวิดีโอแบบวาด',
    unpriced: 'ตอนนี้ฉันคิดราคาวิดีโอนี้ไม่ได้ จึงยังไม่เริ่มทำ',
    couldNotWrite: 'ฉันวางแผนวิดีโอนี้ไม่ได้ ลองอธิบายด้วยวิธีอื่น',
    refused: 'ฉันช่วยคำขอวิดีโอนี้ไม่ได้',
    failed: 'เริ่มวิดีโอไม่สำเร็จ ไม่มีการเรียกเก็บเงิน',
    chargedOverLimit: 'ฉันสร้างวิดีโอนั้นไม่ได้ ชั่วโมงนี้มีวิดีโอที่ล้มเหลวมากเกินไป จึงคิดค่าเขียนเนื้อเรื่องของวิดีโอนี้',
    storyCost: 'เนื้อเรื่องเขียนโดยโมเดลที่คุณเลือก และคิดค่าบริการเหมือนข้อความแชต แยกจากราคาวิดีโอ',
    unconfirmed: 'ฉันยืนยันไม่ได้ว่าวิดีโอถูกสร้างแล้ว จึงไม่ได้เริ่มวิดีโออีกอัน โปรดรอสักครู่ก่อนขออีกครั้ง',
  },
  zh: {
    planned: '视频已规划好，请查看下方卡片。',
    notAvailable: '目前无法根据故事制作视频。',
    tooLong: '该视频超过了 {max} 秒的上限，请要求更短的视频。',
    noCredit: '制作这个视频需要余额。请充值后再试。',
    noCreditPriced: '这个视频的价格是 {price}。请充值后再试。',
    freeUsed: '你已用完本月的免费视频。',
    freeNeedsDrawn: '实拍视频需要付费套餐。免费套餐制作绘制视频。',
    unpriced: '我现在无法给这个视频定价，所以没有开始。',
    couldNotWrite: '我无法规划这个视频，请换一种方式描述。',
    refused: '我无法协助这个视频请求。',
    failed: '视频无法开始，未扣任何费用。',
    chargedOverLimit: '无法制作该视频。本小时内失败的视频过多，因此本次脚本编写已收费。',
    storyCost: '脚本由你选择的模型撰写，按聊天消息计费，不包含在视频价格内。',
    unconfirmed: '无法确认视频是否已创建，因此没有再生成一个。请等一分钟后再提出请求。',
  },
};
