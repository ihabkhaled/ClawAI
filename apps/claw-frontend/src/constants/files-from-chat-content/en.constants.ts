import { FILES_FROM_CHAT_SECTION_IDS } from '@/constants/files-from-chat.constants';
import { Locale } from '@/enums/locale.enum';
import type { FilesFromChatContent } from '@/types/features-cluster.types';

export const EN_FILES_FROM_CHAT_CONTENT: FilesFromChatContent = {
  cardSummary:
    'Ask in a few words to write, convert, trim, merge, translate or compare files, and get a real file back in the chat.',
  page: {
    seo: {
      title: 'Create, convert and edit files in chat',
      description:
        'Ask in a few words and get a real file back: new documents, conversions, trims, merges, scans turned into text, whole-document translation, and delivery you confirm.',
      keywords: ['convert files in chat', 'AI file converter', 'AI document editor'],
    },
    eyebrow: 'Feature',
    title: 'Create, convert and edit files in chat',
    summary:
      'Attach a file or start from nothing, say what you want in a few words, and a real file comes back in the conversation. ClawAI writes new files, converts and edits the ones you have, and says plainly when it cannot.',
    sections: [
      {
        id: FILES_FROM_CHAT_SECTION_IDS.ASK,
        heading: 'A few words are enough',
        paragraphs: [
          'You do not need a long prompt. ClawAI reads your words together with what you attached and what was said earlier in the chat, works out the file, the job and the format, and tells you which choices it made for you, such as a format you did not name.',
          'It asks one short question when something it needs is missing. If you ask for a type it cannot make, it says so and names the types it can, instead of handing you a renamed file.',
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.CREATE,
        heading: 'Write a new file',
        paragraphs: [
          'Describe the content and a model writes it. ClawAI’s own code then builds the file, so a spreadsheet has real cells and a deck has real slides, and the model names the file in your language.',
          'Any single answer can also be exported in one click as Markdown, TXT, HTML, DOCX, PDF, XLSX, PPTX or ZIP. An export never counts against your daily files.',
        ],
        items: [
          {
            title: 'Documents and data',
            body: 'PDF, DOCX, XLSX, PPTX, CSV, JSON, HTML, Markdown, TXT, ODT, RTF and EPUB.',
          },
          {
            title: 'Calendars, contacts and subtitles',
            body: 'ICS, VCF, SRT and VTT, plus notebooks (IPYNB), LaTeX (TEX) and simple 3D shapes (STL).',
          },
          {
            title: 'Diagrams and charts',
            body: 'Flowcharts, mind maps, timelines and charts from your numbers, as PNG or SVG.',
          },
          {
            title: 'Websites and small projects',
            body: 'Several files in one ZIP. Links and syntax are checked, but nothing is installed or run.',
          },
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.CONVERT,
        heading: 'Convert a file you already have',
        paragraphs: [
          'Converters do this work, not a model retyping your file. The rows, the picture and the sound come from your own file, and each result is opened again and checked before you get it.',
        ],
        items: [
          {
            title: 'Data and sheets',
            body: 'CSV, TSV, JSON, YAML, XML, TOML, XLSX, ODS and Parquet, from one to another, or out to SQL.',
          },
          {
            title: 'Pictures',
            body: 'From PNG, JPG, WEBP, GIF, TIFF, BMP, HEIC or SVG to PNG, JPG, WEBP, GIF, TIFF, BMP, ICO or one PDF.',
          },
          {
            title: 'Audio and short video',
            body: 'MP3, WAV, M4A, OGG, OPUS and FLAC; MP4, MOV, WEBM and MKV. A video can also become a GIF, still pictures or only its sound.',
          },
          {
            title: 'PDF pages',
            body: 'Page pictures as PNG or JPG, or the text as TXT.',
          },
          {
            title: 'Scans and photos of text',
            body: 'TXT, Markdown, DOCX, a PDF you can search, or a table as XLSX or CSV. You are told how sure the reading is and which parts to check.',
          },
          {
            title: 'Archives',
            body: 'Pack files as ZIP, 7Z, TAR or TAR.GZ. A RAR can be opened, not made.',
          },
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.EDIT,
        heading: 'Edit the file itself',
        paragraphs: [
          'An edit changes what you asked for and leaves the rest alone. If the change matches nothing in the file, or could mean several places, no file is made and you are told.',
        ],
        items: [
          {
            title: 'PDF',
            body: 'Merge, split, pick, reorder or rotate pages, compress, fill in a form, add a password, or remove one you know.',
          },
          {
            title: 'Word, Excel and PowerPoint',
            body: 'Change text, cells, rows or slides in place. Styles, pictures and charts you did not mention stay as they were.',
          },
          {
            title: 'Pictures',
            body: 'Resize, crop, rotate or compress, also down to a size you name.',
          },
          {
            title: 'Sound and video',
            body: 'Trim, join, mute, resize, compress, or change the speed and the volume.',
          },
          {
            title: 'Tables',
            body: 'Filter, sort, remove duplicates, choose columns, merge or split.',
          },
          {
            title: 'Archives',
            body: 'Take out only the files you name, or lock a ZIP or 7Z with a password.',
          },
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.WHOLE_FILE,
        heading: 'Translate, compare or fill in bulk',
        paragraphs: [
          'Some jobs are bigger than one conversion. These read the whole file and give you a file back, not a wall of text to copy.',
        ],
        items: [
          {
            title: 'Translate a whole document',
            body: 'DOCX, XLSX, PPTX, SRT, VTT, TXT and Markdown keep their format and design. A translated PDF does not keep its page layout.',
          },
          {
            title: 'Compare two versions',
            body: 'A report of what changed between two documents, tables or text files.',
          },
          {
            title: 'Fill a template from a table',
            body: 'One Word or text document per row, or a ZIP with all of them. Rows that could not be filled are listed.',
          },
          {
            title: 'Pictures to a short video',
            body: 'Your pictures in order, with a sound file if you add one.',
          },
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.DELIVERY,
        heading: 'Delivery, and the files you already have',
        paragraphs: [
          'Finished files appear in the chat with a download button, and several results can be downloaded with one button. Only you can download them.',
          'You can ask ClawAI to email a file to you or save it to your Google Drive. It can go only to your own account address or your own connected Drive, the card shows where, and nothing leaves until you press the button. Email works only where email sending has been set up.',
          'Ask for “the PDF from last week” and ClawAI searches your files by name, type and date. It can delete files too, but only the ones it lists, and only after you say yes.',
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.CHECKS,
        heading: 'Checked before you get it',
        paragraphs: [
          'Your uploads are scanned for malware before anything opens them, and finished files are scanned again before they are stored. If the scanner cannot answer, the job is refused.',
          'Conversions run in a separate worker with no internet access, no database and no secrets. Location and device details are removed from converted pictures, videos and PDFs unless you ask to keep them.',
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.LIMITS,
        heading: 'Limits, stated plainly',
        paragraphs: [
          'Over a limit, the job is refused and you see the number. Nothing is cut short without telling you. These are the starting limits, and whoever runs ClawAI can change them.',
          'Converting, trimming, merging and making a ZIP use no tokens by themselves. They have their own daily number on each plan. Files a model writes have a separate daily number and also use your normal allowance. A failed job takes nothing from either daily number.',
        ],
        items: [
          {
            title: 'One job',
            body: 'Up to 50 MB of files. A PDF can have up to 500 pages.',
          },
          {
            title: 'Video',
            body: 'Up to 60 seconds, 25 MB and 720p. A GIF runs up to 15 seconds.',
          },
          {
            title: 'Audio',
            body: 'Up to 5 minutes and 15 MB.',
          },
          {
            title: 'Scans',
            body: 'Up to 20 pages, in English, Arabic, Persian, French, German, Spanish, Portuguese, Italian, Russian, Chinese, Japanese, Hindi, Thai, Urdu, Hebrew, Bangla, Korean or Vietnamese.',
          },
          {
            title: 'Email and Drive',
            body: 'Up to 10 MB by email and 15 MB to Google Drive.',
          },
          {
            title: 'Not available',
            body: 'There is no conversion of Word, Excel or PowerPoint files to PDF that keeps the page layout. ClawAI does not make programs or RAR archives, and does not break passwords or copy protection. It cannot change bold, fonts, colours, borders, number formats or other formatting in an Office file you already have. Deleting a row of a workbook leaves no empty row: the rows below move up and the formulas follow. Nothing is changed when that is not safe, for example when a formula reads a cell of that row on its own, or the sheet has an Excel table, comments or a pivot table.',
          },
        ],
      },
    ],
    requestExamples: {
      heading: 'What people type, and what they get',
      intro:
        'One example in each language of this site. You can ask in the language you normally write in.',
      givenLabel: 'Attached',
      madeLabel: 'You get',
      note: 'These are examples, not a fixed list of commands. A model reads your request and can misread it, so check the file before you rely on it.',
      outcomes: {
        [Locale.EN]: {
          given: 'an iPhone photo (HEIC)',
          made: 'the same picture as PNG, without its location',
        },
        [Locale.AR]: { given: 'a short video', made: 'its sound as an MP3' },
        [Locale.DE]: { given: 'a PDF', made: 'a PDF with pages 3 to 5 only' },
        [Locale.ES]: { given: 'a CSV file', made: 'an XLSX sheet with the same rows' },
        [Locale.FA]: { given: 'a large photo', made: 'a smaller file of the same photo' },
        [Locale.FR]: { given: 'two PDF files', made: 'one PDF, in the order you sent them' },
        [Locale.HI]: { given: 'a scanned page', made: 'a TXT file with the words on it' },
        [Locale.IT]: { given: 'a short video', made: 'its first 20 seconds as a new video' },
        [Locale.JA]: {
          given: 'two versions of a contract',
          made: 'a report of what changed between them',
        },
        [Locale.PT]: { given: 'several files', made: 'one ZIP with all of them' },
        [Locale.RU]: { given: 'a text document', made: 'a PPTX deck written from it' },
        [Locale.TH]: {
          given: 'a Word document',
          made: 'the same document in English, with its design',
        },
        [Locale.ZH]: {
          given: 'a photo of a printed table',
          made: 'an XLSX sheet, with a list of the cells to check',
        },
      },
    },
    faq: [
      {
        question: 'Which file types can ClawAI create?',
        answer:
          'Documents and data as PDF, DOCX, XLSX, PPTX, CSV, JSON, HTML, Markdown, TXT, ODT, RTF and EPUB; calendars, contacts and subtitles as ICS, VCF, SRT and VTT; diagrams as PNG or SVG; and projects as ZIP. If you ask for something else, it tells you what it can make instead.',
      },
      {
        question: 'Can it turn my Word document into a PDF?',
        answer:
          'Not with the same page layout. The text can be laid out again as a new PDF, and ClawAI tells you that the design was not kept. For an exact copy, export the PDF from the program you made the document with.',
      },
      {
        question: 'Do I have to write in English?',
        answer:
          'No. Ask in the language you normally write in, short or long. The site and the messages around your files are available in thirteen languages.',
      },
      {
        question: 'Does converting a file use my tokens?',
        answer:
          'The conversion itself does not. Converting, trimming, merging and making a ZIP are done without a model and count in their own daily number, which depends on your plan. Writing, translating or rewording a file needs a model, so it uses your normal allowance.',
      },
      {
        question: 'How long can I download a file?',
        answer:
          'A file a model wrote can be downloaded for one hour. After that, open its card in the chat to rebuild it. Converted and edited files stay in Files like your own uploads.',
      },
      {
        question: 'What happens when a job fails?',
        answer:
          'No file is made, nothing is taken from your daily number of files, and the message says why: the file is locked, too long, damaged or of a type that cannot be converted.',
      },
    ],
    productNote:
      'Every request is matched against one table of supported jobs, so the model cannot promise a format that does not exist.',
  },
};
