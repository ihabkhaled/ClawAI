import { Locale } from '@/enums/locale.enum';

/**
 * The shipped plan descriptions in every language, keyed by the exact English text the plan row holds.
 * A description an admin rewrote matches nothing and is shown as written (see
 * `localizePlanDescription`), so a translation can never say something the plan no longer says.
 */
export const PLAN_DESCRIPTION_TRANSLATIONS: Readonly<
  Record<string, Partial<Record<Locale, string>>>
> = {
  'Try every frontier model with a small daily allowance.': {
    [Locale.AR]: 'جرّب كل النماذج المتقدمة بحصة يومية صغيرة.',
    [Locale.DE]: 'Probieren Sie jedes Spitzenmodell mit einem kleinen Tageskontingent aus.',
    [Locale.ES]: 'Prueba todos los modelos punteros con una pequeña cuota diaria.',
    [Locale.FA]: 'همهٔ مدل‌های پیشرو را با سهمیهٔ روزانهٔ کوچک امتحان کنید.',
    [Locale.FR]: 'Essayez tous les modèles de pointe avec un petit quota quotidien.',
    [Locale.HI]: 'छोटे दैनिक कोटे के साथ हर अग्रणी मॉडल आज़माएँ।',
    [Locale.IT]: 'Prova ogni modello di punta con una piccola quota giornaliera.',
    [Locale.JA]: '少しの日次枠で、すべての最先端モデルを試せます。',
    [Locale.PT]: 'Experimente todos os modelos de ponta com uma pequena cota diária.',
    [Locale.RU]: 'Попробуйте все передовые модели в пределах небольшого дневного лимита.',
    [Locale.TH]: 'ลองโมเดลชั้นนำทุกตัวด้วยโควตารายวันเล็กน้อย',
    [Locale.ZH]: '用少量的每日额度试用所有前沿模型。',
  },
  'Try the platform on local models, with a small daily allowance. Paid cloud connectors need connector credit, which a paid plan includes.':
    {
      [Locale.AR]:
        'جرّب المنصة على النماذج المحلية بحصة يومية صغيرة. تحتاج الموصلات السحابية المدفوعة إلى رصيد، وهو مضمَّن في الخطط المدفوعة.',
      [Locale.DE]:
        'Testen Sie die Plattform mit lokalen Modellen und einem kleinen Tageskontingent. Kostenpflichtige Cloud-Konnektoren brauchen Konnektorguthaben, das in bezahlten Tarifen enthalten ist.',
      [Locale.ES]:
        'Prueba la plataforma con modelos locales y una pequeña cuota diaria. Los conectores en la nube de pago necesitan crédito de conectores, incluido en los planes de pago.',
      [Locale.FA]:
        'پلتفرم را با مدل‌های محلی و سهمیهٔ روزانهٔ کوچک امتحان کنید. رابط‌های ابریِ پولی به اعتبار رابط نیاز دارند که در طرح‌های پولی گنجانده شده است.',
      [Locale.FR]:
        'Essayez la plateforme avec des modèles locaux et un petit quota quotidien. Les connecteurs cloud payants demandent un crédit connecteur, inclus dans les offres payantes.',
      [Locale.HI]:
        'छोटे दैनिक कोटे के साथ लोकल मॉडलों पर प्लेटफ़ॉर्म आज़माएँ। पेड क्लाउड कनेक्टरों के लिए कनेक्टर क्रेडिट चाहिए, जो पेड प्लान में शामिल है।',
      [Locale.IT]:
        'Prova la piattaforma con modelli locali e una piccola quota giornaliera. I connettori cloud a pagamento richiedono credito connettore, incluso nei piani a pagamento.',
      [Locale.JA]:
        '少しの日次枠で、ローカルモデルを使ってプラットフォームを試せます。有料のクラウドコネクターには、有料プランに含まれるコネクタークレジットが必要です。',
      [Locale.PT]:
        'Experimente a plataforma com modelos locais e uma pequena cota diária. Os conectores pagos na nuvem exigem crédito de conector, incluído nos planos pagos.',
      [Locale.RU]:
        'Попробуйте платформу на локальных моделях с небольшим дневным лимитом. Для платных облачных коннекторов нужен кредит коннекторов, он входит в платные тарифы.',
      [Locale.TH]:
        'ลองแพลตฟอร์มกับโมเดลภายในเครื่องด้วยโควตารายวันเล็กน้อย ตัวเชื่อมต่อคลาวด์แบบเสียเงินต้องใช้เครดิตตัวเชื่อมต่อ ซึ่งรวมอยู่ในแพ็กเกจแบบชำระเงิน',
      [Locale.ZH]:
        '用少量的每日额度在本地模型上试用平台。付费云连接器需要连接器额度，付费套餐已包含。',
    },
  'Everyday access to fast, low-cost frontier models.': {
    [Locale.AR]: 'وصول يومي إلى نماذج متقدمة سريعة ومنخفضة التكلفة.',
    [Locale.DE]: 'Alltäglicher Zugang zu schnellen, günstigen Spitzenmodellen.',
    [Locale.ES]: 'Acceso diario a modelos punteros rápidos y económicos.',
    [Locale.FA]: 'دسترسی روزمره به مدل‌های پیشرو سریع و کم‌هزینه.',
    [Locale.FR]: 'Un accès quotidien à des modèles de pointe rapides et peu coûteux.',
    [Locale.HI]: 'तेज़ और किफ़ायती अग्रणी मॉडलों तक रोज़ाना पहुँच।',
    [Locale.IT]: 'Accesso quotidiano a modelli di punta veloci ed economici.',
    [Locale.JA]: '高速で低コストな最先端モデルを日常的に利用できます。',
    [Locale.PT]: 'Acesso diário a modelos de ponta rápidos e de baixo custo.',
    [Locale.RU]: 'Повседневный доступ к быстрым и недорогим передовым моделям.',
    [Locale.TH]: 'เข้าถึงโมเดลชั้นนำที่เร็วและประหยัดได้ทุกวัน',
    [Locale.ZH]: '日常使用快速、低成本的前沿模型。',
  },
  'More allowance and access to standard-tier models.': {
    [Locale.AR]: 'حصة أكبر ووصول إلى نماذج الفئة القياسية.',
    [Locale.DE]: 'Mehr Kontingent und Zugang zu Modellen der Standardklasse.',
    [Locale.ES]: 'Más cuota y acceso a modelos de nivel estándar.',
    [Locale.FA]: 'سهمیهٔ بیشتر و دسترسی به مدل‌های ردهٔ استاندارد.',
    [Locale.FR]: 'Un quota plus large et l’accès aux modèles de niveau standard.',
    [Locale.HI]: 'ज़्यादा कोटा और स्टैंडर्ड श्रेणी के मॉडलों तक पहुँच।',
    [Locale.IT]: 'Più quota e accesso ai modelli di fascia standard.',
    [Locale.JA]: '利用枠が増え、標準クラスのモデルも使えます。',
    [Locale.PT]: 'Mais cota e acesso a modelos de nível padrão.',
    [Locale.RU]: 'Больший лимит и доступ к моделям стандартного уровня.',
    [Locale.TH]: 'โควตามากขึ้นและใช้โมเดลระดับมาตรฐานได้',
    [Locale.ZH]: '更多额度，并可使用标准级模型。',
  },
  'Premium models, deep reasoning and heavy orchestration.': {
    [Locale.AR]: 'نماذج مميزة واستدلال عميق وتنسيق مكثف.',
    [Locale.DE]: 'Premiummodelle, tiefes Reasoning und anspruchsvolle Orchestrierung.',
    [Locale.ES]: 'Modelos premium, razonamiento profundo y orquestación intensiva.',
    [Locale.FA]: 'مدل‌های ممتاز، استدلال عمیق و هماهنگ‌سازی سنگین.',
    [Locale.FR]: 'Modèles premium, raisonnement approfondi et orchestration intensive.',
    [Locale.HI]: 'प्रीमियम मॉडल, गहरी तर्क-क्षमता और भारी ऑर्केस्ट्रेशन।',
    [Locale.IT]: 'Modelli premium, ragionamento approfondito e orchestrazione intensa.',
    [Locale.JA]: 'プレミアムモデル、深い推論、大規模なオーケストレーション。',
    [Locale.PT]: 'Modelos premium, raciocínio profundo e orquestração intensa.',
    [Locale.RU]: 'Премиальные модели, глубокие рассуждения и интенсивная оркестрация.',
    [Locale.TH]: 'โมเดลพรีเมียม การให้เหตุผลเชิงลึก และการประสานงานโมเดลอย่างหนัก',
    [Locale.ZH]: '高级模型、深度推理和大量编排。',
  },
  'A large monthly allowance for heavy daily use.': {
    [Locale.AR]: 'حصة شهرية كبيرة للاستخدام اليومي المكثف.',
    [Locale.DE]: 'Ein großes Monatskontingent für intensive tägliche Nutzung.',
    [Locale.ES]: 'Una gran cuota mensual para un uso diario intensivo.',
    [Locale.FA]: 'سهمیهٔ ماهانهٔ بزرگ برای استفادهٔ روزانهٔ سنگین.',
    [Locale.FR]: 'Un large quota mensuel pour un usage quotidien intensif.',
    [Locale.HI]: 'रोज़ाना भारी इस्तेमाल के लिए बड़ा मासिक कोटा।',
    [Locale.IT]: 'Un’ampia quota mensile per un uso quotidiano intenso.',
    [Locale.JA]: '毎日たくさん使う人向けの大きな月間枠。',
    [Locale.PT]: 'Uma grande cota mensal para uso diário intenso.',
    [Locale.RU]: 'Большой месячный лимит для интенсивной ежедневной работы.',
    [Locale.TH]: 'โควตารายเดือนขนาดใหญ่สำหรับการใช้งานหนักทุกวัน',
    [Locale.ZH]: '为高强度日常使用提供充足的每月额度。',
  },
  'High-volume access across every model class.': {
    [Locale.AR]: 'استخدام بكميات كبيرة لكل فئات النماذج.',
    [Locale.DE]: 'Zugang in großem Umfang zu jeder Modellklasse.',
    [Locale.ES]: 'Acceso de gran volumen a todas las clases de modelos.',
    [Locale.FA]: 'دسترسی پرحجم به همهٔ رده‌های مدل.',
    [Locale.FR]: 'Un accès à grand volume à toutes les classes de modèles.',
    [Locale.HI]: 'हर श्रेणी के मॉडलों तक बड़ी मात्रा में पहुँच।',
    [Locale.IT]: 'Accesso ad alto volume a ogni classe di modelli.',
    [Locale.JA]: 'すべてのモデルクラスを大容量で利用できます。',
    [Locale.PT]: 'Acesso em alto volume a todas as classes de modelos.',
    [Locale.RU]: 'Большие объёмы доступа ко всем классам моделей.',
    [Locale.TH]: 'ใช้งานปริมาณมากได้กับโมเดลทุกระดับ',
    [Locale.ZH]: '各类模型均可大量使用。',
  },
  'Unlimited chats and messages, with fair-use on premium cloud.': {
    [Locale.AR]: 'محادثات ورسائل بلا حدود، مع استخدام عادل للنماذج السحابية المميزة.',
    [Locale.DE]: 'Unbegrenzte Chats und Nachrichten, mit Fair-Use für Premium-Cloudmodelle.',
    [Locale.ES]: 'Chats y mensajes ilimitados, con uso razonable en la nube premium.',
    [Locale.FA]: 'گفت‌وگو و پیام نامحدود، با استفادهٔ منصفانه از ابر ممتاز.',
    [Locale.FR]: 'Discussions et messages illimités, avec usage raisonnable sur le cloud premium.',
    [Locale.HI]: 'असीमित चैट और संदेश, प्रीमियम क्लाउड पर उचित उपयोग के साथ।',
    [Locale.IT]: 'Chat e messaggi illimitati, con uso corretto sul cloud premium.',
    [Locale.JA]: 'チャットとメッセージは無制限。プレミアムクラウドは公正利用の範囲内です。',
    [Locale.PT]: 'Conversas e mensagens ilimitadas, com uso justo na nuvem premium.',
    [Locale.RU]:
      'Безлимитные чаты и сообщения, с правилом добросовестного использования премиальных облачных моделей.',
    [Locale.TH]: 'แชตและข้อความไม่จำกัด โดยใช้คลาวด์พรีเมียมอย่างเหมาะสม',
    [Locale.ZH]: '聊天和消息不限量，高级云模型适用公平使用原则。',
  },
};
