import { AuthEmailKind } from '../../enums/auth-email-kind.enum';
import type { AuthEmailDictionary } from '../types/auth-email-copy.type';

// Arabic (Modern Standard Arabic, formal business register): a translation of
// en.copy.ts, which remains the source of truth for structure and meaning.
export const AR_AUTH_EMAIL_DICTIONARY: AuthEmailDictionary = {
  chrome: {
    greeting: 'مرحبًا {value}،',
    greetingFallback: 'مرحبًا،',
    signOff: 'مع خالص التقدير،',
    teamName: 'فريق ClawAI',
    footerNote:
      'هذه رسالة آلية تتعلق بحسابك لدى ClawAI. يُرجى عدم الرد عليها، إذ لا تتم قراءة الردود الواردة إلى هذا العنوان.',
    linkLabel: 'فتح هذا الرابط',
  },
  emails: {
    [AuthEmailKind.VERIFICATION]: {
      subject: 'أكّد عنوان بريدك الإلكتروني لتفعيل حسابك لدى ClawAI',
      preheader: 'خطوة واحدة متبقية: أكّد عنوانك ليصبح حسابك جاهزًا للاستخدام.',
      heading: 'تأكيد عنوان بريدك الإلكتروني',
      intro:
        'نشكرك على إنشاء حساب لدى ClawAI. وحمايةً لحسابك، يلزمنا التأكد من أن هذا العنوان يعود إليك.',
      bodyLines: [
        'لقد أُنشئ حسابك، غير أنه غير مفعّل بعد. ولن يتسنى لك تسجيل الدخول إلى حين تأكيد هذا العنوان.',
        'يُرجى النقر على الزر أدناه لتأكيد عنوانك واستكمال إعداد حسابك.',
      ],
      actionLabel: 'تأكيد عنوان بريدي الإلكتروني',
      fallbackNote: 'إذا لم يعمل الزر، يُرجى نسخ العنوان التالي ولصقه في متصفحك:',
      expiryNote: 'لدواعٍ أمنية، تنتهي صلاحية رابط التأكيد هذا خلال {expiry}.',
      securityNote:
        'إذا لم تكن أنت من أنشأ حسابًا لدى ClawAI، فيمكنك تجاهل هذه الرسالة بكل اطمئنان، إذ لن يتم تفعيل أي حساب من دون هذا التأكيد.',
    },
    [AuthEmailKind.PASSWORD_RESET]: {
      subject: 'إعادة تعيين كلمة المرور الخاصة بحسابك لدى ClawAI',
      preheader: 'استخدم الرابط الآمن المرفق لاختيار كلمة مرور جديدة.',
      heading: 'إعادة تعيين كلمة المرور',
      intro: 'تلقّينا طلبًا لإعادة تعيين كلمة المرور الخاصة بحساب ClawAI المرتبط بهذا العنوان.',
      bodyLines: [
        'يُرجى النقر على الزر أدناه لاختيار كلمة مرور جديدة. وتبقى كلمة المرور الحالية سارية المفعول إلى حين إتمام ذلك.',
        'ولدواعٍ أمنية، قد يلزمك تسجيل الدخول من جديد على أجهزتك الأخرى بعد إجراء هذا التغيير.',
      ],
      actionLabel: 'اختيار كلمة مرور جديدة',
      fallbackNote: 'إذا لم يعمل الزر، يُرجى نسخ العنوان التالي ولصقه في متصفحك:',
      expiryNote:
        'لدواعٍ أمنية، تنتهي صلاحية رابط إعادة التعيين هذا خلال {expiry}، ولا يمكن استخدامه إلا مرة واحدة.',
      securityNote:
        'إذا لم تطلب إعادة تعيين كلمة المرور، فلا حاجة إلى اتخاذ أي إجراء، ولم يطرأ أي تغيير على كلمة المرور الخاصة بك. وإذا تكرر تلقّيك لهذه الرسالة، يُرجى التواصل مع فريق الدعم لدينا.',
    },
    [AuthEmailKind.TEMPORARY_PASSWORD]: {
      subject: 'تم إصدار كلمة مرور مؤقتة لحسابك لدى ClawAI',
      preheader: 'سجّل الدخول بكلمة المرور المؤقتة وعيّن كلمة مرور جديدة على الفور.',
      heading: 'كلمة المرور المؤقتة الخاصة بك',
      intro:
        'أصدر أحد المسؤولين كلمة مرور مؤقتة لحسابك لدى ClawAI. ولم تعد كلمة المرور السابقة صالحة للاستخدام.',
      bodyLines: [
        'كلمة المرور المؤقتة الخاصة بك هي: {value}',
        'سجّل الدخول بها، وسيُطلب منك اختيار كلمة مرور جديدة على الفور. ولا تُطلع أي شخص على كلمة المرور هذه.',
      ],
      actionLabel: 'تسجيل الدخول إلى ClawAI',
      fallbackNote: 'إذا لم يعمل الزر، يُرجى نسخ العنوان التالي ولصقه في متصفحك:',
      expiryNote: 'يُرجى تسجيل الدخول وتغيير كلمة المرور هذه في أقرب وقت ممكن.',
      securityNote:
        'إذا لم تكن تتوقع تلقّي هذه الرسالة، يُرجى التواصل مع فريق الدعم لدينا على الفور، إذ قام شخص يملك صلاحيات المسؤول بتغيير بيانات تسجيل دخولك.',
    },
    [AuthEmailKind.EMAIL_CHANGE_OTP]: {
      subject: 'رمز التحقق الخاص بتغيير عنوان بريدك الإلكتروني لدى ClawAI',
      preheader: 'أدخل هذا الرمز لتأكيد تغيير العنوان المرتبط بحسابك.',
      heading: 'تأكيد تغيير العنوان',
      intro:
        'ورد طلب لتغيير عنوان البريد الإلكتروني المرتبط بحسابك لدى ClawAI إلى {value}. وللمتابعة، يُرجى تأكيد الطلب من عنوانك الحالي.',
      bodyLines: ['أدخل رمز التحقق هذا في نافذة المتصفح التي بدأت منها عملية التغيير.'],
      actionLabel: null,
      fallbackNote: null,
      expiryNote:
        'تنتهي صلاحية هذا الرمز خلال {expiry}. ولا تُطلع عليه أي شخص مهما كان، بمن في ذلك موظفونا.',
      securityNote:
        'إذا لم تطلب هذا التغيير، فلا تُدخل الرمز. وغيّر كلمة المرور الخاصة بك على الفور وتواصل مع فريق الدعم لدينا، إذ قد يكون شخص آخر قادرًا على الوصول إلى حسابك.',
    },
    [AuthEmailKind.EMAIL_CHANGE_CONFIRM]: {
      subject: 'تأكيد عنوان بريدك الإلكتروني الجديد لدى ClawAI',
      preheader: 'أكّد هذا العنوان لاستكمال نقل حسابك إليه.',
      heading: 'تأكيد عنوانك الجديد',
      intro:
        'قُدّم هذا العنوان بوصفه عنوان البريد الإلكتروني الجديد لحساب لدى ClawAI. ويكفي تأكيد أخير واحد لإتمام هذا التغيير.',
      bodyLines: [
        'بمجرد تأكيده، يصبح هذا العنوان هو العنوان الذي تسجّل الدخول به، والعنوان الذي نرسل إليه الرسائل المتعلقة بحسابك.',
      ],
      actionLabel: 'تأكيد هذا العنوان',
      fallbackNote: 'إذا لم يعمل الزر، يُرجى نسخ العنوان التالي ولصقه في متصفحك:',
      expiryNote: 'لدواعٍ أمنية، تنتهي صلاحية رابط التأكيد هذا خلال {expiry}.',
      securityNote:
        'إذا لم تكن تتوقع تلقّي هذه الرسالة، يُرجى تجاهلها. ولا يمكن إتمام التغيير من دون هذا التأكيد.',
    },
    [AuthEmailKind.EMAIL_CHANGE_COMPLETED]: {
      subject: 'تم تغيير عنوان البريد الإلكتروني المرتبط بحسابك لدى ClawAI',
      preheader: 'تأكيد بأن العنوان المرتبط بحسابك قد تغيّر.',
      heading: 'تم تغيير عنوان بريدك الإلكتروني',
      intro:
        'تم تغيير عنوان البريد الإلكتروني المستخدم لتسجيل الدخول إلى حسابك لدى ClawAI. وقد أُرسلت هذه الرسالة إلى عنوانك السابق ليكون لديك سجل بذلك.',
      bodyLines: [
        'سترسل الرسائل المتعلقة بالحساب من الآن فصاعدًا إلى العنوان الجديد، ويجري تسجيل الدخول باستخدامه اعتبارًا من الآن.',
      ],
      actionLabel: null,
      fallbackNote: null,
      expiryNote: null,
      securityNote:
        'إذا لم تكن أنت من أجرى هذا التغيير، يُرجى التواصل مع فريق الدعم لدينا على الفور، إذ قد يكون شخص آخر قادرًا على الوصول إلى حسابك.',
    },
    [AuthEmailKind.THREAD_READY_FOR_REVIEW]: {
      subject: 'مسودة Thread الخاصة بك جاهزة لمراجعتك',
      preheader: 'اقرأها، ثم وافق عليها للنشر أو اطلب تعديلات.',
      heading: 'Thread الخاص بك جاهز للمراجعة',
      intro:
        'أنهى المؤلفون والحَكَم والناقد العمل على Thread الخاص بك. وهو محفوظ بشكل خاص ولم يُنشر شيء بعد.',
      bodyLines: ['افتحه لقراءة المسودة ومصادرها. ولا يُنشر إلا بعد موافقتك.'],
      actionLabel: 'مراجعة Thread الخاص بي',
      fallbackNote: 'إذا لم يعمل الزر، يُرجى نسخ العنوان التالي ولصقه في متصفحك:',
      expiryNote: null,
      securityNote:
        'تصلك هذه الرسالة لأنك بدأت Thread على ClawAI. يمكنك إيقاف هذه الرسائل من إعدادات الإشعارات.',
    },
    [AuthEmailKind.THREAD_PUBLISHED]: {
      subject: 'أصبح Thread الخاص بك عامًا',
      preheader: 'يمكن للقرّاء فتحه الآن.',
      heading: 'Thread الخاص بك منشور',
      intro: 'نُشر «{value}» الآن على ClawAI. ويمكن لأي شخص لديه الرابط قراءته.',
      bodyLines: [
        'يمكنك مشاركته، ومعرفة عدد من قرأوه، أو إلغاء نشره في أي وقت من صفحة Threads الخاصة بك.',
      ],
      actionLabel: 'فتح Thread الخاص بي',
      fallbackNote: 'إذا لم يعمل الزر، يُرجى نسخ العنوان التالي ولصقه في متصفحك:',
      expiryNote: null,
      securityNote:
        'تصلك هذه الرسالة لأنك بدأت Thread على ClawAI. يمكنك إيقاف هذه الرسائل من إعدادات الإشعارات.',
    },
    [AuthEmailKind.THREAD_FAILED]: {
      subject: 'تعذّر إكمال Thread الخاص بك',
      preheader: 'أُفرج عن المبلغ المحجوز له. يمكنك المحاولة مرة أخرى.',
      heading: 'تعذّر إكمال Thread الخاص بك',
      intro: 'حدث خطأ أثناء كتابة Thread الخاص بك، وتعذّر إكماله.',
      bodyLines: [
        'أُفرج عن المبلغ المحجوز له، وتم إبلاغ فريقنا. يمكنك بدءه من جديد من صفحة Threads الخاصة بك.',
      ],
      actionLabel: 'الذهاب إلى Threads الخاصة بي',
      fallbackNote: 'إذا لم يعمل الزر، يُرجى نسخ العنوان التالي ولصقه في متصفحك:',
      expiryNote: null,
      securityNote:
        'تصلك هذه الرسالة لأنك بدأت Thread على ClawAI. يمكنك إيقاف هذه الرسائل من إعدادات الإشعارات.',
    },
    [AuthEmailKind.THREAD_COMMENTED]: {
      subject: 'تعليق جديد على Thread الخاص بك',
      preheader: 'انضم أحدهم إلى النقاش.',
      heading: 'تعليق جديد على Thread الخاص بك',
      intro: 'علّق أحدهم على «{value}».',
      bodyLines: ['افتح Thread لقراءته والانضمام إلى النقاش.'],
      actionLabel: 'فتح Thread',
      fallbackNote: 'إذا لم يعمل الزر، يُرجى نسخ العنوان التالي ولصقه في متصفحك:',
      expiryNote: null,
      securityNote:
        'تصلك هذه الرسالة لأنك شاركت في هذا Thread على ClawAI. يمكنك إيقاف هذه الرسائل من إعدادات الإشعارات.',
    },
    [AuthEmailKind.THREAD_COMMENT_REPLIED]: {
      subject: 'ردّ أحدهم على تعليقك',
      preheader: 'افتح المحادثة لقراءة الرد.',
      heading: 'ردّ أحدهم على تعليقك',
      intro: 'أُضيف ردّ على تعليقك في «{value}».',
      bodyLines: ['افتح Thread لقراءته والانضمام إلى النقاش.'],
      actionLabel: 'فتح Thread',
      fallbackNote: 'إذا لم يعمل الزر، يُرجى نسخ العنوان التالي ولصقه في متصفحك:',
      expiryNote: null,
      securityNote:
        'تصلك هذه الرسالة لأنك شاركت في هذا Thread على ClawAI. يمكنك إيقاف هذه الرسائل من إعدادات الإشعارات.',
    },
    [AuthEmailKind.THREAD_MENTIONED]: {
      subject: 'تمت الإشارة إليك في تعليق',
      preheader: 'وضع أحدهم إشارة إليك في نقاش.',
      heading: 'تمت الإشارة إليك في تعليق',
      intro: 'تمت الإشارة إليك في تعليق على «{value}».',
      bodyLines: ['افتح Thread لقراءته والانضمام إلى النقاش.'],
      actionLabel: 'فتح Thread',
      fallbackNote: 'إذا لم يعمل الزر، يُرجى نسخ العنوان التالي ولصقه في متصفحك:',
      expiryNote: null,
      securityNote:
        'تصلك هذه الرسالة لأنك شاركت في هذا Thread على ClawAI. يمكنك إيقاف هذه الرسائل من إعدادات الإشعارات.',
    },
    [AuthEmailKind.THREAD_REACTED]: {
      subject: 'تلقّى Thread الخاص بك تفاعلًا',
      preheader: 'تفاعل أحد القرّاء مع Thread الخاص بك.',
      heading: 'تلقّى Thread الخاص بك تفاعلًا',
      intro: 'تفاعل أحد القرّاء مع «{value}».',
      bodyLines: ['افتح Thread لقراءته والانضمام إلى النقاش.'],
      actionLabel: 'فتح Thread',
      fallbackNote: 'إذا لم يعمل الزر، يُرجى نسخ العنوان التالي ولصقه في متصفحك:',
      expiryNote: null,
      securityNote:
        'تصلك هذه الرسالة لأنك شاركت في هذا Thread على ClawAI. يمكنك إيقاف هذه الرسائل من إعدادات الإشعارات.',
    },
    [AuthEmailKind.THREAD_COMMENT_REACTED]: {
      subject: 'أعجب أحدهم بتعليقك',
      preheader: 'تعليقك يحظى بالتقدير.',
      heading: 'أعجب أحدهم بتعليقك',
      intro: 'حصل تعليقك على «{value}» على إعجاب.',
      bodyLines: ['افتح Thread لقراءته والانضمام إلى النقاش.'],
      actionLabel: 'فتح Thread',
      fallbackNote: 'إذا لم يعمل الزر، يُرجى نسخ العنوان التالي ولصقه في متصفحك:',
      expiryNote: null,
      securityNote:
        'تصلك هذه الرسالة لأنك شاركت في هذا Thread على ClawAI. يمكنك إيقاف هذه الرسائل من إعدادات الإشعارات.',
    },
    [AuthEmailKind.THREAD_CHANGE_REQUESTED]: {
      subject: 'اقتُرح تعديل على Thread الخاص بك',
      preheader: 'راجع الاقتراح ثم اقبله أو ارفضه.',
      heading: 'اقتُرح تعديل على Thread الخاص بك',
      intro: 'اقترح أحد القرّاء تعديلًا على «{value}».',
      bodyLines: ['افتح Thread لقراءته والانضمام إلى النقاش.'],
      actionLabel: 'فتح Thread',
      fallbackNote: 'إذا لم يعمل الزر، يُرجى نسخ العنوان التالي ولصقه في متصفحك:',
      expiryNote: null,
      securityNote:
        'تصلك هذه الرسالة لأنك شاركت في هذا Thread على ClawAI. يمكنك إيقاف هذه الرسائل من إعدادات الإشعارات.',
    },
    [AuthEmailKind.THREAD_CHANGE_ACCEPTED]: {
      subject: 'تم قبول اقتراحك',
      preheader: 'سيطبّقه صاحب Thread عليه.',
      heading: 'تم قبول اقتراحك',
      intro: 'قبل صاحب «{value}» التعديل الذي اقترحته.',
      bodyLines: ['سنُعلمك عند تحديث Thread.'],
      actionLabel: 'عرض اقتراحاتي',
      fallbackNote: 'إذا لم يعمل الزر، يُرجى نسخ العنوان التالي ولصقه في متصفحك:',
      expiryNote: null,
      securityNote:
        'تصلك هذه الرسالة لأنك شاركت في هذا Thread على ClawAI. يمكنك إيقاف هذه الرسائل من إعدادات الإشعارات.',
    },
    [AuthEmailKind.THREAD_CHANGE_APPLIED]: {
      subject: 'اقتراحك أصبح الآن في Thread',
      preheader: 'تم تحديث Thread بفكرتك.',
      heading: 'تم تطبيق اقتراحك',
      intro: 'تم تحديث «{value}» بالتعديل الذي اقترحته.',
      bodyLines: ['شكرًا لمساهمتك في تحسينه. يظهر اسمك في صفحة Thread.'],
      actionLabel: 'فتح Thread',
      fallbackNote: 'إذا لم يعمل الزر، يُرجى نسخ العنوان التالي ولصقه في متصفحك:',
      expiryNote: null,
      securityNote:
        'تصلك هذه الرسالة لأنك شاركت في هذا Thread على ClawAI. يمكنك إيقاف هذه الرسائل من إعدادات الإشعارات.',
    },
    [AuthEmailKind.THREAD_CHANGE_DECLINED]: {
      subject: 'لم يُؤخذ باقتراحك',
      preheader: 'قرر صاحب Thread عدم تطبيقه.',
      heading: 'تم رفض اقتراحك',
      intro: 'قرر صاحب «{value}» عدم تطبيق التعديل الذي اقترحته.',
      bodyLines: ['يمكنك قراءة أي رد من صاحب Thread في صفحة اقتراحاتي.'],
      actionLabel: 'عرض اقتراحاتي',
      fallbackNote: 'إذا لم يعمل الزر، يُرجى نسخ العنوان التالي ولصقه في متصفحك:',
      expiryNote: null,
      securityNote:
        'تصلك هذه الرسالة لأنك شاركت في هذا Thread على ClawAI. يمكنك إيقاف هذه الرسائل من إعدادات الإشعارات.',
    },
    [AuthEmailKind.MCP_SERVER_APPROVED]: {
      subject: 'تمت الموافقة على خادم MCP الخاص بك',
      preheader: 'يمكنك استخدامه في المحادثة الآن.',
      heading: 'تمت الموافقة على خادم MCP الخاص بك',
      intro: 'وافق أحد المشرفين على «{value}».',
      bodyLines: [
        'أدواته متاحة الآن في محادثاتك. يمكنك إيقافه أو تغيير أذونات أدواته في أي وقت من صفحة خوادم MCP.',
      ],
      actionLabel: 'فتح خوادم MCP الخاصة بي',
      fallbackNote: 'إذا لم يعمل الزر، يُرجى نسخ العنوان التالي ولصقه في متصفحك:',
      expiryNote: null,
      securityNote:
        'تصلك هذه الرسالة لأنك أضفت خادم MCP على ClawAI. يمكنك إيقاف هذه الرسائل من إعدادات الإشعارات.',
    },
    [AuthEmailKind.MCP_SERVER_REJECTED]: {
      subject: 'لم تتم الموافقة على خادم MCP الخاص بك',
      preheader: 'افتح الصفحة لمعرفة السبب.',
      heading: 'لم تتم الموافقة على خادم MCP الخاص بك',
      intro: 'لم يوافق أحد المشرفين على «{value}».',
      bodyLines: ['افتح صفحة خوادم MCP لمعرفة السبب. يمكنك حذف الخادم وإضافة خادم مصحَّح.'],
      actionLabel: 'فتح خوادم MCP الخاصة بي',
      fallbackNote: 'إذا لم يعمل الزر، يُرجى نسخ العنوان التالي ولصقه في متصفحك:',
      expiryNote: null,
      securityNote:
        'تصلك هذه الرسالة لأنك أضفت خادم MCP على ClawAI. يمكنك إيقاف هذه الرسائل من إعدادات الإشعارات.',
    },
    [AuthEmailKind.HIGHLIGHTS_READY]: {
      subject: 'مقاطعك المميزة جاهزة',
      preheader: 'افتح Highlight Studio لمعاينتها وتنزيلها.',
      heading: 'مقاطعك المميزة جاهزة',
      intro: 'أنهى Highlight Studio معالجة مهمتك.',
      bodyLines: [
        'عاين مقاطعك، وعدّل عناوينها ووسومها، ثم نزّلها. تُحفظ المقاطع لمدة محدودة، لذا احفظ ما تريده منها.',
      ],
      actionLabel: 'فتح مقاطعي المميزة',
      fallbackNote: 'إذا لم يعمل الزر، يُرجى نسخ العنوان التالي ولصقه في متصفحك:',
      expiryNote: null,
      securityNote:
        'تصلك هذه الرسالة لأنك بدأت مهمة في Highlight Studio على ClawAI. يمكنك إيقاف هذه الرسائل من إعدادات الإشعارات.',
    },
    [AuthEmailKind.HIGHLIGHTS_FAILED]: {
      subject: 'لم تُنتج مهمتك أي مقطع',
      preheader: 'افتح المهمة لمعرفة ما حدث.',
      heading: 'لم يتم إنشاء أي مقطع',
      intro: 'تعذّر على Highlight Studio إنشاء مقاطع من الفيديو الخاص بك.',
      bodyLines: ['افتح المهمة لمعرفة السبب. يمكنك بدء مهمة جديدة بفيديو مختلف أو بإعدادات أخرى.'],
      actionLabel: 'فتح المهمة',
      fallbackNote: 'إذا لم يعمل الزر، يُرجى نسخ العنوان التالي ولصقه في متصفحك:',
      expiryNote: null,
      securityNote:
        'تصلك هذه الرسالة لأنك بدأت مهمة في Highlight Studio على ClawAI. يمكنك إيقاف هذه الرسائل من إعدادات الإشعارات.',
    },
    [AuthEmailKind.YOUTUBE_REAUTH_REQUIRED]: {
      subject: 'أعد ربط قناتك على YouTube',
      preheader: 'عمليات الرفع متوقفة مؤقتًا حتى تعيد الربط.',
      heading: 'يجب إعادة ربط قناتك على YouTube',
      intro: 'لم يعد بإمكان ClawAI الوصول إلى قناة YouTube المرتبطة بك.',
      bodyLines: [
        'عمليات الرفع المنتظرة لهذه القناة متوقفة مؤقتًا. أعد ربطها من Highlight Studio للمتابعة. لا يزال بإمكانك تنزيل مقاطعك.',
      ],
      actionLabel: 'إعادة ربط YouTube',
      fallbackNote: 'إذا لم يعمل الزر، يُرجى نسخ العنوان التالي ولصقه في متصفحك:',
      expiryNote: null,
      securityNote:
        'تصلك هذه الرسالة لأنك ربطت قناة YouTube بـ Highlight Studio على ClawAI. يمكنك إيقاف هذه الرسائل من إعدادات الإشعارات.',
    },
  },
};
