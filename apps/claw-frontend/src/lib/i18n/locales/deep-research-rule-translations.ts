import { Locale } from '@/enums/locale.enum';
import type { DeepResearchRuleTranslation } from '@/types/pricing-stage.types';

/**
 * The Deep research cancel and option rule (owner order 2026-12-30). The percentages are placeholders:
 * the admin settings fill them, so a change there reaches every page with no code change.
 */
export const DEEP_RESEARCH_RULE_TRANSLATIONS: Record<Locale, DeepResearchRuleTranslation> = {
  [Locale.AR]: {
    title: 'البحث المعمّق: ما تدفعه عند الإلغاء ومقابل الإضافات',
    price:
      'يُدفع ثمن التقرير من رصيدك ضمن خطة مدفوعة. قبل أن يبدأ تختار أقصى ما يمكن أن يكلّفه، من {minPrice} إلى {maxPrice}، ولا تدفع أبدًا أكثر من الحدود التي توافق عليها.',
    trialPrices:
      'أسعار البحث المعمّق في مرحلة اختبار: ليست نهائية وقد ترتفع أو تنخفض. نرحّب باقتراحاتكم.',
    cancel:
      'إذا ألغيت، فإنك تدفع مقابل العمل المنجز بالفعل. نتوقف فورًا، ونخصم بالضبط ما استهلكه تقريرك حتى تلك اللحظة، ولو كان قليلًا جدًا، ونعيد الباقي إلى رصيدك. لا نعوّض عن الإلغاء: ما خُصم مقابل العمل المنجز لا يُردّ أبدًا.',
    cancelUpToFullPrice:
      'إذا ألغيت، نتوقف فورًا وتدفع مقابل العمل المنجز بالفعل. تُحسب المهمة نفسها وكل إضافة على حدة. حتى {fullPercent} من سعر الجزء تدفع بالضبط ما استُهلك، ولو كان قليلًا جدًا، ويعود الباقي إلى رصيدك. وإذا تجاوز الاستهلاك {fullPercent}، يُخصم سعر الجزء كاملًا، إلا إذا نجح {successPercent} أو أقل من العمل الذي حاولناه: عندها تدفع ما استُهلك فقط. لا نعوّض عن الإلغاء: ما خُصم لا يُردّ أبدًا.',
    cancelAlwaysFull:
      'إذا ألغيت، نتوقف فورًا. متى استهلكت المهمة نفسها أو إضافة أي شيء يُخصم سعرها كاملًا، إلا إذا نجح {successPercent} أو أقل من العمل الذي حاولناه: عندها تدفع ما استُهلك فقط. لا نعوّض عن الإلغاء: ما خُصم لا يُردّ أبدًا.',
    jobPrice:
      'سعر المهمة نفسها هو الحد الذي توافق عليه، شاملًا أي مبالغ تضيفها لاحقًا، ناقص أسعار إضافاتك. العمل الذي فشل من جانبنا لا يُحسب ضمن الاستهلاك أبدًا.',
    neverRan: 'إذا لم تعمل إضافة اخترتها إطلاقًا، يعود إليك سعرها كاملًا تلقائيًا.',
    upToFullPrice:
      'في التقرير المكتمل، كليًا أو جزئيًا، تُحسب المهمة نفسها وكل إضافة على حدة. الجزء الذي استهلك حتى {fullPercent} من سعره يكلّف بالضبط ما استهلكه. وإذا تجاوز {fullPercent}، يُخصم سعره كاملًا.',
    alwaysExact:
      'في التقرير المكتمل، كليًا أو جزئيًا، تكلّف المهمة نفسها وكل إضافة بالضبط ما استهلكته.',
    alwaysFull:
      'في التقرير المكتمل، كليًا أو جزئيًا، متى بدأت المهمة نفسها أو الإضافة يُخصم سعرها كاملًا.',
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
    price:
      'Ein Bericht wird in einem kostenpflichtigen Tarif aus Ihrem Guthaben bezahlt. Vor dem Start wählen Sie, was er höchstens kosten darf, von {minPrice} bis {maxPrice}, und Sie zahlen nie mehr als die von Ihnen akzeptierten Limits.',
    trialPrices:
      'Die Preise für Deep Research sind in einer Erprobungsphase: Sie sind nicht endgültig und können steigen oder sinken. Vorschläge sind willkommen.',
    cancel:
      'Wenn Sie abbrechen, bezahlen Sie die bereits geleistete Arbeit. Wir stoppen sofort, berechnen genau das, was Ihr Bericht bis zu diesem Moment verbraucht hat, auch wenn es sehr wenig ist, und schreiben den Rest Ihrem Guthaben gut. Für das Abbrechen gibt es keine Entschädigung: Was für geleistete Arbeit berechnet wurde, wird nie zurückgezahlt.',
    cancelUpToFullPrice:
      'Wenn Sie abbrechen, stoppen wir sofort und Sie bezahlen die bereits geleistete Arbeit. Der Auftrag selbst und jede Option werden einzeln gezählt. Bis zu {fullPercent} des jeweiligen Preises bezahlen Sie genau das Verbrauchte, auch wenn es sehr wenig ist, und der Rest geht auf Ihr Guthaben zurück. Über {fullPercent} wird der jeweilige volle Preis berechnet, es sei denn, höchstens {successPercent} der versuchten Arbeit ist gelungen: Dann bezahlen Sie nur das Verbrauchte. Für das Abbrechen gibt es keine Entschädigung: Was berechnet wurde, wird nie zurückgezahlt.',
    cancelAlwaysFull:
      'Wenn Sie abbrechen, stoppen wir sofort. Sobald der Auftrag selbst oder eine Option etwas verbraucht hat, wird der jeweilige volle Preis berechnet, es sei denn, höchstens {successPercent} der versuchten Arbeit ist gelungen: Dann bezahlen Sie nur das Verbrauchte. Für das Abbrechen gibt es keine Entschädigung: Was berechnet wurde, wird nie zurückgezahlt.',
    jobPrice:
      'Der Preis des Auftrags selbst ist das von Ihnen akzeptierte Limit einschließlich Aufstockungen, abzüglich der Preise Ihrer Optionen. Arbeit, die auf unserer Seite fehlgeschlagen ist, zählt nie als verbraucht.',
    neverRan:
      'Wurde eine gewählte Option nie ausgeführt, erhalten Sie ihren vollen Preis automatisch zurück.',
    upToFullPrice:
      'Bei einem fertigen Bericht, vollständig oder teilweise, werden der Auftrag selbst und jede Option einzeln gezählt. Ein Teil, der bis zu {fullPercent} seines Preises verbraucht hat, kostet genau das Verbrauchte. Über {fullPercent} wird sein voller Preis berechnet.',
    alwaysExact:
      'Bei einem fertigen Bericht, vollständig oder teilweise, kosten der Auftrag selbst und jede Option genau das Verbrauchte.',
    alwaysFull:
      'Bei einem fertigen Bericht, vollständig oder teilweise, wird der volle Preis des Auftrags selbst oder einer Option berechnet, sobald sie begonnen haben.',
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
    price:
      'A report is paid from your credit on a paid plan. Before it starts you choose the most it may cost, from {minPrice} to {maxPrice}, and you never pay more than the limits you accept.',
    trialPrices:
      'Deep research prices are in a testing phase: they are not final and may go up or down. Suggestions are welcome.',
    cancel:
      'If you cancel, you pay for the work already done. We stop at once, charge exactly what your report used up to that moment, even if it is very little, and return the rest to your credit. Cancelling is not compensated: what was charged for work done is never returned.',
    cancelUpToFullPrice:
      'If you cancel, we stop at once and you pay for the work already done. The job itself and each option are counted separately. Up to {fullPercent} of its price, you pay exactly what was used, even if it is very little, and the rest returns to your credit. Above {fullPercent}, its full price is charged, unless {successPercent} or less of the work we tried succeeded: then you pay only what was used. Cancelling is not compensated: what was charged is never returned.',
    cancelAlwaysFull:
      'If you cancel, we stop at once. As soon as the job itself or an option has used anything, its full price is charged, unless {successPercent} or less of the work we tried succeeded: then you pay only what was used. Cancelling is not compensated: what was charged is never returned.',
    jobPrice:
      'The price of the job itself is the limit you accept, top-ups included, less the prices of your options. Work that failed on our side never counts as used.',
    neverRan: 'If an option you added never ran, you get its full price back automatically.',
    upToFullPrice:
      'In a finished report, complete or partial, the job itself and each option are counted separately. A part that used up to {fullPercent} of its price costs exactly what it used. Above {fullPercent}, its full price is charged.',
    alwaysExact:
      'In a finished report, complete or partial, the job itself and each option cost exactly what they used.',
    alwaysFull:
      'In a finished report, complete or partial, once the job itself or an option starts, its full price is charged.',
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
    price:
      'Un informe se paga con tu crédito en un plan de pago. Antes de empezar eliges cuánto puede costar como máximo, de {minPrice} a {maxPrice}, y nunca pagas más que los límites que aceptas.',
    trialPrices:
      'Los precios de Investigación profunda están en fase de prueba: no son definitivos y pueden subir o bajar. Las sugerencias son bienvenidas.',
    cancel:
      'Si cancelas, pagas el trabajo ya hecho. Paramos de inmediato, cobramos exactamente lo que tu informe consumió hasta ese momento, aunque sea muy poco, y devolvemos el resto a tu saldo. Cancelar no da derecho a compensación: lo cobrado por el trabajo hecho nunca se devuelve.',
    cancelUpToFullPrice:
      'Si cancelas, paramos de inmediato y pagas el trabajo ya hecho. El trabajo en sí y cada opción se cuentan por separado. Hasta el {fullPercent} de su precio, pagas exactamente lo consumido, aunque sea muy poco, y el resto vuelve a tu saldo. Por encima del {fullPercent} se cobra su precio completo, salvo que haya salido bien el {successPercent} o menos de lo que intentamos: entonces pagas solo lo consumido. Cancelar no da derecho a compensación: lo cobrado nunca se devuelve.',
    cancelAlwaysFull:
      'Si cancelas, paramos de inmediato. En cuanto el trabajo en sí o una opción ha consumido algo, se cobra su precio completo, salvo que haya salido bien el {successPercent} o menos de lo que intentamos: entonces pagas solo lo consumido. Cancelar no da derecho a compensación: lo cobrado nunca se devuelve.',
    jobPrice:
      'El precio del trabajo en sí es el límite que aceptas, incluidas las ampliaciones, menos los precios de tus opciones. Lo que falló por nuestra parte nunca cuenta como consumido.',
    neverRan:
      'Si una opción que añadiste no llegó a ejecutarse, recuperas su precio completo automáticamente.',
    upToFullPrice:
      'En un informe terminado, completo o parcial, el trabajo en sí y cada opción se cuentan por separado. La parte que consumió hasta el {fullPercent} de su precio cuesta exactamente lo consumido. Por encima del {fullPercent} se cobra su precio completo.',
    alwaysExact:
      'En un informe terminado, completo o parcial, el trabajo en sí y cada opción cuestan exactamente lo que consumieron.',
    alwaysFull:
      'En un informe terminado, completo o parcial, en cuanto el trabajo en sí o una opción empieza, se cobra su precio completo.',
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
    price:
      'هزینهٔ گزارش در طرح پولی از اعتبار شما پرداخت می‌شود. پیش از شروع، بیشترین هزینهٔ ممکن را از {minPrice} تا {maxPrice} انتخاب می‌کنید و هرگز بیش از سقف‌هایی که می‌پذیرید پرداخت نمی‌کنید.',
    trialPrices:
      'قیمت‌های پژوهش عمیق در مرحلهٔ سنجش هستند: نهایی نیستند و ممکن است بالا یا پایین بروند. از پیشنهادهای شما استقبال می‌کنیم.',
    cancel:
      'اگر لغو کنید، هزینهٔ کار انجام‌شده را می‌پردازید. بی‌درنگ متوقف می‌شویم، دقیقاً همان مقداری را که گزارش شما تا آن لحظه مصرف کرده است، حتی اگر بسیار کم باشد، کسر می‌کنیم و باقی را به اعتبار شما برمی‌گردانیم. لغو کردن جبران نمی‌شود: مبلغی که برای کار انجام‌شده کسر شده است هرگز بازگردانده نمی‌شود.',
    cancelUpToFullPrice:
      'اگر لغو کنید، بی‌درنگ متوقف می‌شویم و هزینهٔ کار انجام‌شده را می‌پردازید. خود کار و هر گزینه جداگانه حساب می‌شوند. تا {fullPercent} قیمت هر بخش، دقیقاً مقدار مصرف‌شده را می‌پردازید، حتی اگر بسیار کم باشد، و باقی به اعتبار شما برمی‌گردد. بالاتر از {fullPercent}، قیمت کامل آن بخش کسر می‌شود، مگر آنکه {successPercent} یا کمتر از کاری که امتحان کردیم موفق شده باشد: در آن صورت فقط مقدار مصرف‌شده را می‌پردازید. لغو کردن جبران نمی‌شود: مبلغی که کسر شده است هرگز بازگردانده نمی‌شود.',
    cancelAlwaysFull:
      'اگر لغو کنید، بی‌درنگ متوقف می‌شویم. همین که خود کار یا گزینه‌ای چیزی مصرف کند قیمت کامل آن کسر می‌شود، مگر آنکه {successPercent} یا کمتر از کاری که امتحان کردیم موفق شده باشد: در آن صورت فقط مقدار مصرف‌شده را می‌پردازید. لغو کردن جبران نمی‌شود: مبلغی که کسر شده است هرگز بازگردانده نمی‌شود.',
    jobPrice:
      'قیمت خود کار، سقفی است که می‌پذیرید، همراه با افزایش‌های بعدی، منهای قیمت گزینه‌های شما. کاری که از سوی ما ناموفق بوده هرگز مصرف به شمار نمی‌آید.',
    neverRan: 'اگر گزینه‌ای که افزوده‌اید هرگز اجرا نشود، کل قیمت آن خودکار به شما برمی‌گردد.',
    upToFullPrice:
      'در گزارش پایان‌یافته، کامل یا ناقص، خود کار و هر گزینه جداگانه حساب می‌شوند. بخشی که تا {fullPercent} قیمتش را مصرف کرده باشد دقیقاً به اندازهٔ مصرف هزینه دارد. بالاتر از {fullPercent}، قیمت کامل آن کسر می‌شود.',
    alwaysExact:
      'در گزارش پایان‌یافته، کامل یا ناقص، خود کار و هر گزینه دقیقاً به اندازهٔ مصرفشان هزینه دارند.',
    alwaysFull:
      'در گزارش پایان‌یافته، کامل یا ناقص، همین که خود کار یا گزینه‌ای شروع شود قیمت کامل آن کسر می‌شود.',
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
    price:
      "Un rapport est payé avec votre crédit, sur une offre payante. Avant le démarrage, vous choisissez ce qu'il peut coûter au maximum, de {minPrice} à {maxPrice}, et vous ne payez jamais plus que les limites que vous acceptez.",
    trialPrices:
      'Les prix de la Recherche approfondie sont en phase de rodage : ils ne sont pas définitifs et peuvent augmenter ou baisser. Vos suggestions sont les bienvenues.',
    cancel:
      "Si vous annulez, vous payez le travail déjà réalisé. Nous arrêtons immédiatement, facturons exactement ce que votre rapport a consommé jusqu'à cet instant, même très peu, et rendons le reste à votre crédit. L'annulation n'est pas dédommagée : ce qui a été facturé pour le travail réalisé n'est jamais rendu.",
    cancelUpToFullPrice:
      "Si vous annulez, nous arrêtons immédiatement et vous payez le travail déjà réalisé. La tâche elle-même et chaque option sont comptées séparément. Jusqu'à {fullPercent} de son prix, vous payez exactement ce qui a été consommé, même très peu, et le reste revient à votre crédit. Au-delà de {fullPercent}, son prix entier est facturé, sauf si {successPercent} ou moins du travail tenté a abouti : vous ne payez alors que ce qui a été consommé. L'annulation n'est pas dédommagée : ce qui a été facturé n'est jamais rendu.",
    cancelAlwaysFull:
      "Si vous annulez, nous arrêtons immédiatement. Dès que la tâche elle-même ou une option a consommé quelque chose, son prix entier est facturé, sauf si {successPercent} ou moins du travail tenté a abouti : vous ne payez alors que ce qui a été consommé. L'annulation n'est pas dédommagée : ce qui a été facturé n'est jamais rendu.",
    jobPrice:
      'Le prix de la tâche elle-même est la limite que vous acceptez, compléments inclus, moins les prix de vos options. Le travail qui a échoué de notre côté ne compte jamais comme consommé.',
    neverRan:
      "Si une option ajoutée n'a jamais été exécutée, son prix entier vous est rendu automatiquement.",
    upToFullPrice:
      "Pour un rapport terminé, complet ou partiel, la tâche elle-même et chaque option sont comptées séparément. Une partie ayant consommé jusqu'à {fullPercent} de son prix coûte exactement ce qu'elle a consommé. Au-delà de {fullPercent}, son prix entier est facturé.",
    alwaysExact:
      "Pour un rapport terminé, complet ou partiel, la tâche elle-même et chaque option coûtent exactement ce qu'elles ont consommé.",
    alwaysFull:
      'Pour un rapport terminé, complet ou partiel, dès que la tâche elle-même ou une option démarre, son prix entier est facturé.',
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
    price:
      'रिपोर्ट का भुगतान सशुल्क प्लान में आपके क्रेडिट से होता है। शुरू होने से पहले आप चुनते हैं कि वह ज़्यादा से ज़्यादा कितने की हो सकती है, {minPrice} से {maxPrice} तक, और आप अपनी स्वीकार की हुई सीमाओं से अधिक कभी नहीं देते।',
    trialPrices:
      'डीप रिसर्च की कीमतें अभी परीक्षण के दौर में हैं: वे अंतिम नहीं हैं और बढ़ या घट सकती हैं। आपके सुझावों का स्वागत है।',
    cancel:
      'रद्द करने पर आप हो चुके काम का भुगतान करते हैं। हम तुरंत रुकते हैं, आपकी रिपोर्ट ने उस क्षण तक जो खर्च किया ठीक वही लेते हैं, चाहे वह बहुत कम हो, और बाकी आपके क्रेडिट में लौटा देते हैं। रद्द करने पर कोई मुआवज़ा नहीं मिलता: हो चुके काम के लिए ली गई रकम कभी वापस नहीं होती।',
    cancelUpToFullPrice:
      'रद्द करने पर हम तुरंत रुकते हैं और आप हो चुके काम का भुगतान करते हैं। कार्य खुद और हर विकल्प अलग-अलग गिने जाते हैं। उसके मूल्य के {fullPercent} तक आप ठीक उतना ही देते हैं जितना खर्च हुआ, चाहे वह बहुत कम हो, और बाकी आपके क्रेडिट में लौट आता है। {fullPercent} से ऊपर उसका पूरा मूल्य लिया जाता है, सिवाय इसके कि हमारे आज़माए काम का {successPercent} या उससे कम सफल हुआ हो: तब आप केवल खर्च हुई रकम देते हैं। रद्द करने पर कोई मुआवज़ा नहीं मिलता: ली गई रकम कभी वापस नहीं होती।',
    cancelAlwaysFull:
      'रद्द करने पर हम तुरंत रुकते हैं। कार्य खुद या कोई विकल्प कुछ भी खर्च कर चुका हो तो उसका पूरा मूल्य लिया जाता है, सिवाय इसके कि हमारे आज़माए काम का {successPercent} या उससे कम सफल हुआ हो: तब आप केवल खर्च हुई रकम देते हैं। रद्द करने पर कोई मुआवज़ा नहीं मिलता: ली गई रकम कभी वापस नहीं होती।',
    jobPrice:
      'कार्य का अपना मूल्य वह सीमा है जिसे आप स्वीकार करते हैं, बाद में जोड़ी गई रकम सहित, आपके विकल्पों के मूल्य घटाकर। जो काम हमारी ओर से विफल हुआ वह कभी खर्च में नहीं गिना जाता।',
    neverRan: 'आपका जोड़ा कोई विकल्प कभी न चले तो उसका पूरा मूल्य अपने आप लौट आता है।',
    upToFullPrice:
      'पूरी हुई रिपोर्ट में, पूर्ण या आंशिक, कार्य खुद और हर विकल्प अलग-अलग गिने जाते हैं। जिस हिस्से ने अपने मूल्य का {fullPercent} तक खर्च किया, उसका ठीक उतना ही लगता है जितना खर्च हुआ। {fullPercent} से ऊपर उसका पूरा मूल्य लिया जाता है।',
    alwaysExact:
      'पूरी हुई रिपोर्ट में, पूर्ण या आंशिक, कार्य खुद और हर विकल्प का ठीक उतना ही लगता है जितना खर्च हुआ।',
    alwaysFull:
      'पूरी हुई रिपोर्ट में, पूर्ण या आंशिक, कार्य खुद या कोई विकल्प शुरू होते ही उसका पूरा मूल्य लिया जाता है।',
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
    price:
      'Un report si paga con il tuo credito in un piano a pagamento. Prima che inizi scegli quanto può costare al massimo, da {minPrice} a {maxPrice}, e non paghi mai più dei limiti che accetti.',
    trialPrices:
      'I prezzi della Ricerca approfondita sono in fase di prova: non sono definitivi e possono salire o scendere. I suggerimenti sono benvenuti.',
    cancel:
      'Se annulli, paghi il lavoro già svolto. Ci fermiamo subito, addebitiamo esattamente ciò che il tuo rapporto ha consumato fino a quel momento, anche se è pochissimo, e restituiamo il resto al tuo credito. Annullare non dà diritto a un risarcimento: quanto addebitato per il lavoro svolto non viene mai restituito.',
    cancelUpToFullPrice:
      'Se annulli, ci fermiamo subito e paghi il lavoro già svolto. Il lavoro in sé e ogni opzione si contano separatamente. Fino al {fullPercent} del suo prezzo paghi esattamente quanto consumato, anche se è pochissimo, e il resto torna al tuo credito. Oltre il {fullPercent} si addebita il suo prezzo intero, a meno che sia riuscito il {successPercent} o meno di quanto abbiamo tentato: in quel caso paghi solo il consumato. Annullare non dà diritto a un risarcimento: quanto addebitato non viene mai restituito.',
    cancelAlwaysFull:
      "Se annulli, ci fermiamo subito. Appena il lavoro in sé o un'opzione ha consumato qualcosa si addebita il suo prezzo intero, a meno che sia riuscito il {successPercent} o meno di quanto abbiamo tentato: in quel caso paghi solo il consumato. Annullare non dà diritto a un risarcimento: quanto addebitato non viene mai restituito.",
    jobPrice:
      'Il prezzo del lavoro in sé è il limite che accetti, ricariche incluse, meno i prezzi delle tue opzioni. Ciò che è fallito da parte nostra non conta mai come consumato.',
    neverRan:
      "Se un'opzione che hai aggiunto non è mai partita, ti viene restituito automaticamente l'intero prezzo.",
    upToFullPrice:
      'In un rapporto concluso, completo o parziale, il lavoro in sé e ogni opzione si contano separatamente. Una parte che ha consumato fino al {fullPercent} del suo prezzo costa esattamente quanto ha consumato. Oltre il {fullPercent} si addebita il suo prezzo intero.',
    alwaysExact:
      'In un rapporto concluso, completo o parziale, il lavoro in sé e ogni opzione costano esattamente quanto hanno consumato.',
    alwaysFull:
      "In un rapporto concluso, completo o parziale, appena il lavoro in sé o un'opzione parte si addebita il suo prezzo intero.",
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
    price:
      'レポートの料金は、有料プランでクレジットから支払います。開始前に上限額を{minPrice}から{maxPrice}の範囲で選びます。承諾した上限を超えて支払うことはありません。',
    trialPrices:
      'ディープリサーチの料金は試験段階です。確定ではなく、値上げや値下げの可能性があります。ご提案をお待ちしています。',
    cancel:
      'キャンセルした場合も、実行済みの作業分はお支払いいただきます。直ちに停止し、その時点までにレポートが使った分を、ごくわずかでもそのまま請求し、残りはクレジットに戻します。キャンセルに対する補償はありません。実行済みの作業分として請求した金額が戻ることはありません。',
    cancelUpToFullPrice:
      'キャンセルすると直ちに停止し、実行済みの作業分をお支払いいただきます。ジョブ本体と各オプションは別々に計算します。それぞれの料金の{fullPercent}までは、ごくわずかでも使った分だけを請求し、残りはクレジットに戻します。{fullPercent}を超えると、その部分の全額が請求されます。ただし、試みた作業のうち成功したものが{successPercent}以下の場合は、使った分だけをお支払いいただきます。キャンセルに対する補償はありません。請求した金額が戻ることはありません。',
    cancelAlwaysFull:
      'キャンセルすると直ちに停止します。ジョブ本体またはオプションが少しでも使われていれば、その全額が請求されます。ただし、試みた作業のうち成功したものが{successPercent}以下の場合は、使った分だけをお支払いいただきます。キャンセルに対する補償はありません。請求した金額が戻ることはありません。',
    jobPrice:
      'ジョブ本体の料金は、承認した上限額（追加分を含む）からオプションの料金を引いた額です。当方の理由で失敗した作業は、使用分に数えません。',
    neverRan: '追加したオプションが一度も実行されなかった場合、その料金は全額自動で戻ります。',
    upToFullPrice:
      '完了したレポート（全部または一部）では、ジョブ本体と各オプションを別々に計算します。使用分が料金の{fullPercent}までの部分は使った分だけをお支払いいただきます。{fullPercent}を超えると、その部分の全額が請求されます。',
    alwaysExact:
      '完了したレポート（全部または一部）では、ジョブ本体も各オプションも使った分だけをお支払いいただきます。',
    alwaysFull:
      '完了したレポート（全部または一部）では、ジョブ本体またはオプションが開始した時点で、その全額が請求されます。',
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
    price:
      'Um relatório é pago com o seu crédito num plano pago. Antes de começar, você escolhe o máximo que ele pode custar, de {minPrice} a {maxPrice}, e nunca paga mais do que os limites que aceita.',
    trialPrices:
      'Os preços da Pesquisa profunda estão em fase de testes: não são definitivos e podem subir ou descer. Sugestões são bem-vindas.',
    cancel:
      'Se você cancelar, paga pelo trabalho já feito. Paramos imediatamente, cobramos exatamente o que seu relatório consumiu até aquele momento, mesmo que seja muito pouco, e devolvemos o restante ao seu crédito. O cancelamento não é compensado: o valor cobrado pelo trabalho feito nunca é devolvido.',
    cancelUpToFullPrice:
      'Se você cancelar, paramos imediatamente e você paga pelo trabalho já feito. A tarefa em si e cada opção são contadas separadamente. Até {fullPercent} do preço de cada uma, você paga exatamente o que foi consumido, mesmo que seja muito pouco, e o restante volta ao seu crédito. Acima de {fullPercent}, cobra-se o preço total dela, a menos que {successPercent} ou menos do que tentamos tenha dado certo: nesse caso você paga só o que foi consumido. O cancelamento não é compensado: o valor cobrado nunca é devolvido.',
    cancelAlwaysFull:
      'Se você cancelar, paramos imediatamente. Assim que a tarefa em si ou uma opção consome algo, cobra-se o preço total dela, a menos que {successPercent} ou menos do que tentamos tenha dado certo: nesse caso você paga só o que foi consumido. O cancelamento não é compensado: o valor cobrado nunca é devolvido.',
    jobPrice:
      'O preço da tarefa em si é o limite que você aceita, incluindo acréscimos, menos os preços das suas opções. O que falhou do nosso lado nunca conta como consumido.',
    neverRan:
      'Se uma opção que você adicionou nunca foi executada, o preço total dela volta automaticamente.',
    upToFullPrice:
      'Em um relatório concluído, completo ou parcial, a tarefa em si e cada opção são contadas separadamente. A parte que consumiu até {fullPercent} do seu preço custa exatamente o que consumiu. Acima de {fullPercent}, cobra-se o preço total dela.',
    alwaysExact:
      'Em um relatório concluído, completo ou parcial, a tarefa em si e cada opção custam exatamente o que consumiram.',
    alwaysFull:
      'Em um relatório concluído, completo ou parcial, assim que a tarefa em si ou uma opção começa, cobra-se o preço total dela.',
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
    price:
      'Отчёт на платном тарифе оплачивается из вашего кредита. До запуска вы выбираете, сколько он может стоить максимум, от {minPrice} до {maxPrice}, и никогда не платите больше принятых вами лимитов.',
    trialPrices:
      'Цены на глубокое исследование находятся на этапе тестирования: они не окончательны и могут расти или снижаться. Мы рады предложениям.',
    cancel:
      'Если вы отменяете задачу, вы платите за уже выполненную работу. Мы сразу останавливаемся, списываем ровно то, что отчёт израсходовал к этому моменту, даже если это совсем немного, и возвращаем остаток на ваш баланс. Отмена не компенсируется: списанное за выполненную работу никогда не возвращается.',
    cancelUpToFullPrice:
      'Если вы отменяете задачу, мы сразу останавливаемся, и вы платите за уже выполненную работу. Сама задача и каждая опция считаются отдельно. До {fullPercent} цены каждой части вы платите ровно за израсходованное, даже если это совсем немного, а остаток возвращается на ваш баланс. Свыше {fullPercent} списывается полная цена этой части, кроме случая, когда удалось {successPercent} или меньше того, что мы пытались сделать: тогда вы платите только за израсходованное. Отмена не компенсируется: списанное никогда не возвращается.',
    cancelAlwaysFull:
      'Если вы отменяете задачу, мы сразу останавливаемся. Как только сама задача или опция что-то израсходовала, списывается её полная цена, кроме случая, когда удалось {successPercent} или меньше того, что мы пытались сделать: тогда вы платите только за израсходованное. Отмена не компенсируется: списанное никогда не возвращается.',
    jobPrice:
      'Цена самой задачи — это принятый вами лимит с учётом пополнений за вычетом цен ваших опций. Работа, не удавшаяся по нашей вине, никогда не считается израсходованной.',
    neverRan:
      'Если добавленная вами опция ни разу не запускалась, её полная стоимость возвращается автоматически.',
    upToFullPrice:
      'В завершённом отчёте, полном или частичном, сама задача и каждая опция считаются отдельно. Часть, израсходовавшая не более {fullPercent} своей цены, стоит ровно столько, сколько израсходовано. Свыше {fullPercent} списывается её полная цена.',
    alwaysExact:
      'В завершённом отчёте, полном или частичном, сама задача и каждая опция стоят ровно столько, сколько израсходовали.',
    alwaysFull:
      'В завершённом отчёте, полном или частичном, за начатую задачу или опцию списывается полная цена.',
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
    price:
      'ค่ารายงานหักจากเครดิตของคุณบนแพ็กเกจแบบชำระเงิน ก่อนเริ่ม คุณเลือกได้ว่าจะให้มีค่าใช้จ่ายสูงสุดเท่าใด ตั้งแต่ {minPrice} ถึง {maxPrice} และคุณจะไม่ต้องจ่ายเกินวงเงินที่คุณยอมรับ',
    trialPrices: 'ราคาของการวิจัยเชิงลึกอยู่ในช่วงทดสอบ ยังไม่ใช่ราคาสุดท้าย และอาจปรับขึ้นหรือลงได้ ยินดีรับข้อเสนอแนะ',
    cancel:
      'หากคุณยกเลิก คุณต้องจ่ายค่างานที่ทำไปแล้ว เราจะหยุดทันที คิดเงินตามที่รายงานของคุณใช้ไปจนถึงขณะนั้นพอดี แม้จะน้อยมาก และคืนส่วนที่เหลือเข้าเครดิตของคุณ การยกเลิกไม่มีการชดเชย เงินที่คิดสำหรับงานที่ทำไปแล้วจะไม่มีการคืน',
    cancelUpToFullPrice:
      'หากคุณยกเลิก เราจะหยุดทันทีและคุณจ่ายค่างานที่ทำไปแล้ว ตัวงานและตัวเลือกแต่ละรายการคิดแยกกัน หากใช้ไปไม่เกิน {fullPercent} ของราคา คุณจ่ายตามที่ใช้จริงพอดี แม้จะน้อยมาก และส่วนที่เหลือจะคืนเข้าเครดิตของคุณ หากเกิน {fullPercent} จะคิดราคาเต็มของส่วนนั้น เว้นแต่งานที่เราลองทำสำเร็จเพียง {successPercent} หรือน้อยกว่า ในกรณีนั้นคุณจ่ายเฉพาะที่ใช้ไป การยกเลิกไม่มีการชดเชย เงินที่คิดไปแล้วจะไม่มีการคืน',
    cancelAlwaysFull:
      'หากคุณยกเลิก เราจะหยุดทันที เมื่อตัวงานหรือตัวเลือกใช้ไปแม้เพียงเล็กน้อย จะคิดราคาเต็มของส่วนนั้น เว้นแต่งานที่เราลองทำสำเร็จเพียง {successPercent} หรือน้อยกว่า ในกรณีนั้นคุณจ่ายเฉพาะที่ใช้ไป การยกเลิกไม่มีการชดเชย เงินที่คิดไปแล้วจะไม่มีการคืน',
    jobPrice:
      'ราคาของตัวงานคือวงเงินที่คุณยอมรับ รวมส่วนที่เติมเพิ่ม หักด้วยราคาตัวเลือกเสริมของคุณ งานที่ล้มเหลวจากฝั่งเราไม่นับเป็นส่วนที่ใช้ไป',
    neverRan: 'หากตัวเลือกที่คุณเพิ่มไม่เคยทำงาน คุณจะได้รับเงินค่าตัวเลือกนั้นคืนเต็มจำนวนโดยอัตโนมัติ',
    upToFullPrice:
      'ในรายงานที่เสร็จแล้ว ไม่ว่าครบถ้วนหรือบางส่วน ตัวงานและตัวเลือกแต่ละรายการนับแยกกัน ส่วนที่ใช้ไปไม่เกิน {fullPercent} ของราคาจะคิดตามที่ใช้จริง หากเกิน {fullPercent} จะคิดราคาเต็มของส่วนนั้น',
    alwaysExact: 'ในรายงานที่เสร็จแล้ว ไม่ว่าครบถ้วนหรือบางส่วน ตัวงานและตัวเลือกแต่ละรายการจะคิดตามที่ใช้จริง',
    alwaysFull:
      'ในรายงานที่เสร็จแล้ว ไม่ว่าครบถ้วนหรือบางส่วน เมื่อตัวงานหรือตัวเลือกเริ่มทำงานแล้วจะคิดราคาเต็มของส่วนนั้น',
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
    price:
      '报告费用在付费套餐中从您的额度支付。开始前，您可在 {minPrice} 到 {maxPrice} 之间选择最高费用，您支付的金额绝不会超过您接受的上限。',
    trialPrices: '深度研究的价格处于测试阶段：并非最终价格，可能上调或下调。欢迎提出建议。',
    cancel:
      '如果您取消，需要为已经完成的工作付费。我们会立即停止，按报告截至该时刻的实际消耗收费（即使很少），并将余额退回您的额度。取消不予补偿：已就完成的工作收取的费用绝不退还。',
    cancelUpToFullPrice:
      '如果您取消，我们会立即停止，您需为已经完成的工作付费。任务本身和每个可选项分别计算。消耗不超过其价格的{fullPercent}时，按实际消耗收费（即使很少），余额退回您的额度。超过{fullPercent}则收取该部分的全价，除非我们尝试的工作中只有{successPercent}或更少成功：此时您只需支付实际消耗。取消不予补偿：已收取的费用绝不退还。',
    cancelAlwaysFull:
      '如果您取消，我们会立即停止。任务本身或可选项只要有任何消耗，就收取其全价，除非我们尝试的工作中只有{successPercent}或更少成功：此时您只需支付实际消耗。取消不予补偿：已收取的费用绝不退还。',
    jobPrice:
      '任务本身的价格是您接受的上限（含追加金额）减去可选项的价格。因我方原因失败的工作绝不计入消耗。',
    neverRan: '如果您添加的可选项从未运行，其费用会自动全额退回。',
    upToFullPrice:
      '对于已完成的报告（完整或部分），任务本身与每个可选项分别计算。消耗不超过其价格{fullPercent}的部分按实际消耗收费；超过{fullPercent}则收取该部分的全价。',
    alwaysExact: '对于已完成的报告（完整或部分），任务本身与每个可选项均按实际消耗收费。',
    alwaysFull: '对于已完成的报告（完整或部分），任务本身或可选项一旦开始即收取其全价。',
    goodResult: '消耗达到价格的{fromPercent}起，我们视该可选项为有效结果：其已完成的工作不予退款。',
    delivered:
      '已完成的报告如交付的成果超过计划的{successPercent}，不予退款，按此处说明收费。如交付{successPercent}或更少，全部金额退回您的额度。取消适用上文的单独规则。',
    todayTitle: '深度研究：取消会怎样',
    today:
      '深度研究任务开始搜索后再取消，并不会撤销：付费任务仍会收费，套餐内任务仍计入次数。对于您自行停止的任务，我们不予补偿。',
  },
};
