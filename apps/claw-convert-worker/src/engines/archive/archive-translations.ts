/** Admin settings labels of the archive engine, in the 13 app languages (frontend registry texts). */
type ArchiveSettingLabels = {
  enabled: string;
  rarOpenEnabled: string;
  tarOutputEnabled: string;
  maxCompressionRatio: string;
};

export const ARCHIVE_TRANSLATIONS: Readonly<Record<string, ArchiveSettingLabels>> = {
  en: {
    enabled: 'Allow archive jobs: pack, list, extract and merge.',
    rarOpenEnabled: 'Allow opening RAR archives.',
    tarOutputEnabled: 'Allow creating tar and tar.gz.',
    maxCompressionRatio:
      'An archive that unpacks to more than this many times its size is refused.',
  },
  ar: {
    enabled: 'السماح بمهام الأرشيف: الضغط والعرض والاستخراج والدمج.',
    rarOpenEnabled: 'السماح بفتح أرشيفات RAR.',
    tarOutputEnabled: 'السماح بإنشاء ملفات tar و tar.gz.',
    maxCompressionRatio: 'يُرفض الأرشيف الذي يتمدد إلى أكثر من هذا العدد من أضعاف حجمه.',
  },
  de: {
    enabled: 'Archivaufträge erlauben: packen, auflisten, entpacken und zusammenführen.',
    rarOpenEnabled: 'Öffnen von RAR-Archiven erlauben.',
    tarOutputEnabled: 'Erstellen von tar und tar.gz erlauben.',
    maxCompressionRatio:
      'Ein Archiv, das sich auf mehr als das so Vielfache seiner Größe entpackt, wird abgelehnt.',
  },
  es: {
    enabled: 'Permitir tareas de archivo: comprimir, listar, extraer y combinar.',
    rarOpenEnabled: 'Permitir abrir archivos RAR.',
    tarOutputEnabled: 'Permitir crear tar y tar.gz.',
    maxCompressionRatio:
      'Se rechaza un archivo que al descomprimirse supera tantas veces su tamaño.',
  },
  fr: {
    enabled: 'Autoriser les tâches d’archive : compresser, lister, extraire et fusionner.',
    rarOpenEnabled: 'Autoriser l’ouverture des archives RAR.',
    tarOutputEnabled: 'Autoriser la création de tar et tar.gz.',
    maxCompressionRatio:
      'Une archive qui se décompresse à plus de tant de fois sa taille est refusée.',
  },
  it: {
    enabled: 'Consenti le operazioni sugli archivi: comprimere, elencare, estrarre e unire.',
    rarOpenEnabled: 'Consenti l’apertura di archivi RAR.',
    tarOutputEnabled: 'Consenti la creazione di tar e tar.gz.',
    maxCompressionRatio:
      'Un archivio che si espande oltre questo multiplo della sua dimensione viene rifiutato.',
  },
  pt: {
    enabled: 'Permitir tarefas de arquivo: compactar, listar, extrair e juntar.',
    rarOpenEnabled: 'Permitir abrir arquivos RAR.',
    tarOutputEnabled: 'Permitir criar tar e tar.gz.',
    maxCompressionRatio:
      'É recusado um arquivo que se expande para mais do que este número de vezes o seu tamanho.',
  },
  ru: {
    enabled: 'Разрешить задачи с архивами: упаковка, список, распаковка и объединение.',
    rarOpenEnabled: 'Разрешить открытие архивов RAR.',
    tarOutputEnabled: 'Разрешить создание tar и tar.gz.',
    maxCompressionRatio:
      'Архив, который распаковывается больше чем во столько раз от своего размера, отклоняется.',
  },
  zh: {
    enabled: '允许压缩包任务：打包、列出、解压和合并。',
    rarOpenEnabled: '允许打开 RAR 压缩包。',
    tarOutputEnabled: '允许创建 tar 和 tar.gz。',
    maxCompressionRatio: '解压后超过原大小这么多倍的压缩包将被拒绝。',
  },
  ja: {
    enabled: 'アーカイブ処理（圧縮・一覧・展開・結合）を許可します。',
    rarOpenEnabled: 'RAR アーカイブを開くことを許可します。',
    tarOutputEnabled: 'tar と tar.gz の作成を許可します。',
    maxCompressionRatio: '展開後のサイズが元のこの倍率を超えるアーカイブは拒否します。',
  },
  hi: {
    enabled: 'आर्काइव के काम की अनुमति दें: पैक करना, सूची, निकालना और जोड़ना।',
    rarOpenEnabled: 'RAR आर्काइव खोलने की अनुमति दें।',
    tarOutputEnabled: 'tar और tar.gz बनाने की अनुमति दें।',
    maxCompressionRatio: 'जो आर्काइव खुलने पर अपने आकार से इतने गुना से अधिक हो, उसे अस्वीकार किया जाता है।',
  },
  fa: {
    enabled: 'اجازهٔ کارهای بایگانی: فشرده‌سازی، فهرست، استخراج و ادغام.',
    rarOpenEnabled: 'اجازهٔ باز کردن بایگانی‌های RAR.',
    tarOutputEnabled: 'اجازهٔ ساخت tar و tar.gz.',
    maxCompressionRatio: 'بایگانی‌ای که بیش از این چند برابر اندازه‌اش باز شود رد می‌شود.',
  },
  th: {
    enabled: 'อนุญาตงานไฟล์บีบอัด: บีบอัด แสดงรายการ แตกไฟล์ และรวม',
    rarOpenEnabled: 'อนุญาตให้เปิดไฟล์ RAR',
    tarOutputEnabled: 'อนุญาตให้สร้าง tar และ tar.gz',
    maxCompressionRatio: 'ปฏิเสธไฟล์บีบอัดที่ขยายออกเกินจำนวนเท่านี้ของขนาดเดิม',
  },
};

/** What `info.notes` says beside a finished archive, for the 13 UI locales. */
export const ARCHIVE_NOTES: Readonly<Record<string, Record<string, string>>> = {
  en: {
    zipLockNeedsProgram:
      'Windows cannot open this locked ZIP by itself. Use 7-Zip, WinRAR or WinZip, or on a Mac Keka or The Unarchiver.',
  },
  ar: {
    zipLockNeedsProgram:
      'لا يستطيع ويندوز فتح ملف ZIP المقفل هذا وحده. استخدم 7-Zip أو WinRAR أو WinZip، أو Keka أو The Unarchiver على ماك.',
  },
  de: {
    zipLockNeedsProgram:
      'Windows kann dieses gesperrte ZIP nicht selbst öffnen. Nutze 7-Zip, WinRAR oder WinZip, auf dem Mac Keka oder The Unarchiver.',
  },
  es: {
    zipLockNeedsProgram:
      'Windows no puede abrir por sí solo este ZIP bloqueado. Usa 7-Zip, WinRAR o WinZip, o en Mac Keka o The Unarchiver.',
  },
  fa: {
    zipLockNeedsProgram:
      'ویندوز به‌تنهایی نمی‌تواند این ZIP قفل‌شده را باز کند. از 7-Zip، WinRAR یا WinZip استفاده کنید، یا در مک از Keka یا The Unarchiver.',
  },
  fr: {
    zipLockNeedsProgram:
      'Windows ne peut pas ouvrir seul ce ZIP verrouillé. Utilisez 7-Zip, WinRAR ou WinZip, ou sur Mac Keka ou The Unarchiver.',
  },
  hi: {
    zipLockNeedsProgram:
      'Windows इस लॉक की गई ZIP को अपने आप नहीं खोल सकता। 7-Zip, WinRAR या WinZip का उपयोग करें, या Mac पर Keka या The Unarchiver का।',
  },
  it: {
    zipLockNeedsProgram:
      'Windows non può aprire da solo questo ZIP bloccato. Usa 7-Zip, WinRAR o WinZip, oppure su Mac Keka o The Unarchiver.',
  },
  ja: {
    zipLockNeedsProgram:
      'このロックされた ZIP は Windows の標準機能では開けません。7-Zip、WinRAR、WinZip、Mac では Keka や The Unarchiver を使ってください。',
  },
  pt: {
    zipLockNeedsProgram:
      'O Windows não consegue abrir este ZIP bloqueado sozinho. Use 7-Zip, WinRAR ou WinZip, ou no Mac Keka ou The Unarchiver.',
  },
  ru: {
    zipLockNeedsProgram:
      'Windows сама не откроет этот защищённый ZIP. Используйте 7-Zip, WinRAR или WinZip, а на Mac — Keka или The Unarchiver.',
  },
  th: {
    zipLockNeedsProgram:
      'Windows เปิด ZIP ที่ล็อกไว้นี้เองไม่ได้ ใช้ 7-Zip, WinRAR หรือ WinZip หรือบน Mac ใช้ Keka หรือ The Unarchiver',
  },
  zh: {
    zipLockNeedsProgram:
      'Windows 无法直接打开这个加密的 ZIP。请使用 7-Zip、WinRAR 或 WinZip，在 Mac 上可用 Keka 或 The Unarchiver。',
  },
};
