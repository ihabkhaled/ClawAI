import type { ConfirmationLocale } from '../../chat-messages/types/save-to-context.types';
import { FileStepName } from '../enums/file-step-name.enum';

/** What the progress panel says of each step of file work, in the language of the chat. */
export const FILE_STEP_LABELS: Readonly<Record<ConfirmationLocale, Record<FileStepName, string>>> =
  {
    en: {
      [FileStepName.READING]: 'Reading your file',
      [FileStepName.MAKING]: 'Making the file',
      [FileStepName.CHECKING]: 'Checking the result',
    },
    ar: {
      [FileStepName.READING]: 'قراءة ملفك',
      [FileStepName.MAKING]: 'إنشاء الملف',
      [FileStepName.CHECKING]: 'فحص النتيجة',
    },
    de: {
      [FileStepName.READING]: 'Datei wird gelesen',
      [FileStepName.MAKING]: 'Datei wird erstellt',
      [FileStepName.CHECKING]: 'Ergebnis wird geprüft',
    },
    es: {
      [FileStepName.READING]: 'Leyendo tu archivo',
      [FileStepName.MAKING]: 'Creando el archivo',
      [FileStepName.CHECKING]: 'Comprobando el resultado',
    },
    fa: {
      [FileStepName.READING]: 'خواندن فایل شما',
      [FileStepName.MAKING]: 'ساخت فایل',
      [FileStepName.CHECKING]: 'بررسی نتیجه',
    },
    fr: {
      [FileStepName.READING]: 'Lecture de votre fichier',
      [FileStepName.MAKING]: 'Création du fichier',
      [FileStepName.CHECKING]: 'Vérification du résultat',
    },
    hi: {
      [FileStepName.READING]: 'आपकी फ़ाइल पढ़ी जा रही है',
      [FileStepName.MAKING]: 'फ़ाइल बनाई जा रही है',
      [FileStepName.CHECKING]: 'नतीजे की जाँच हो रही है',
    },
    it: {
      [FileStepName.READING]: 'Lettura del file',
      [FileStepName.MAKING]: 'Creazione del file',
      [FileStepName.CHECKING]: 'Controllo del risultato',
    },
    ja: {
      [FileStepName.READING]: 'ファイルを読み込み中',
      [FileStepName.MAKING]: 'ファイルを作成中',
      [FileStepName.CHECKING]: '結果を確認中',
    },
    pt: {
      [FileStepName.READING]: 'Lendo o seu arquivo',
      [FileStepName.MAKING]: 'Criando o arquivo',
      [FileStepName.CHECKING]: 'Verificando o resultado',
    },
    ru: {
      [FileStepName.READING]: 'Чтение файла',
      [FileStepName.MAKING]: 'Создание файла',
      [FileStepName.CHECKING]: 'Проверка результата',
    },
    th: {
      [FileStepName.READING]: 'กำลังอ่านไฟล์ของคุณ',
      [FileStepName.MAKING]: 'กำลังสร้างไฟล์',
      [FileStepName.CHECKING]: 'กำลังตรวจสอบผลลัพธ์',
    },
    zh: {
      [FileStepName.READING]: '正在读取你的文件',
      [FileStepName.MAKING]: '正在生成文件',
      [FileStepName.CHECKING]: '正在检查结果',
    },
  };
