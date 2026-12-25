import { FILES_FROM_CHAT_SECTION_IDS } from '@/constants/files-from-chat.constants';
import { Locale } from '@/enums/locale.enum';
import type { FilesFromChatContent } from '@/types/features-cluster.types';

export const PT_FILES_FROM_CHAT_CONTENT: FilesFromChatContent = {
  cardSummary:
    'Peça em poucas palavras para escrever, converter, cortar, juntar, traduzir ou comparar arquivos e receba um arquivo de verdade no chat.',
  page: {
    seo: {
      title: 'Crie, converta e edite arquivos no chat',
      description:
        'Peça em poucas palavras e receba um arquivo de verdade: documentos novos, conversões, cortes, junções, texto de digitalizações, tradução de documentos inteiros e envios que você confirma.',
      keywords: [
        'converter arquivos no chat',
        'conversor de arquivos com IA',
        'editar documentos com IA',
      ],
    },
    eyebrow: 'Recurso',
    title: 'Crie, converta e edite arquivos no chat',
    summary:
      'Anexe um arquivo ou comece do zero, diga em poucas palavras o que você quer e um arquivo de verdade volta na conversa. A ClawAI escreve arquivos novos, converte e edita os que você já tem e avisa com clareza quando não consegue.',
    sections: [
      {
        id: FILES_FROM_CHAT_SECTION_IDS.ASK,
        heading: 'Poucas palavras bastam',
        paragraphs: [
          'Você não precisa de um pedido longo. A ClawAI lê suas palavras junto com o que você anexou e o que já foi dito no chat, descobre o arquivo, a tarefa e o formato, e conta o que escolheu por você, como um formato que você não citou.',
          'Ela faz uma única pergunta curta quando falta algo necessário. Se você pedir um tipo que ela não consegue criar, ela diz isso e cita os que consegue, em vez de entregar um arquivo só com outro nome.',
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.CREATE,
        heading: 'Escreva um arquivo novo',
        paragraphs: [
          'Descreva o conteúdo e um modelo escreve. Depois, o próprio código da ClawAI monta o arquivo, então a planilha tem células de verdade e a apresentação tem slides de verdade, e o modelo dá um nome ao arquivo no seu idioma.',
          'Qualquer resposta também pode ser exportada com um clique como Markdown, TXT, HTML, DOCX, PDF, XLSX, PPTX ou ZIP. Uma exportação nunca conta nos seus arquivos diários.',
        ],
        items: [
          {
            title: 'Documentos e dados',
            body: 'PDF, DOCX, XLSX, PPTX, CSV, JSON, HTML, Markdown, TXT, ODT, RTF e EPUB.',
          },
          {
            title: 'Calendários, contatos e legendas',
            body: 'ICS, VCF, SRT e VTT, além de notebooks (IPYNB), LaTeX (TEX) e formas 3D simples (STL).',
          },
          {
            title: 'Diagramas e gráficos',
            body: 'Fluxogramas, mapas mentais, linhas do tempo e gráficos com os seus números, em PNG ou SVG.',
          },
          {
            title: 'Sites e projetos pequenos',
            body: 'Vários arquivos em um só ZIP. Links e sintaxe são verificados, mas nada é instalado nem executado.',
          },
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.CONVERT,
        heading: 'Converta um arquivo que você já tem',
        paragraphs: [
          'Quem faz esse trabalho são conversores, não um modelo redigitando o seu arquivo. As linhas, a imagem e o som vêm do seu próprio arquivo, e cada resultado é aberto de novo e verificado antes de chegar a você.',
        ],
        items: [
          {
            title: 'Dados e planilhas',
            body: 'CSV, TSV, JSON, YAML, XML, TOML, XLSX, ODS e Parquet, de um para outro, ou com saída em SQL.',
          },
          {
            title: 'Imagens',
            body: 'De PNG, JPG, WEBP, GIF, TIFF, BMP, HEIC ou SVG para PNG, JPG, WEBP, GIF, TIFF, BMP, ICO ou um único PDF.',
          },
          {
            title: 'Áudio e vídeo curto',
            body: 'MP3, WAV, M4A, OGG, OPUS e FLAC; MP4, MOV, WEBM e MKV. Um vídeo também pode virar um GIF, imagens paradas ou só o seu som.',
          },
          {
            title: 'Páginas de PDF',
            body: 'As páginas como imagens PNG ou JPG, ou o texto como TXT.',
          },
          {
            title: 'Digitalizações e fotos de texto',
            body: 'TXT, Markdown, DOCX, um PDF em que dá para pesquisar, ou uma tabela em XLSX ou CSV. Você fica sabendo o grau de certeza da leitura e quais partes conferir.',
          },
          {
            title: 'Arquivos compactados',
            body: 'Junte arquivos em ZIP, 7Z, TAR ou TAR.GZ. Um RAR pode ser aberto, não criado.',
          },
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.EDIT,
        heading: 'Edite o próprio arquivo',
        paragraphs: [
          'Uma edição muda o que você pediu e deixa o resto como está. Se a mudança não combinar com nada no arquivo, ou puder ser em vários lugares, nenhum arquivo é criado e você é avisado.',
        ],
        items: [
          {
            title: 'PDF',
            body: 'Junte, divida, escolha, reordene ou gire páginas, comprima, preencha um formulário, coloque uma senha ou tire uma que você conhece.',
          },
          {
            title: 'Word, Excel e PowerPoint',
            body: 'Mude texto, células, linhas ou slides no lugar. Estilos, imagens e gráficos que você não citou ficam como estavam.',
          },
          {
            title: 'Imagens',
            body: 'Redimensione, recorte, gire ou comprima, inclusive até o tamanho que você disser.',
          },
          {
            title: 'Som e vídeo',
            body: 'Corte, junte, tire o som, redimensione, comprima, ou mude a velocidade e o volume.',
          },
          {
            title: 'Tabelas',
            body: 'Filtre, ordene, remova repetidos, escolha colunas, junte ou divida.',
          },
          {
            title: 'Arquivos compactados',
            body: 'Tire só os arquivos que você citar, ou proteja um ZIP ou 7Z com senha.',
          },
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.WHOLE_FILE,
        heading: 'Traduza, compare ou preencha em série',
        paragraphs: [
          'Algumas tarefas são maiores que uma conversão. Estas leem o arquivo inteiro e devolvem um arquivo, não um texto enorme para copiar.',
        ],
        items: [
          {
            title: 'Traduzir um documento inteiro',
            body: 'DOCX, XLSX, PPTX, SRT, VTT, TXT e Markdown mantêm o formato e o visual. Um PDF traduzido não mantém o layout das páginas.',
          },
          {
            title: 'Comparar duas versões',
            body: 'Um relatório do que mudou entre dois documentos, tabelas ou arquivos de texto.',
          },
          {
            title: 'Preencher um modelo a partir de uma tabela',
            body: 'Um documento do Word ou de texto por linha, ou um ZIP com todos. As linhas que não puderam ser preenchidas são listadas.',
          },
          {
            title: 'De imagens a um vídeo curto',
            body: 'Suas imagens em ordem, com um arquivo de som se você adicionar um.',
          },
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.DELIVERY,
        heading: 'Entrega, e os arquivos que você já tem',
        paragraphs: [
          'Os arquivos prontos aparecem no chat com um botão de download, e vários resultados podem ser baixados com um só botão. Só você pode baixá-los.',
          'Você pode pedir à ClawAI que envie um arquivo para o seu e-mail ou o salve no seu Google Drive. Ele só pode ir para o endereço da sua conta ou para o seu próprio Drive conectado, o cartão mostra o destino, e nada sai antes de você apertar o botão. O e-mail só funciona onde o envio foi configurado.',
          'Peça “o PDF da semana passada” e a ClawAI procura nos seus arquivos por nome, tipo e data. Ela também pode apagar arquivos, mas só os que listar e só depois do seu sim.',
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.CHECKS,
        heading: 'Verificado antes de chegar a você',
        paragraphs: [
          'O que você envia passa por uma verificação contra malware antes que qualquer coisa o abra, e os arquivos prontos são verificados de novo antes de serem guardados. Se o verificador não puder responder, a tarefa é recusada.',
          'As conversões rodam em um serviço separado, sem acesso à internet, sem banco de dados e sem segredos. Dados de local e de aparelho são removidos das imagens, dos vídeos e dos PDFs convertidos, a menos que você peça para mantê-los.',
        ],
      },
      {
        id: FILES_FROM_CHAT_SECTION_IDS.LIMITS,
        heading: 'Os limites, ditos com clareza',
        paragraphs: [
          'Acima de um limite, a tarefa é recusada e você vê o número. Nada é cortado sem avisar. Estes são os limites iniciais, e quem administra a ClawAI pode mudá-los.',
          'Converter, cortar, juntar e compactar em ZIP não gasta tokens por si só. Cada plano tem para isso um número diário próprio. Arquivos escritos por um modelo têm outro número diário e também usam a sua cota normal. Uma tarefa que falha não tira nada de nenhum dos dois.',
        ],
        items: [
          { title: 'Uma tarefa', body: 'Até 50 MB de arquivos. Um PDF pode ter até 500 páginas.' },
          { title: 'Vídeo', body: 'Até 60 segundos, 25 MB e 720p. Um GIF dura até 15 segundos.' },
          { title: 'Áudio', body: 'Até 5 minutos e 15 MB.' },
          {
            title: 'Digitalizações',
            body: 'Até 20 páginas, em inglês, árabe, persa, francês, alemão, espanhol, português, italiano, russo, chinês, japonês, hindi, tailandês, urdu, hebraico, bengali, coreano ou vietnamita.',
          },
          { title: 'E-mail e Drive', body: 'Até 10 MB por e-mail e 15 MB para o Google Drive.' },
          {
            title: 'Não disponível',
            body: 'Não há conversão de arquivos do Word, Excel ou PowerPoint para PDF que mantenha o layout das páginas. A ClawAI não cria programas nem arquivos RAR, e não quebra senhas nem proteção contra cópia. Ela não pode mudar negrito, fontes, cores, bordas, formatos de número nem outra formatação em um arquivo do Office que você já tem. Excluir uma linha de uma pasta de trabalho não deixa linha vazia: as linhas de baixo sobem e as fórmulas acompanham. Quando isso não é seguro, nada é alterado, por exemplo quando uma fórmula lê sozinha uma célula dessa linha, ou a planilha tem uma tabela do Excel, comentários ou uma tabela dinâmica.',
          },
        ],
      },
    ],
    requestExamples: {
      heading: 'O que as pessoas digitam, e o que recebem',
      intro:
        'Um exemplo em cada idioma deste site. Você pode pedir no idioma em que costuma escrever.',
      givenLabel: 'Anexo',
      madeLabel: 'Você recebe',
      note: 'São exemplos, não uma lista fixa de comandos. Um modelo lê o seu pedido e pode entendê-lo errado, então confira o arquivo antes de confiar nele.',
      outcomes: {
        [Locale.EN]: {
          given: 'uma foto de iPhone (HEIC)',
          made: 'a mesma imagem em PNG, sem a localização',
        },
        [Locale.AR]: { given: 'um vídeo curto', made: 'o som dele em MP3' },
        [Locale.DE]: { given: 'um PDF', made: 'um PDF só com as páginas 3 a 5' },
        [Locale.ES]: { given: 'um arquivo CSV', made: 'uma planilha XLSX com as mesmas linhas' },
        [Locale.FA]: { given: 'uma foto grande', made: 'um arquivo menor da mesma foto' },
        [Locale.FR]: { given: 'dois arquivos PDF', made: 'um só PDF, na ordem em que você enviou' },
        [Locale.HI]: {
          given: 'uma página digitalizada',
          made: 'um arquivo TXT com o que está escrito nela',
        },
        [Locale.IT]: {
          given: 'um vídeo curto',
          made: 'os primeiros 20 segundos dele em um vídeo novo',
        },
        [Locale.JA]: {
          given: 'duas versões de um contrato',
          made: 'um relatório do que mudou entre elas',
        },
        [Locale.PT]: { given: 'vários arquivos', made: 'um ZIP com todos' },
        [Locale.RU]: {
          given: 'um documento de texto',
          made: 'uma apresentação PPTX escrita a partir dele',
        },
        [Locale.TH]: {
          given: 'um documento do Word',
          made: 'o mesmo documento em inglês, com o visual dele',
        },
        [Locale.ZH]: {
          given: 'uma foto de uma tabela impressa',
          made: 'uma planilha XLSX, com a lista das células a conferir',
        },
      },
    },
    faq: [
      {
        question: 'Quais tipos de arquivo a ClawAI consegue criar?',
        answer:
          'Documentos e dados em PDF, DOCX, XLSX, PPTX, CSV, JSON, HTML, Markdown, TXT, ODT, RTF e EPUB; calendários, contatos e legendas em ICS, VCF, SRT e VTT; diagramas em PNG ou SVG; e projetos em ZIP. Se você pedir outra coisa, ela diz o que consegue criar no lugar.',
      },
      {
        question: 'Ela transforma meu documento do Word em PDF?',
        answer:
          'Não com o mesmo layout de páginas. O texto pode ser diagramado de novo em um PDF novo, e a ClawAI avisa que o visual não foi mantido. Para uma cópia exata, exporte o PDF do programa em que você fez o documento.',
      },
      {
        question: 'Preciso escrever em inglês?',
        answer:
          'Não. Peça no idioma em que você costuma escrever, com poucas ou muitas palavras. O site e as mensagens sobre os seus arquivos estão disponíveis em treze idiomas.',
      },
      {
        question: 'Converter um arquivo gasta meus tokens?',
        answer:
          'A conversão em si, não. Converter, cortar, juntar e compactar em ZIP acontece sem modelo e conta em um número diário próprio, que depende do seu plano. Escrever, traduzir ou reformular um arquivo precisa de um modelo, então usa a sua cota normal.',
      },
      {
        question: 'Por quanto tempo posso baixar um arquivo?',
        answer:
          'Um arquivo escrito por um modelo pode ser baixado por uma hora. Depois disso, abra o cartão dele no chat para reconstruí-lo. Arquivos convertidos e editados ficam em Arquivos, como os que você envia.',
      },
      {
        question: 'O que acontece quando uma tarefa falha?',
        answer:
          'Nenhum arquivo é criado, nada é tirado do seu número diário de arquivos, e a mensagem diz o motivo: o arquivo está bloqueado, é longo demais, está danificado ou é de um tipo que não pode ser convertido.',
      },
    ],
    productNote:
      'Cada pedido é comparado com uma única tabela de tarefas aceitas, então o modelo não pode prometer um formato que não existe.',
  },
};
