import { Locale } from '@/enums/locale.enum';
import type { AbuseDefenseLocaleTranslation } from '@/types/abuse-defense-i18n.types';

/**
 * Abuse-defence copy (ADR-233, 2026-11-28): the admin "Abuse protection" page, the abuse history in
 * the user detail dialog, the sidebar label, and the sign-up refusal for a banned device
 * (403 SIGNUP_UNAVAILABLE). The refusal names no reason and no device (rule 43). Kept apart from
 * anti-abuse-translations.ts, which owns the sign-up protection copy. Save, saved, loading and
 * range-error wording is shared with that page through the `adminSecurity.*` keys.
 */
export const ABUSE_DEFENSE_TRANSLATIONS: Record<Locale, AbuseDefenseLocaleTranslation> = {
  [Locale.EN]: {
    navigationLabel: 'Abuse protection',
    signupUnavailable: {
      title: "We couldn't create your account",
      description:
        "Sign-up isn't available for this request. If you already have an account, sign in. Otherwise contact support and quote the reference below.",
    },
    admin: {
      title: 'Abuse protection',
      description:
        'What happens to a signed-in account that hammers the service, probes pages it may not use or scans other sites. It is suspended for a short, growing time, and an administrator can lift it at any moment.',
      groups: {
        switchTitle: 'Automatic suspension',
        switchDescription:
          'The master switch. While it is off, abuse is still recorded but nobody is suspended.',
        triggersTitle: 'What counts as abuse',
        triggersDescription:
          'Counted per account inside a fixed window. The defaults are far above what a normal heavy user reaches.',
        suspensionsTitle: 'How long a suspension lasts',
        suspensionsDescription:
          'Each repeat suspension moves one step up. It is never permanent: only an administrator bans for good.',
        retentionTitle: 'Records',
        retentionDescription: 'How long the recorded signals are kept.',
      },
      fields: {
        enabled: 'Suspend abusive accounts automatically',
        enabledOn: 'On: an account that crosses a threshold is suspended.',
        enabledOff: 'Off: abuse is recorded and nobody is suspended.',
        windowMinutes: 'Counting window (minutes)',
        windowMinutesHelp: 'Signals are added up inside this window, then counting starts again.',
        rateLimitTrips: 'Rate-limit refusals',
        rateLimitTripsHelp: 'Requests refused for coming too fast while signed in, in one window.',
        forbiddenProbes: 'Forbidden-page attempts',
        forbiddenProbesHelp:
          'Requests for pages or actions the account has no permission for, in one window.',
        ssrfRefusals: 'Blocked internal-address requests',
        ssrfRefusalsHelp:
          'Requests to private or internal addresses that a service refused, in one window. One is a typo, ten is a scan.',
        firstSuspensionMinutes: 'First suspension (minutes)',
        secondSuspensionMinutes: 'Second suspension (minutes)',
        thirdSuspensionMinutes: 'Third and later suspensions (minutes)',
        escalationWindowDays: 'Repeat window (days)',
        escalationWindowDaysHelp:
          'A suspension older than this, or one an administrator lifted, no longer counts toward the next step.',
        signalRetentionDays: 'Keep records for (days)',
        signalRetentionDaysHelp: 'Older records are deleted automatically. 0 keeps them for ever.',
        defaultAndRange: 'Default {value}. Allowed: {min} to {max}.',
      },
      history: {
        title: 'Abuse history',
        loading: 'Loading abuse history…',
        loadFailed: 'The abuse history could not be loaded.',
        empty: 'Nothing recorded: no automatic suspensions or abuse signals for this account.',
        switchedOff: 'Automatic suspension is switched off for the whole platform.',
        suspensionsTitle: 'Automatic suspensions',
        noSuspensions: 'Never suspended automatically.',
        signalsTitle: 'Recent signals',
        noSignals: 'No signals recorded.',
        step: 'Step {level}',
        active: 'Active',
        lifted: 'Lifted',
        served: 'Served',
        period: 'From {start} to {end}',
        liftedOn: 'Lifted {date}',
        liftedOnBy: 'Lifted {date} by {user}',
        evidenceItem: '{signal}: {count}',
        counted: 'Counts',
        flagOnly: 'Flag only',
        signalDetail: 'Count {count} · {source} · {date}',
        bannedDeviceSignins: 'Sign-ins on a banned device: {count}',
        tokenReuseEvents: 'Replayed sign-in tokens: {count}',
        codes: {
          RATE_LIMIT_TRIPPED: 'Rate limit hit',
          FORBIDDEN_PROBE: 'Forbidden page',
          SSRF_REFUSED: 'Internal address blocked',
          TOKEN_REUSE: 'Sign-in token replayed',
          BANNED_DEVICE_SIGNIN: 'Signed in on a banned device',
          ATTACK_BLOCK: 'Blocked after an attack',
        },
      },
    },
  },
  [Locale.AR]: {
    navigationLabel: 'الحماية من إساءة الاستخدام',
    signupUnavailable: {
      title: 'تعذّر إنشاء حسابك',
      description:
        'التسجيل غير متاح لهذا الطلب. إذا كان لديك حساب بالفعل، فسجّل الدخول. وإلا فتواصل مع الدعم واذكر المرجع الموضّح أدناه.',
    },
    admin: {
      title: 'الحماية من إساءة الاستخدام',
      description:
        'ما الذي يحدث لحساب مسجَّل الدخول يرهق الخدمة بكثرة الطلبات، أو يجرّب صفحات لا يحق له استخدامها، أو يفحص مواقع أخرى. يُعلَّق الحساب لمدة قصيرة تزداد تدريجيًا، ويمكن للمسؤول رفع التعليق في أي لحظة.',
      groups: {
        switchTitle: 'التعليق التلقائي',
        switchDescription: 'المفتاح الرئيسي. عند إيقافه تُسجَّل إساءة الاستخدام لكن لا يُعلَّق أي حساب.',
        triggersTitle: 'ما الذي يُعدّ إساءة استخدام',
        triggersDescription:
          'يُحتسب لكل حساب ضمن نافذة زمنية ثابتة. القيم الافتراضية أعلى بكثير مما يبلغه مستخدم نشيط عادي.',
        suspensionsTitle: 'مدة التعليق',
        suspensionsDescription:
          'كل تعليق متكرر ينتقل خطوة إلى الأعلى. لا يكون التعليق دائمًا أبدًا: الحظر النهائي من اختصاص المسؤول وحده.',
        retentionTitle: 'السجلات',
        retentionDescription: 'المدة التي تُحفظ فيها الإشارات المسجَّلة.',
      },
      fields: {
        enabled: 'تعليق الحسابات المسيئة تلقائيًا',
        enabledOn: 'مفعّل: يُعلَّق الحساب الذي يتجاوز الحد.',
        enabledOff: 'متوقف: تُسجَّل إساءة الاستخدام ولا يُعلَّق أحد.',
        windowMinutes: 'نافذة الاحتساب (بالدقائق)',
        windowMinutesHelp: 'تُجمع الإشارات داخل هذه النافذة ثم يبدأ الاحتساب من جديد.',
        rateLimitTrips: 'رفض الطلبات بسبب السرعة',
        rateLimitTripsHelp: 'طلبات رُفضت لأنها جاءت بسرعة كبيرة أثناء تسجيل الدخول، في نافذة واحدة.',
        forbiddenProbes: 'محاولات الوصول إلى صفحات محظورة',
        forbiddenProbesHelp: 'طلبات لصفحات أو إجراءات لا يملك الحساب صلاحيتها، في نافذة واحدة.',
        ssrfRefusals: 'طلبات عناوين داخلية محظورة',
        ssrfRefusalsHelp:
          'طلبات إلى عناوين خاصة أو داخلية رفضتها إحدى الخدمات، في نافذة واحدة. الواحد خطأ مطبعي، والعشرة فحص.',
        firstSuspensionMinutes: 'التعليق الأول (بالدقائق)',
        secondSuspensionMinutes: 'التعليق الثاني (بالدقائق)',
        thirdSuspensionMinutes: 'التعليق الثالث وما بعده (بالدقائق)',
        escalationWindowDays: 'نافذة التكرار (بالأيام)',
        escalationWindowDaysHelp:
          'التعليق الأقدم من هذه المدة، أو الذي رفعه مسؤول، لا يُحتسب بعد الآن في الخطوة التالية.',
        signalRetentionDays: 'مدة الاحتفاظ بالسجلات (بالأيام)',
        signalRetentionDaysHelp: 'تُحذف السجلات الأقدم تلقائيًا. القيمة 0 تحتفظ بها إلى الأبد.',
        defaultAndRange: 'الافتراضي {value}. المسموح: من {min} إلى {max}.',
      },
      history: {
        title: 'سجل إساءة الاستخدام',
        loading: 'جارٍ تحميل سجل إساءة الاستخدام…',
        loadFailed: 'تعذّر تحميل سجل إساءة الاستخدام.',
        empty: 'لا شيء مسجَّل: لا توجد تعليقات تلقائية ولا إشارات إساءة استخدام لهذا الحساب.',
        switchedOff: 'التعليق التلقائي متوقف على مستوى المنصة كلها.',
        suspensionsTitle: 'التعليقات التلقائية',
        noSuspensions: 'لم يُعلَّق تلقائيًا من قبل.',
        signalsTitle: 'أحدث الإشارات',
        noSignals: 'لا توجد إشارات مسجَّلة.',
        step: 'الخطوة {level}',
        active: 'ساري',
        lifted: 'مرفوع',
        served: 'انتهى',
        period: 'من {start} إلى {end}',
        liftedOn: 'رُفع في {date}',
        liftedOnBy: 'رُفع في {date} بواسطة {user}',
        evidenceItem: '{signal}: {count}',
        counted: 'يُحتسب',
        flagOnly: 'تنبيه فقط',
        signalDetail: 'العدد {count} · {source} · {date}',
        bannedDeviceSignins: 'عمليات تسجيل الدخول من جهاز محظور: {count}',
        tokenReuseEvents: 'رموز تسجيل دخول أُعيد استخدامها: {count}',
        codes: {
          RATE_LIMIT_TRIPPED: 'تجاوز حد الطلبات',
          FORBIDDEN_PROBE: 'صفحة محظورة',
          SSRF_REFUSED: 'عنوان داخلي محظور',
          TOKEN_REUSE: 'إعادة استخدام رمز تسجيل الدخول',
          BANNED_DEVICE_SIGNIN: 'تسجيل دخول من جهاز محظور',
          ATTACK_BLOCK: 'حُظر بعد هجوم',
        },
      },
    },
  },
  [Locale.DE]: {
    navigationLabel: 'Missbrauchsschutz',
    signupUnavailable: {
      title: 'Wir konnten dein Konto nicht erstellen',
      description:
        'Die Registrierung ist für diese Anfrage nicht verfügbar. Wenn du bereits ein Konto hast, melde dich an. Andernfalls wende dich an den Support und nenne die Referenz unten.',
    },
    admin: {
      title: 'Missbrauchsschutz',
      description:
        'Was mit einem angemeldeten Konto passiert, das den Dienst überlastet, Seiten ansteuert, die es nicht nutzen darf, oder andere Seiten scannt. Es wird für eine kurze, wachsende Zeit gesperrt, und ein Administrator kann die Sperre jederzeit aufheben.',
      groups: {
        switchTitle: 'Automatische Sperre',
        switchDescription:
          'Der Hauptschalter. Solange er aus ist, wird Missbrauch weiter erfasst, aber niemand gesperrt.',
        triggersTitle: 'Was als Missbrauch zählt',
        triggersDescription:
          'Gezählt pro Konto in einem festen Zeitfenster. Die Standardwerte liegen weit über dem, was ein normaler Vielnutzer erreicht.',
        suspensionsTitle: 'Wie lange eine Sperre dauert',
        suspensionsDescription:
          'Jede wiederholte Sperre rückt eine Stufe weiter. Sie ist nie dauerhaft: Nur ein Administrator sperrt endgültig.',
        retentionTitle: 'Aufzeichnungen',
        retentionDescription: 'Wie lange die erfassten Signale aufbewahrt werden.',
      },
      fields: {
        enabled: 'Missbräuchliche Konten automatisch sperren',
        enabledOn: 'An: Ein Konto, das einen Schwellenwert überschreitet, wird gesperrt.',
        enabledOff: 'Aus: Missbrauch wird erfasst, niemand wird gesperrt.',
        windowMinutes: 'Zählfenster (Minuten)',
        windowMinutesHelp:
          'Signale werden in diesem Fenster addiert, dann beginnt das Zählen von vorn.',
        rateLimitTrips: 'Wegen Tempolimit abgewiesene Anfragen',
        rateLimitTripsHelp:
          'Anfragen, die im angemeldeten Zustand zu schnell kamen und abgewiesen wurden, pro Fenster.',
        forbiddenProbes: 'Versuche, gesperrte Seiten aufzurufen',
        forbiddenProbesHelp:
          'Anfragen nach Seiten oder Aktionen, für die das Konto keine Berechtigung hat, pro Fenster.',
        ssrfRefusals: 'Blockierte Anfragen an interne Adressen',
        ssrfRefusalsHelp:
          'Anfragen an private oder interne Adressen, die ein Dienst abgelehnt hat, pro Fenster. Eine ist ein Tippfehler, zehn sind ein Scan.',
        firstSuspensionMinutes: 'Erste Sperre (Minuten)',
        secondSuspensionMinutes: 'Zweite Sperre (Minuten)',
        thirdSuspensionMinutes: 'Dritte und weitere Sperren (Minuten)',
        escalationWindowDays: 'Wiederholungsfenster (Tage)',
        escalationWindowDaysHelp:
          'Eine ältere Sperre oder eine von einem Administrator aufgehobene zählt nicht mehr für die nächste Stufe.',
        signalRetentionDays: 'Aufzeichnungen aufbewahren (Tage)',
        signalRetentionDaysHelp:
          'Ältere Aufzeichnungen werden automatisch gelöscht. 0 behält sie für immer.',
        defaultAndRange: 'Standard {value}. Erlaubt: {min} bis {max}.',
      },
      history: {
        title: 'Missbrauchsverlauf',
        loading: 'Missbrauchsverlauf wird geladen…',
        loadFailed: 'Der Missbrauchsverlauf konnte nicht geladen werden.',
        empty:
          'Nichts erfasst: keine automatischen Sperren und keine Missbrauchssignale für dieses Konto.',
        switchedOff: 'Die automatische Sperre ist für die ganze Plattform ausgeschaltet.',
        suspensionsTitle: 'Automatische Sperren',
        noSuspensions: 'Noch nie automatisch gesperrt.',
        signalsTitle: 'Letzte Signale',
        noSignals: 'Keine Signale erfasst.',
        step: 'Stufe {level}',
        active: 'Aktiv',
        lifted: 'Aufgehoben',
        served: 'Abgelaufen',
        period: 'Von {start} bis {end}',
        liftedOn: 'Aufgehoben am {date}',
        liftedOnBy: 'Aufgehoben am {date} von {user}',
        evidenceItem: '{signal}: {count}',
        counted: 'Zählt',
        flagOnly: 'Nur Hinweis',
        signalDetail: 'Anzahl {count} · {source} · {date}',
        bannedDeviceSignins: 'Anmeldungen auf einem gesperrten Gerät: {count}',
        tokenReuseEvents: 'Erneut verwendete Anmelde-Tokens: {count}',
        codes: {
          RATE_LIMIT_TRIPPED: 'Tempolimit erreicht',
          FORBIDDEN_PROBE: 'Gesperrte Seite',
          SSRF_REFUSED: 'Interne Adresse blockiert',
          TOKEN_REUSE: 'Anmelde-Token erneut verwendet',
          BANNED_DEVICE_SIGNIN: 'Anmeldung auf gesperrtem Gerät',
          ATTACK_BLOCK: 'Nach einem Angriff gesperrt',
        },
      },
    },
  },
  [Locale.ES]: {
    navigationLabel: 'Protección contra abusos',
    signupUnavailable: {
      title: 'No pudimos crear tu cuenta',
      description:
        'El registro no está disponible para esta solicitud. Si ya tienes una cuenta, inicia sesión. Si no, contacta con soporte e indica la referencia de abajo.',
    },
    admin: {
      title: 'Protección contra abusos',
      description:
        'Qué ocurre con una cuenta con sesión iniciada que satura el servicio, sondea páginas que no puede usar o escanea otros sitios. Se suspende durante un tiempo breve y creciente, y un administrador puede levantar la suspensión en cualquier momento.',
      groups: {
        switchTitle: 'Suspensión automática',
        switchDescription:
          'El interruptor general. Mientras esté apagado, el abuso se sigue registrando, pero nadie es suspendido.',
        triggersTitle: 'Qué cuenta como abuso',
        triggersDescription:
          'Se cuenta por cuenta dentro de una ventana fija. Los valores predeterminados están muy por encima de lo que alcanza un usuario intensivo normal.',
        suspensionsTitle: 'Cuánto dura una suspensión',
        suspensionsDescription:
          'Cada suspensión repetida sube un escalón. Nunca es permanente: solo un administrador bloquea para siempre.',
        retentionTitle: 'Registros',
        retentionDescription: 'Cuánto tiempo se conservan las señales registradas.',
      },
      fields: {
        enabled: 'Suspender automáticamente las cuentas abusivas',
        enabledOn: 'Activado: una cuenta que supera un umbral es suspendida.',
        enabledOff: 'Desactivado: el abuso se registra y nadie es suspendido.',
        windowMinutes: 'Ventana de recuento (minutos)',
        windowMinutesHelp:
          'Las señales se suman dentro de esta ventana y luego el recuento empieza de nuevo.',
        rateLimitTrips: 'Rechazos por límite de frecuencia',
        rateLimitTripsHelp:
          'Solicitudes rechazadas por llegar demasiado rápido con la sesión iniciada, en una ventana.',
        forbiddenProbes: 'Intentos de acceder a páginas prohibidas',
        forbiddenProbesHelp:
          'Solicitudes de páginas o acciones para las que la cuenta no tiene permiso, en una ventana.',
        ssrfRefusals: 'Solicitudes bloqueadas a direcciones internas',
        ssrfRefusalsHelp:
          'Solicitudes a direcciones privadas o internas que un servicio rechazó, en una ventana. Una es un error de tecleo, diez son un escaneo.',
        firstSuspensionMinutes: 'Primera suspensión (minutos)',
        secondSuspensionMinutes: 'Segunda suspensión (minutos)',
        thirdSuspensionMinutes: 'Tercera suspensión y siguientes (minutos)',
        escalationWindowDays: 'Ventana de repetición (días)',
        escalationWindowDaysHelp:
          'Una suspensión más antigua que esto, o una que levantó un administrador, ya no cuenta para el siguiente escalón.',
        signalRetentionDays: 'Conservar registros (días)',
        signalRetentionDaysHelp:
          'Los registros más antiguos se borran automáticamente. Con 0 se conservan para siempre.',
        defaultAndRange: 'Predeterminado {value}. Permitido: de {min} a {max}.',
      },
      history: {
        title: 'Historial de abusos',
        loading: 'Cargando el historial de abusos…',
        loadFailed: 'No se pudo cargar el historial de abusos.',
        empty:
          'Nada registrado: esta cuenta no tiene suspensiones automáticas ni señales de abuso.',
        switchedOff: 'La suspensión automática está desactivada en toda la plataforma.',
        suspensionsTitle: 'Suspensiones automáticas',
        noSuspensions: 'Nunca suspendida automáticamente.',
        signalsTitle: 'Señales recientes',
        noSignals: 'No hay señales registradas.',
        step: 'Escalón {level}',
        active: 'Activa',
        lifted: 'Levantada',
        served: 'Cumplida',
        period: 'Del {start} al {end}',
        liftedOn: 'Levantada el {date}',
        liftedOnBy: 'Levantada el {date} por {user}',
        evidenceItem: '{signal}: {count}',
        counted: 'Cuenta',
        flagOnly: 'Solo aviso',
        signalDetail: 'Recuento {count} · {source} · {date}',
        bannedDeviceSignins: 'Inicios de sesión en un dispositivo bloqueado: {count}',
        tokenReuseEvents: 'Tokens de inicio de sesión reutilizados: {count}',
        codes: {
          RATE_LIMIT_TRIPPED: 'Límite de frecuencia alcanzado',
          FORBIDDEN_PROBE: 'Página prohibida',
          SSRF_REFUSED: 'Dirección interna bloqueada',
          TOKEN_REUSE: 'Token de inicio de sesión reutilizado',
          BANNED_DEVICE_SIGNIN: 'Inicio de sesión en un dispositivo bloqueado',
          ATTACK_BLOCK: 'Bloqueado tras un ataque',
        },
      },
    },
  },
  [Locale.FA]: {
    navigationLabel: 'محافظت در برابر سوءاستفاده',
    signupUnavailable: {
      title: 'ساخت حساب شما ممکن نشد',
      description:
        'ثبت‌نام برای این درخواست در دسترس نیست. اگر از قبل حساب دارید، وارد شوید. در غیر این صورت با پشتیبانی تماس بگیرید و شناسهٔ مرجع زیر را بگویید.',
    },
    admin: {
      title: 'محافظت در برابر سوءاستفاده',
      description:
        'سرنوشت حسابی که وارد شده و به سرویس فشار می‌آورد، صفحه‌هایی را که اجازهٔ استفاده از آن‌ها را ندارد می‌آزماید یا سایت‌های دیگر را اسکن می‌کند. حساب برای مدتی کوتاه و فزاینده تعلیق می‌شود و مدیر در هر لحظه می‌تواند تعلیق را بردارد.',
      groups: {
        switchTitle: 'تعلیق خودکار',
        switchDescription:
          'کلید اصلی. وقتی خاموش است، سوءاستفاده همچنان ثبت می‌شود اما هیچ‌کس تعلیق نمی‌شود.',
        triggersTitle: 'چه چیزی سوءاستفاده شمرده می‌شود',
        triggersDescription:
          'برای هر حساب در یک بازهٔ ثابت شمرده می‌شود. مقدارهای پیش‌فرض بسیار بالاتر از چیزی است که یک کاربر پرمصرف عادی به آن می‌رسد.',
        suspensionsTitle: 'مدت هر تعلیق',
        suspensionsDescription:
          'هر تعلیق تکراری یک پله بالاتر می‌رود. هرگز دائمی نیست: فقط مدیر می‌تواند برای همیشه مسدود کند.',
        retentionTitle: 'سوابق',
        retentionDescription: 'مدت نگهداری سیگنال‌های ثبت‌شده.',
      },
      fields: {
        enabled: 'تعلیق خودکار حساب‌های سوءاستفاده‌گر',
        enabledOn: 'روشن: حسابی که از آستانه عبور کند تعلیق می‌شود.',
        enabledOff: 'خاموش: سوءاستفاده ثبت می‌شود و هیچ‌کس تعلیق نمی‌شود.',
        windowMinutes: 'بازهٔ شمارش (دقیقه)',
        windowMinutesHelp: 'سیگنال‌ها در این بازه جمع می‌شوند و سپس شمارش از نو آغاز می‌شود.',
        rateLimitTrips: 'ردهای ناشی از محدودیت نرخ',
        rateLimitTripsHelp:
          'درخواست‌هایی که در حالت واردشده به‌دلیل سرعت زیاد رد شدند، در یک بازه.',
        forbiddenProbes: 'تلاش برای ورود به صفحه‌های ممنوع',
        forbiddenProbesHelp:
          'درخواست برای صفحه‌ها یا کارهایی که حساب اجازهٔ آن را ندارد، در یک بازه.',
        ssrfRefusals: 'درخواست‌های مسدودشده به نشانی‌های داخلی',
        ssrfRefusalsHelp:
          'درخواست به نشانی‌های خصوصی یا داخلی که یک سرویس رد کرد، در یک بازه. یکی اشتباه تایپی است، ده‌تا اسکن.',
        firstSuspensionMinutes: 'تعلیق اول (دقیقه)',
        secondSuspensionMinutes: 'تعلیق دوم (دقیقه)',
        thirdSuspensionMinutes: 'تعلیق سوم و بعد از آن (دقیقه)',
        escalationWindowDays: 'بازهٔ تکرار (روز)',
        escalationWindowDaysHelp:
          'تعلیقی که از این مدت قدیمی‌تر باشد یا مدیر برداشته باشد، دیگر برای پلهٔ بعد حساب نمی‌شود.',
        signalRetentionDays: 'نگهداری سوابق (روز)',
        signalRetentionDaysHelp:
          'سوابق قدیمی‌تر خودکار حذف می‌شوند. صفر آن‌ها را برای همیشه نگه می‌دارد.',
        defaultAndRange: 'پیش‌فرض {value}. مجاز: از {min} تا {max}.',
      },
      history: {
        title: 'سابقهٔ سوءاستفاده',
        loading: 'در حال بارگذاری سابقهٔ سوءاستفاده…',
        loadFailed: 'سابقهٔ سوءاستفاده بارگذاری نشد.',
        empty: 'چیزی ثبت نشده: این حساب تعلیق خودکار یا سیگنال سوءاستفاده ندارد.',
        switchedOff: 'تعلیق خودکار در کل پلتفرم خاموش است.',
        suspensionsTitle: 'تعلیق‌های خودکار',
        noSuspensions: 'هرگز به‌صورت خودکار تعلیق نشده است.',
        signalsTitle: 'سیگنال‌های اخیر',
        noSignals: 'سیگنالی ثبت نشده است.',
        step: 'پلهٔ {level}',
        active: 'فعال',
        lifted: 'برداشته‌شده',
        served: 'سپری‌شده',
        period: 'از {start} تا {end}',
        liftedOn: 'برداشته شد در {date}',
        liftedOnBy: 'برداشته شد در {date} توسط {user}',
        evidenceItem: '{signal}: {count} بار',
        counted: 'حساب می‌شود',
        flagOnly: 'فقط هشدار',
        signalDetail: 'تعداد {count} · {source} · {date}',
        bannedDeviceSignins: 'ورود از دستگاه مسدودشده: {count}',
        tokenReuseEvents: 'توکن‌های ورودِ دوباره‌استفاده‌شده: {count}',
        codes: {
          RATE_LIMIT_TRIPPED: 'رسیدن به محدودیت نرخ',
          FORBIDDEN_PROBE: 'صفحهٔ ممنوع',
          SSRF_REFUSED: 'نشانی داخلی مسدود شد',
          TOKEN_REUSE: 'توکن ورود دوباره استفاده شد',
          BANNED_DEVICE_SIGNIN: 'ورود از دستگاه مسدودشده',
          ATTACK_BLOCK: 'مسدودشده پس از حمله',
        },
      },
    },
  },
  [Locale.FR]: {
    navigationLabel: 'Protection contre les abus',
    signupUnavailable: {
      title: "Nous n'avons pas pu créer votre compte",
      description:
        "L'inscription n'est pas disponible pour cette demande. Si vous avez déjà un compte, connectez-vous. Sinon, contactez le support en indiquant la référence ci-dessous.",
    },
    admin: {
      title: 'Protection contre les abus',
      description:
        "Ce qui arrive à un compte connecté qui sature le service, sonde des pages qu'il n'a pas le droit d'utiliser ou scanne d'autres sites. Il est suspendu pour une durée courte et croissante, et un administrateur peut lever la suspension à tout moment.",
      groups: {
        switchTitle: 'Suspension automatique',
        switchDescription:
          "L'interrupteur général. Tant qu'il est coupé, les abus sont toujours enregistrés mais personne n'est suspendu.",
        triggersTitle: 'Ce qui compte comme un abus',
        triggersDescription:
          "Compté par compte dans une fenêtre fixe. Les valeurs par défaut sont bien au-dessus de ce qu'atteint un gros utilisateur normal.",
        suspensionsTitle: "Durée d'une suspension",
        suspensionsDescription:
          "Chaque suspension répétée monte d'un cran. Elle n'est jamais définitive : seul un administrateur bannit pour de bon.",
        retentionTitle: 'Historique',
        retentionDescription: 'Combien de temps les signaux enregistrés sont conservés.',
      },
      fields: {
        enabled: 'Suspendre automatiquement les comptes abusifs',
        enabledOn: 'Activé : un compte qui dépasse un seuil est suspendu.',
        enabledOff: "Désactivé : les abus sont enregistrés et personne n'est suspendu.",
        windowMinutes: 'Fenêtre de comptage (minutes)',
        windowMinutesHelp:
          'Les signaux sont additionnés dans cette fenêtre, puis le comptage repart de zéro.',
        rateLimitTrips: 'Refus pour limite de débit',
        rateLimitTripsHelp:
          "Requêtes refusées parce qu'elles arrivaient trop vite, avec une session ouverte, dans une fenêtre.",
        forbiddenProbes: "Tentatives d'accès à des pages interdites",
        forbiddenProbesHelp:
          "Requêtes vers des pages ou des actions pour lesquelles le compte n'a pas l'autorisation, dans une fenêtre.",
        ssrfRefusals: 'Requêtes bloquées vers des adresses internes',
        ssrfRefusalsHelp:
          "Requêtes vers des adresses privées ou internes qu'un service a refusées, dans une fenêtre. Une est une faute de frappe, dix sont un scan.",
        firstSuspensionMinutes: 'Première suspension (minutes)',
        secondSuspensionMinutes: 'Deuxième suspension (minutes)',
        thirdSuspensionMinutes: 'Troisième suspension et suivantes (minutes)',
        escalationWindowDays: 'Fenêtre de récidive (jours)',
        escalationWindowDaysHelp:
          "Une suspension plus ancienne que cela, ou levée par un administrateur, ne compte plus pour l'échelon suivant.",
        signalRetentionDays: "Durée de conservation de l'historique (jours)",
        signalRetentionDaysHelp:
          'Les enregistrements plus anciens sont supprimés automatiquement. 0 les conserve pour toujours.',
        defaultAndRange: 'Par défaut {value}. Autorisé : de {min} à {max}.',
      },
      history: {
        title: 'Historique des abus',
        loading: "Chargement de l'historique des abus…",
        loadFailed: "L'historique des abus n'a pas pu être chargé.",
        empty: "Rien d'enregistré : aucune suspension automatique ni signal d'abus pour ce compte.",
        switchedOff: 'La suspension automatique est désactivée pour toute la plateforme.',
        suspensionsTitle: 'Suspensions automatiques',
        noSuspensions: 'Jamais suspendu automatiquement.',
        signalsTitle: 'Signaux récents',
        noSignals: 'Aucun signal enregistré.',
        step: 'Échelon {level}',
        active: 'En cours',
        lifted: 'Levée',
        served: 'Terminée',
        period: 'Du {start} au {end}',
        liftedOn: 'Levée le {date}',
        liftedOnBy: 'Levée le {date} par {user}',
        evidenceItem: '{signal} : {count}',
        counted: 'Compte',
        flagOnly: 'Alerte seulement',
        signalDetail: 'Nombre {count} · {source} · {date}',
        bannedDeviceSignins: 'Connexions depuis un appareil banni : {count}',
        tokenReuseEvents: 'Jetons de connexion rejoués : {count}',
        codes: {
          RATE_LIMIT_TRIPPED: 'Limite de débit atteinte',
          FORBIDDEN_PROBE: 'Page interdite',
          SSRF_REFUSED: 'Adresse interne bloquée',
          TOKEN_REUSE: 'Jeton de connexion rejoué',
          BANNED_DEVICE_SIGNIN: 'Connexion depuis un appareil banni',
          ATTACK_BLOCK: 'Bloqué après une attaque',
        },
      },
    },
  },
  [Locale.HI]: {
    navigationLabel: 'दुरुपयोग से सुरक्षा',
    signupUnavailable: {
      title: 'आपका खाता नहीं बनाया जा सका',
      description:
        'इस अनुरोध के लिए साइन-अप उपलब्ध नहीं है। अगर आपका पहले से खाता है, तो साइन इन करें। नहीं तो सहायता से संपर्क करें और नीचे दिया गया संदर्भ बताएँ।',
    },
    admin: {
      title: 'दुरुपयोग से सुरक्षा',
      description:
        'साइन इन किया हुआ खाता अगर सेवा पर बहुत ज़्यादा अनुरोध भेजता है, उन पेजों को टटोलता है जिनका वह उपयोग नहीं कर सकता, या दूसरी साइटें स्कैन करता है, तो क्या होता है। उसे थोड़े और बढ़ते समय के लिए निलंबित किया जाता है, और एडमिन कभी भी निलंबन हटा सकता है।',
      groups: {
        switchTitle: 'स्वचालित निलंबन',
        switchDescription:
          'मुख्य स्विच। बंद रहने पर दुरुपयोग फिर भी दर्ज होता है, पर किसी को निलंबित नहीं किया जाता।',
        triggersTitle: 'क्या दुरुपयोग माना जाता है',
        triggersDescription:
          'हर खाते के लिए एक तय अवधि के भीतर गिना जाता है। डिफ़ॉल्ट मान सामान्य भारी उपयोगकर्ता की पहुँच से कहीं ऊपर हैं।',
        suspensionsTitle: 'निलंबन कितने समय का होता है',
        suspensionsDescription:
          'हर दोहराया निलंबन एक सीढ़ी ऊपर जाता है। यह कभी स्थायी नहीं होता: हमेशा के लिए प्रतिबंध सिर्फ़ एडमिन लगाता है।',
        retentionTitle: 'रिकॉर्ड',
        retentionDescription: 'दर्ज किए गए संकेत कितने समय तक रखे जाते हैं।',
      },
      fields: {
        enabled: 'दुरुपयोग करने वाले खातों को अपने-आप निलंबित करें',
        enabledOn: 'चालू: सीमा पार करने वाला खाता निलंबित हो जाता है।',
        enabledOff: 'बंद: दुरुपयोग दर्ज होता है और किसी को निलंबित नहीं किया जाता।',
        windowMinutes: 'गिनती की अवधि (मिनट)',
        windowMinutesHelp: 'संकेत इसी अवधि में जोड़े जाते हैं, फिर गिनती दोबारा शुरू होती है।',
        rateLimitTrips: 'दर-सीमा के कारण अस्वीकार',
        rateLimitTripsHelp: 'साइन इन रहते हुए बहुत तेज़ी से आए और अस्वीकृत हुए अनुरोध, एक अवधि में।',
        forbiddenProbes: 'प्रतिबंधित पेज खोलने की कोशिशें',
        forbiddenProbesHelp: 'ऐसे पेज या कार्यों के अनुरोध जिनकी अनुमति खाते को नहीं है, एक अवधि में।',
        ssrfRefusals: 'आंतरिक पतों पर रोके गए अनुरोध',
        ssrfRefusalsHelp:
          'निजी या आंतरिक पतों पर भेजे गए वे अनुरोध जिन्हें किसी सेवा ने अस्वीकार किया, एक अवधि में। एक टाइपो है, दस स्कैन है।',
        firstSuspensionMinutes: 'पहला निलंबन (मिनट)',
        secondSuspensionMinutes: 'दूसरा निलंबन (मिनट)',
        thirdSuspensionMinutes: 'तीसरा और उसके बाद के निलंबन (मिनट)',
        escalationWindowDays: 'दोहराव की अवधि (दिन)',
        escalationWindowDaysHelp:
          'इससे पुराना निलंबन, या जिसे किसी एडमिन ने हटा दिया, अगली सीढ़ी के लिए नहीं गिना जाता।',
        signalRetentionDays: 'रिकॉर्ड रखने की अवधि (दिन)',
        signalRetentionDaysHelp: 'पुराने रिकॉर्ड अपने-आप मिटा दिए जाते हैं। 0 उन्हें हमेशा के लिए रखता है।',
        defaultAndRange: 'डिफ़ॉल्ट {value}। मान्य: {min} से {max} तक।',
      },
      history: {
        title: 'दुरुपयोग का इतिहास',
        loading: 'दुरुपयोग का इतिहास लोड हो रहा है…',
        loadFailed: 'दुरुपयोग का इतिहास लोड नहीं हो सका।',
        empty: 'कुछ दर्ज नहीं: इस खाते पर कोई स्वचालित निलंबन या दुरुपयोग का संकेत नहीं है।',
        switchedOff: 'पूरे प्लेटफ़ॉर्म पर स्वचालित निलंबन बंद है।',
        suspensionsTitle: 'स्वचालित निलंबन',
        noSuspensions: 'कभी अपने-आप निलंबित नहीं हुआ।',
        signalsTitle: 'हाल के संकेत',
        noSignals: 'कोई संकेत दर्ज नहीं।',
        step: 'सीढ़ी {level}',
        active: 'चालू',
        lifted: 'हटाया गया',
        served: 'पूरा हुआ',
        period: '{start} से {end} तक',
        liftedOn: '{date} को हटाया गया',
        liftedOnBy: '{date} को {user} द्वारा हटाया गया',
        evidenceItem: '{signal}: {count}',
        counted: 'गिना जाता है',
        flagOnly: 'सिर्फ़ चेतावनी',
        signalDetail: 'गिनती {count} · {source} · {date}',
        bannedDeviceSignins: 'प्रतिबंधित डिवाइस से साइन-इन: {count}',
        tokenReuseEvents: 'दोबारा इस्तेमाल हुए साइन-इन टोकन: {count}',
        codes: {
          RATE_LIMIT_TRIPPED: 'दर-सीमा पूरी हुई',
          FORBIDDEN_PROBE: 'प्रतिबंधित पेज',
          SSRF_REFUSED: 'आंतरिक पता रोका गया',
          TOKEN_REUSE: 'साइन-इन टोकन दोबारा इस्तेमाल हुआ',
          BANNED_DEVICE_SIGNIN: 'प्रतिबंधित डिवाइस से साइन-इन',
          ATTACK_BLOCK: 'हमले के बाद अवरुद्ध',
        },
      },
    },
  },
  [Locale.IT]: {
    navigationLabel: 'Protezione dagli abusi',
    signupUnavailable: {
      title: 'Non siamo riusciti a creare il tuo account',
      description:
        'La registrazione non è disponibile per questa richiesta. Se hai già un account, accedi. Altrimenti contatta il supporto e indica il riferimento qui sotto.',
    },
    admin: {
      title: 'Protezione dagli abusi',
      description:
        'Cosa succede a un account connesso che martella il servizio, sonda pagine che non può usare o scansiona altri siti. Viene sospeso per un tempo breve e crescente, e un amministratore può revocare la sospensione in qualsiasi momento.',
      groups: {
        switchTitle: 'Sospensione automatica',
        switchDescription:
          "L'interruttore generale. Finché è spento, gli abusi vengono comunque registrati ma nessuno viene sospeso.",
        triggersTitle: 'Cosa conta come abuso',
        triggersDescription:
          'Conteggiato per account in una finestra fissa. I valori predefiniti sono molto superiori a quelli che raggiunge un normale utente intensivo.',
        suspensionsTitle: 'Quanto dura una sospensione',
        suspensionsDescription:
          'Ogni sospensione ripetuta sale di un gradino. Non è mai permanente: solo un amministratore blocca per sempre.',
        retentionTitle: 'Registri',
        retentionDescription: 'Per quanto tempo vengono conservati i segnali registrati.',
      },
      fields: {
        enabled: 'Sospendi automaticamente gli account abusivi',
        enabledOn: 'Attivo: un account che supera una soglia viene sospeso.',
        enabledOff: 'Spento: gli abusi vengono registrati e nessuno viene sospeso.',
        windowMinutes: 'Finestra di conteggio (minuti)',
        windowMinutesHelp:
          'I segnali vengono sommati in questa finestra, poi il conteggio riparte.',
        rateLimitTrips: 'Rifiuti per limite di frequenza',
        rateLimitTripsHelp:
          'Richieste rifiutate perché troppo ravvicinate, fatte da connessi, in una finestra.',
        forbiddenProbes: 'Tentativi di accedere a pagine vietate',
        forbiddenProbesHelp:
          "Richieste di pagine o azioni per cui l'account non ha il permesso, in una finestra.",
        ssrfRefusals: 'Richieste bloccate verso indirizzi interni',
        ssrfRefusalsHelp:
          'Richieste verso indirizzi privati o interni rifiutate da un servizio, in una finestra. Una è un errore di battitura, dieci sono una scansione.',
        firstSuspensionMinutes: 'Prima sospensione (minuti)',
        secondSuspensionMinutes: 'Seconda sospensione (minuti)',
        thirdSuspensionMinutes: 'Terza sospensione e successive (minuti)',
        escalationWindowDays: 'Finestra di recidiva (giorni)',
        escalationWindowDaysHelp:
          'Una sospensione più vecchia di questo, o revocata da un amministratore, non conta più per il gradino successivo.',
        signalRetentionDays: 'Conserva i registri per (giorni)',
        signalRetentionDaysHelp:
          'I registri più vecchi vengono eliminati automaticamente. Con 0 si conservano per sempre.',
        defaultAndRange: 'Predefinito {value}. Consentito: da {min} a {max}.',
      },
      history: {
        title: 'Cronologia degli abusi',
        loading: 'Caricamento della cronologia degli abusi…',
        loadFailed: 'Impossibile caricare la cronologia degli abusi.',
        empty:
          'Nulla di registrato: nessuna sospensione automatica né segnale di abuso per questo account.',
        switchedOff: 'La sospensione automatica è disattivata per tutta la piattaforma.',
        suspensionsTitle: 'Sospensioni automatiche',
        noSuspensions: 'Mai sospeso automaticamente.',
        signalsTitle: 'Segnali recenti',
        noSignals: 'Nessun segnale registrato.',
        step: 'Gradino {level}',
        active: 'In corso',
        lifted: 'Revocata',
        served: 'Scontata',
        period: 'Dal {start} al {end}',
        liftedOn: 'Revocata il {date}',
        liftedOnBy: 'Revocata il {date} da {user}',
        evidenceItem: '{signal}: {count}',
        counted: 'Conta',
        flagOnly: 'Solo avviso',
        signalDetail: 'Conteggio {count} · {source} · {date}',
        bannedDeviceSignins: 'Accessi da un dispositivo bloccato: {count}',
        tokenReuseEvents: 'Token di accesso riutilizzati: {count}',
        codes: {
          RATE_LIMIT_TRIPPED: 'Limite di frequenza raggiunto',
          FORBIDDEN_PROBE: 'Pagina vietata',
          SSRF_REFUSED: 'Indirizzo interno bloccato',
          TOKEN_REUSE: 'Token di accesso riutilizzato',
          BANNED_DEVICE_SIGNIN: 'Accesso da un dispositivo bloccato',
          ATTACK_BLOCK: 'Bloccato dopo un attacco',
        },
      },
    },
  },
  [Locale.JA]: {
    navigationLabel: '不正利用対策',
    signupUnavailable: {
      title: 'アカウントを作成できませんでした',
      description:
        'このリクエストでは登録をご利用いただけません。すでにアカウントをお持ちの場合はサインインしてください。それ以外の場合は、下の参照番号を添えてサポートまでご連絡ください。',
    },
    admin: {
      title: '不正利用対策',
      description:
        'サインイン中のアカウントがサービスに過度な負荷をかけたり、使用できないページを探ったり、他のサイトをスキャンしたりした場合の扱いを設定します。アカウントは短く、段階的に長くなる期間で停止され、管理者はいつでも解除できます。',
      groups: {
        switchTitle: '自動停止',
        switchDescription:
          'マスタースイッチです。オフの間も不正は記録されますが、誰も停止されません。',
        triggersTitle: '不正とみなす条件',
        triggersDescription:
          'アカウントごとに一定の期間内で数えます。初期値は、通常のヘビーユーザーが達する水準をはるかに上回っています。',
        suspensionsTitle: '停止の長さ',
        suspensionsDescription:
          '繰り返すたびに 1 段階ずつ長くなります。永久停止にはなりません。永久的な利用禁止は管理者だけが行います。',
        retentionTitle: '記録',
        retentionDescription: '記録されたシグナルを保管する期間です。',
      },
      fields: {
        enabled: '不正なアカウントを自動で停止する',
        enabledOn: 'オン: しきい値を超えたアカウントを停止します。',
        enabledOff: 'オフ: 不正を記録し、誰も停止しません。',
        windowMinutes: '集計期間（分）',
        windowMinutesHelp: 'シグナルはこの期間内で合算され、その後は最初から数え直します。',
        rateLimitTrips: 'レート制限による拒否',
        rateLimitTripsHelp: 'サインイン中にリクエストが速すぎて拒否された回数（1 期間あたり）。',
        forbiddenProbes: '禁止ページへのアクセス試行',
        forbiddenProbesHelp: 'アカウントに権限のないページや操作へのリクエスト数（1 期間あたり）。',
        ssrfRefusals: '内部アドレスへのブロックされたリクエスト',
        ssrfRefusalsHelp:
          'プライベートまたは内部アドレスへのリクエストのうち、サービスが拒否したもの（1 期間あたり）。1 件は入力ミス、10 件はスキャンです。',
        firstSuspensionMinutes: '1 回目の停止（分）',
        secondSuspensionMinutes: '2 回目の停止（分）',
        thirdSuspensionMinutes: '3 回目以降の停止（分）',
        escalationWindowDays: '再発の判定期間（日）',
        escalationWindowDaysHelp:
          'この期間より古い停止や、管理者が解除した停止は、次の段階の判定に含まれません。',
        signalRetentionDays: '記録の保管期間（日）',
        signalRetentionDaysHelp: '古い記録は自動的に削除されます。0 にすると無期限で保管します。',
        defaultAndRange: '初期値 {value}。指定可能: {min} 〜 {max}。',
      },
      history: {
        title: '不正利用の履歴',
        loading: '不正利用の履歴を読み込んでいます…',
        loadFailed: '不正利用の履歴を読み込めませんでした。',
        empty: '記録なし: このアカウントには自動停止も不正のシグナルもありません。',
        switchedOff: '自動停止はプラットフォーム全体でオフになっています。',
        suspensionsTitle: '自動停止',
        noSuspensions: '自動停止されたことはありません。',
        signalsTitle: '最近のシグナル',
        noSignals: '記録されたシグナルはありません。',
        step: '第 {level} 段階',
        active: '有効',
        lifted: '解除済み',
        served: '期間満了',
        period: '{start} 〜 {end}',
        liftedOn: '{date} に解除',
        liftedOnBy: '{date} に {user} が解除',
        evidenceItem: '{signal}: {count} 件',
        counted: '停止の対象',
        flagOnly: '通知のみ',
        signalDetail: '件数 {count} · {source} · {date}',
        bannedDeviceSignins: '利用禁止デバイスからのサインイン: {count}',
        tokenReuseEvents: '再利用されたサインイントークン: {count}',
        codes: {
          RATE_LIMIT_TRIPPED: 'レート制限に到達',
          FORBIDDEN_PROBE: '禁止ページ',
          SSRF_REFUSED: '内部アドレスをブロック',
          TOKEN_REUSE: 'サインイントークンの再利用',
          BANNED_DEVICE_SIGNIN: '利用禁止デバイスからのサインイン',
          ATTACK_BLOCK: '攻撃を受けてブロック',
        },
      },
    },
  },
  [Locale.PT]: {
    navigationLabel: 'Proteção contra abusos',
    signupUnavailable: {
      title: 'Não foi possível criar sua conta',
      description:
        'O cadastro não está disponível para esta solicitação. Se você já tem uma conta, entre nela. Caso contrário, fale com o suporte e informe a referência abaixo.',
    },
    admin: {
      title: 'Proteção contra abusos',
      description:
        'O que acontece com uma conta conectada que sobrecarrega o serviço, sonda páginas que não pode usar ou varre outros sites. Ela é suspensa por um tempo curto e crescente, e um administrador pode retirar a suspensão a qualquer momento.',
      groups: {
        switchTitle: 'Suspensão automática',
        switchDescription:
          'A chave geral. Enquanto estiver desligada, o abuso continua sendo registrado, mas ninguém é suspenso.',
        triggersTitle: 'O que conta como abuso',
        triggersDescription:
          'Contado por conta em uma janela fixa. Os valores padrão ficam muito acima do que um usuário intenso normal alcança.',
        suspensionsTitle: 'Quanto dura uma suspensão',
        suspensionsDescription:
          'Cada suspensão repetida sobe um degrau. Ela nunca é permanente: só um administrador bane para sempre.',
        retentionTitle: 'Registros',
        retentionDescription: 'Por quanto tempo os sinais registrados são mantidos.',
      },
      fields: {
        enabled: 'Suspender contas abusivas automaticamente',
        enabledOn: 'Ligado: uma conta que ultrapassa um limite é suspensa.',
        enabledOff: 'Desligado: o abuso é registrado e ninguém é suspenso.',
        windowMinutes: 'Janela de contagem (minutos)',
        windowMinutesHelp: 'Os sinais são somados nesta janela e depois a contagem recomeça.',
        rateLimitTrips: 'Recusas por limite de taxa',
        rateLimitTripsHelp:
          'Solicitações recusadas por chegarem rápido demais com a sessão iniciada, em uma janela.',
        forbiddenProbes: 'Tentativas de acessar páginas proibidas',
        forbiddenProbesHelp:
          'Solicitações de páginas ou ações para as quais a conta não tem permissão, em uma janela.',
        ssrfRefusals: 'Solicitações bloqueadas a endereços internos',
        ssrfRefusalsHelp:
          'Solicitações a endereços privados ou internos que um serviço recusou, em uma janela. Uma é um erro de digitação, dez são uma varredura.',
        firstSuspensionMinutes: 'Primeira suspensão (minutos)',
        secondSuspensionMinutes: 'Segunda suspensão (minutos)',
        thirdSuspensionMinutes: 'Terceira suspensão e seguintes (minutos)',
        escalationWindowDays: 'Janela de reincidência (dias)',
        escalationWindowDaysHelp:
          'Uma suspensão mais antiga que isso, ou retirada por um administrador, deixa de contar para o degrau seguinte.',
        signalRetentionDays: 'Manter registros por (dias)',
        signalRetentionDaysHelp:
          'Registros mais antigos são apagados automaticamente. Com 0 eles são mantidos para sempre.',
        defaultAndRange: 'Padrão {value}. Permitido: de {min} a {max}.',
      },
      history: {
        title: 'Histórico de abusos',
        loading: 'Carregando o histórico de abusos…',
        loadFailed: 'Não foi possível carregar o histórico de abusos.',
        empty: 'Nada registrado: esta conta não tem suspensões automáticas nem sinais de abuso.',
        switchedOff: 'A suspensão automática está desligada em toda a plataforma.',
        suspensionsTitle: 'Suspensões automáticas',
        noSuspensions: 'Nunca foi suspensa automaticamente.',
        signalsTitle: 'Sinais recentes',
        noSignals: 'Nenhum sinal registrado.',
        step: 'Degrau {level}',
        active: 'Ativa',
        lifted: 'Retirada',
        served: 'Cumprida',
        period: 'De {start} a {end}',
        liftedOn: 'Retirada em {date}',
        liftedOnBy: 'Retirada em {date} por {user}',
        evidenceItem: '{signal}: {count}',
        counted: 'Conta',
        flagOnly: 'Só alerta',
        signalDetail: 'Contagem {count} · {source} · {date}',
        bannedDeviceSignins: 'Acessos em um dispositivo banido: {count}',
        tokenReuseEvents: 'Tokens de acesso reutilizados: {count}',
        codes: {
          RATE_LIMIT_TRIPPED: 'Limite de taxa atingido',
          FORBIDDEN_PROBE: 'Página proibida',
          SSRF_REFUSED: 'Endereço interno bloqueado',
          TOKEN_REUSE: 'Token de acesso reutilizado',
          BANNED_DEVICE_SIGNIN: 'Acesso em um dispositivo banido',
          ATTACK_BLOCK: 'Bloqueado após um ataque',
        },
      },
    },
  },
  [Locale.RU]: {
    navigationLabel: 'Защита от злоупотреблений',
    signupUnavailable: {
      title: 'Не удалось создать аккаунт',
      description:
        'Регистрация недоступна для этого запроса. Если у Вас уже есть аккаунт, войдите. Иначе обратитесь в поддержку и укажите номер запроса ниже.',
    },
    admin: {
      title: 'Защита от злоупотреблений',
      description:
        'Что происходит с вошедшим аккаунтом, который перегружает сервис, прощупывает страницы, которыми не вправе пользоваться, или сканирует чужие сайты. Он блокируется на короткое, постепенно растущее время, а администратор может снять блокировку в любой момент.',
      groups: {
        switchTitle: 'Автоматическая блокировка',
        switchDescription:
          'Главный переключатель. Пока он выключен, злоупотребления по-прежнему записываются, но никого не блокируют.',
        triggersTitle: 'Что считается злоупотреблением',
        triggersDescription:
          'Считается по каждому аккаунту в фиксированном окне. Значения по умолчанию намного выше того, что достигает обычный активный пользователь.',
        suspensionsTitle: 'Сколько длится блокировка',
        suspensionsDescription:
          'Каждая повторная блокировка поднимается на ступень выше. Она никогда не бывает постоянной: навсегда блокирует только администратор.',
        retentionTitle: 'Записи',
        retentionDescription: 'Как долго хранятся записанные сигналы.',
      },
      fields: {
        enabled: 'Автоматически блокировать злоупотребляющие аккаунты',
        enabledOn: 'Включено: аккаунт, превысивший порог, блокируется.',
        enabledOff: 'Выключено: злоупотребления записываются, никто не блокируется.',
        windowMinutes: 'Окно подсчёта (минуты)',
        windowMinutesHelp: 'Сигналы суммируются в этом окне, затем подсчёт начинается заново.',
        rateLimitTrips: 'Отказы по лимиту частоты',
        rateLimitTripsHelp:
          'Запросы, отклонённые за слишком высокую скорость при входе в аккаунт, за одно окно.',
        forbiddenProbes: 'Попытки открыть запрещённые страницы',
        forbiddenProbesHelp:
          'Запросы страниц или действий, на которые у аккаунта нет прав, за одно окно.',
        ssrfRefusals: 'Заблокированные запросы к внутренним адресам',
        ssrfRefusalsHelp:
          'Запросы к частным или внутренним адресам, которые отклонил сервис, за одно окно. Один — опечатка, десять — сканирование.',
        firstSuspensionMinutes: 'Первая блокировка (минуты)',
        secondSuspensionMinutes: 'Вторая блокировка (минуты)',
        thirdSuspensionMinutes: 'Третья и последующие блокировки (минуты)',
        escalationWindowDays: 'Окно повторов (дни)',
        escalationWindowDaysHelp:
          'Блокировка старше этого срока или снятая администратором больше не учитывается для следующей ступени.',
        signalRetentionDays: 'Хранить записи (дни)',
        signalRetentionDaysHelp:
          'Более старые записи удаляются автоматически. 0 — хранить бессрочно.',
        defaultAndRange: 'По умолчанию {value}. Допустимо: от {min} до {max}.',
      },
      history: {
        title: 'История злоупотреблений',
        loading: 'Загрузка истории злоупотреблений…',
        loadFailed: 'Не удалось загрузить историю злоупотреблений.',
        empty:
          'Ничего не записано: у этого аккаунта нет автоматических блокировок и сигналов злоупотреблений.',
        switchedOff: 'Автоматическая блокировка выключена для всей платформы.',
        suspensionsTitle: 'Автоматические блокировки',
        noSuspensions: 'Автоматически не блокировался.',
        signalsTitle: 'Последние сигналы',
        noSignals: 'Сигналов не записано.',
        step: 'Ступень {level}',
        active: 'Действует',
        lifted: 'Снята',
        served: 'Истекла',
        period: 'С {start} по {end}',
        liftedOn: 'Снята {date}',
        liftedOnBy: 'Снята {date}, администратор {user}',
        evidenceItem: '{signal}: {count}',
        counted: 'Учитывается',
        flagOnly: 'Только отметка',
        signalDetail: 'Счётчик {count} · {source} · {date}',
        bannedDeviceSignins: 'Входы с заблокированного устройства: {count}',
        tokenReuseEvents: 'Повторно использованные токены входа: {count}',
        codes: {
          RATE_LIMIT_TRIPPED: 'Достигнут лимит частоты',
          FORBIDDEN_PROBE: 'Запрещённая страница',
          SSRF_REFUSED: 'Внутренний адрес заблокирован',
          TOKEN_REUSE: 'Токен входа использован повторно',
          BANNED_DEVICE_SIGNIN: 'Вход с заблокированного устройства',
          ATTACK_BLOCK: 'Заблокирован после атаки',
        },
      },
    },
  },
  [Locale.TH]: {
    navigationLabel: 'การป้องกันการใช้งานในทางที่ผิด',
    signupUnavailable: {
      title: 'ไม่สามารถสร้างบัญชีของคุณได้',
      description:
        'การสมัครสมาชิกไม่พร้อมใช้งานสำหรับคำขอนี้ หากคุณมีบัญชีอยู่แล้ว ให้ลงชื่อเข้าใช้ มิฉะนั้นโปรดติดต่อฝ่ายสนับสนุนและแจ้งรหัสอ้างอิงด้านล่าง',
    },
    admin: {
      title: 'การป้องกันการใช้งานในทางที่ผิด',
      description:
        'สิ่งที่เกิดขึ้นกับบัญชีที่ลงชื่อเข้าใช้แล้วซึ่งส่งคำขอถี่เกินไป ลองเข้าหน้าที่ไม่มีสิทธิ์ใช้ หรือสแกนเว็บไซต์อื่น บัญชีจะถูกระงับเป็นเวลาสั้นๆ ที่เพิ่มขึ้นเรื่อยๆ และผู้ดูแลระบบยกเลิกการระงับได้ทุกเมื่อ',
      groups: {
        switchTitle: 'การระงับอัตโนมัติ',
        switchDescription: 'สวิตช์หลัก เมื่อปิดอยู่ ระบบยังบันทึกการใช้งานในทางที่ผิด แต่จะไม่ระงับบัญชีใดเลย',
        triggersTitle: 'อะไรนับเป็นการใช้งานในทางที่ผิด',
        triggersDescription: 'นับต่อบัญชีภายในช่วงเวลาคงที่ ค่าเริ่มต้นสูงกว่าที่ผู้ใช้งานหนักทั่วไปทำได้มาก',
        suspensionsTitle: 'ระยะเวลาของการระงับ',
        suspensionsDescription:
          'การระงับซ้ำแต่ละครั้งจะขยับขึ้นหนึ่งขั้น และไม่มีทางถาวร: มีเพียงผู้ดูแลระบบเท่านั้นที่แบนถาวรได้',
        retentionTitle: 'บันทึก',
        retentionDescription: 'ระยะเวลาที่เก็บสัญญาณที่บันทึกไว้',
      },
      fields: {
        enabled: 'ระงับบัญชีที่ใช้งานในทางที่ผิดโดยอัตโนมัติ',
        enabledOn: 'เปิด: บัญชีที่เกินเกณฑ์จะถูกระงับ',
        enabledOff: 'ปิด: บันทึกการใช้งานในทางที่ผิด แต่ไม่ระงับใคร',
        windowMinutes: 'ช่วงเวลานับ (นาที)',
        windowMinutesHelp: 'สัญญาณจะถูกรวมภายในช่วงเวลานี้ แล้วเริ่มนับใหม่',
        rateLimitTrips: 'การปฏิเสธเพราะเกินอัตราที่กำหนด',
        rateLimitTripsHelp: 'คำขอที่ถูกปฏิเสธเพราะส่งเร็วเกินไปขณะลงชื่อเข้าใช้อยู่ ต่อหนึ่งช่วงเวลา',
        forbiddenProbes: 'ความพยายามเข้าหน้าที่ถูกห้าม',
        forbiddenProbesHelp: 'คำขอหน้าหรือการกระทำที่บัญชีไม่มีสิทธิ์ ต่อหนึ่งช่วงเวลา',
        ssrfRefusals: 'คำขอไปยังที่อยู่ภายในที่ถูกบล็อก',
        ssrfRefusalsHelp:
          'คำขอไปยังที่อยู่ส่วนตัวหรือที่อยู่ภายในที่บริการปฏิเสธ ต่อหนึ่งช่วงเวลา หนึ่งครั้งคือพิมพ์ผิด สิบครั้งคือการสแกน',
        firstSuspensionMinutes: 'การระงับครั้งที่ 1 (นาที)',
        secondSuspensionMinutes: 'การระงับครั้งที่ 2 (นาที)',
        thirdSuspensionMinutes: 'การระงับครั้งที่ 3 เป็นต้นไป (นาที)',
        escalationWindowDays: 'ช่วงเวลานับการทำซ้ำ (วัน)',
        escalationWindowDaysHelp: 'การระงับที่เก่ากว่านี้ หรือที่ผู้ดูแลระบบยกเลิกแล้ว จะไม่นับรวมสำหรับขั้นถัดไป',
        signalRetentionDays: 'เก็บบันทึกไว้นาน (วัน)',
        signalRetentionDaysHelp: 'บันทึกที่เก่ากว่านี้จะถูกลบโดยอัตโนมัติ ใส่ 0 เพื่อเก็บไว้ตลอดไป',
        defaultAndRange: 'ค่าเริ่มต้น {value} ช่วงที่อนุญาต: {min} ถึง {max}',
      },
      history: {
        title: 'ประวัติการใช้งานในทางที่ผิด',
        loading: 'กำลังโหลดประวัติการใช้งานในทางที่ผิด…',
        loadFailed: 'โหลดประวัติการใช้งานในทางที่ผิดไม่ได้',
        empty: 'ไม่มีบันทึก: บัญชีนี้ไม่มีการระงับอัตโนมัติและไม่มีสัญญาณการใช้งานในทางที่ผิด',
        switchedOff: 'การระงับอัตโนมัติถูกปิดทั้งแพลตฟอร์ม',
        suspensionsTitle: 'การระงับอัตโนมัติ',
        noSuspensions: 'ไม่เคยถูกระงับโดยอัตโนมัติ',
        signalsTitle: 'สัญญาณล่าสุด',
        noSignals: 'ไม่มีสัญญาณที่บันทึกไว้',
        step: 'ขั้นที่ {level}',
        active: 'กำลังมีผล',
        lifted: 'ยกเลิกแล้ว',
        served: 'ครบกำหนดแล้ว',
        period: 'ตั้งแต่ {start} ถึง {end}',
        liftedOn: 'ยกเลิกเมื่อ {date}',
        liftedOnBy: 'ยกเลิกเมื่อ {date} โดย {user}',
        evidenceItem: '{signal}: {count} ครั้ง',
        counted: 'นับรวม',
        flagOnly: 'แจ้งเตือนเท่านั้น',
        signalDetail: 'จำนวน {count} · {source} · {date}',
        bannedDeviceSignins: 'การลงชื่อเข้าใช้จากอุปกรณ์ที่ถูกแบน: {count}',
        tokenReuseEvents: 'โทเค็นลงชื่อเข้าใช้ที่ถูกนำกลับมาใช้ซ้ำ: {count}',
        codes: {
          RATE_LIMIT_TRIPPED: 'ถึงขีดจำกัดอัตราคำขอ',
          FORBIDDEN_PROBE: 'หน้าที่ถูกห้าม',
          SSRF_REFUSED: 'บล็อกที่อยู่ภายใน',
          TOKEN_REUSE: 'โทเค็นลงชื่อเข้าใช้ถูกใช้ซ้ำ',
          BANNED_DEVICE_SIGNIN: 'ลงชื่อเข้าใช้จากอุปกรณ์ที่ถูกแบน',
          ATTACK_BLOCK: 'ถูกบล็อกหลังการโจมตี',
        },
      },
    },
  },
  [Locale.ZH]: {
    navigationLabel: '滥用防护',
    signupUnavailable: {
      title: '无法创建您的账户',
      description:
        '此请求无法注册。如果您已有账户，请直接登录；否则请联系客服，并提供下方的参考编号。',
    },
    admin: {
      title: '滥用防护',
      description:
        '已登录的账户如果对服务发起过量请求、探测无权使用的页面或扫描其他网站，会被自动暂停一段较短且逐步变长的时间，管理员可随时解除暂停。',
      groups: {
        switchTitle: '自动暂停',
        switchDescription: '总开关。关闭期间仍会记录滥用行为，但不会暂停任何人。',
        triggersTitle: '哪些行为算滥用',
        triggersDescription: '按账户在固定时间窗口内统计。默认值远高于普通重度用户所能达到的水平。',
        suspensionsTitle: '暂停时长',
        suspensionsDescription:
          '每次重复暂停都会升一级。暂停绝不会是永久的：只有管理员才能永久封禁。',
        retentionTitle: '记录',
        retentionDescription: '已记录的信号保留多久。',
      },
      fields: {
        enabled: '自动暂停滥用账户',
        enabledOn: '开启：超过阈值的账户会被暂停。',
        enabledOff: '关闭：只记录滥用行为，不暂停任何人。',
        windowMinutes: '统计窗口（分钟）',
        windowMinutesHelp: '信号在此窗口内累加，之后重新开始计数。',
        rateLimitTrips: '触发限流的拒绝次数',
        rateLimitTripsHelp: '登录状态下因请求过快而被拒绝的请求数，每个窗口。',
        forbiddenProbes: '访问禁止页面的尝试',
        forbiddenProbesHelp: '请求账户无权访问的页面或操作的次数，每个窗口。',
        ssrfRefusals: '被拦截的内部地址请求',
        ssrfRefusalsHelp:
          '指向私有或内部地址且被某项服务拒绝的请求数，每个窗口。一次是手误，十次就是扫描。',
        firstSuspensionMinutes: '第 1 次暂停（分钟）',
        secondSuspensionMinutes: '第 2 次暂停（分钟）',
        thirdSuspensionMinutes: '第 3 次及以后的暂停（分钟）',
        escalationWindowDays: '重复判定窗口（天）',
        escalationWindowDaysHelp: '早于此期限的暂停，或已被管理员解除的暂停，不再计入下一级。',
        signalRetentionDays: '记录保留时间（天）',
        signalRetentionDaysHelp: '更早的记录会自动删除。填 0 表示永久保留。',
        defaultAndRange: '默认 {value}。允许范围：{min} 至 {max}。',
      },
      history: {
        title: '滥用历史',
        loading: '正在加载滥用历史…',
        loadFailed: '无法加载滥用历史。',
        empty: '没有任何记录：该账户没有自动暂停，也没有滥用信号。',
        switchedOff: '整个平台已关闭自动暂停。',
        suspensionsTitle: '自动暂停',
        noSuspensions: '从未被自动暂停。',
        signalsTitle: '最近的信号',
        noSignals: '没有已记录的信号。',
        step: '第 {level} 级',
        active: '生效中',
        lifted: '已解除',
        served: '已期满',
        period: '自 {start} 至 {end}',
        liftedOn: '{date} 解除',
        liftedOnBy: '{date} 由 {user} 解除',
        evidenceItem: '{signal}：{count}',
        counted: '计入',
        flagOnly: '仅提示',
        signalDetail: '计数 {count} · {source} · {date}',
        bannedDeviceSignins: '在被封禁设备上的登录：{count}',
        tokenReuseEvents: '被重放的登录令牌：{count}',
        codes: {
          RATE_LIMIT_TRIPPED: '触发限流',
          FORBIDDEN_PROBE: '禁止页面',
          SSRF_REFUSED: '拦截内部地址',
          TOKEN_REUSE: '登录令牌被重放',
          BANNED_DEVICE_SIGNIN: '在被封禁设备上登录',
          ATTACK_BLOCK: '因攻击被封禁',
        },
      },
    },
  },
};
