import { Locale } from '@/enums/locale.enum';
import type { PricingStageTranslation } from '@/types/pricing-stage.types';

/**
 * The testing and tuning phase notice: prices and limits are not final (owner order 2026-12-30). One key
 * set for every surface that shows it, public and in-app. "Testing and tuning" is worded apart from each
 * language's words for the free trial, so nobody reads it as the trial plan. The commitments line only
 * repeats promises the refund policy and terms already make; change it when they change.
 */
export const PRICING_STAGE_TRANSLATIONS: Record<Locale, PricingStageTranslation> = {
  [Locale.AR]: {
    title: 'الأسعار والحدود ما زالت قيد الضبط',
    body: 'ClawAI في مرحلة اختبار وضبط. الأسعار والحدود ليست نهائية: قد ترتفع أو تنخفض، لأنها تعتمد على الخدمات الخارجية التي نستخدمها وعلى طريقة استخدام ClawAI.',
    notFreeTrial:
      'يخص هذا المرحلة التي يمر بها المنتج كله، في الخطط المجانية والمدفوعة على حد سواء. وهو ليس التجربة المجانية.',
    commitments:
      'التزاماتنا الحالية كما هي: لا يتجدد أي شيء تلقائيًا، وتبقى الخطة المدفوعة فعّالة حتى نهاية المدة التي دفعت ثمنها، وترى السعر عند إتمام الشراء قبل أن تدفع.',
    suggest: 'نرحّب باقتراحاتكم.',
    suggestLink: 'أخبرنا بما ينبغي تغييره',
  },
  [Locale.DE]: {
    title: 'Preise und Limits werden noch abgestimmt',
    body: 'ClawAI befindet sich in einer Erprobungs- und Abstimmungsphase. Preise und Limits sind nicht endgültig: Sie können steigen oder sinken, weil sie von den externen Diensten abhängen, die wir nutzen, und davon, wie ClawAI genutzt wird.',
    notFreeTrial:
      'Gemeint ist der Entwicklungsstand des gesamten Produkts, in kostenlosen wie in kostenpflichtigen Tarifen. Es geht nicht um die kostenlose Testphase.',
    commitments:
      'Unsere bestehenden Zusagen gelten unverändert: Nichts verlängert sich automatisch, ein bezahlter Tarif bleibt bis zum Ende des bezahlten Zeitraums aktiv, und Sie sehen den Preis an der Kasse, bevor Sie bezahlen.',
    suggest: 'Vorschläge sind willkommen.',
    suggestLink: 'Sagen Sie uns, was sich ändern sollte',
  },
  [Locale.EN]: {
    title: 'Prices and limits are still being tuned',
    body: 'ClawAI is in a testing and tuning phase. Prices and limits are not final: they may go up or down, because they depend on the outside services we use and on how ClawAI is used.',
    notFreeTrial:
      'This is about the stage the whole product is at, on free and paid plans alike. It is not the Free trial.',
    commitments:
      'Our current commitments stay the same: nothing renews automatically, a paid plan stays active until the end of the period you have paid for, and you see the price at checkout before you pay.',
    suggest: 'Suggestions are welcome.',
    suggestLink: 'Tell us what should change',
  },
  [Locale.ES]: {
    title: 'Los precios y los límites aún se están ajustando',
    body: 'ClawAI está en una fase de rodaje y ajuste. Los precios y los límites no son definitivos: pueden subir o bajar, porque dependen de los servicios externos que usamos y de cómo se usa ClawAI.',
    notFreeTrial:
      'Se refiere al momento en que está todo el producto, tanto en los planes gratuitos como en los de pago. No es la prueba gratuita.',
    commitments:
      'Nuestros compromisos actuales siguen igual: nada se renueva automáticamente, un plan de pago permanece activo hasta el final del periodo que has pagado y ves el precio en la pantalla de pago antes de pagar.',
    suggest: 'Las sugerencias son bienvenidas.',
    suggestLink: 'Dinos qué debería cambiar',
  },
  [Locale.FA]: {
    title: 'قیمت‌ها و محدودیت‌ها هنوز در حال تنظیم‌اند',
    body: 'ClawAI در مرحلهٔ سنجش و تنظیم است. قیمت‌ها و محدودیت‌ها نهایی نیستند: ممکن است بالا یا پایین بروند، چون به سرویس‌های بیرونی که استفاده می‌کنیم و به شیوهٔ استفاده از ClawAI بستگی دارند.',
    notFreeTrial:
      'این به مرحله‌ای مربوط است که کل محصول در آن قرار دارد، چه در طرح‌های رایگان و چه در طرح‌های پولی. منظور دورهٔ آزمایشی رایگان نیست.',
    commitments:
      'تعهدهای فعلی ما تغییری نمی‌کنند: هیچ چیزی خودکار تمدید نمی‌شود، طرح پولی تا پایان دوره‌ای که هزینه‌اش را پرداخته‌اید فعال می‌ماند و قیمت را پیش از پرداخت در صفحهٔ پرداخت می‌بینید.',
    suggest: 'از پیشنهادهای شما استقبال می‌کنیم.',
    suggestLink: 'به ما بگویید چه چیزی باید تغییر کند',
  },
  [Locale.FR]: {
    title: 'Les prix et les limites sont encore en cours de réglage',
    body: 'ClawAI est dans une phase de rodage et de réglage. Les prix et les limites ne sont pas définitifs : ils peuvent augmenter ou baisser, car ils dépendent des services externes que nous utilisons et de la façon dont ClawAI est utilisé.',
    notFreeTrial:
      "Il s'agit du stade où en est l'ensemble du produit, pour les offres gratuites comme payantes. Il ne s'agit pas de l'essai gratuit.",
    commitments:
      "Nos engagements actuels ne changent pas : rien n'est renouvelé automatiquement, une offre payante reste active jusqu'à la fin de la période que vous avez payée, et vous voyez le prix au moment du paiement, avant de payer.",
    suggest: 'Vos suggestions sont les bienvenues.',
    suggestLink: 'Dites-nous ce qui devrait changer',
  },
  [Locale.HI]: {
    title: 'कीमतें और सीमाएँ अभी तय की जा रही हैं',
    body: 'ClawAI परीक्षण और सुधार के दौर में है। कीमतें और सीमाएँ अंतिम नहीं हैं: वे बढ़ या घट सकती हैं, क्योंकि वे हमारे इस्तेमाल की बाहरी सेवाओं पर और ClawAI के उपयोग के तरीके पर निर्भर करती हैं।',
    notFreeTrial:
      'यह पूरे उत्पाद के मौजूदा चरण की बात है, मुफ़्त और सशुल्क दोनों प्लान के लिए। यह मुफ़्त ट्रायल नहीं है।',
    commitments:
      'हमारे मौजूदा वादे वही रहते हैं: कुछ भी अपने-आप नवीनीकृत नहीं होता, सशुल्क प्लान आपकी भुगतान की हुई अवधि के अंत तक चालू रहता है, और भुगतान से पहले आप चेकआउट पर कीमत देखते हैं।',
    suggest: 'आपके सुझावों का स्वागत है।',
    suggestLink: 'बताइए कि क्या बदलना चाहिए',
  },
  [Locale.IT]: {
    title: 'Prezzi e limiti sono ancora in fase di messa a punto',
    body: 'ClawAI è in una fase di rodaggio e messa a punto. Prezzi e limiti non sono definitivi: possono salire o scendere, perché dipendono dai servizi esterni che usiamo e da come viene usato ClawAI.',
    notFreeTrial:
      'Riguarda la fase in cui si trova l’intero prodotto, sia nei piani gratuiti sia in quelli a pagamento. Non è la prova gratuita.',
    commitments:
      'I nostri impegni attuali restano invariati: nulla si rinnova automaticamente, un piano a pagamento resta attivo fino alla fine del periodo che hai pagato e vedi il prezzo al checkout prima di pagare.',
    suggest: 'I suggerimenti sono benvenuti.',
    suggestLink: 'Dicci cosa dovrebbe cambiare',
  },
  [Locale.JA]: {
    title: '料金と上限は現在も調整中です',
    body: 'ClawAI は検証と調整の段階にあります。料金と上限は確定ではありません。利用している外部サービスや ClawAI の使われ方によって決まるため、上がることも下がることもあります。',
    notFreeTrial:
      'これは無料・有料のどのプランにも当てはまる、製品全体の現在の段階についてのお知らせです。無料トライアルのことではありません。',
    commitments:
      '現在のお約束は変わりません。自動更新はなく、有料プランはお支払い済みの期間の終わりまで利用でき、料金はお支払いの前に購入手続きの画面で確認できます。',
    suggest: 'ご提案を歓迎します。',
    suggestLink: '変えてほしい点を教えてください',
  },
  [Locale.PT]: {
    title: 'Os preços e os limites ainda estão sendo ajustados',
    body: 'O ClawAI está em uma fase de ajustes e calibragem. Os preços e os limites não são definitivos: podem subir ou descer, porque dependem dos serviços externos que usamos e de como o ClawAI é usado.',
    notFreeTrial:
      'Trata-se do estágio em que o produto inteiro se encontra, tanto nos planos gratuitos quanto nos pagos. Não é o teste gratuito.',
    commitments:
      'Nossos compromissos atuais continuam iguais: nada é renovado automaticamente, um plano pago permanece ativo até o fim do período que você pagou e você vê o preço no checkout antes de pagar.',
    suggest: 'Sugestões são bem-vindas.',
    suggestLink: 'Conte-nos o que deveria mudar',
  },
  [Locale.RU]: {
    title: 'Цены и лимиты ещё настраиваются',
    body: 'ClawAI находится на этапе обкатки и настройки. Цены и лимиты не окончательны: они могут повышаться или понижаться, потому что зависят от внешних сервисов, которыми мы пользуемся, и от того, как используют ClawAI.',
    notFreeTrial:
      'Речь о стадии, на которой находится весь продукт, и на бесплатных, и на платных тарифах. Это не бесплатный пробный период.',
    commitments:
      'Наши действующие обязательства не меняются: ничего не продлевается автоматически, платный тариф действует до конца оплаченного периода, а цену вы видите при оформлении до оплаты.',
    suggest: 'Мы будем рады предложениям.',
    suggestLink: 'Расскажите, что стоит изменить',
  },
  [Locale.TH]: {
    title: 'ราคาและขีดจำกัดยังอยู่ระหว่างการปรับ',
    body: 'ClawAI อยู่ในช่วงทดสอบและปรับจูน ราคาและขีดจำกัดยังไม่ใช่ค่าสุดท้าย อาจเพิ่มขึ้นหรือลดลงได้ เพราะขึ้นอยู่กับบริการภายนอกที่เราใช้และลักษณะการใช้งาน ClawAI',
    notFreeTrial: 'ข้อความนี้หมายถึงระยะปัจจุบันของผลิตภัณฑ์ทั้งหมด ทั้งแพ็กเกจฟรีและแบบชำระเงิน ไม่ใช่การทดลองใช้ฟรี',
    commitments:
      'ข้อผูกพันปัจจุบันของเรายังเหมือนเดิม คือไม่มีการต่ออายุอัตโนมัติ แพ็กเกจแบบชำระเงินใช้งานได้จนสิ้นรอบที่คุณจ่ายไว้ และคุณเห็นราคาในหน้าชำระเงินก่อนจ่าย',
    suggest: 'เรายินดีรับข้อเสนอแนะ',
    suggestLink: 'บอกเราว่าควรเปลี่ยนอะไร',
  },
  [Locale.ZH]: {
    title: '价格和限额仍在调整中',
    body: 'ClawAI 目前处于测试与调整阶段。价格和限额尚未最终确定：它们取决于我们使用的外部服务以及 ClawAI 的实际使用情况，可能上调，也可能下调。',
    notFreeTrial: '这里指的是整个产品所处的阶段，免费套餐和付费套餐都适用。它并不是指免费试用。',
    commitments:
      '我们现有的承诺保持不变：不会自动续费，付费套餐在您已付费的周期结束前一直有效，付款前您可以在结账页面看到价格。',
    suggest: '欢迎提出建议。',
    suggestLink: '告诉我们哪些地方需要改进',
  },
};
