import type { RegistrySettingTextDictionary } from '@/types/registry-settings-i18n.types';

/** thread-generation-service settings. One block per key; `en` is the server's own text. */
export const THREAD_GENERATION_SETTING_TEXT: RegistrySettingTextDictionary = {
  'thread-generation.ownerMaxRunning': {
    title: {
      en: 'Running generation jobs per user',
      ar: 'مهام التوليد قيد التشغيل لكل مستخدم',
      de: 'Laufende Generierungsaufträge pro Nutzer',
      es: 'Trabajos de generación en ejecución por usuario',
      fa: 'کارهای تولید در حال اجرا برای هر کاربر',
      fr: 'Tâches de génération en cours par utilisateur',
      hi: 'प्रति उपयोगकर्ता चल रहे जनरेशन जॉब',
      it: 'Job di generazione in esecuzione per utente',
      ja: 'ユーザーごとの実行中の生成ジョブ数',
      pt: 'Trabalhos de geração em execução por usuário',
      ru: 'Выполняемые задачи генерации на пользователя',
      th: 'จำนวนงานสร้างที่รันอยู่พร้อมกันต่อผู้ใช้',
      zh: '每位用户同时运行的生成任务数',
    },
    description: {
      en: "Most Thread generation jobs one user can have running at once. The rest of that user's jobs wait, so the worker slots stay free for other users. A higher value finishes one user's batch faster and leaves less for everyone else; a lower one never stops a job that is already running, it only makes that user's new jobs wait. Never more than half of a replica's slots (3).",
      ar: 'أكبر عدد من مهام توليد Thread يمكن لمستخدم واحد تشغيلها في الوقت نفسه. تنتظر بقية مهام ذلك المستخدم، فتبقى خانات العمال متاحة لبقية المستخدمين. القيمة الأعلى تُنهي دفعة مستخدم واحد أسرع وتترك أقل لغيره؛ أما الأقل فلا توقف مهمة قيد التشغيل بالفعل، بل تجعل مهامه الجديدة تنتظر فقط. لا تزيد أبدًا عن نصف خانات النسخة الواحدة (3).',
      de: 'Die höchste Zahl an Thread-Generierungsaufträgen, die ein Nutzer gleichzeitig laufen haben kann. Die übrigen Aufträge dieses Nutzers warten, damit die Worker-Plätze für andere Nutzer frei bleiben. Ein höherer Wert schließt den Stapel eines Nutzers schneller ab und lässt weniger für alle anderen; ein niedrigerer stoppt nie einen bereits laufenden Auftrag, er lässt nur die neuen Aufträge dieses Nutzers warten. Nie mehr als die Hälfte der Plätze eines Replikats (3).',
      es: 'El máximo de trabajos de generación de Thread que un usuario puede tener en ejecución a la vez. El resto de sus trabajos espera, así los puestos de trabajador quedan libres para otros usuarios. Un valor mayor termina antes el lote de un usuario y deja menos para los demás; uno menor nunca detiene un trabajo que ya se está ejecutando, solo hace esperar a los nuevos de ese usuario. Nunca más de la mitad de los puestos de una réplica (3).',
      fa: 'بیشترین تعداد کار تولید Thread که یک کاربر می‌تواند هم‌زمان در حال اجرا داشته باشد. بقیهٔ کارهای آن کاربر منتظر می‌مانند تا جایگاه‌های کارگر برای کاربران دیگر آزاد بماند. مقدار بالاتر دستهٔ یک کاربر را سریع‌تر تمام می‌کند و برای دیگران کمتر می‌گذارد؛ مقدار کمتر هرگز کاری را که از قبل در حال اجراست متوقف نمی‌کند و فقط کارهای جدید آن کاربر را منتظر نگه می‌دارد. هرگز بیشتر از نصف جایگاه‌های یک نسخه (3) نیست.',
      fr: 'Nombre maximal de tâches de génération de Thread qu’un utilisateur peut avoir en cours en même temps. Les autres tâches de cet utilisateur attendent, afin que les emplacements de worker restent libres pour les autres utilisateurs. Une valeur plus haute termine plus vite le lot d’un utilisateur et en laisse moins aux autres ; une valeur plus basse n’arrête jamais une tâche déjà en cours, elle fait seulement attendre les nouvelles tâches de cet utilisateur. Jamais plus de la moitié des emplacements d’un réplica (3).',
      hi: 'एक उपयोगकर्ता एक साथ अधिकतम कितने Thread जनरेशन जॉब चला सकता है। उस उपयोगकर्ता के बाकी जॉब इंतज़ार करते हैं, ताकि वर्कर स्लॉट दूसरे उपयोगकर्ताओं के लिए खाली रहें। ऊँचा मान एक उपयोगकर्ता का बैच जल्दी पूरा करता है और बाकी सबके लिए कम छोड़ता है; नीचा मान पहले से चल रहे किसी जॉब को कभी नहीं रोकता, केवल उस उपयोगकर्ता के नए जॉब को इंतज़ार कराता है। किसी रेप्लिका के स्लॉट के आधे (3) से अधिक कभी नहीं।',
      it: 'Il numero massimo di job di generazione di Thread che un utente può avere in esecuzione contemporaneamente. Gli altri job di quell’utente restano in attesa, così gli slot dei worker rimangono liberi per gli altri utenti. Un valore più alto completa prima il lotto di un utente e ne lascia meno a tutti gli altri; uno più basso non ferma mai un job già in esecuzione, fa solo attendere i nuovi job di quell’utente. Mai più della metà degli slot di una replica (3).',
      ja: '1 人のユーザーが同時に実行できる Thread 生成ジョブの最大数です。そのユーザーの残りのジョブは待機するため、ワーカースロットは他のユーザーのために空いたままになります。値を高くするとそのユーザーのバッチが早く終わりますが、他のユーザーに残る分が減ります。低くしても実行中のジョブは止まらず、そのユーザーの新しいジョブが待たされるだけです。1 レプリカのスロット数の半分（3）を超えることはありません。',
      pt: 'O máximo de trabalhos de geração de Thread que um usuário pode ter em execução ao mesmo tempo. Os demais trabalhos desse usuário esperam, de modo que os slots de worker continuam livres para outros usuários. Um valor maior termina mais rápido o lote de um usuário e deixa menos para todos os outros; um menor nunca interrompe um trabalho que já está em execução, apenas faz os novos trabalhos desse usuário esperarem. Nunca mais que a metade dos slots de uma réplica (3).',
      ru: 'Наибольшее число задач генерации Thread, которое один пользователь может выполнять одновременно. Остальные задачи этого пользователя ждут, чтобы слоты воркеров оставались свободными для других. Большее значение быстрее завершает пакет одного пользователя и оставляет меньше всем остальным; меньшее никогда не останавливает уже выполняющуюся задачу, а только заставляет ждать новые задачи этого пользователя. Не больше половины слотов реплики (3).',
      th: 'จำนวนงานสร้าง Thread สูงสุดที่ผู้ใช้หนึ่งคนรันพร้อมกันได้ งานที่เหลือของผู้ใช้คนนั้นจะรอ เพื่อให้ช่องทำงานของ worker ว่างสำหรับผู้ใช้คนอื่น ค่าที่สูงขึ้นทำให้ชุดงานของผู้ใช้คนหนึ่งเสร็จเร็วขึ้นแต่เหลือให้คนอื่นน้อยลง ค่าที่ต่ำลงจะไม่หยุดงานที่กำลังรันอยู่ เพียงทำให้งานใหม่ของผู้ใช้คนนั้นต้องรอ ไม่เกินครึ่งหนึ่งของช่องทำงานของเรพลิกาหนึ่งตัว (3)',
      zh: '单个用户可同时运行的 Thread 生成任务的最大数量。该用户其余的任务会等待，从而让 worker 槽位留给其他用户。数值越高，单个用户的批量任务完成得越快，留给其他人的就越少；数值越低，不会停止已在运行的任务，只会让该用户的新任务等待。绝不超过单个副本槽位数的一半（3）。',
    },
  },
};
