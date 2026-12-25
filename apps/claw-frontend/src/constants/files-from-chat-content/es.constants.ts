import { FILES_FROM_CHAT_SECTION_IDS } from '@/constants/files-from-chat.constants';
import { Locale } from '@/enums/locale.enum';
import type { FilesFromChatContent } from '@/types/features-cluster.types';

export const ES_FILES_FROM_CHAT_CONTENT: FilesFromChatContent = {
  cardSummary:
    'Pide en pocas palabras escribir, convertir, recortar, unir, traducir o comparar archivos y recibe un archivo real en el chat.',
  page: {
    seo: {
      title: 'Crea, convierte y edita archivos en el chat',
      description:
        'Pide en pocas palabras y recibe un archivo real: documentos nuevos, conversiones, recortes, uniones, texto a partir de escaneos, traducción de documentos completos y envíos que tú confirmas.',
      keywords: [
        'convertir archivos en el chat',
        'conversor de archivos con IA',
        'editar documentos con IA',
      ],
    },
    eyebrow: 'Función',
    title: 'Crea, convierte y edita archivos en el chat',
    summary:
      'Adjunta un archivo o empieza de cero, di lo que quieres en pocas palabras y un archivo real vuelve a la conversación. ClawAI escribe archivos nuevos, convierte y edita los que ya tienes, y te dice con claridad cuándo no puede.',
    sections: [
      {
        id: FILES_FROM_CHAT_SECTION_IDS.ASK,
        heading: 'Bastan unas pocas palabras',
        paragraphs: [
          'No necesitas una petición larga. ClawAI lee tus palabras junto con lo que adjuntaste y lo que ya se dijo en el chat, deduce el archivo, la tarea y el formato, y te cuenta lo que eligió por ti, como un formato que no nombraste.',
          'Te hace una sola pregunta corta cuando le falta algo necesario. Si pides un tipo que no puede crear, lo dice y nombra los que sí puede, en lugar de darte un archivo con otro nombre.',
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.CREATE,
        heading: 'Escribe un archivo nuevo',
        paragraphs: [
          'Describe el contenido y un modelo lo escribe. Después, el propio código de ClawAI construye el archivo, así que una hoja tiene celdas reales y una presentación tiene diapositivas reales, y el modelo le pone nombre en tu idioma.',
          'Cualquier respuesta también se puede exportar con un clic como Markdown, TXT, HTML, DOCX, PDF, XLSX, PPTX o ZIP. Una exportación nunca cuenta en tus archivos diarios.',
        ],
        items: [
          {
            title: 'Documentos y datos',
            body: 'PDF, DOCX, XLSX, PPTX, CSV, JSON, HTML, Markdown, TXT, ODT, RTF y EPUB.',
          },
          {
            title: 'Calendarios, contactos y subtítulos',
            body: 'ICS, VCF, SRT y VTT, además de cuadernos (IPYNB), LaTeX (TEX) y formas 3D sencillas (STL).',
          },
          {
            title: 'Diagramas y gráficos',
            body: 'Diagramas de flujo, mapas mentales, líneas de tiempo y gráficos con tus números, en PNG o SVG.',
          },
          {
            title: 'Sitios web y proyectos pequeños',
            body: 'Varios archivos en un solo ZIP. Se revisan los enlaces y la sintaxis, pero no se instala ni se ejecuta nada.',
          },
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.CONVERT,
        heading: 'Convierte un archivo que ya tienes',
        paragraphs: [
          'Este trabajo lo hacen conversores, no un modelo que vuelve a teclear tu archivo. Las filas, la imagen y el sonido salen de tu propio archivo, y cada resultado se abre otra vez y se revisa antes de llegar a ti.',
        ],
        items: [
          {
            title: 'Datos y hojas',
            body: 'CSV, TSV, JSON, YAML, XML, TOML, XLSX, ODS y Parquet, de uno a otro, o con salida a SQL.',
          },
          {
            title: 'Imágenes',
            body: 'De PNG, JPG, WEBP, GIF, TIFF, BMP, HEIC o SVG a PNG, JPG, WEBP, GIF, TIFF, BMP, ICO o un solo PDF.',
          },
          {
            title: 'Audio y vídeo corto',
            body: 'MP3, WAV, M4A, OGG, OPUS y FLAC; MP4, MOV, WEBM y MKV. Un vídeo también puede convertirse en un GIF, en imágenes fijas o solo en su sonido.',
          },
          {
            title: 'Páginas de PDF',
            body: 'Imágenes de las páginas en PNG o JPG, o el texto en TXT.',
          },
          {
            title: 'Escaneos y fotos de texto',
            body: 'TXT, Markdown, DOCX, un PDF en el que puedes buscar, o una tabla en XLSX o CSV. Te dice cuánta seguridad tiene la lectura y qué partes conviene revisar.',
          },
          {
            title: 'Archivos comprimidos',
            body: 'Empaqueta archivos en ZIP, 7Z, TAR o TAR.GZ. Un RAR se puede abrir, no crear.',
          },
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.EDIT,
        heading: 'Edita el propio archivo',
        paragraphs: [
          'Una edición cambia lo que pediste y deja el resto igual. Si el cambio no coincide con nada del archivo, o podría referirse a varios sitios, no se crea ningún archivo y se te avisa.',
        ],
        items: [
          {
            title: 'PDF',
            body: 'Une, divide, elige, reordena o gira páginas, comprime, rellena un formulario, pon una contraseña o quita una que conozcas.',
          },
          {
            title: 'Word, Excel y PowerPoint',
            body: 'Cambia texto, celdas, filas o diapositivas en su sitio. Los estilos, imágenes y gráficos que no mencionaste quedan como estaban.',
          },
          {
            title: 'Imágenes',
            body: 'Cambia el tamaño, recorta, gira o comprime, también hasta el peso que indiques.',
          },
          {
            title: 'Sonido y vídeo',
            body: 'Recorta, une, silencia, cambia el tamaño, comprime, o cambia la velocidad y el volumen.',
          },
          {
            title: 'Tablas',
            body: 'Filtra, ordena, quita duplicados, elige columnas, une o divide.',
          },
          {
            title: 'Archivos comprimidos',
            body: 'Saca solo los archivos que nombres, o protege un ZIP o 7Z con contraseña.',
          },
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.WHOLE_FILE,
        heading: 'Traduce, compara o rellena en serie',
        paragraphs: [
          'Algunas tareas son más grandes que una conversión. Estas leen el archivo entero y te devuelven un archivo, no un texto larguísimo para copiar.',
        ],
        items: [
          {
            title: 'Traducir un documento completo',
            body: 'DOCX, XLSX, PPTX, SRT, VTT, TXT y Markdown conservan su formato y su diseño. Un PDF traducido no conserva la maquetación de sus páginas.',
          },
          {
            title: 'Comparar dos versiones',
            body: 'Un informe de lo que cambió entre dos documentos, tablas o archivos de texto.',
          },
          {
            title: 'Rellenar una plantilla desde una tabla',
            body: 'Un documento de Word o de texto por fila, o un ZIP con todos. Se indican las filas que no se pudieron rellenar.',
          },
          {
            title: 'De imágenes a un vídeo corto',
            body: 'Tus imágenes en orden, con un archivo de sonido si lo añades.',
          },
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.DELIVERY,
        heading: 'Entrega, y los archivos que ya tienes',
        paragraphs: [
          'Los archivos terminados aparecen en el chat con un botón de descarga, y varios resultados se descargan con un solo botón. Solo tú puedes descargarlos.',
          'Puedes pedir a ClawAI que te envíe un archivo por correo o que lo guarde en tu Google Drive. Solo puede ir a la dirección de tu cuenta o a tu propio Drive conectado, la tarjeta muestra el destino y nada sale hasta que pulsas el botón. El correo solo funciona donde se ha configurado el envío.',
          'Pide «el PDF de la semana pasada» y ClawAI busca en tus archivos por nombre, tipo y fecha. También puede borrar archivos, pero solo los que enumera y solo después de que digas que sí.',
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.CHECKS,
        heading: 'Revisado antes de llegar a ti',
        paragraphs: [
          'Lo que subes se analiza en busca de software malicioso antes de que nada lo abra, y los archivos terminados se analizan otra vez antes de guardarse. Si el analizador no puede responder, la tarea se rechaza.',
          'Las conversiones se ejecutan en un proceso aparte sin acceso a internet, sin base de datos y sin secretos. Los datos de ubicación y del dispositivo se eliminan de las imágenes, los vídeos y los PDF convertidos, salvo que pidas conservarlos.',
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.LIMITS,
        heading: 'Los límites, dichos con claridad',
        paragraphs: [
          'Por encima de un límite, la tarea se rechaza y ves la cifra. Nada se corta sin avisarte. Estos son los límites iniciales, y quien administra ClawAI puede cambiarlos.',
          'Convertir, recortar, unir y comprimir en ZIP no consume tokens por sí mismo. Cada plan tiene para ello su propia cifra diaria. Los archivos que escribe un modelo tienen otra cifra diaria y además usan tu asignación normal. Una tarea fallida no resta de ninguna de las dos.',
        ],
        items: [
          {
            title: 'Una tarea',
            body: 'Hasta 50 MB de archivos. Un PDF puede tener hasta 500 páginas.',
          },
          {
            title: 'Vídeo',
            body: 'Hasta 60 segundos, 25 MB y 720p. Un GIF dura hasta 15 segundos.',
          },
          { title: 'Audio', body: 'Hasta 5 minutos y 15 MB.' },
          {
            title: 'Escaneos',
            body: 'Hasta 20 páginas, en inglés, árabe, persa, francés, alemán, español, portugués, italiano, ruso, chino, japonés, hindi, tailandés, urdu, hebreo, bengalí, coreano o vietnamita.',
          },
          { title: 'Correo y Drive', body: 'Hasta 10 MB por correo y 15 MB a Google Drive.' },
          {
            title: 'No disponible',
            body: 'No hay conversión de archivos de Word, Excel o PowerPoint a PDF que conserve la maquetación. ClawAI no crea programas ni archivos RAR, y no rompe contraseñas ni protecciones contra copia. No puede cambiar la negrita, las fuentes, los colores, los bordes, los formatos de número ni ningún otro formato de un archivo de Office que ya tienes. Eliminar una fila de un libro no deja una fila vacía: las filas de abajo suben y las fórmulas las siguen. Si no es seguro hacerlo, no se cambia nada, por ejemplo cuando una fórmula lee por sí sola una celda de esa fila, o la hoja tiene una tabla de Excel, comentarios o una tabla dinámica.',
          },
        ],
      },
    ],
    requestExamples: {
      heading: 'Lo que la gente escribe y lo que recibe',
      intro:
        'Un ejemplo en cada idioma de este sitio. Puedes pedirlo en el idioma en el que sueles escribir.',
      givenLabel: 'Adjunto',
      madeLabel: 'Recibes',
      note: 'Son ejemplos, no una lista cerrada de órdenes. Un modelo lee tu petición y puede entenderla mal, así que revisa el archivo antes de confiar en él.',
      outcomes: {
        [Locale.EN]: {
          given: 'una foto de iPhone (HEIC)',
          made: 'la misma imagen en PNG, sin su ubicación',
        },
        [Locale.AR]: { given: 'un vídeo corto', made: 'su sonido en MP3' },
        [Locale.DE]: { given: 'un PDF', made: 'un PDF solo con las páginas 3 a 5' },
        [Locale.ES]: { given: 'un archivo CSV', made: 'una hoja XLSX con las mismas filas' },
        [Locale.FA]: { given: 'una foto grande', made: 'un archivo más pequeño de la misma foto' },
        [Locale.FR]: {
          given: 'dos archivos PDF',
          made: 'un solo PDF, en el orden en que los enviaste',
        },
        [Locale.HI]: { given: 'una página escaneada', made: 'un archivo TXT con lo que pone' },
        [Locale.IT]: { given: 'un vídeo corto', made: 'sus primeros 20 segundos como vídeo nuevo' },
        [Locale.JA]: {
          given: 'dos versiones de un contrato',
          made: 'un informe de lo que cambió entre ellas',
        },
        [Locale.PT]: { given: 'varios archivos', made: 'un ZIP con todos' },
        [Locale.RU]: {
          given: 'un documento de texto',
          made: 'una presentación PPTX escrita a partir de él',
        },
        [Locale.TH]: {
          given: 'un documento de Word',
          made: 'el mismo documento en inglés, con su diseño',
        },
        [Locale.ZH]: {
          given: 'una foto de una tabla impresa',
          made: 'una hoja XLSX, con una lista de las celdas que conviene revisar',
        },
      },
    },
    faq: [
      {
        question: '¿Qué tipos de archivo puede crear ClawAI?',
        answer:
          'Documentos y datos en PDF, DOCX, XLSX, PPTX, CSV, JSON, HTML, Markdown, TXT, ODT, RTF y EPUB; calendarios, contactos y subtítulos en ICS, VCF, SRT y VTT; diagramas en PNG o SVG; y proyectos en ZIP. Si pides otra cosa, te dice qué puede crear en su lugar.',
      },
      {
        question: '¿Puede convertir mi documento de Word en PDF?',
        answer:
          'No con la misma maquetación. El texto se puede componer de nuevo en un PDF nuevo, y ClawAI te avisa de que el diseño no se conservó. Para una copia exacta, exporta el PDF desde el programa con el que hiciste el documento.',
      },
      {
        question: '¿Tengo que escribir en inglés?',
        answer:
          'No. Pide en el idioma en el que sueles escribir, con pocas o muchas palabras. El sitio y los mensajes sobre tus archivos están disponibles en trece idiomas.',
      },
      {
        question: '¿Convertir un archivo gasta mis tokens?',
        answer:
          'La conversión en sí, no. Convertir, recortar, unir y comprimir en ZIP se hace sin modelo y cuenta en su propia cifra diaria, que depende de tu plan. Escribir, traducir o reformular un archivo necesita un modelo, así que usa tu asignación normal.',
      },
      {
        question: '¿Durante cuánto tiempo puedo descargar un archivo?',
        answer:
          'Un archivo escrito por un modelo se puede descargar durante una hora. Después, abre su tarjeta en el chat para reconstruirlo. Los archivos convertidos y editados se quedan en Archivos, como los que tú subes.',
      },
      {
        question: '¿Qué pasa cuando una tarea falla?',
        answer:
          'No se crea ningún archivo, no se resta nada de tu cifra diaria y el mensaje explica el motivo: el archivo está bloqueado, es demasiado largo, está dañado o es de un tipo que no se puede convertir.',
      },
    ],
    productNote:
      'Cada petición se compara con una única tabla de tareas admitidas, así que el modelo no puede prometer un formato que no existe.',
  },
};
