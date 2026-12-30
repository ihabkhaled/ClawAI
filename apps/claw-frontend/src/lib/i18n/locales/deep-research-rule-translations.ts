import { Locale } from '@/enums/locale.enum';
import type { DeepResearchRuleTranslation } from '@/types/pricing-stage.types';

/**
 * The Deep research cancel and option rule (owner order 2026-12-30). The percentages are placeholders:
 * the admin settings fill them, so a change there reaches every page with no code change.
 */
export const DEEP_RESEARCH_RULE_TRANSLATIONS: Record<Locale, DeepResearchRuleTranslation> = {
  [Locale.AR]: {
    title: 'البحث المعمّق: ما تدفعه عند الإلغاء ومقابل الإضافات',
    cancel:
      'إذا ألغيت، فإنك تدفع مقابل العمل المنجز بالفعل. نتوقف فورًا، ونخصم بالضبط ما استهلكه تقريرك حتى تلك اللحظة، ولو كان قليلًا جدًا، ونعيد الباقي إلى رصيدك. لا نعوّض عن الإلغاء: ما خُصم مقابل العمل المنجز لا يُردّ أبدًا.',
    neverRan: 'إذا لم تعمل إضافة اخترتها إطلاقًا، يعود إليك سعرها كاملًا تلقائيًا.',
    upToFullPrice:
      'في التقرير المكتمل، كليًا أو جزئيًا: الإضافة التي استهلكت حتى {fullPercent} من سعرها تكلّف بالضبط ما استهلكته. وإذا تجاوزت {fullPercent}، يُخصم سعرها كاملًا.',
    alwaysExact: 'في التقرير المكتمل، كليًا أو جزئيًا، تكلّف الإضافة بالضبط ما استهلكته.',
    alwaysFull: 'في التقرير المكتمل، كليًا أو جزئيًا، متى بدأت الإضافة يُخصم سعرها كاملًا.',
    goodResult:
      'ابتداءً من {fromPercent} من سعرها نعدّ الإضافة نتيجة جيدة: ولا يُرَدّ مقابل العمل الذي أنجزته.',
    delivered:
      'إذا قدّم التقرير المنتهي أكثر من {successPercent} من النتائج المخطط لها، فلا يُرَدّ ما استُهلك: يُحاسَب كما هو موضح هنا. وإذا قدّم {successPercent} أو أقل، يعود المبلغ كله إلى رصيدك. أما الإلغاء فله قاعدته المذكورة أعلاه.',
    todayTitle: 'البحث المعمّق: ماذا يحدث إذا ألغيت',
    today:
      'إذا ألغيت مهمة بحث معمّق بعد أن بدأت البحث، فلا يُلغى أثرها: تظل المهمة المدفوعة محسوبة عليك ماليًا، وتظل المهمة المشمولة في خطتك محتسبة. لا نعوّض عن مهمة تختار أنت إيقافها.',
  },
  [Locale.DE]: {
    title: 'Deep Research: was Sie beim Abbrechen und für Optionen bezahlen',
    cancel:
      'Wenn Sie abbrechen, bezahlen Sie die bereits geleistete Arbeit. Wir stoppen sofort, berechnen genau das, was Ihr Bericht bis zu diesem Moment verbraucht hat, auch wenn es sehr wenig ist, und schreiben den Rest Ihrem Guthaben gut. Für das Abbrechen gibt es keine Entschädigung: Was für geleistete Arbeit berechnet wurde, wird nie zurückgezahlt.',
    neverRan:
      'Wurde eine gewählte Option nie ausgeführt, erhalten Sie ihren vollen Preis automatisch zurück.',
    upToFullPrice:
      'Bei einem fertigen Bericht, vollständig oder teilweise: Eine Option, die bis zu {fullPercent} ihres Preises verbraucht hat, kostet genau das Verbrauchte. Über {fullPercent} wird ihr voller Preis berechnet.',
    alwaysExact:
      'Bei einem fertigen Bericht, vollständig oder teilweise, kostet eine Option genau das Verbrauchte.',
    alwaysFull:
      'Bei einem fertigen Bericht, vollständig oder teilweise, wird der volle Preis einer Option berechnet, sobald sie begonnen hat.',
    goodResult:
      'Ab {fromPercent} ihres Preises werten wir eine Option als gutes Ergebnis: Die geleistete Arbeit wird nicht erstattet.',
    delivered:
      'Liefert ein fertiger Bericht mehr als {successPercent} der geplanten Ergebnisse, gibt es dafür keine Erstattung: Er wird wie hier beschrieben berechnet. Liefert er {successPercent} oder weniger, geht alles auf Ihr Guthaben zurück. Für das Abbrechen gilt die Regel oben.',
    todayTitle: 'Deep Research: was beim Abbrechen passiert',
    today:
      'Wenn Sie einen Deep-Research-Auftrag abbrechen, nachdem die Suche begonnen hat, wird er nicht rückgängig gemacht: Ein bezahlter Auftrag wird weiterhin berechnet und ein enthaltener zählt weiterhin. Für einen Auftrag, den Sie selbst stoppen, gibt es keine Entschädigung.',
  },
  [Locale.EN]: {
    title: 'Deep research: what you pay if you cancel, and for options',
    cancel:
      'If you cancel, you pay for the work already done. We stop at once, charge exactly what your report used up to that moment, even if it is very little, and return the rest to your credit. Cancelling is not compensated: what was charged for work done is never returned.',
    neverRan: 'If an option you added never ran, you get its full price back automatically.',
    upToFullPrice:
      'In a finished report, complete or partial: an option that used up to {fullPercent} of its price costs exactly what it used. Above {fullPercent}, its full price is charged.',
    alwaysExact: 'In a finished report, complete or partial, an option costs exactly what it used.',
    alwaysFull:
      'In a finished report, complete or partial, once an option starts its full price is charged.',
    goodResult:
      'From {fromPercent} of its price used, we count an option as a good result: the work it did is not refunded.',
    delivered:
      'A finished report that delivered more than {successPercent} of the planned results is not refunded: it is charged as described here. If it delivered {successPercent} or less, everything returns to your credit. Cancelling follows its own rule above.',
    todayTitle: 'Deep research: what happens if you cancel',
    today:
      'If you cancel a Deep research job after it has started searching, it is not undone: a paid job is still charged and an included job still counts. We do not compensate for a job you choose to stop.',
  },
  [Locale.ES]: {
    title: 'Investigación a fondo: qué pagas si cancelas y por las opciones',
    cancel:
      'Si cancelas, pagas el trabajo ya hecho. Paramos de inmediato, cobramos exactamente lo que tu informe consumió hasta ese momento, aunque sea muy poco, y devolvemos el resto a tu saldo. Cancelar no da derecho a compensación: lo cobrado por el trabajo hecho nunca se devuelve.',
    neverRan:
      'Si una opción que añadiste no llegó a ejecutarse, recuperas su precio completo automáticamente.',
    upToFullPrice:
      'En un informe terminado, completo o parcial: una opción que consumió hasta el {fullPercent} de su precio cuesta exactamente lo consumido. Por encima del {fullPercent} se cobra su precio completo.',
    alwaysExact:
      'En un informe terminado, completo o parcial, una opción cuesta exactamente lo que consumió.',
    alwaysFull:
      'En un informe terminado, completo o parcial, en cuanto una opción empieza se cobra su precio completo.',
    goodResult:
      'A partir del {fromPercent} de su precio consumido, consideramos que una opción es un buen resultado: el trabajo que hizo no se reembolsa.',
    delivered:
      'Un informe terminado que entregó más del {successPercent} de los resultados previstos no se reembolsa: se cobra como se describe aquí. Si entregó el {successPercent} o menos, todo vuelve a tu saldo. Cancelar sigue su propia regla, indicada arriba.',
    todayTitle: 'Investigación a fondo: qué pasa si cancelas',
    today:
      'Si cancelas un trabajo de Investigación a fondo cuando ya ha empezado a buscar, no se deshace: un trabajo de pago se sigue cobrando y uno incluido sigue contando. No compensamos por un trabajo que decides detener.',
  },
  [Locale.FA]: {
    title: 'پژوهش عمیق: هزینهٔ لغو و گزینه‌ها',
    cancel:
      'اگر لغو کنید، هزینهٔ کار انجام‌شده را می‌پردازید. بی‌درنگ متوقف می‌شویم، دقیقاً همان مقداری را که گزارش شما تا آن لحظه مصرف کرده است، حتی اگر بسیار کم باشد، کسر می‌کنیم و باقی را به اعتبار شما برمی‌گردانیم. لغو کردن جبران نمی‌شود: مبلغی که برای کار انجام‌شده کسر شده است هرگز بازگردانده نمی‌شود.',
    neverRan: 'اگر گزینه‌ای که افزوده‌اید هرگز اجرا نشود، کل قیمت آن خودکار به شما برمی‌گردد.',
    upToFullPrice:
      'در گزارش پایان‌یافته، کامل یا ناقص: گزینه‌ای که تا {fullPercent} قیمتش را مصرف کرده باشد دقیقاً به اندازهٔ مصرف هزینه دارد. بالاتر از {fullPercent}، قیمت کامل آن کسر می‌شود.',
    alwaysExact: 'در گزارش پایان‌یافته، کامل یا ناقص، هر گزینه دقیقاً به اندازهٔ مصرفش هزینه دارد.',
    alwaysFull:
      'در گزارش پایان‌یافته، کامل یا ناقص، همین که گزینه‌ای شروع شود قیمت کامل آن کسر می‌شود.',
    goodResult:
      'از مصرف {fromPercent} قیمت به بالا، گزینه را نتیجه‌ای خوب می‌شماریم: کاری که انجام داده است بازپرداخت نمی‌شود.',
    delivered:
      'اگر گزارش پایان‌یافته بیش از {successPercent} از نتایج برنامه‌ریزی‌شده را تحویل داده باشد، بازپرداختی ندارد: به همان شکلی که اینجا آمده حساب می‌شود. اگر {successPercent} یا کمتر تحویل داده باشد، کل مبلغ به اعتبار شما برمی‌گردد. لغو کردن قاعدهٔ خودش را دارد که بالاتر آمده است.',
    todayTitle: 'پژوهش عمیق: اگر لغو کنید چه می‌شود',
    today:
      'اگر کار پژوهش عمیق را پس از آغاز جست‌وجو لغو کنید، اثر آن برنمی‌گردد: کار پولی همچنان حساب می‌شود و کاری که در طرح شما گنجانده شده همچنان شمرده می‌شود. برای کاری که خودتان متوقف می‌کنید جبرانی نمی‌پردازیم.',
  },
  [Locale.FR]: {
    title: "Recherche approfondie : ce que vous payez en cas d'annulation et pour les options",
    cancel:
      "Si vous annulez, vous payez le travail déjà réalisé. Nous arrêtons immédiatement, facturons exactement ce que votre rapport a consommé jusqu'à cet instant, même très peu, et rendons le reste à votre crédit. L'annulation n'est pas dédommagée : ce qui a été facturé pour le travail réalisé n'est jamais rendu.",
    neverRan:
      "Si une option ajoutée n'a jamais été exécutée, son prix entier vous est rendu automatiquement.",
    upToFullPrice:
      "Pour un rapport terminé, complet ou partiel : une option ayant consommé jusqu'à {fullPercent} de son prix coûte exactement ce qu'elle a consommé. Au-delà de {fullPercent}, son prix entier est facturé.",
    alwaysExact:
      "Pour un rapport terminé, complet ou partiel, une option coûte exactement ce qu'elle a consommé.",
    alwaysFull:
      "Pour un rapport terminé, complet ou partiel, dès qu'une option démarre, son prix entier est facturé.",
    goodResult:
      "À partir de {fromPercent} de son prix consommé, nous considérons qu'une option est un bon résultat : le travail réalisé n'est pas remboursé.",
    delivered:
      "Un rapport terminé qui a livré plus de {successPercent} des résultats prévus n'est pas remboursé : il est facturé comme décrit ici. S'il en a livré {successPercent} ou moins, tout revient à votre crédit. L'annulation suit sa propre règle, ci-dessus.",
    todayTitle: 'Recherche approfondie : que se passe-t-il si vous annulez',
    today:
      "Si vous annulez une tâche de Recherche approfondie après le début des recherches, elle n'est pas effacée : une tâche payante reste facturée et une tâche incluse reste décomptée. Nous ne dédommageons pas une tâche que vous choisissez d'arrêter.",
  },
  [Locale.HI]: {
    title: 'गहन शोध: रद्द करने पर और विकल्पों के लिए आप क्या देते हैं',
    cancel:
      'रद्द करने पर आप हो चुके काम का भुगतान करते हैं। हम तुरंत रुकते हैं, आपकी रिपोर्ट ने उस क्षण तक जो खर्च किया ठीक वही लेते हैं, चाहे वह बहुत कम हो, और बाकी आपके क्रेडिट में लौटा देते हैं। रद्द करने पर कोई मुआवज़ा नहीं मिलता: हो चुके काम के लिए ली गई रकम कभी वापस नहीं होती।',
    neverRan: 'आपका जोड़ा कोई विकल्प कभी न चले तो उसका पूरा मूल्य अपने आप लौट आता है।',
    upToFullPrice:
      'पूरी हुई रिपोर्ट में, पूर्ण या आंशिक: जिस विकल्प ने अपने मूल्य का {fullPercent} तक खर्च किया, उसका ठीक उतना ही लगता है जितना खर्च हुआ। {fullPercent} से ऊपर उसका पूरा मूल्य लिया जाता है।',
    alwaysExact: 'पूरी हुई रिपोर्ट में, पूर्ण या आंशिक, विकल्प का ठीक उतना ही लगता है जितना खर्च हुआ।',
    alwaysFull: 'पूरी हुई रिपोर्ट में, पूर्ण या आंशिक, कोई विकल्प शुरू होते ही उसका पूरा मूल्य लिया जाता है।',
    goodResult:
      'कीमत का {fromPercent} खर्च होने पर हम विकल्प को अच्छा परिणाम मानते हैं: उसके किए काम का रिफ़ंड नहीं होता।',
    delivered:
      'जिस पूरी हुई रिपोर्ट ने तय नतीजों के {successPercent} से ज़्यादा नतीजे दिए, उसका रिफ़ंड नहीं होता: शुल्क यहाँ बताए अनुसार लगता है। अगर उसने {successPercent} या उससे कम दिए, तो पूरी रकम आपके क्रेडिट में लौट आती है। रद्द करने का नियम ऊपर अलग से बताया गया है।',
    todayTitle: 'गहन शोध: रद्द करने पर क्या होता है',
    today:
      'खोज शुरू होने के बाद गहन शोध का काम रद्द करने से वह पलटता नहीं: भुगतान वाले काम का शुल्क फिर भी लगता है और प्लान में शामिल काम फिर भी गिना जाता है। जिस काम को आप खुद रोकते हैं, उसका हम मुआवज़ा नहीं देते।',
  },
  [Locale.IT]: {
    title: 'Ricerca approfondita: quanto paghi se annulli e per le opzioni',
    cancel:
      'Se annulli, paghi il lavoro già svolto. Ci fermiamo subito, addebitiamo esattamente ciò che il tuo rapporto ha consumato fino a quel momento, anche se è pochissimo, e restituiamo il resto al tuo credito. Annullare non dà diritto a un risarcimento: quanto addebitato per il lavoro svolto non viene mai restituito.',
    neverRan:
      "Se un'opzione che hai aggiunto non è mai partita, ti viene restituito automaticamente l'intero prezzo.",
    upToFullPrice:
      "In un rapporto concluso, completo o parziale: un'opzione che ha consumato fino al {fullPercent} del suo prezzo costa esattamente quanto ha consumato. Oltre il {fullPercent} si addebita il prezzo intero.",
    alwaysExact:
      "In un rapporto concluso, completo o parziale, un'opzione costa esattamente quanto ha consumato.",
    alwaysFull:
      "In un rapporto concluso, completo o parziale, appena un'opzione parte si addebita il suo prezzo intero.",
    goodResult:
      "Dal {fromPercent} del suo prezzo consumato consideriamo un'opzione un buon risultato: il lavoro svolto non viene rimborsato.",
    delivered:
      "Un rapporto concluso che ha consegnato più del {successPercent} dei risultati previsti non viene rimborsato: si addebita come descritto qui. Se ne ha consegnato il {successPercent} o meno, tutto torna al tuo credito. L'annullamento segue la sua regola, indicata sopra.",
    todayTitle: 'Ricerca approfondita: cosa succede se annulli',
    today:
      'Se annulli un lavoro di Ricerca approfondita dopo che ha iniziato a cercare, non viene annullato il suo costo: un lavoro a pagamento viene comunque addebitato e uno incluso viene comunque conteggiato. Non risarciamo un lavoro che scegli di fermare.',
  },
  [Locale.JA]: {
    title: '詳細リサーチ: キャンセル時とオプションのお支払い',
    cancel:
      'キャンセルした場合も、実行済みの作業分はお支払いいただきます。直ちに停止し、その時点までにレポートが使った分を、ごくわずかでもそのまま請求し、残りはクレジットに戻します。キャンセルに対する補償はありません。実行済みの作業分として請求した金額が戻ることはありません。',
    neverRan: '追加したオプションが一度も実行されなかった場合、その料金は全額自動で戻ります。',
    upToFullPrice:
      '完了したレポート（全部または一部）では、使用分が料金の{fullPercent}までのオプションは使った分だけをお支払いいただきます。{fullPercent}を超えると全額が請求されます。',
    alwaysExact:
      '完了したレポート（全部または一部）では、オプションは使った分だけをお支払いいただきます。',
    alwaysFull:
      '完了したレポート（全部または一部）では、オプションが開始した時点で全額が請求されます。',
    goodResult:
      '料金の{fromPercent}以上を使ったオプションは良い結果とみなします。実行した作業分は返金されません。',
    delivered:
      '完了したレポートが予定した成果の{successPercent}を超える内容を届けた場合、返金はありません。ここに記載のとおり請求されます。{successPercent}以下の場合は、全額がクレジットに戻ります。キャンセルには上記の別のルールが適用されます。',
    todayTitle: '詳細リサーチ: キャンセルした場合',
    today:
      '検索が始まった後に詳細リサーチをキャンセルしても、取り消しにはなりません。有料の実行は請求され、プランに含まれる実行は回数に数えられます。ご自身で停止した実行への補償はありません。',
  },
  [Locale.PT]: {
    title: 'Pesquisa aprofundada: o que você paga ao cancelar e pelas opções',
    cancel:
      'Se você cancelar, paga pelo trabalho já feito. Paramos imediatamente, cobramos exatamente o que seu relatório consumiu até aquele momento, mesmo que seja muito pouco, e devolvemos o restante ao seu crédito. O cancelamento não é compensado: o valor cobrado pelo trabalho feito nunca é devolvido.',
    neverRan:
      'Se uma opção que você adicionou nunca foi executada, o preço total dela volta automaticamente.',
    upToFullPrice:
      'Em um relatório concluído, completo ou parcial: uma opção que consumiu até {fullPercent} do preço custa exatamente o que consumiu. Acima de {fullPercent}, cobra-se o preço total.',
    alwaysExact:
      'Em um relatório concluído, completo ou parcial, uma opção custa exatamente o que consumiu.',
    alwaysFull:
      'Em um relatório concluído, completo ou parcial, assim que uma opção começa, cobra-se o preço total.',
    goodResult:
      'A partir de {fromPercent} do preço consumido, consideramos a opção um bom resultado: o trabalho feito não é reembolsado.',
    delivered:
      'Um relatório concluído que entregou mais de {successPercent} dos resultados planejados não é reembolsado: a cobrança segue o descrito aqui. Se entregou {successPercent} ou menos, tudo volta ao seu crédito. O cancelamento segue a própria regra, acima.',
    todayTitle: 'Pesquisa aprofundada: o que acontece ao cancelar',
    today:
      'Se você cancelar uma tarefa de Pesquisa aprofundada depois que ela começou a pesquisar, nada é desfeito: uma tarefa paga continua sendo cobrada e uma incluída continua contando. Não compensamos uma tarefa que você decide interromper.',
  },
  [Locale.RU]: {
    title: 'Глубокое исследование: что вы платите при отмене и за опции',
    cancel:
      'Если вы отменяете задачу, вы платите за уже выполненную работу. Мы сразу останавливаемся, списываем ровно то, что отчёт израсходовал к этому моменту, даже если это совсем немного, и возвращаем остаток на ваш баланс. Отмена не компенсируется: списанное за выполненную работу никогда не возвращается.',
    neverRan:
      'Если добавленная вами опция ни разу не запускалась, её полная стоимость возвращается автоматически.',
    upToFullPrice:
      'В завершённом отчёте, полном или частичном: опция, израсходовавшая не более {fullPercent} своей цены, стоит ровно столько, сколько израсходовано. Свыше {fullPercent} списывается полная цена.',
    alwaysExact:
      'В завершённом отчёте, полном или частичном, опция стоит ровно столько, сколько израсходовано.',
    alwaysFull:
      'В завершённом отчёте, полном или частичном, за запущенную опцию списывается полная цена.',
    goodResult:
      'Начиная с {fromPercent} израсходованной цены мы считаем опцию хорошим результатом: за выполненную ею работу деньги не возвращаются.',
    delivered:
      'Если готовый отчёт дал больше {successPercent} запланированных результатов, возврата нет: оплата взимается, как описано здесь. Если он дал {successPercent} или меньше, вся сумма возвращается на ваш баланс. Для отмены действует своё правило, указанное выше.',
    todayTitle: 'Глубокое исследование: что будет при отмене',
    today:
      'Если отменить задачу глубокого исследования после начала поиска, она не аннулируется: платная задача всё равно оплачивается, а включённая в план всё равно засчитывается. За задачу, которую вы сами остановили, компенсация не предоставляется.',
  },
  [Locale.TH]: {
    title: 'การวิจัยเชิงลึก: ค่าใช้จ่ายเมื่อยกเลิกและค่าตัวเลือกเสริม',
    cancel:
      'หากคุณยกเลิก คุณต้องจ่ายค่างานที่ทำไปแล้ว เราจะหยุดทันที คิดเงินตามที่รายงานของคุณใช้ไปจนถึงขณะนั้นพอดี แม้จะน้อยมาก และคืนส่วนที่เหลือเข้าเครดิตของคุณ การยกเลิกไม่มีการชดเชย เงินที่คิดสำหรับงานที่ทำไปแล้วจะไม่มีการคืน',
    neverRan: 'หากตัวเลือกที่คุณเพิ่มไม่เคยทำงาน คุณจะได้รับเงินค่าตัวเลือกนั้นคืนเต็มจำนวนโดยอัตโนมัติ',
    upToFullPrice:
      'ในรายงานที่เสร็จแล้ว ไม่ว่าครบถ้วนหรือบางส่วน ตัวเลือกที่ใช้ไปไม่เกิน {fullPercent} ของราคาจะคิดตามที่ใช้จริง หากเกิน {fullPercent} จะคิดราคาเต็ม',
    alwaysExact: 'ในรายงานที่เสร็จแล้ว ไม่ว่าครบถ้วนหรือบางส่วน ตัวเลือกจะคิดตามที่ใช้จริง',
    alwaysFull: 'ในรายงานที่เสร็จแล้ว ไม่ว่าครบถ้วนหรือบางส่วน เมื่อตัวเลือกเริ่มทำงานแล้วจะคิดราคาเต็ม',
    goodResult:
      'เมื่อใช้ไปตั้งแต่ {fromPercent} ของราคา เราถือว่าตัวเลือกนั้นได้ผลดี และไม่มีการคืนเงินสำหรับงานที่ทำไปแล้ว',
    delivered:
      'รายงานที่เสร็จแล้วซึ่งส่งมอบผลลัพธ์ได้มากกว่า {successPercent} ของที่วางแผนไว้ จะไม่มีการคืนเงิน โดยคิดเงินตามที่อธิบายไว้ที่นี่ หากส่งมอบได้ {successPercent} หรือน้อยกว่า เงินทั้งหมดจะกลับเข้าเครดิตของคุณ ส่วนการยกเลิกใช้กฎของตัวเองตามด้านบน',
    todayTitle: 'การวิจัยเชิงลึก: จะเกิดอะไรขึ้นหากคุณยกเลิก',
    today:
      'หากคุณยกเลิกงานวิจัยเชิงลึกหลังจากเริ่มค้นหาแล้ว งานนั้นจะไม่ถูกย้อนคืน งานที่ต้องจ่ายยังคงถูกคิดเงิน และงานที่รวมในแพ็กเกจยังคงถูกนับ เราไม่ชดเชยสำหรับงานที่คุณเลือกหยุดเอง',
  },
  [Locale.ZH]: {
    title: '深度研究：取消时以及可选项如何收费',
    cancel:
      '如果您取消，需要为已经完成的工作付费。我们会立即停止，按报告截至该时刻的实际消耗收费（即使很少），并将余额退回您的额度。取消不予补偿：已就完成的工作收取的费用绝不退还。',
    neverRan: '如果您添加的可选项从未运行，其费用会自动全额退回。',
    upToFullPrice:
      '对于已完成的报告（完整或部分）：可选项消耗不超过其价格的{fullPercent}时，按实际消耗收费；超过{fullPercent}则收取全价。',
    alwaysExact: '对于已完成的报告（完整或部分），可选项按实际消耗收费。',
    alwaysFull: '对于已完成的报告（完整或部分），可选项一旦开始即收取全价。',
    goodResult: '消耗达到价格的{fromPercent}起，我们视该可选项为有效结果：其已完成的工作不予退款。',
    delivered:
      '已完成的报告如交付的成果超过计划的{successPercent}，不予退款，按此处说明收费。如交付{successPercent}或更少，全部金额退回您的额度。取消适用上文的单独规则。',
    todayTitle: '深度研究：取消会怎样',
    today:
      '深度研究任务开始搜索后再取消，并不会撤销：付费任务仍会收费，套餐内任务仍计入次数。对于您自行停止的任务，我们不予补偿。',
  },
};
