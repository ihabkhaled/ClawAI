import { Locale } from '@/enums/locale.enum';
import type { MarketingVideosLocaleTranslation } from '@/types/i18n.types';

/**
 * The videos on the public marketing pages, in all 13 locales. Mounted at `marketing.videos`.
 *
 * One file, imported by each locale, so a missing locale or key is a type error rather than a raw
 * key on screen (`t()` takes a plain string and is not checked). Real translations, not English
 * placeholders. "Thread" and "ClawAI" are product names and stay as they are.
 */
export const MARKETING_VIDEOS_TRANSLATIONS: Record<Locale, MarketingVideosLocaleTranslation> = {
  [Locale.EN]: {
    action: {
      title: 'See ClawAI in action',
      body: 'Short videos on what ClawAI does. Each one loads from YouTube only when you press play.',
    },
    shortsSection: {
      title: 'ClawAI in short videos',
      body: 'Watch a short video about this topic. It loads from YouTube only when you press play.',
    },
    threadsSection: {
      title: 'ClawAI Threads in 30 seconds',
      body: 'Watch a short video about ClawAI Threads.',
    },
    stepsSection: {
      title: 'Watch the ClawAI Threads video in three parts',
      body: 'Three short clips from ClawAI Threads.',
    },
    researchSection: {
      title: 'Watch research work',
      body: 'A real research turn in the app, sped up. No sound.',
    },
    highlightsSection: {
      title: 'Watch Highlight Studio work',
      body: 'One real job in the app, with the waiting time cut out. No sound.',
    },
    durationLabel: '{seconds} seconds',
    facade: { play: 'Play video: {title}', frameTitle: '{title} (YouTube video)' },
    local: {
      combined: {
        title: 'ClawAI Threads in 30 seconds',
        description: 'A 30-second video about ClawAI Threads.',
      },
      part: {
        title: 'ClawAI Threads video, part {n} of {total}',
        description: 'One of three short clips from ClawAI Threads.',
      },
      research: {
        title: 'Research in rounds, in the app',
        description:
          'A question about intermittent fasting and heart disease: ClawAI searches the web and academic sources, checks what is missing, searches again, then answers with numbered sources.',
      },
      highlights: {
        title: 'Highlight Studio: from a link to finished clips',
        description:
          'A real job on a free account, in this order: paste a link to a NASA video; pick three AI models, in a list that marks the ones that see images; choose the clips; read that ClawAI covers this video and that the results can be downloaded for 2 hours; start; follow the progress; then see the finished clips, their titles, descriptions and tags, and the time left to download them. Footage: NASA Science, “NASA ScienceCasts: Observing Lightning from the International Space Station” (youtube.com/watch?v=KRTJyDkb0EU), CC BY. The thumbnails of the app’s vertical clips are blurred here, so no person or logo from the footage shows. NASA does not endorse ClawAI.',
      },
    },
  },
  [Locale.AR]: {
    action: {
      title: 'شاهد ClawAI أثناء العمل',
      body: 'مقاطع فيديو قصيرة عمّا يفعله ClawAI. كل مقطع يُحمَّل من YouTube فقط عند الضغط على التشغيل.',
    },
    shortsSection: {
      title: 'ClawAI في مقاطع قصيرة',
      body: 'شاهد مقطعًا قصيرًا عن هذا الموضوع. يُحمَّل من YouTube فقط عند الضغط على التشغيل.',
    },
    threadsSection: {
      title: 'ClawAI Threads في 30 ثانية',
      body: 'شاهد فيديو قصيرًا عن ClawAI Threads.',
    },
    stepsSection: {
      title: 'شاهد فيديو ClawAI Threads في ثلاثة أجزاء',
      body: 'ثلاثة مقاطع قصيرة من ClawAI Threads.',
    },
    researchSection: {
      title: 'شاهد البحث أثناء العمل',
      body: 'عملية بحث حقيقية داخل التطبيق، بسرعة مضاعفة. بلا صوت.',
    },
    highlightsSection: {
      title: 'شاهد Highlight Studio أثناء العمل',
      body: 'مهمة حقيقية واحدة داخل التطبيق، بعد حذف وقت الانتظار. بلا صوت.',
    },
    durationLabel: '{seconds} ثانية',
    facade: { play: 'تشغيل الفيديو: {title}', frameTitle: '{title} (فيديو YouTube)' },
    local: {
      combined: {
        title: 'ClawAI Threads في 30 ثانية',
        description: 'فيديو مدته 30 ثانية عن ClawAI Threads.',
      },
      part: {
        title: 'فيديو ClawAI Threads، الجزء {n} من {total}',
        description: 'أحد ثلاثة مقاطع قصيرة من ClawAI Threads.',
      },
      research: {
        title: 'البحث على جولات داخل التطبيق',
        description:
          'سؤال عن الصيام المتقطع ومرض القلب: تبحث ClawAI في الويب والمصادر الأكاديمية، وتتحقق مما ينقص، ثم تبحث مرة أخرى وتجيب مع مصادر مرقّمة.',
      },
      highlights: {
        title: 'Highlight Studio: من رابط إلى مقاطع جاهزة',
        description:
          'مهمة حقيقية على حساب مجاني بهذا الترتيب: لصق رابط فيديو من NASA؛ واختيار ثلاثة نماذج ذكاء اصطناعي من قائمة تميّز النماذج التي ترى الصور؛ ثم تحديد المقاطع المطلوبة؛ وقراءة أن ClawAI تتحمّل تكلفة هذا الفيديو وأن النتائج متاحة للتنزيل لمدة ساعتين؛ ثم البدء ومتابعة التقدّم؛ وأخيرًا عرض المقاطع الجاهزة بعناوينها وأوصافها ووسومها والوقت المتبقي لتنزيلها. اللقطات: NASA Science، “NASA ScienceCasts: Observing Lightning from the International Space Station” (youtube.com/watch?v=KRTJyDkb0EU)، برخصة CC BY. الصور المصغّرة للمقاطع العمودية التي أنشأها التطبيق مموّهة هنا، فلا يظهر أي شخص أو شعار من اللقطات. لا تُعدّ NASA داعمة لـ ClawAI.',
      },
    },
  },
  [Locale.FR]: {
    action: {
      title: 'ClawAI en action',
      body: 'De courtes vidéos sur ce que fait ClawAI. Chacune ne se charge depuis YouTube que lorsque vous appuyez sur lecture.',
    },
    shortsSection: {
      title: 'ClawAI en vidéos courtes',
      body: 'Regardez une courte vidéo sur ce sujet. Elle ne se charge depuis YouTube que lorsque vous appuyez sur lecture.',
    },
    threadsSection: {
      title: 'ClawAI Threads en 30 secondes',
      body: 'Regardez une courte vidéo sur ClawAI Threads.',
    },
    stepsSection: {
      title: 'Regardez la vidéo ClawAI Threads en trois parties',
      body: 'Trois courts extraits de ClawAI Threads.',
    },
    researchSection: {
      title: 'La recherche en action',
      body: 'Une vraie recherche dans l’application, en accéléré. Sans son.',
    },
    highlightsSection: {
      title: 'Highlight Studio en action',
      body: 'Une vraie tâche dans l’application, sans les temps d’attente. Sans son.',
    },
    durationLabel: '{seconds} secondes',
    facade: { play: 'Lire la vidéo : {title}', frameTitle: '{title} (vidéo YouTube)' },
    local: {
      combined: {
        title: 'ClawAI Threads en 30 secondes',
        description: 'Une vidéo de 30 secondes sur ClawAI Threads.',
      },
      part: {
        title: 'Vidéo ClawAI Threads, partie {n} sur {total}',
        description: 'Un des trois courts extraits de ClawAI Threads.',
      },
      research: {
        title: 'La recherche par tours dans l’application',
        description:
          'Une question sur le jeûne intermittent et les maladies cardiaques : ClawAI cherche sur le web et dans les sources scientifiques, vérifie ce qui manque, cherche à nouveau puis répond avec des sources numérotées.',
      },
      highlights: {
        title: 'Highlight Studio : d’un lien aux clips terminés',
        description:
          'Une vraie tâche avec un compte gratuit, dans cet ordre : coller le lien d’une vidéo de la NASA ; choisir trois modèles d’IA dans une liste qui signale ceux qui voient les images ; définir les clips ; lire que ClawAI prend cette vidéo en charge et que les résultats se téléchargent pendant 2 heures ; lancer ; suivre la progression ; puis voir les clips terminés avec leurs titres, descriptions et tags, et le temps restant pour les télécharger. Images : NASA Science, “NASA ScienceCasts: Observing Lightning from the International Space Station” (youtube.com/watch?v=KRTJyDkb0EU), CC BY. Les miniatures des clips verticaux de l’application sont floutées ici, pour qu’aucune personne ni aucun logo des images n’apparaisse. La NASA ne cautionne pas ClawAI.',
      },
    },
  },
  [Locale.IT]: {
    action: {
      title: 'ClawAI in azione',
      body: 'Brevi video su ciò che fa ClawAI. Ciascuno si carica da YouTube solo quando premi play.',
    },
    shortsSection: {
      title: 'ClawAI in brevi video',
      body: 'Guarda un breve video su questo argomento. Si carica da YouTube solo quando premi play.',
    },
    threadsSection: {
      title: 'ClawAI Threads in 30 secondi',
      body: 'Guarda un breve video su ClawAI Threads.',
    },
    stepsSection: {
      title: 'Guarda il video di ClawAI Threads in tre parti',
      body: 'Tre brevi clip di ClawAI Threads.',
    },
    researchSection: {
      title: 'La ricerca in azione',
      body: 'Una vera ricerca nell’app, accelerata. Senza audio.',
    },
    highlightsSection: {
      title: 'Guarda Highlight Studio al lavoro',
      body: 'Un lavoro vero nell’app, senza i tempi di attesa. Senza audio.',
    },
    durationLabel: '{seconds} secondi',
    facade: { play: 'Riproduci il video: {title}', frameTitle: '{title} (video YouTube)' },
    local: {
      combined: {
        title: 'ClawAI Threads in 30 secondi',
        description: 'Un video di 30 secondi su ClawAI Threads.',
      },
      part: {
        title: 'Video di ClawAI Threads, parte {n} di {total}',
        description: 'Una delle tre brevi clip di ClawAI Threads.',
      },
      research: {
        title: 'Ricerca a giri nell’app',
        description:
          'Una domanda su digiuno intermittente e malattie cardiache: ClawAI cerca sul web e in fonti accademiche, controlla che cosa manca, cerca di nuovo e risponde con fonti numerate.',
      },
      highlights: {
        title: 'Highlight Studio: da un link alle clip finite',
        description:
          'Un lavoro vero con un account gratuito, in quest’ordine: incollare il link di un video della NASA; scegliere tre modelli di IA da un elenco che indica quali vedono le immagini; definire le clip; leggere che ClawAI copre questo video e che i risultati si possono scaricare per 2 ore; avviare; seguire l’avanzamento; poi vedere le clip finite con titoli, descrizioni e tag, e il tempo rimasto per scaricarle. Immagini: NASA Science, “NASA ScienceCasts: Observing Lightning from the International Space Station” (youtube.com/watch?v=KRTJyDkb0EU), CC BY. Le miniature delle clip verticali create dall’app sono sfocate, così non si vede nessuna persona né alcun logo delle immagini. La NASA non sostiene ClawAI.',
      },
    },
  },
  [Locale.DE]: {
    action: {
      title: 'ClawAI in Aktion',
      body: 'Kurze Videos darüber, was ClawAI kann. Jedes lädt erst von YouTube, wenn Sie auf Wiedergabe drücken.',
    },
    shortsSection: {
      title: 'ClawAI in Kurzvideos',
      body: 'Sehen Sie ein Kurzvideo zu diesem Thema. Es lädt erst von YouTube, wenn Sie auf Wiedergabe drücken.',
    },
    threadsSection: {
      title: 'ClawAI Threads in 30 Sekunden',
      body: 'Sieh dir ein kurzes Video über ClawAI Threads an.',
    },
    stepsSection: {
      title: 'Das ClawAI-Threads-Video in drei Teilen',
      body: 'Drei kurze Clips zu ClawAI Threads.',
    },
    researchSection: {
      title: 'So arbeitet die Recherche',
      body: 'Eine echte Recherche in der App, beschleunigt. Ohne Ton.',
    },
    highlightsSection: {
      title: 'Highlight Studio bei der Arbeit',
      body: 'Ein echter Auftrag in der App, ohne die Wartezeit. Ohne Ton.',
    },
    durationLabel: '{seconds} Sekunden',
    facade: { play: 'Video abspielen: {title}', frameTitle: '{title} (YouTube-Video)' },
    local: {
      combined: {
        title: 'ClawAI Threads in 30 Sekunden',
        description: 'Ein 30-Sekunden-Video über ClawAI Threads.',
      },
      part: {
        title: 'ClawAI-Threads-Video, Teil {n} von {total}',
        description: 'Einer von drei kurzen Clips zu ClawAI Threads.',
      },
      research: {
        title: 'Recherche in Runden in der App',
        description:
          'Eine Frage zu Intervallfasten und Herzkrankheiten: ClawAI durchsucht Web und wissenschaftliche Quellen, prüft, was fehlt, sucht erneut und antwortet mit nummerierten Quellen.',
      },
      highlights: {
        title: 'Highlight Studio: vom Link zu fertigen Clips',
        description:
          'Ein echter Auftrag mit einem kostenlosen Konto, in dieser Reihenfolge: einen Link zu einem NASA-Video einfügen; drei KI-Modelle wählen, aus einer Liste, die kennzeichnet, welche Bilder sehen; die Clips festlegen; lesen, dass ClawAI dieses Video übernimmt und die Ergebnisse 2 Stunden lang heruntergeladen werden können; starten; den Fortschritt verfolgen; dann die fertigen Clips mit Titeln, Beschreibungen und Tags sowie die verbleibende Zeit zum Herunterladen ansehen. Bildmaterial: NASA Science, “NASA ScienceCasts: Observing Lightning from the International Space Station” (youtube.com/watch?v=KRTJyDkb0EU), CC BY. Die Vorschaubilder der Hochformat-Clips sind hier unscharf, damit weder Personen noch Logos aus dem Bildmaterial zu sehen sind. Die NASA unterstützt ClawAI nicht.',
      },
    },
  },
  [Locale.ES]: {
    action: {
      title: 'ClawAI en acción',
      body: 'Vídeos cortos sobre lo que hace ClawAI. Cada uno se carga desde YouTube solo cuando pulsas reproducir.',
    },
    shortsSection: {
      title: 'ClawAI en vídeos cortos',
      body: 'Mira un vídeo corto sobre este tema. Se carga desde YouTube solo cuando pulsas reproducir.',
    },
    threadsSection: {
      title: 'ClawAI Threads en 30 segundos',
      body: 'Mira un video corto sobre ClawAI Threads.',
    },
    stepsSection: {
      title: 'Mira el video de ClawAI Threads en tres partes',
      body: 'Tres clips cortos de ClawAI Threads.',
    },
    researchSection: {
      title: 'Mira cómo investiga',
      body: 'Una investigación real en la app, acelerada. Sin sonido.',
    },
    highlightsSection: {
      title: 'Mira Highlight Studio en acción',
      body: 'Un trabajo real en la aplicación, sin los tiempos de espera. Sin sonido.',
    },
    durationLabel: '{seconds} segundos',
    facade: { play: 'Reproducir vídeo: {title}', frameTitle: '{title} (vídeo de YouTube)' },
    local: {
      combined: {
        title: 'ClawAI Threads en 30 segundos',
        description: 'Un video de 30 segundos sobre ClawAI Threads.',
      },
      part: {
        title: 'Video de ClawAI Threads, parte {n} de {total}',
        description: 'Uno de los tres clips cortos de ClawAI Threads.',
      },
      research: {
        title: 'Investigación por rondas en la app',
        description:
          'Una pregunta sobre ayuno intermitente y enfermedad cardíaca: ClawAI busca en la web y en fuentes académicas, comprueba qué falta, vuelve a buscar y responde con fuentes numeradas.',
      },
      highlights: {
        title: 'Highlight Studio: de un enlace a los clips terminados',
        description:
          'Un trabajo real con una cuenta gratuita, en este orden: pegar el enlace de un vídeo de la NASA; elegir tres modelos de IA en una lista que indica cuáles ven imágenes; definir los clips; leer que ClawAI cubre este vídeo y que los resultados se pueden descargar durante 2 horas; empezar; seguir el progreso; y ver los clips terminados con sus títulos, descripciones y etiquetas, y el tiempo que queda para descargarlos. Imágenes: NASA Science, “NASA ScienceCasts: Observing Lightning from the International Space Station” (youtube.com/watch?v=KRTJyDkb0EU), CC BY. Las miniaturas de los clips verticales de la aplicación aparecen difuminadas para que no se vea ninguna persona ni logotipo de las imágenes. La NASA no respalda a ClawAI.',
      },
    },
  },
  [Locale.RU]: {
    action: {
      title: 'ClawAI в действии',
      body: 'Короткие видео о том, что умеет ClawAI. Каждое загружается с YouTube только после нажатия «Воспроизвести».',
    },
    shortsSection: {
      title: 'ClawAI в коротких видео',
      body: 'Посмотрите короткое видео на эту тему. Оно загружается с YouTube только после нажатия «Воспроизвести».',
    },
    threadsSection: {
      title: 'ClawAI Threads за 30 секунд',
      body: 'Посмотрите короткое видео о ClawAI Threads.',
    },
    stepsSection: {
      title: 'Видео о ClawAI Threads в трёх частях',
      body: 'Три коротких ролика о ClawAI Threads.',
    },
    researchSection: {
      title: 'Как идёт исследование',
      body: 'Настоящее исследование в приложении, ускоренное. Без звука.',
    },
    highlightsSection: {
      title: 'Highlight Studio в работе',
      body: 'Одно настоящее задание в приложении, без времени ожидания. Без звука.',
    },
    durationLabel: '{seconds} сек.',
    facade: { play: 'Воспроизвести видео: {title}', frameTitle: '{title} (видео YouTube)' },
    local: {
      combined: {
        title: 'ClawAI Threads за 30 секунд',
        description: '30-секундное видео о ClawAI Threads.',
      },
      part: {
        title: 'Видео о ClawAI Threads, часть {n} из {total}',
        description: 'Один из трёх коротких роликов о ClawAI Threads.',
      },
      research: {
        title: 'Исследование раундами в приложении',
        description:
          'Вопрос об интервальном голодании и болезнях сердца: ClawAI ищет в вебе и научных источниках, проверяет, чего не хватает, ищет снова и отвечает с пронумерованными источниками.',
      },
      highlights: {
        title: 'Highlight Studio: от ссылки до готовых клипов',
        description:
          'Настоящее задание в бесплатном аккаунте, по порядку: вставить ссылку на видео NASA; выбрать три ИИ-модели из списка, где отмечены те, что видят изображения; задать клипы; прочитать, что это видео оплачивает ClawAI и что результаты можно скачивать 2 часа; запустить; следить за ходом работы; затем увидеть готовые клипы с названиями, описаниями и тегами и время, оставшееся на скачивание. Видеоматериал: NASA Science, “NASA ScienceCasts: Observing Lightning from the International Space Station” (youtube.com/watch?v=KRTJyDkb0EU), CC BY. Миниатюры вертикальных клипов здесь размыты, чтобы не было видно людей и логотипов из видеоматериала. NASA не одобряет и не рекламирует ClawAI.',
      },
    },
  },
  [Locale.PT]: {
    action: {
      title: 'Veja o ClawAI em ação',
      body: 'Vídeos curtos sobre o que o ClawAI faz. Cada um só é carregado do YouTube quando você toca em reproduzir.',
    },
    shortsSection: {
      title: 'ClawAI em vídeos curtos',
      body: 'Assista a um vídeo curto sobre este tema. Ele só é carregado do YouTube quando você toca em reproduzir.',
    },
    threadsSection: {
      title: 'ClawAI Threads em 30 segundos',
      body: 'Assista a um vídeo curto sobre o ClawAI Threads.',
    },
    stepsSection: {
      title: 'Assista ao vídeo do ClawAI Threads em três partes',
      body: 'Três clipes curtos do ClawAI Threads.',
    },
    researchSection: {
      title: 'Veja a pesquisa em ação',
      body: 'Uma pesquisa real no app, acelerada. Sem som.',
    },
    highlightsSection: {
      title: 'Veja o Highlight Studio em ação',
      body: 'Um trabalho real no aplicativo, sem o tempo de espera. Sem som.',
    },
    durationLabel: '{seconds} segundos',
    facade: { play: 'Reproduzir vídeo: {title}', frameTitle: '{title} (vídeo do YouTube)' },
    local: {
      combined: {
        title: 'ClawAI Threads em 30 segundos',
        description: 'Um vídeo de 30 segundos sobre o ClawAI Threads.',
      },
      part: {
        title: 'Vídeo do ClawAI Threads, parte {n} de {total}',
        description: 'Um dos três clipes curtos do ClawAI Threads.',
      },
      research: {
        title: 'Pesquisa em rodadas no app',
        description:
          'Uma pergunta sobre jejum intermitente e doença cardíaca: o ClawAI busca na web e em fontes acadêmicas, verifica o que falta, busca de novo e responde com fontes numeradas.',
      },
      highlights: {
        title: 'Highlight Studio: de um link aos clipes prontos',
        description:
          'Um trabalho real em uma conta gratuita, nesta ordem: colar o link de um vídeo da NASA; escolher três modelos de IA em uma lista que marca os que enxergam imagens; definir os clipes; ler que a ClawAI cobre este vídeo e que os resultados podem ser baixados por 2 horas; iniciar; acompanhar o progresso; e ver os clipes prontos com títulos, descrições e tags, além do tempo que resta para baixá-los. Imagens: NASA Science, “NASA ScienceCasts: Observing Lightning from the International Space Station” (youtube.com/watch?v=KRTJyDkb0EU), CC BY. As miniaturas dos clipes verticais do aplicativo estão desfocadas aqui, para que nenhuma pessoa ou logotipo das imagens apareça. A NASA não endossa a ClawAI.',
      },
    },
  },
  [Locale.HI]: {
    action: {
      title: 'ClawAI को काम करते देखें',
      body: 'ClawAI क्या करता है, इस पर छोटे वीडियो। हर वीडियो YouTube से तभी लोड होता है जब आप प्ले दबाते हैं।',
    },
    shortsSection: {
      title: 'छोटे वीडियो में ClawAI',
      body: 'इस विषय पर एक छोटा वीडियो देखें। यह YouTube से तभी लोड होता है जब आप प्ले दबाते हैं।',
    },
    threadsSection: {
      title: '30 सेकंड में ClawAI Threads',
      body: 'ClawAI Threads के बारे में एक छोटा वीडियो देखें।',
    },
    stepsSection: {
      title: 'ClawAI Threads वीडियो तीन भागों में देखें',
      body: 'ClawAI Threads के तीन छोटे क्लिप।',
    },
    researchSection: {
      title: 'शोध को काम करते देखें',
      body: 'ऐप में एक वास्तविक शोध, तेज़ गति में। बिना आवाज़।',
    },
    highlightsSection: {
      title: 'Highlight Studio को काम करते देखें',
      body: 'ऐप में एक असली जॉब, इंतज़ार का समय हटाकर। बिना आवाज़।',
    },
    durationLabel: '{seconds} सेकंड',
    facade: { play: 'वीडियो चलाएँ: {title}', frameTitle: '{title} (YouTube वीडियो)' },
    local: {
      combined: {
        title: '30 सेकंड में ClawAI Threads',
        description: 'ClawAI Threads के बारे में 30 सेकंड का वीडियो।',
      },
      part: {
        title: 'ClawAI Threads वीडियो, भाग {n} / {total}',
        description: 'ClawAI Threads के तीन छोटे क्लिप में से एक।',
      },
      research: {
        title: 'ऐप में कई दौर का शोध',
        description:
          'इंटरमिटेंट फ़ास्टिंग और हृदय रोग पर एक प्रश्न: ClawAI वेब और शैक्षणिक स्रोतों में खोजता है, जाँचता है कि क्या बाकी है, फिर खोजता है और क्रमांकित स्रोतों के साथ उत्तर देता है।',
      },
      highlights: {
        title: 'Highlight Studio: एक लिंक से तैयार क्लिप तक',
        description:
          'मुफ़्त खाते पर एक असली जॉब, इस क्रम में: NASA के वीडियो का लिंक चिपकाना; ऐसी सूची से तीन AI मॉडल चुनना जिसमें तस्वीरें देख सकने वाले मॉडल चिह्नित हैं; क्लिप तय करना; यह पढ़ना कि इस वीडियो का खर्च ClawAI उठाता है और नतीजे 2 घंटे तक डाउनलोड किए जा सकते हैं; शुरू करना; प्रगति देखना; फिर शीर्षक, विवरण और टैग के साथ तैयार क्लिप और डाउनलोड के लिए बचा समय देखना। फ़ुटेज: NASA Science, “NASA ScienceCasts: Observing Lightning from the International Space Station” (youtube.com/watch?v=KRTJyDkb0EU), CC BY. ऐप की बनाई खड़ी क्लिप के थंबनेल यहाँ धुंधले किए गए हैं, ताकि फ़ुटेज का कोई व्यक्ति या लोगो न दिखे। NASA, ClawAI का समर्थन नहीं करता।',
      },
    },
  },
  [Locale.JA]: {
    action: {
      title: 'ClawAI の動きを見る',
      body: 'ClawAI でできることを紹介する短い動画です。再生を押したときにだけ YouTube から読み込まれます。',
    },
    shortsSection: {
      title: '短い動画で見る ClawAI',
      body: 'このテーマの短い動画をご覧ください。再生を押したときにだけ YouTube から読み込まれます。',
    },
    threadsSection: {
      title: '30秒でわかる ClawAI Threads',
      body: 'ClawAI Threads の短い動画をご覧ください。',
    },
    stepsSection: {
      title: 'ClawAI Threads の動画を3つのパートで見る',
      body: 'ClawAI Threads の短いクリップ3本です。',
    },
    researchSection: {
      title: '調査の様子を見る',
      body: 'アプリ内の実際の調査を早送りで。音声はありません。',
    },
    highlightsSection: {
      title: 'Highlight Studio の動きを見る',
      body: 'アプリでの実際のジョブ1件です。待ち時間はカットしています。音声はありません。',
    },
    durationLabel: '{seconds} 秒',
    facade: { play: '動画を再生: {title}', frameTitle: '{title}(YouTube 動画)' },
    local: {
      combined: {
        title: '30秒でわかる ClawAI Threads',
        description: 'ClawAI Threads についての30秒の動画です。',
      },
      part: {
        title: 'ClawAI Threads の動画 パート{n}/{total}',
        description: 'ClawAI Threads の短いクリップ3本のうちの1本です。',
      },
      research: {
        title: 'アプリで進むラウンド制の調査',
        description:
          '間欠的断食と心臓病についての質問。ClawAI はウェブと学術情報源を検索し、足りない点を確認して再び検索し、番号付きの出典を添えて回答します。',
      },
      highlights: {
        title: 'Highlight Studio：リンクから完成クリップまで',
        description:
          '無料アカウントでの実際のジョブを順に紹介します。NASA の動画のリンクを貼り付け、画像を認識できるモデルに印が付いた一覧から AI モデルを3つ選び、作りたいクリップを指定します。この動画の費用は ClawAI が負担することと、結果は2時間ダウンロードできることを確認して開始し、進行状況を追います。最後に、完成したクリップとそのタイトル、説明、タグ、ダウンロードできる残り時間を確認します。映像：NASA Science、“NASA ScienceCasts: Observing Lightning from the International Space Station”（youtube.com/watch?v=KRTJyDkb0EU）、CC BY。映像内の人物やロゴが映らないよう、アプリが作成した縦型クリップのサムネイルはぼかしています。NASA は ClawAI を推奨していません。',
      },
    },
  },
  [Locale.TH]: {
    action: {
      title: 'ดู ClawAI ทำงานจริง',
      body: 'วิดีโอสั้นเกี่ยวกับสิ่งที่ ClawAI ทำได้ แต่ละคลิปจะโหลดจาก YouTube ก็ต่อเมื่อคุณกดเล่นเท่านั้น',
    },
    shortsSection: {
      title: 'ClawAI ในวิดีโอสั้น',
      body: 'ดูวิดีโอสั้นเกี่ยวกับหัวข้อนี้ จะโหลดจาก YouTube ก็ต่อเมื่อคุณกดเล่นเท่านั้น',
    },
    threadsSection: {
      title: 'ClawAI Threads ใน 30 วินาที',
      body: 'ดูวิดีโอสั้นเกี่ยวกับ ClawAI Threads',
    },
    stepsSection: {
      title: 'ดูวิดีโอ ClawAI Threads แบบสามตอน',
      body: 'คลิปสั้นสามคลิปจาก ClawAI Threads',
    },
    researchSection: {
      title: 'ดูการค้นคว้าขณะทำงาน',
      body: 'การค้นคว้าจริงในแอป เร่งความเร็ว ไม่มีเสียง',
    },
    highlightsSection: {
      title: 'ดู Highlight Studio ขณะทำงาน',
      body: 'งานจริงหนึ่งงานในแอป โดยตัดช่วงเวลารอออก ไม่มีเสียง',
    },
    durationLabel: '{seconds} วินาที',
    facade: { play: 'เล่นวิดีโอ: {title}', frameTitle: '{title} (วิดีโอ YouTube)' },
    local: {
      combined: {
        title: 'ClawAI Threads ใน 30 วินาที',
        description: 'วิดีโอความยาว 30 วินาทีเกี่ยวกับ ClawAI Threads',
      },
      part: {
        title: 'วิดีโอ ClawAI Threads ตอนที่ {n} จาก {total}',
        description: 'หนึ่งในสามคลิปสั้นจาก ClawAI Threads',
      },
      research: {
        title: 'การค้นคว้าหลายรอบในแอป',
        description:
          'คำถามเรื่องการอดอาหารเป็นช่วงกับโรคหัวใจ: ClawAI ค้นเว็บและแหล่งวิชาการ ตรวจว่ายังขาดอะไร ค้นอีกครั้ง แล้วตอบพร้อมแหล่งอ้างอิงที่มีหมายเลข',
      },
      highlights: {
        title: 'Highlight Studio: จากลิงก์สู่คลิปที่เสร็จแล้ว',
        description:
          'งานจริงบนบัญชีฟรี ตามลำดับดังนี้: วางลิงก์วิดีโอของ NASA เลือกโมเดล AI สามตัวจากรายการที่ระบุว่าตัวใดมองเห็นภาพได้ กำหนดคลิปที่ต้องการ อ่านว่า ClawAI ออกค่าใช้จ่ายของวิดีโอนี้ และดาวน์โหลดผลลัพธ์ได้ภายใน 2 ชั่วโมง กดเริ่มและติดตามความคืบหน้า จากนั้นดูคลิปที่เสร็จแล้วพร้อมชื่อ คำอธิบาย แท็ก และเวลาที่เหลือสำหรับดาวน์โหลด ภาพวิดีโอ: NASA Science, “NASA ScienceCasts: Observing Lightning from the International Space Station” (youtube.com/watch?v=KRTJyDkb0EU), CC BY ภาพขนาดย่อของคลิปแนวตั้งที่แอปสร้างถูกเบลอไว้ เพื่อไม่ให้เห็นบุคคลหรือโลโก้จากภาพวิดีโอ NASA ไม่ได้ให้การรับรอง ClawAI',
      },
    },
  },
  [Locale.FA]: {
    action: {
      title: 'ClawAI را در عمل ببینید',
      body: 'ویدیوهای کوتاه درباره کارهایی که ClawAI انجام می‌دهد. هر ویدیو فقط وقتی پخش را بزنید از YouTube بارگیری می‌شود.',
    },
    shortsSection: {
      title: 'ClawAI در ویدیوهای کوتاه',
      body: 'یک ویدیوی کوتاه درباره این موضوع ببینید. فقط وقتی پخش را بزنید از YouTube بارگیری می‌شود.',
    },
    threadsSection: {
      title: 'ClawAI Threads در ۳۰ ثانیه',
      body: 'یک ویدیوی کوتاه درباره ClawAI Threads ببینید.',
    },
    stepsSection: {
      title: 'ویدیوی ClawAI Threads را در سه بخش ببینید',
      body: 'سه کلیپ کوتاه از ClawAI Threads.',
    },
    researchSection: {
      title: 'پژوهش را در حال کار ببینید',
      body: 'یک پژوهش واقعی در برنامه، با سرعت بیشتر. بدون صدا.',
    },
    highlightsSection: {
      title: 'Highlight Studio را در حال کار ببینید',
      body: 'یک کار واقعی در برنامه، با حذف زمان انتظار. بدون صدا.',
    },
    durationLabel: '{seconds} ثانیه',
    facade: { play: 'پخش ویدیو: {title}', frameTitle: '{title} (ویدیوی YouTube)' },
    local: {
      combined: {
        title: 'ClawAI Threads در ۳۰ ثانیه',
        description: 'ویدیویی ۳۰ ثانیه‌ای درباره ClawAI Threads.',
      },
      part: {
        title: 'ویدیوی ClawAI Threads، بخش {n} از {total}',
        description: 'یکی از سه کلیپ کوتاه ClawAI Threads.',
      },
      research: {
        title: 'پژوهش مرحله‌ای در برنامه',
        description:
          'پرسشی درباره روزه‌داری متناوب و بیماری قلبی: ClawAI در وب و منابع علمی جستجو می‌کند، کمبودها را بررسی می‌کند، دوباره جستجو می‌کند و با منابع شماره‌دار پاسخ می‌دهد.',
      },
      highlights: {
        title: 'Highlight Studio: از پیوند تا کلیپ‌های آماده',
        description:
          'یک کار واقعی با حساب رایگان، به این ترتیب: چسباندن پیوند یک ویدئوی NASA؛ انتخاب سه مدل هوش مصنوعی از فهرستی که مدل‌های دارای توان دیدن تصویر را مشخص می‌کند؛ تعیین کلیپ‌ها؛ خواندن اینکه هزینهٔ این ویدئو با ClawAI است و نتایج تا ۲ ساعت قابل دانلودند؛ شروع و دنبال کردن پیشرفت؛ و سپس دیدن کلیپ‌های آماده با عنوان، توضیح و برچسب و زمان باقی‌مانده برای دانلود. تصاویر: NASA Science، “NASA ScienceCasts: Observing Lightning from the International Space Station” (youtube.com/watch?v=KRTJyDkb0EU)، با مجوز CC BY. تصویرهای بندانگشتی کلیپ‌های عمودی ساختهٔ برنامه اینجا محو شده‌اند تا هیچ فرد یا نشانی از تصاویر دیده نشود. NASA از ClawAI پشتیبانی یا آن را تأیید نمی‌کند.',
      },
    },
  },
  [Locale.ZH]: {
    action: {
      title: '看看 ClawAI 的实际效果',
      body: '介绍 ClawAI 功能的短视频。每个视频只有在你点击播放后才会从 YouTube 加载。',
    },
    shortsSection: {
      title: '短视频里的 ClawAI',
      body: '观看一段关于这个主题的短视频。只有在你点击播放后才会从 YouTube 加载。',
    },
    threadsSection: {
      title: '30 秒了解 ClawAI Threads',
      body: '观看关于 ClawAI Threads 的短视频。',
    },
    stepsSection: {
      title: '分三部分观看 ClawAI Threads 视频',
      body: '来自 ClawAI Threads 的三个短片段。',
    },
    researchSection: {
      title: '查看研究过程',
      body: '应用内一次真实研究的快放，无声音。',
    },
    highlightsSection: {
      title: '观看 Highlight Studio 的实际运行',
      body: '应用中的一个真实任务，已剪掉等待时间。无声音。',
    },
    durationLabel: '{seconds} 秒',
    facade: { play: '播放视频：{title}', frameTitle: '{title}（YouTube 视频）' },
    local: {
      combined: {
        title: '30 秒了解 ClawAI Threads',
        description: '关于 ClawAI Threads 的 30 秒视频。',
      },
      part: {
        title: 'ClawAI Threads 视频，第 {n} 部分，共 {total} 部分',
        description: 'ClawAI Threads 三个短片段之一。',
      },
      research: {
        title: '应用内的分轮研究',
        description:
          '一个关于间歇性断食与心脏病的问题：ClawAI 搜索网络和学术来源，检查还缺什么，再次搜索，然后给出带编号来源的回答。',
      },
      highlights: {
        title: 'Highlight Studio：从链接到成品短片',
        description:
          '一个免费账户上的真实任务，依次为：粘贴一段 NASA 视频的链接；在标明哪些模型能识别图像的列表中选择三个 AI 模型；设定想要的短片；阅读说明：此视频的费用由 ClawAI 承担，结果可在 2 小时内下载；开始任务并查看进度；最后查看生成的短片及其标题、简介和标签，以及剩余的下载时间。画面：NASA Science，“NASA ScienceCasts: Observing Lightning from the International Space Station”（youtube.com/watch?v=KRTJyDkb0EU），CC BY。为避免画面中的人物和标志出现，应用生成的竖屏短片缩略图在此已做模糊处理。NASA 并未为 ClawAI 背书。',
      },
    },
  },
};
