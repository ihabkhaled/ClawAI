import type { RegistrySettingTextDictionary } from '@/types/registry-settings-i18n.types';

/** agent-service: what the coding agent may do. One block per key; `en` is the server's own text. */
export const AGENT_SETTING_TEXT: RegistrySettingTextDictionary = {
  'agent.desktopControlAllowed': {
    title: {
      en: 'Coding agent may control an app',
      ar: 'السماح لوكيل البرمجة بالتحكم في تطبيق',
      de: 'Coding-Agent darf eine App steuern',
      es: 'El agente de programación puede controlar una app',
      fa: 'اجازه کنترل برنامه به عامل کدنویسی',
      fr: "L'agent de code peut piloter une application",
      hi: 'कोडिंग एजेंट ऐप चला सकता है',
      it: "L'agente di programmazione può controllare un'app",
      ja: 'コーディングエージェントのアプリ操作を許可',
      pt: 'O agente de programação pode controlar um app',
      ru: 'Агент программирования может управлять приложением',
      th: 'ให้เอเจนต์เขียนโค้ดควบคุมแอปได้',
      zh: '允许编程代理操作应用',
    },
    description: {
      en: 'Let the coding agent operate an app inside its own isolated container. Every action still asks the person. Off refuses it for everyone.',
      ar: 'يسمح لوكيل البرمجة بتشغيل تطبيق داخل حاوية معزولة خاصة به. كل إجراء يطلب موافقة الشخص أولًا. الإيقاف يرفض ذلك للجميع.',
      de: 'Der Coding-Agent darf eine App in seinem eigenen, isolierten Container bedienen. Jede Aktion fragt weiterhin die Person. Aus verweigert es für alle.',
      es: 'Permite que el agente de programación maneje una app dentro de su propio contenedor aislado. Cada acción sigue pidiendo permiso a la persona. Desactivado, se rechaza para todos.',
      fa: 'به عامل کدنویسی اجازه می‌دهد برنامه‌ای را درون کانتینر جداشده خودش اجرا و کنترل کند. هر کار همچنان از شخص اجازه می‌گیرد. خاموش یعنی برای همه رد می‌شود.',
      fr: "Permet à l'agent de code de piloter une application dans son propre conteneur isolé. Chaque action demande toujours l'accord de la personne. Désactivé, c'est refusé pour tout le monde.",
      hi: 'कोडिंग एजेंट को अपने अलग, सुरक्षित कंटेनर में ऐप चलाने देता है। हर काम से पहले व्यक्ति से पूछा जाता है। बंद होने पर सभी के लिए मना है।',
      it: "Consente all'agente di programmazione di usare un'app nel proprio contenitore isolato. Ogni azione chiede comunque il permesso alla persona. Se disattivato, viene rifiutato per tutti.",
      ja: 'コーディングエージェントが、専用の隔離されたコンテナ内でアプリを操作できるようにします。操作のたびに本人へ確認します。オフにすると全員に対して拒否されます。',
      pt: 'Permite que o agente de programação use um app dentro do próprio contêiner isolado. Cada ação ainda pede permissão à pessoa. Desligado, é recusado para todos.',
      ru: 'Разрешает агенту программирования управлять приложением внутри собственного изолированного контейнера. Каждое действие по-прежнему требует согласия человека. Если выключено, это запрещено всем.',
      th: 'ให้เอเจนต์เขียนโค้ดใช้งานแอปภายในคอนเทนเนอร์ที่แยกไว้ของตัวเอง ทุกการกระทำยังต้องถามผู้ใช้ก่อน หากปิดจะปฏิเสธสำหรับทุกคน',
      zh: '允许编程代理在自己的隔离容器中操作应用。每个操作仍会先征求本人同意。关闭后对所有人都拒绝。',
    },
  },
};
