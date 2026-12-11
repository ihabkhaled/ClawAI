import { Locale } from '@/enums/locale.enum';
import type { WatchdogRowFlaggingTranslation } from '@/types/watchdog-row-flagging.types';

/** `adminWatchdog.rowFlagging.*` in all 13 locales. */
export const WATCHDOG_ROW_FLAGGING_TRANSLATIONS: Record<Locale, WatchdogRowFlaggingTranslation> = {
  [Locale.EN]: {
    switchLabel: 'Flag access to sensitive database columns',
    description:
      'Raises an alert when a Postgres query names a table or column such as password, token or card. Only the names are recorded, never the data in them. A change applies within a minute.',
    loading: 'Loading the setting…',
    loadFailed: 'Could not load the setting.',
    saved: 'Setting saved.',
    saveFailed: 'Could not save the setting.',
  },
  [Locale.AR]: {
    switchLabel: 'التنبيه عند الوصول إلى أعمدة حساسة في قاعدة البيانات',
    description:
      'يطلق تنبيهًا عندما يذكر استعلام Postgres جدولًا أو عمودًا مثل password أو token أو card. تُسجَّل الأسماء فقط، ولا تُسجَّل البيانات التي بداخلها أبدًا. يسري التغيير خلال دقيقة.',
    loading: 'جارٍ تحميل الإعداد…',
    loadFailed: 'تعذّر تحميل الإعداد.',
    saved: 'تم حفظ الإعداد.',
    saveFailed: 'تعذّر حفظ الإعداد.',
  },
  [Locale.FR]: {
    switchLabel: 'Signaler l’accès aux colonnes sensibles de la base de données',
    description:
      'Déclenche une alerte quand une requête Postgres nomme une table ou une colonne comme password, token ou card. Seuls les noms sont enregistrés, jamais leurs données. Un changement s’applique en moins d’une minute.',
    loading: 'Chargement du réglage…',
    loadFailed: 'Impossible de charger le réglage.',
    saved: 'Réglage enregistré.',
    saveFailed: 'Impossible d’enregistrer le réglage.',
  },
  [Locale.IT]: {
    switchLabel: 'Segnala l’accesso a colonne sensibili del database',
    description:
      'Genera un avviso quando una query Postgres nomina una tabella o una colonna come password, token o card. Vengono registrati solo i nomi, mai i dati che contengono. La modifica si applica entro un minuto.',
    loading: 'Caricamento dell’impostazione…',
    loadFailed: 'Impossibile caricare l’impostazione.',
    saved: 'Impostazione salvata.',
    saveFailed: 'Impossibile salvare l’impostazione.',
  },
  [Locale.DE]: {
    switchLabel: 'Zugriff auf sensible Datenbankspalten melden',
    description:
      'Löst eine Warnung aus, wenn eine Postgres-Abfrage eine Tabelle oder Spalte wie password, token oder card nennt. Nur die Namen werden gespeichert, niemals die Daten darin. Eine Änderung gilt innerhalb einer Minute.',
    loading: 'Einstellung wird geladen…',
    loadFailed: 'Die Einstellung konnte nicht geladen werden.',
    saved: 'Einstellung gespeichert.',
    saveFailed: 'Die Einstellung konnte nicht gespeichert werden.',
  },
  [Locale.ES]: {
    switchLabel: 'Avisar del acceso a columnas sensibles de la base de datos',
    description:
      'Genera una alerta cuando una consulta de Postgres nombra una tabla o columna como password, token o card. Solo se guardan los nombres, nunca los datos que contienen. Un cambio se aplica en menos de un minuto.',
    loading: 'Cargando el ajuste…',
    loadFailed: 'No se pudo cargar el ajuste.',
    saved: 'Ajuste guardado.',
    saveFailed: 'No se pudo guardar el ajuste.',
  },
  [Locale.RU]: {
    switchLabel: 'Сообщать о доступе к чувствительным столбцам базы данных',
    description:
      'Создаёт предупреждение, когда запрос Postgres называет таблицу или столбец вроде password, token или card. Записываются только имена, но не сами данные. Изменение вступает в силу в течение минуты.',
    loading: 'Загрузка настройки…',
    loadFailed: 'Не удалось загрузить настройку.',
    saved: 'Настройка сохранена.',
    saveFailed: 'Не удалось сохранить настройку.',
  },
  [Locale.PT]: {
    switchLabel: 'Assinalar acessos a colunas sensíveis da base de dados',
    description:
      'Gera um alerta quando uma consulta Postgres menciona uma tabela ou coluna como password, token ou card. Apenas os nomes são registados, nunca os dados. Uma alteração aplica-se em menos de um minuto.',
    loading: 'A carregar a definição…',
    loadFailed: 'Não foi possível carregar a definição.',
    saved: 'Definição guardada.',
    saveFailed: 'Não foi possível guardar a definição.',
  },
  [Locale.HI]: {
    switchLabel: 'डेटाबेस के संवेदनशील कॉलम तक पहुँच पर चेतावनी दें',
    description:
      'जब कोई Postgres क्वेरी password, token या card जैसी तालिका या कॉलम का नाम लेती है, तो चेतावनी बनती है। केवल नाम दर्ज होते हैं, उनके अंदर का डेटा कभी नहीं। बदलाव एक मिनट के भीतर लागू होता है।',
    loading: 'सेटिंग लोड हो रही है…',
    loadFailed: 'सेटिंग लोड नहीं हो सकी।',
    saved: 'सेटिंग सहेजी गई।',
    saveFailed: 'सेटिंग सहेजी नहीं जा सकी।',
  },
  [Locale.JA]: {
    switchLabel: 'データベースの機密カラムへのアクセスを通知する',
    description:
      'Postgres のクエリが password、token、card などのテーブル名やカラム名を指定するとアラートを出します。記録するのは名前だけで、中のデータは記録しません。変更は 1 分以内に反映されます。',
    loading: '設定を読み込んでいます…',
    loadFailed: '設定を読み込めませんでした。',
    saved: '設定を保存しました。',
    saveFailed: '設定を保存できませんでした。',
  },
  [Locale.TH]: {
    switchLabel: 'แจ้งเตือนเมื่อมีการเข้าถึงคอลัมน์ฐานข้อมูลที่ละเอียดอ่อน',
    description:
      'แจ้งเตือนเมื่อคำสั่ง Postgres เอ่ยชื่อตารางหรือคอลัมน์ เช่น password, token หรือ card ระบบบันทึกเฉพาะชื่อ ไม่บันทึกข้อมูลข้างใน การเปลี่ยนแปลงมีผลภายในหนึ่งนาที',
    loading: 'กำลังโหลดการตั้งค่า…',
    loadFailed: 'โหลดการตั้งค่าไม่ได้',
    saved: 'บันทึกการตั้งค่าแล้ว',
    saveFailed: 'บันทึกการตั้งค่าไม่ได้',
  },
  [Locale.FA]: {
    switchLabel: 'هشدار هنگام دسترسی به ستون‌های حساس پایگاه داده',
    description:
      'وقتی یک پرس‌وجوی Postgres نام جدول یا ستونی مانند password، token یا card را بیاورد، هشدار می‌دهد. فقط نام‌ها ثبت می‌شوند و هرگز داده‌های داخل آن‌ها. تغییر ظرف یک دقیقه اعمال می‌شود.',
    loading: 'در حال بارگذاری تنظیم…',
    loadFailed: 'تنظیم بارگذاری نشد.',
    saved: 'تنظیم ذخیره شد.',
    saveFailed: 'تنظیم ذخیره نشد.',
  },
  [Locale.ZH]: {
    switchLabel: '标记对敏感数据库列的访问',
    description:
      '当 Postgres 查询提到 password、token 或 card 等表名或列名时发出告警。只记录名称，绝不记录其中的数据。更改会在一分钟内生效。',
    loading: '正在加载设置…',
    loadFailed: '无法加载设置。',
    saved: '设置已保存。',
    saveFailed: '无法保存设置。',
  },
};
