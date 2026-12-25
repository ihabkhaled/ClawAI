import type { RegistrySettingTextDictionary } from '@/types/registry-settings-i18n.types';

/** connector-service settings. One block per key; `en` is the server's own text. */
export const CONNECTOR_SETTING_TEXT: RegistrySettingTextDictionary = {
  'connector.ollamaCatalogMaxModels': {
    title: {
      en: 'Most models kept from Ollama Cloud',
      ar: 'أقصى عدد من النماذج المحتفظ بها من Ollama Cloud',
      de: 'Höchstzahl behaltener Modelle aus Ollama Cloud',
      es: 'Máximo de modelos conservados de Ollama Cloud',
      fa: 'بیشترین تعداد مدل نگه‌داشته‌شده از Ollama Cloud',
      fr: 'Nombre maximal de modèles conservés d’Ollama Cloud',
      hi: 'Ollama Cloud से रखे जाने वाले अधिकतम मॉडल',
      it: 'Numero massimo di modelli conservati da Ollama Cloud',
      ja: 'Ollama Cloud から保持するモデルの上限',
      pt: 'Máximo de modelos mantidos do Ollama Cloud',
      ru: 'Наибольшее число моделей из Ollama Cloud',
      th: 'จำนวนโมเดลสูงสุดที่เก็บจาก Ollama Cloud',
      zh: '从 Ollama Cloud 保留的模型上限',
    },
    description: {
      en: 'The most models one Ollama Cloud connector sync keeps, from the account list and the public catalogue together. Models above it are left out and the sync log says so. A higher number offers more models and makes each sync, and every screen that lists models, heavier. Applies to the next sync. 250 is the value syncs ran with.',
      ar: 'أكبر عدد من النماذج تحتفظ به مزامنة واحدة لموصل Ollama Cloud، من قائمة الحساب والفهرس العام معًا. تُترك النماذج الزائدة ويذكر ذلك سجل المزامنة. الرقم الأعلى يعرض نماذج أكثر ويجعل كل مزامنة وكل شاشة تعرض النماذج أثقل. يسري على المزامنة التالية. القيمة 250 هي ما كانت المزامنة تعمل به.',
      de: 'Die höchste Zahl an Modellen, die eine Synchronisierung eines Ollama-Cloud-Connectors behält, aus der Kontoliste und dem öffentlichen Katalog zusammen. Modelle darüber werden ausgelassen, und das Synchronisierungsprotokoll meldet es. Eine höhere Zahl bietet mehr Modelle und macht jede Synchronisierung und jede Modellliste schwerer. Gilt für die nächste Synchronisierung. 250 ist der bisherige Wert.',
      es: 'El máximo de modelos que conserva una sincronización de un conector de Ollama Cloud, entre la lista de la cuenta y el catálogo público. Los que sobran se dejan fuera y el registro de sincronización lo indica. Un número mayor ofrece más modelos y hace más pesada cada sincronización y cada pantalla que los lista. Se aplica a la siguiente sincronización. 250 es el valor usado hasta ahora.',
      fa: 'بیشترین تعداد مدلی که یک همگام‌سازی اتصال Ollama Cloud نگه می‌دارد، از فهرست حساب و کاتالوگ عمومی با هم. مدل‌های بیشتر کنار گذاشته می‌شوند و گزارش همگام‌سازی آن را می‌گوید. عدد بالاتر مدل‌های بیشتری ارائه می‌دهد و هر همگام‌سازی و هر صفحه فهرست مدل‌ها را سنگین‌تر می‌کند. برای همگام‌سازی بعدی اعمال می‌شود. مقدار 250 همان است که تاکنون به کار می‌رفت.',
      fr: 'Nombre maximal de modèles qu’une synchronisation d’un connecteur Ollama Cloud conserve, liste du compte et catalogue public réunis. Les modèles au-delà sont écartés et le journal de synchronisation le signale. Un nombre plus élevé propose plus de modèles et alourdit chaque synchronisation et chaque écran qui les liste. S’applique à la prochaine synchronisation. 250 est la valeur utilisée jusqu’ici.',
      hi: 'Ollama Cloud कनेक्टर का एक सिंक खाते की सूची और सार्वजनिक कैटलॉग को मिलाकर अधिकतम कितने मॉडल रखता है। इससे ऊपर के मॉडल छोड़ दिए जाते हैं और सिंक लॉग यह बताता है। ऊँची संख्या अधिक मॉडल देती है और हर सिंक तथा मॉडल सूची वाली हर स्क्रीन को भारी बनाती है। अगले सिंक से लागू होता है। 250 वह मान है जिस पर अब तक सिंक चलता था।',
      it: 'Il numero massimo di modelli che una sincronizzazione di un connettore Ollama Cloud conserva, tra elenco dell’account e catalogo pubblico. Quelli in più vengono esclusi e il registro di sincronizzazione lo segnala. Un numero più alto offre più modelli e appesantisce ogni sincronizzazione e ogni schermata che li elenca. Si applica alla prossima sincronizzazione. 250 è il valore usato finora.',
      ja: 'Ollama Cloud コネクタの 1 回の同期で、アカウントの一覧と公開カタログを合わせて保持するモデルの上限です。超えた分は除外され、同期ログに記録されます。数値を上げると提供できるモデルが増えますが、同期とモデルを一覧表示する画面が重くなります。次回の同期から適用されます。250 はこれまでの値です。',
      pt: 'O máximo de modelos que uma sincronização de um conector do Ollama Cloud mantém, somando a lista da conta e o catálogo público. Os que passam disso ficam de fora e o log da sincronização avisa. Um número maior oferece mais modelos e deixa cada sincronização e cada tela que os lista mais pesada. Vale para a próxima sincronização. 250 é o valor usado até agora.',
      ru: 'Наибольшее число моделей, которое сохраняет одна синхронизация коннектора Ollama Cloud из списка учётной записи и общего каталога вместе. Модели сверх этого не попадают в список, и журнал синхронизации об этом сообщает. Большее число даёт больше моделей и делает тяжелее каждую синхронизацию и каждый экран со списком моделей. Применяется к следующей синхронизации. 250 — прежнее значение.',
      th: 'จำนวนโมเดลสูงสุดที่การซิงก์หนึ่งครั้งของตัวเชื่อมต่อ Ollama Cloud เก็บไว้ รวมจากรายการของบัญชีและแค็ตตาล็อกสาธารณะ โมเดลที่เกินจะถูกตัดออกและบันทึกการซิงก์จะแจ้งไว้ ค่าที่สูงขึ้นให้โมเดลมากขึ้นและทำให้การซิงก์กับทุกหน้าจอที่แสดงโมเดลหนักขึ้น มีผลกับการซิงก์ครั้งถัดไป ค่า 250 คือค่าที่ใช้อยู่เดิม',
      zh: '一次 Ollama Cloud 连接器同步最多保留的模型数量，账户列表与公共目录合计。超出的模型会被排除，同步日志会说明。数值越高，提供的模型越多，每次同步以及所有列出模型的页面也越重。对下一次同步生效。250 是此前使用的值。',
    },
  },
};
