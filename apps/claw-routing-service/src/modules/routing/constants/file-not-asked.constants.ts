import { FileFormat } from '@claw/shared-types';

/**
 * Two kinds of message that name a file and ask for none, in the 13 app languages:
 * a piece of a user interface ("a file upload button") and a question about a file
 * that is already there ("facts from the document"). Matched on normalised text.
 */
export const FILE_UI_WIDGETS: readonly string[] = [
  'button',
  'dropdown',
  'drop-down',
  'input',
  'field',
  'component',
  'picker',
  'selector',
  'widget',
  'menu',
  'checkbox',
  'form',
  'uploader',
  'dialog',
  'modal',
  'schaltfläche',
  'auswahlliste',
  'bouton',
  'liste déroulante',
  'botón',
  'desplegable',
  'pulsante',
  'menu a tendina',
  'botão',
  'menu suspenso',
  'кнопк',
  'выпадающ',
  'زر',
  'قائمة منسدلة',
  'دکمه',
  'منوی کشویی',
  'बटन',
  'ड्रॉपडाउन',
  'ボタン',
  'ドロップダウン',
  '按钮',
  '下拉',
  'ปุ่ม',
  'ดรอปดาวน์',
];

/** The word "file" as a part of that interface. */
export const FILE_UI_PARTS: readonly string[] = [
  'file upload',
  'file-upload',
  'file input',
  'file picker',
  'file selector',
  'file chooser',
  'file type',
  'file format',
  'file extension',
  'upload file',
  'upload a file',
  'upload files',
  'dateiupload',
  'datei-upload',
  'datei hochladen',
  'dateien hochladen',
  'dateityp',
  'téléversement de fichier',
  'envoi de fichier',
  'type de fichier',
  'types de fichier',
  'subir archivo',
  'subir un archivo',
  'carga de archivo',
  'tipo de archivo',
  'tipos de archivo',
  'caricamento file',
  'caricare file',
  'caricare un file',
  'tipi di file',
  'tipo di file',
  'upload de arquivo',
  'enviar arquivo',
  'tipo de arquivo',
  'tipos de arquivo',
  'загрузки файл',
  'загрузка файл',
  'загрузить файл',
  'типами файл',
  'типов файл',
  'رفع ملف',
  'رفع الملف',
  'انواع الملفات',
  'نوع الملف',
  'آپلود فایل',
  'بارگذاری فایل',
  'نوع فایل',
  'انواع فایل',
  'फ़ाइल अपलोड',
  'फाइल अपलोड',
  'फ़ाइल प्रकार',
  'ファイルアップロード',
  'ファイルのアップロード',
  'ファイルの種類',
  'ファイル形式',
  '文件上传',
  '上传文件',
  '文件类型',
  '文件格式',
  'อัปโหลดไฟล์',
  'ประเภทไฟล์',
];

/** "from the document": where to look, not what to make. Each row is every word before every noun. */
export const FILE_SOURCE_PHRASES: readonly {
  before: readonly string[];
  nouns: readonly string[];
  after: readonly string[];
}[] = [
  {
    before: [
      'from the',
      'from this',
      'from that',
      'from my',
      'from our',
      'from the attached',
      'in the',
      'in this',
      'in my',
      'inside the',
    ],
    nouns: ['document', 'file', 'pdf', 'attachment'],
    after: [''],
  },
  {
    before: [
      'aus dem',
      'aus der',
      'aus diesem',
      'aus dieser',
      'aus meinem',
      'aus meiner',
      'in dem',
      'in der',
      'im',
    ],
    nouns: ['dokument', 'datei', 'pdf'],
    after: [''],
  },
  {
    before: ['du', 'de ce', 'de cet', 'de mon', 'dans le', 'dans ce', 'dans mon'],
    nouns: ['document', 'fichier', 'pdf'],
    after: [''],
  },
  {
    before: ['del', 'de este', 'de mi', 'en el', 'en este'],
    nouns: ['documento', 'archivo', 'pdf'],
    after: [''],
  },
  {
    before: ['dal', 'da questo', 'dal mio', 'nel', 'in questo'],
    nouns: ['documento', 'file', 'pdf'],
    after: [''],
  },
  {
    before: ['do', 'deste', 'do meu', 'no', 'neste'],
    nouns: ['documento', 'arquivo', 'ficheiro', 'pdf'],
    after: [''],
  },
  {
    before: ['из', 'из этого', 'из моего', 'в этом', 'в моем'],
    nouns: ['документа', 'документе', 'файла', 'файле', 'pdf'],
    after: [''],
  },
  { before: ['من', 'من هذا', 'في', 'في هذا'], nouns: ['المستند', 'الملف', 'الوثيقة'], after: [''] },
  { before: ['از', 'از این', 'در', 'در این'], nouns: ['سند', 'فایل', 'مدرک'], after: [''] },
  { before: [''], nouns: ['दस्तावेज़', 'फ़ाइल', 'फाइल', 'डॉक्यूमेंट'], after: [' से', ' में'] },
  { before: [''], nouns: ['文書', 'ドキュメント', 'ファイル'], after: ['から', 'の中'] },
  {
    before: ['从', '从这个', '从这份', '在', '在这个', '在这份'],
    nouns: ['文档', '文件'],
    after: ['中', '里'],
  },
  { before: ['จาก', 'ใน'], nouns: ['เอกสาร', 'ไฟล์'], after: [''] },
];

/** With one of these left over, something is still to be handed over. */
export const FILE_STILL_WANTED =
  /(?<!\p{L})(?:to|into|as|download|export|save|send|attach|als|en|como|come|как|كملف|بصيغة)(?!\p{L})/u;

/** Written in these, a word stands inside other letters; elsewhere it starts where a word starts. */
export const FILE_UNSPACED_SCRIPT =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;

/** A format that may be what the interface is written in. */
export const FILE_PAGE_FORMATS: ReadonlySet<FileFormat> = new Set([
  FileFormat.HTML,
  FileFormat.SVG,
]);
