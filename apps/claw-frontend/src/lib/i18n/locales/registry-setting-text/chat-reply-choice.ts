import type { RegistrySettingTextDictionary } from '@/types/registry-settings-i18n.types';

export const CHAT_REPLY_CHOICE_SETTING_TEXT: RegistrySettingTextDictionary = {
  'chat.replyChoiceEnabled': {
    title: {
      en: 'Choose a reply after Compare',
      ar: 'اختيار رد بعد المقارنة',
      de: 'Antwort nach einem Vergleich wählen',
      es: 'Elegir una respuesta tras comparar',
      fa: 'انتخاب پاسخ پس از مقایسه',
      fr: 'Choisir une réponse après une comparaison',
      hi: 'तुलना के बाद उत्तर चुनना',
      it: 'Scegliere una risposta dopo il confronto',
      ja: '比較後の回答の選択',
      pt: 'Escolher uma resposta após comparar',
      ru: 'Выбор ответа после сравнения',
      th: 'เลือกคำตอบหลังการเปรียบเทียบ',
      zh: '比较后选择回答',
    },
    description: {
      en: 'Shows "Use this reply" on the answers of a comparison inside a chat. The chat then goes on with the picked answer only: the model, exports, shares and snapshots no longer read the others, which stay visible to the user. No model is called and nothing is charged. Off: no button, and every answer of a comparison is read again, also where a reply was picked before.',
      ar: 'يعرض «استخدم هذا الرد» على إجابات المقارنة داخل الدردشة. تستمر الدردشة بعدها بالإجابة المختارة فقط: لا يقرأ النموذج ولا التصدير ولا المشاركات ولا اللقطات الإجابات الأخرى، وتبقى ظاهرة للمستخدم. لا يُستدعى أي نموذج ولا يُخصم شيء. عند الإيقاف: لا زر، وتُقرأ كل إجابات المقارنة من جديد، حتى حيث سبق اختيار رد.',
      de: 'Zeigt „Diese Antwort verwenden“ an den Antworten eines Vergleichs in einem Chat. Danach geht der Chat nur mit der gewählten Antwort weiter: Modell, Exporte, Freigaben und Snapshots lesen die anderen nicht mehr, für den Nutzer bleiben sie sichtbar. Es wird kein Modell aufgerufen und nichts berechnet. Aus: kein Knopf, und alle Antworten eines Vergleichs werden wieder gelesen, auch wo schon gewählt wurde.',
      es: 'Muestra «Usar esta respuesta» en las respuestas de una comparación dentro de un chat. El chat sigue solo con la elegida: el modelo, las exportaciones, los enlaces compartidos y las instantáneas dejan de leer las demás, que el usuario sigue viendo. No se llama a ningún modelo ni se cobra nada. Desactivado: no hay botón y se vuelven a leer todas las respuestas, también donde ya se eligió una.',
      fa: 'گزینه «استفاده از این پاسخ» را روی پاسخ‌های مقایسه در گفت‌وگو نشان می‌دهد. سپس گفت‌وگو فقط با پاسخ انتخاب‌شده ادامه می‌یابد: مدل، خروجی‌ها، اشتراک‌ها و نسخه‌های لحظه‌ای بقیه را نمی‌خوانند، ولی کاربر همچنان آن‌ها را می‌بیند. هیچ مدلی فراخوانی و هزینه‌ای کسر نمی‌شود. خاموش: دکمه‌ای نیست و همه پاسخ‌های مقایسه دوباره خوانده می‌شوند، حتی جایی که قبلاً پاسخی انتخاب شده است.',
      fr: 'Affiche « Utiliser cette réponse » sur les réponses d’une comparaison dans une discussion. Celle-ci continue alors avec la seule réponse choisie : le modèle, les exports, les partages et les instantanés ne lisent plus les autres, qui restent visibles pour l’utilisateur. Aucun modèle n’est appelé et rien n’est facturé. Désactivé : pas de bouton, et toutes les réponses sont lues à nouveau, même là où un choix avait été fait.',
      hi: 'चैट के अंदर तुलना के उत्तरों पर "यह उत्तर इस्तेमाल करें" दिखाता है। फिर चैट केवल चुने गए उत्तर से आगे बढ़ती है: मॉडल, एक्सपोर्ट, शेयर और स्नैपशॉट बाकी उत्तर नहीं पढ़ते, पर उपयोगकर्ता उन्हें देख सकता है। कोई मॉडल नहीं चलता और कोई शुल्क नहीं लगता। बंद: बटन नहीं दिखता और तुलना के सभी उत्तर फिर पढ़े जाते हैं, वहाँ भी जहाँ पहले चुना गया था।',
      it: 'Mostra «Usa questa risposta» sulle risposte di un confronto in una chat. La chat prosegue solo con quella scelta: modello, esportazioni, condivisioni e istantanee non leggono più le altre, che restano visibili all’utente. Non viene chiamato alcun modello e non si addebita nulla. Spento: nessun pulsante e tutte le risposte vengono lette di nuovo, anche dove si era già scelto.',
      ja: 'チャット内の比較の回答に「この回答を使う」を表示します。以後、チャットは選んだ回答だけで続きます。モデル、エクスポート、共有、スナップショットは他の回答を読みませんが、ユーザーには表示されたままです。モデルの呼び出しも課金もありません。オフ：ボタンは表示されず、以前に選択した箇所も含めて比較の全回答が再び読まれます。',
      pt: 'Mostra "Usar esta resposta" nas respostas de uma comparação dentro de um chat. O chat segue só com a escolhida: o modelo, as exportações, os compartilhamentos e os instantâneos deixam de ler as outras, que continuam visíveis para o usuário. Nenhum modelo é chamado e nada é cobrado. Desligada: sem botão, e todas as respostas voltam a ser lidas, mesmo onde já se escolheu uma.',
      ru: 'Показывает «Использовать этот ответ» у ответов сравнения внутри чата. Дальше чат идёт только с выбранным ответом: модель, экспорт, публикации и снимки остальные не читают, но пользователь их по-прежнему видит. Модель не вызывается, ничего не списывается. Выключено: кнопки нет, и все ответы сравнения снова читаются, даже там, где выбор уже был сделан.',
      th: 'แสดง "ใช้คำตอบนี้" บนคำตอบของการเปรียบเทียบในแชต จากนั้นแชตจะดำเนินต่อด้วยคำตอบที่เลือกเท่านั้น โมเดล การส่งออก การแชร์ และสแนปช็อตจะไม่อ่านคำตอบอื่น แต่ผู้ใช้ยังเห็นได้ ไม่มีการเรียกโมเดลและไม่คิดค่าใช้จ่าย ปิด: ไม่มีปุ่ม และคำตอบทั้งหมดของการเปรียบเทียบจะถูกอ่านอีกครั้ง แม้ในที่ที่เคยเลือกไว้แล้ว',
      zh: '在对话内比较的各个回答上显示“使用此回答”。之后对话只沿用所选回答：模型、导出、分享和快照不再读取其他回答，但用户仍可看到。不调用模型，也不收费。关闭：不显示按钮，比较的所有回答都会重新被读取，包括之前已选择过的对话。',
    },
  },
};
