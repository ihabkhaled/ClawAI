import type { FileLexiconSource } from '../types/file-lexicon.types';

/**
 * The words of a short file request, per language: what each word does, not which sentences exist. A
 * word no list knows makes a message ordinary chat, so a missing word costs a file and never makes one.
 */

/** Typed inside every language next to its own words. */
export const FILE_LEXICON_SHARED: FileLexiconSource = {
  change: 'convert, export, save, download, zip up',
  give: 'send',
  file: 'file, format, version, copy',
  media:
    'qr code, qr-code, qrcode, barcode, código qr, codigo qr, codice qr, code qr, qr код, qr-код, qrコード, qr코드, qr 코드, qr कोड, qr kod, photo, image, video, audio, screenshot',
  small:
    'please, pls, plz, plzz, plss, thanks, thx, ok, okay, sorry, bro, hey, hi, hello, now, just',
  work: 'cv, proposal, report, invoice, budget, checklist, newsletter, portfolio, brochure, flyer, business plan, study plan, cover letter, to do list, todo list',
  smaller: 'compress',
  code: 'python, javascript, typescript, java, php, rust, golang, kotlin, c++, c#, react, nodejs, node.js, django, flask, sql, regex, api, script, parser, json schema, backend, frontend, npm, bash, powershell, vba, html, css, pandas, numpy, skript, an app, app that, una app, um app, uma app, une app, eine app, une application',
};

export const FILE_LEXICON_EN: FileLexiconSource = {
  make: 'make, create, write, generate, produce, build, prepare, draft, compose, design, put together',
  want: "want, need, would like, i'd like, id like, can i have, could i have, may i have, can i get, could i get, can we have, can we get, let me have",
  give: 'give, gimme, get, grab, sending, share, provide, deliver, pass',
  change:
    'turn, change, switch, transform, put, pop, drop, stick, u do, you do, do it, do this, do that, do a, converting, saving, exporting, turning, store, render, make it, make this, make that, make them',
  modal: 'mind, would you mind, do you mind, can, could, would, will, may',
  pointer:
    'it, this, that, these, those, them, this one, that one, the same, same, all of it, all of this, all, everything',
  possessive: 'my, your, our, his, her, their',
  definite: 'the',
  file: 'files, formatted, edition, attachment, extension',
  media:
    'picture, pic, pics, pictures, photos, images, clip, song, recording, sound, scan, movie, drawing, logo',
  answer:
    'answer, reply, response, your answer, your reply, your response, what you wrote, what you said, last answer, last message',
  work: 'report, letter, cover letter, cv, resume, budget, table, list, plan, schedule, invoice, contract, guide, essay, story, article, document, paper, proposal, agenda, checklist, sheet, worksheet, notes, brochure, certificate, form, template, tracker, timetable, poster, handout, booklet, deck, slideshow, workbook, manual, poem, recipe, quiz, exam, syllabus, memo, menu, calendar, tutorial, lesson, outline, journal, planner, profile, program, programme, something, expenses, salaries, expense sheet, sales sheet, inventory, resignation',
  into: 'as, to, into, in',
  about:
    'about, on, regarding, concerning, covering, explaining, describing, comparing, listing, that explains, which explains, that describes, that lists, which lists, that shows, that covers, to track, to manage, to plan, to organize, titled',
  contents: 'with, of, for, containing, that contains, which',
  small:
    'thank you, cheers, be, you, u, me, us, to me, to us, for me, for us, also, only, instead, again, too, then, so, and, one, asap, quickly, quick, here, a, an, if possible, right away, maybe, actually, but, no, i mean, i meant, old, yes, yeah, yep, sure, cool, perfect, dear, mate, dude, well, kindly, how about, um, uh, umm, hmm, erm, er, lol, haha, tho, though, nah, nope, right, fine, great thanks, ty, tysm, boss',
  self: 'i, we, they, he, she',
  nice: 'nice, good, great, beautiful, clean, proper, professional, new, simple, pretty, fancy, neat',
  shape:
    'one page, single page, two page, page, short, long, brief, detailed, full, complete, small, big, shorter, longer',
  amount:
    'too big, too large, too heavy, a bit, a little, bit, a lot, much, size, file size, in size',
  smaller: 'smaller, lighter, shrink, reduce, compressed, take less space',
  code: 'function, code, formula, macro, query, schema, component, endpoint, snippet, algorithm, unit test, dockerfile, webpage, web page, website, a program, program that, program to, program which, computer program, programs',
};

export const FILE_LEXICON_ES: FileLexiconSource = {
  nounFirst: true,
  endings: 'lo, la, los, las, me, melo, mela, nos',
  make: 'crea~, crear, haz~, hacer, genera~, generar, escribe~, escribir, prepara~, preparar, redacta~, redactar, elabora~, elaborar, arma~, diseña~',
  want: 'quiero, quisiera, necesito, me gustaría',
  give: 'da~, dame, dámelo, dámela, manda~, mandar, envía~, enviar, comparte~, entrega~',
  change:
    'convierte~, convertir~, pasa~, pasar~, pon~, poner~, cambia~, cambiar~, transforma~, transformar~, guarda~, guardar~, exporta~, exportar~, descarga~, descargar~, deja~, haz esto, haz eso',
  modal: 'puedes, podrías, puede, podría, se puede, puedo',
  pointer: 'esto, eso, este, esta, ese, esa, lo mismo, todo esto, todo, lo, los, las, le',
  possessive: 'mi, tu, su, mis, tus',
  definite: 'el, la',
  file: 'archivo, formato, versión, copia, fichero',
  media: 'foto, imagen, vídeo, canción, grabación, dibujo',
  answer: 'respuesta, tu respuesta, la respuesta, lo que escribiste',
  work: 'informe, carta, currículum, curriculum, cv, presupuesto, tabla, lista, plan, horario, factura, contrato, guía, ensayo, cuento, artículo, documento, propuesta, agenda, hoja, folleto, certificado, formulario, plantilla, manual, poema, receta, examen, cuestionario, calendario, trabajo, gastos, salarios, nóminas, inventario, renuncia',
  into: 'en, a, al, como',
  about: 'sobre, acerca de, que explique, que explica, titulado',
  contents: 'con, de, para, que, del',
  small:
    'por favor, porfa, porfis, gracias, favor, me, te, un, una, y, ya, ahora, también, solo, otra vez, mejor, entonces, vale, sí, bueno, oye, hola, para mí, amigo, en su lugar, rápido',
  self: 'yo, nosotros',
  nice: 'bonito, bonita, buen, buena, nuevo, nueva, profesional, sencillo',
  shape: 'corto, corta, breve, largo, larga, detallado, detallada, completo, más corto, más corta',
  amount:
    'demasiado grande, muy grande, pesa mucho, un poco, poco, el tamaño, tamaño, el peso, peso, de tamaño',
  smaller:
    'más pequeño, más pequeña, más chico, más chica, más ligero, más ligera, reduce~, reducir~, comprime~, comprimir~, achica~, encoge~',
  code: 'función, código, fórmula, consulta, programa, esquema, componente, página html, página web, clase',
};

export const FILE_LEXICON_PT: FileLexiconSource = {
  nounFirst: true,
  make: 'cria, crie, criar, faz, faça, fazer, gera, gere, gerar, escreve, escreva, escrever, prepara, prepare, preparar, monta, monte, elabora, elabore, redija',
  want: 'quero, queria, preciso, gostaria',
  give: 'manda, mande, mandar, envia, envie, enviar, me dá, me dê, dê, compartilha, entrega',
  change:
    'converte, converta, converter, passa, passe, passar, coloca, coloque, colocar, põe, transforma, transforme, transformar, muda, mude, mudar, salva, salve, salvar, exporta, exporte, exportar, baixa, baixe, baixar, bota, deixa, deixe, vira',
  modal: 'pode, poderia, consegue, dá pra, dá para, posso',
  pointer: 'isso, isto, esse, essa, este, esta, aquilo, tudo, ele, ela, o mesmo, lo, la, disso',
  possessive: 'meu, minha, teu, tua, seu, sua',
  definite: 'o, a, os, as',
  file: 'arquivo, formato, versão, cópia, ficheiro',
  media: 'foto, imagem, vídeo, áudio, música, gravação, desenho',
  answer: 'resposta, sua resposta, a resposta, o que você escreveu',
  work: 'relatório, carta, currículo, curriculum, cv, orçamento, tabela, lista, plano, cronograma, fatura, contrato, guia, redação, história, artigo, documento, proposta, agenda, folha, folheto, certificado, formulário, modelo, manual, poema, receita, prova, questionário, calendário, trabalho, gastos, despesas, salários, estoque',
  into: 'em, para, pra, pro, no, na, como, num, numa',
  about: 'sobre, acerca de, a respeito de, que explique, que explica, intitulado',
  contents: 'com, de, do, da, que',
  small:
    'por favor, pf, pfv, ae, aê, aí, obrigado, obrigada, valeu, me, um, uma, e, já, agora, também, só, de novo, então, aí, sim, tá, oi, olá, pra mim, para mim, por gentileza, rápido, você',
  self: 'eu, nós',
  nice: 'bonito, bonita, bom, boa, novo, nova, profissional, simples',
  shape:
    'curto, curta, breve, longo, longa, detalhado, detalhada, completo, mais curto, mais curta',
  amount:
    'muito grande, grande demais, um pouco, pouco, o tamanho, tamanho, de tamanho, o peso, peso',
  smaller:
    'menor, mais leve, mais pequeno, mais pequena, reduz, reduza, reduzir, diminui, diminua, diminuir, comprime, comprima, comprimir, encolhe',
  code: 'função, código, fórmula, consulta, programa, esquema, componente, página html, página web, classe',
};

export const FILE_LEXICON_IT: FileLexiconSource = {
  nounFirst: true,
  endings: 'lo, la, li, le, mi, melo, mela, ci',
  make: 'crea~, creare, fai, fammi, fare, genera~, generare, scrivi~, scrivere, prepara~, preparare, redigi, componi',
  want: 'voglio, vorrei, mi serve, ho bisogno di',
  give: 'dammi, dammelo, dammela, manda~, mandare, invia~, inviare, passa~, condividi~, spedisci~',
  change:
    'converti~, convertire, trasforma~, trasformare, metti~, mettere, cambia~, cambiare, salva~, salvare, esporta~, esportare, scarica~, scaricare, fallo, falla, fammelo, fammela, rendilo, rendila',
  modal: 'puoi, potresti, può, si può, posso, riesci a',
  pointer:
    'questo, questa, quello, quella, tutto, lo stesso, la stessa, lo, li, ne, me lo, me la, ce lo',
  possessive: 'mio, mia, tuo, tua, suo, sua',
  definite: "il, i, gli, le, la, l'",
  file: 'formato, versione, copia',
  media: 'foto, immagine, canzone, registrazione, disegno',
  answer: 'risposta, la tua risposta, la risposta, quello che hai scritto',
  work: 'relazione, rapporto, lettera, curriculum, cv, preventivo, bilancio, tabella, lista, elenco, piano, orario, fattura, contratto, guida, saggio, tema, storia, racconto, articolo, documento, proposta, agenda, foglio, opuscolo, volantino, certificato, modulo, modello, manuale, poesia, ricetta, verifica, questionario, calendario, spese, stipendi, dimissioni, lettera di presentazione',
  into: 'in, a, come, su',
  about: 'sul, sulla, sui, sulle, sugli, riguardo, che spiega, che spieghi, intitolato',
  contents: 'con, di, per, che, del, dei, delle, della',
  small:
    'per favore, per piacere, grazie, mi, un, una, uno, e, ed, adesso, ora, anche, solo, di nuovo, allora, sì, va bene, dai, ciao, per me, invece, subito, veloce',
  self: 'io, noi',
  nice: 'bello, bella, bel, buon, buona, nuovo, nuova, professionale, semplice',
  shape:
    'corto, corta, breve, lungo, lunga, dettagliato, dettagliata, completo, più corto, più corta',
  amount:
    'troppo grande, troppo pesante, un po, un poco, dimensione, la dimensione, dimensioni, le dimensioni, il peso, peso',
  smaller:
    'più piccolo, più piccola, più leggero, più leggera, riduci~, ridurre, comprimi~, comprimere, rimpicciolisci~, rimpicciolire',
  code: 'funzione, codice, formula, macro, schema, componente, pagina html, pagina web, classe, programma',
};

export const FILE_LEXICON_FR: FileLexiconSource = {
  nounFirst: true,
  make: 'crée, créer, créez, fais, faire, faites, génère, générer, écris, écrire, écrivez, prépare, préparer, rédige, rédiger, élabore',
  want: "veux, voudrais, il me faut, j'ai besoin de, j'ai besoin d'un, j'aimerais",
  give: 'donne, donner, donnez, envoie, envoyer, envoyez, partage, file moi, balance, balances, file, files, refile',
  change:
    'convertis, convertir, convertissez, mets, mettre, mettez, passe, passer, transforme, transformer, change, changer, enregistre, enregistrer, sauvegarde, sauvegarder, exporte, exporter, télécharge, télécharger, fais en, fais ça, fais le',
  modal:
    'peux tu, tu peux, pourrais tu, tu pourrais, pouvez vous, vous pouvez, on peut, je peux, possible',
  pointer: "ça, ceci, cela, ce, cet, cette, celui ci, tout, tout ça, l', la même, lui",
  possessive: 'mon, ma, ton, ta, son, sa, votre',
  definite: 'le, la, les',
  file: 'fichier, copie',
  media: 'vidéo, chanson, enregistrement, dessin',
  answer: 'réponse, ta réponse, la réponse, votre réponse, ce que tu as écrit',
  work: 'rapport, lettre, cv, curriculum, budget, tableau, liste, plan, planning, emploi du temps, facture, contrat, guide, dissertation, rédaction, histoire, conte, article, document, proposition, ordre du jour, feuille, brochure, dépliant, certificat, attestation, formulaire, modèle, manuel, poème, recette, examen, questionnaire, calendrier, compte rendu, exposé, dépenses, salaires, devis, lettre de motivation, démission',
  into: 'en, au format, à, vers, comme, sous, sous forme de',
  about:
    'sur, au sujet de, à propos de, concernant, qui explique, qui présente, expliquant, intitulé',
  contents: "avec, de, pour, qui, que, des, du, d'",
  small:
    "s'il te plaît, s'il vous plaît, stp, svp, merci, moi, me, nous, un, une, et, maintenant, aussi, juste, seulement, encore, alors, oui, d'accord, salut, bonjour, pour moi, plutôt, vite, est ce que, du coup, à la place",
  self: "je, on, j'",
  nice: 'joli, jolie, beau, belle, bon, bonne, nouveau, nouvelle, propre, professionnel, simple',
  shape: 'court, courte, bref, long, longue, détaillé, détaillée, complet, plus court, plus courte',
  amount:
    'trop grand, trop grande, trop gros, trop lourd, trop lourde, un peu, taille, la taille, le poids, poids, sa taille',
  smaller:
    'plus petit, plus petite, plus léger, plus légère, réduis, réduire, réduisez, compresse, compresser, rapetisse, allège, alléger',
  code: 'fonction, code, formule, macro, requête, schéma, composant, programme, page html, page web, classe',
};

export const FILE_LEXICON_DE: FileLexiconSource = {
  make: 'erstelle, erstellen, erstell, mach, mache, machen, generiere, generieren, schreibe, schreib, schreiben, bereite, entwirf, verfasse, verfassen',
  want: 'möchte, will, brauche, brauch, hätte gern, hätte gerne, ich hätte, hätte, bräuchte',
  give: 'gib, geben, schick, schicke, schicken, sende, senden',
  change:
    'konvertiere, konvertier, konvertieren, wandle, wandel, umwandeln, verwandle, ändere, ändern, speicher, speichere, speichern, exportiere, exportieren, lade, runterladen, herunterladen, mach daraus, mach das, mach es, pack, packe',
  modal: 'kannst du, könntest du, können sie, könnten sie, kann ich, geht das',
  pointer:
    "es, das, dies, dieses, diese, dieser, diesen, daraus, davon, alles, ihn, dasselbe, draus, davon, dir das, mirs, mir's",
  possessive: 'mein, meine, meinen, dein, deine, deinen, unser, unsere',
  definite: 'der, die, den, dem',
  file: 'datei, dateien, kopie, fassung',
  media: 'foto, bild, lied, song, aufnahme, zeichnung',
  answer: 'antwort, deine antwort, die antwort, was du geschrieben hast',
  work: 'bericht, brief, lebenslauf, budget, tabelle, liste, plan, zeitplan, stundenplan, rechnung, vertrag, anleitung, leitfaden, aufsatz, geschichte, artikel, dokument, angebot, agenda, protokoll, blatt, arbeitsblatt, broschüre, flyer, zertifikat, formular, vorlage, handbuch, gedicht, rezept, prüfung, fragebogen, kalender, bewerbung, kündigung, anschreiben, etwas, ausgaben, gehälter, haushaltsplan, kostenvoranschlag',
  into: 'als, in, zu, zum, ins, nach',
  about: 'über, zum thema, zu dem thema, der erklärt, das erklärt, die erklärt, mit dem titel',
  contents: 'mit, von, für, zur, vom, fürs',
  small:
    'bitte, danke, dankeschön, mir, uns, mal, ein, eine, einen, einem, und, jetzt, auch, nur, nochmal, dann, so, um, gern, gerne, ja, hallo, für mich, stattdessen, schnell, doch, eben, ne, nen',
  self: 'ich, wir',
  nice: 'schön, schöne, schönes, gut, gute, gutes, neu, neue, neues, ordentlich, sauber, professionell, einfach, einfaches',
  shape:
    'kurz, kurze, kurzen, kurzes, lang, lange, langen, ausführlich, ausführlichen, vollständig, klein, kleine, kleinen, kürzer',
  amount: 'zu groß, ein bisschen, bisschen, größe, die größe, dateigröße, die dateigröße',
  smaller:
    'kleiner, kleinere, leichter, verkleinere, verkleinern, verkleiner, komprimiere, komprimieren, komprimier, reduziere, reduzieren',
  code: 'funktion, code, formel, makro, abfrage, schema, komponente, programm, skript, html seite, webseite, klasse',
};

export const FILE_LEXICON_RU: FileLexiconSource = {
  nounFirst: true,
  make: 'сделай, сделать, сделайте, создай, создать, создайте, напиши, написать, напишите, сгенерируй, подготовь, подготовить, составь, составить, оформи',
  want: 'хочу, нужен, нужна, нужно, хотел бы, хотелось бы, мне бы',
  give: 'дай, дайте, пришли, пришлите, прислать, скинь, скиньте, скинуть, отправь, отправить, отправьте, кинь, вышли, поделись',
  change:
    'переделай, переделать, конвертируй, конвертировать, сконвертируй, переведи, перевести, преобразуй, преобразовать, сохрани, сохранить, сохраните, экспортируй, экспортировать, скачай, скачать, закинь, перегони, перекинь, поменяй, измени, преврати, выгрузи, сделай это, сделай его, сделай ее',
  modal: 'можешь, можете, можно, сможешь, мог бы',
  pointer:
    'это, этот, эту, эта, эти, этой, этого, этом, его, ее, их, все, то же, это все, из этого',
  possessive: 'мой, моя, мою, мое, твой, твою, ваш, наш',
  file: 'файл, файлом, файле, формат, формате, версия, версию, копия, копию, виде',
  media:
    'фото, фотку, фотография, фотографию, картинка, картинку, изображение, видео, аудио, песня, песню, запись, рисунок',
  answer: 'ответ, твой ответ, свой ответ, что ты написал',
  work: 'отчет, письмо, резюме, бюджет, таблица, таблицу, список, план, расписание, счет, договор, инструкция, инструкцию, руководство, гайд, эссе, сочинение, рассказ, историю, статья, статью, документ, предложение, повестка, лист, брошюра, брошюру, сертификат, форма, форму, шаблон, стих, стихотворение, рецепт, тест, анкета, анкету, календарь, реферат, доклад, заявление, расходы, расходов, доходов, зарплаты, зарплат, смета, смету, график',
  into: 'в, как, на, к',
  about: 'о, об, обо, про, на тему, по теме, который объясняет',
  contents: 'с, со, для, по, который, где',
  small:
    'пожалуйста, пж, пжл, плиз, спасибо, мне, нам, теперь, сейчас, тоже, только, просто, еще, снова, опять, тогда, да, ладно, ок, привет, для меня, вместо этого, быстро, и, а, ну, один, одну, одним, лучше',
  self: 'я, мы',
  nice: 'красивый, красивую, красивое, хороший, хорошую, новый, новую, простой, профессиональный',
  shape:
    'короткий, короткую, краткий, краткую, длинный, подробный, подробную, полный, полную, короче',
  amount:
    'слишком большой, слишком большая, слишком большое, немного, чуть, размер, размером, вес, по размеру, чуть чуть',
  smaller: 'меньше, поменьше, уменьши, уменьшить, уменьшите, сожми, сжать, сожмите, легче, полегче',
  code: 'функцию, функция, код, формулу, формула, макрос, запрос, схему, компонент, программу, скрипт, питон, питоне, пайтон, сайт, html страницу, класс',
};
