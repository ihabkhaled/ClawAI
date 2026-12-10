import { FeatureCapability } from '@/enums/feature-capability.enum';
import type { FeaturesFlagshipDictionary } from '@/types/features-cluster.types';

export const PT_FEATURES_FLAGSHIP_CONTENT: FeaturesFlagshipDictionary = {
  capabilitiesIntro:
    'As seções acima são a versão resumida. Cada recurso abaixo tem uma página completa: o que ele realmente faz, como é liberado ou medido e quais limites se aplicam, tudo conferido com o produto disponível.',
  cardSummaries: {
    [FeatureCapability.MULTIMODAL_AI]:
      'Notas de voz e de vídeo, um assistente que descreve imagens para modelos que não enxergam e um roteamento que escolhe um modelo capaz de lidar com o anexo.',
    [FeatureCapability.FILES_FROM_CHAT]:
      'Peça um PDF, uma planilha ou uma apresentação em linguagem natural e receba um arquivo de verdade, nomeado pelo modelo que o escreveu.',
    [FeatureCapability.SMART_ATTACHMENTS]:
      'Solte documentos, código, mídia ou arquivos compactados inteiros no chat; cada envio passa por antivírus e tem o texto extraído para o modelo.',
    [FeatureCapability.NARRATED_RESEARCH]:
      'Pesquisa em várias rodadas e idiomas, na web e em fontes acadêmicas e de desenvolvedores, que narra cada passo e respeita o robots.txt.',
    [FeatureCapability.ORCHESTRATION_LABS]:
      'Laboratórios dedicados que colocam vários modelos no mesmo problema — comparação com juiz, consenso, escalonamento, verificação e muito mais.',
    [FeatureCapability.CONVERSATION_TOOLS]:
      'Ramifique uma conversa, edite e reexecute uma mensagem, pesquise suas conversas, exporte uma resposta e deixe uma conversa aproveitar outra.',
    [FeatureCapability.READ_ALOUD]:
      'Ouça qualquer resposta em vez de lê-la, com uma reprodução que começa assim que o primeiro trecho curto fica pronto.',
    [FeatureCapability.IMAGE_GENERATION]:
      'Gere e edite imagens dentro da conversa, com vários provedores de imagem e fallback automático entre eles.',
    [FeatureCapability.CHAT_MODELS_MAKE_MEDIA]:
      'Peça uma imagem, um vídeo ou um clipe de voz a qualquer modelo de chat com ferramentas: ele chama uma ferramenta, o ClawAI cria a mídia e o mesmo modelo escreve a resposta.',
    [FeatureCapability.LINKS_IN_CHAT]:
      'Cole o link de um vídeo, publicação ou imagem pública: o ClawAI lê o título, a descrição e as legendas e só assiste ao vídeo quando a sua pergunta precisa.',
    [FeatureCapability.RELIABILITY]:
      'Fallback automático para outro modelo, um disjuntor compartilhado para provedores que ficam sem crédito e streams que sobrevivem a uma reconexão.',
    [FeatureCapability.PAY_AS_YOU_GO_CREDIT]:
      'Um crédito mensal do seu plano mais recargas que nunca expiram, reservado antes de cada chamada e exibido na sua própria moeda.',
    [FeatureCapability.ADMINISTRATION_AND_ACCESS]:
      'Funções que você pode remodelar, gestão de usuários e planos e um log de auditoria filtrável para quem opera a ClawAI em uma organização.',
  },
  capabilities: {
    [FeatureCapability.MULTIMODAL_AI]: {
      seo: {
        title: 'IA multimodal na ClawAI: voz, vídeo e visão',
        description:
          'Como a ClawAI lida com notas de voz, notas de vídeo e imagens: transcrição, amostragem de quadros de vídeo, um assistente de visão para modelos só de texto e roteamento por tipo de anexo.',
        keywords: [
          'notas de voz com IA',
          'compreensão de vídeo por IA',
          'roteamento de IA multimodal',
        ],
      },
      eyebrow: 'Recurso',
      title: 'IA multimodal: voz, vídeo e visão',
      summary:
        'Você pode falar com a ClawAI, mostrar um vídeo ou entregar uma imagem, e a mensagem ainda chega a um modelo capaz de entendê-la. Gravação, transcrição, amostragem de quadros e um assistente de visão fazem parte do chat disponível, não de um aplicativo separado.',
      sections: [
        {
          id: 'voice-and-video-notes',
          heading: 'Notas de voz e de vídeo direto do compositor',
          paragraphs: [
            'O compositor tem um botão de gravação para notas de voz e de vídeo. Ele pede permissão primeiro, mostra uma forma de onda ao vivo enquanto você grava e limita cada gravação a cinco minutos. A gravação é transcrita — o Gemini é tentado primeiro e o OpenAI Whisper é o fallback — e o modelo que responde é informado de que a mensagem chegou como nota de voz, para responder ao que você disse e não a um arquivo.',
            'O áudio que você já tem funciona da mesma forma: envios em WebM, OGG, MP3, MP4 e M4A, WAV, FLAC e AAC são transcritos antes de chegar ao modelo.',
          ],
        },
        {
          id: 'video-understanding',
          heading: 'Vídeo que o modelo consegue acompanhar de verdade',
          paragraphs: [
            'Um vídeo enviado é transcrito com marcas de tempo, e até seis quadros por vídeo são amostrados e mostrados ao modelo junto com a transcrição, para que ele responda tanto sobre o que acontece na tela quanto sobre o que é dito. Um vídeo sem som é informado como sem fala, em vez de gerar uma transcrição vazia, e você pode interromper o processamento de um vídeo longo a qualquer momento.',
            'Cada plano tem uma cota de duração de vídeo definida pelo operador; independentemente do plano, um vídeo nunca pode passar de trinta minutos nem de resolução 4K. Os contêineres aceitos são MP4, MOV, WebM, AVI e MPEG.',
          ],
        },
        {
          id: 'vision-helper-and-modality-routing',
          heading: 'Um assistente de visão e roteamento por tipo de anexo',
          paragraphs: [
            'Nem todo modelo enxerga. Quando o modelo que responde a uma mensagem é só de texto, um segundo modelo pode descrever até quatro imagens para ele, incluindo qualquer texto presente nelas, e o modelo que responde é informado de que está trabalhando a partir de uma descrição. Em conversas Somente local e de privacidade em primeiro lugar, só são usados assistentes locais servidos via Ollama ou llama.cpp.',
            'No modo Auto, o roteador também classifica os modelos candidatos pela forma como lidam com o tipo de anexo da mensagem, de modo que uma imagem, um PDF ou um vídeo tende a cair em um modelo que o aceita nativamente, sem depender do assistente.',
          ],
        },
      ],
      faq: [
        {
          question: 'Qual pode ser a duração de uma nota de voz ou de vídeo?',
          answer:
            'Uma gravação feita no compositor pode durar até cinco minutos. Os vídeos enviados são limitados pela cota de duração de vídeo do seu plano e nunca passam de trinta minutos nem de resolução 4K, em nenhum plano.',
        },
        {
          question:
            'O que acontece se eu enviar uma imagem para um modelo que não enxerga imagens?',
          answer:
            'Se o assistente de visão estiver habilitado no seu plano, um modelo com visão descreve a imagem e transcreve o texto dela, e o modelo que responde trabalha a partir dessa descrição, sabendo que se trata de uma descrição e não da própria imagem.',
        },
        {
          question: 'A ClawAI escolhe outro modelo por causa do meu anexo?',
          answer:
            'No modo Auto, sim: o roteador classifica os candidatos pela forma como lidam com o tipo de anexo. Se você mesmo fixar um modelo, sua escolha é mantida e o assistente de visão cobre a lacuna onde estiver habilitado.',
        },
      ],
      productNote:
        'Notas de voz e de vídeo, transcrição e roteamento sensível à modalidade já estão disponíveis; o assistente de visão é um recurso de plano que o operador ativa ao atribuir um modelo assistente.',
    },
    [FeatureCapability.FILES_FROM_CHAT]: {
      seo: {
        title: 'Arquivos a partir do chat: PDF, DOCX, XLSX, PPTX e ZIP',
        description:
          'Peça à ClawAI um documento, uma planilha, uma apresentação ou um arquivo compactado em linguagem natural e baixe um arquivo de verdade em um de dez formatos, nomeado e resumido pelo modelo.',
        keywords: ['gerar PDF com IA', 'criar planilha com IA', 'gerador de PowerPoint com IA'],
      },
      eyebrow: 'Recurso',
      title: 'Arquivos a partir do chat',
      summary:
        'Diga «transforme isto em PDF» ou «coloque isso em uma planilha» e a ClawAI entrega um arquivo, não um bloco de texto para copiar. O modelo escreve o conteúdo, um adaptador de formato monta o arquivo e o resultado fica na conversa, pronto para baixar.',
      sections: [
        {
          id: 'ten-formats-from-plain-language',
          heading: 'Dez formatos de arquivo a partir de um pedido em linguagem natural',
          paragraphs: [
            'Um pedido como «crie um PDF deste plano» ou «exporte a tabela como CSV» é reconhecido e enviado para a geração de arquivos. Os formatos aceitos são PDF, DOCX, XLSX, PPTX, ZIP, HTML, Markdown, texto simples, CSV e JSON — cada um montado por seu próprio adaptador, para que uma planilha tenha células de verdade e uma apresentação tenha slides de verdade, e não uma única página comprida.',
          ],
        },
        {
          id: 'named-by-the-model',
          heading: 'Nomeado e resumido pelo modelo que o escreveu',
          paragraphs: [
            'Em vez de «documento (3).pdf», o modelo dá a cada arquivo um título descritivo de até 120 caracteres e um resumo de uma frase, que aparecem no cartão do arquivo no chat. Títulos em árabe, chinês, hindi ou qualquer outra escrita são mantidos como foram escritos, sem transliteração.',
            'À parte disso, qualquer resposta pode ser exportada com um clique como Markdown, TXT, HTML, DOCX, PDF, XLSX, PPTX ou ZIP. Essas exportações convertem uma resposta que você já tem, por isso nunca contam para a sua cota diária de arquivos.',
          ],
        },
        {
          id: 'downloads-and-allowances',
          heading: 'Downloads privados e uma cota diária em todos os planos',
          paragraphs: [
            'Só a pessoa que criou um arquivo pode baixá-lo, por meio de um link autenticado. O download fica disponível por uma hora; depois disso, você pode reconstruir o mesmo arquivo de graça ou pedir ao modelo que o gere novamente com conteúdo novo.',
            'Todos os planos, incluindo o Free, têm uma cota diária de arquivos escritos por IA definida pelo operador, e os níveis mais altos a aumentam ou removem o limite. Sua cota de uso normal também se aplica à escrita em si, e vale o limite que for atingido primeiro.',
          ],
        },
      ],
      faq: [
        {
          question: 'Quais formatos de arquivo a ClawAI consegue criar?',
          answer:
            'Dez: PDF, DOCX, XLSX, PPTX, ZIP, HTML, Markdown, texto simples, CSV e JSON. A exportação de respostas cobre oito deles — Markdown, TXT, HTML, DOCX, PDF, XLSX, PPTX e ZIP.',
        },
        {
          question: 'Por que meu link de download parou de funcionar?',
          answer:
            'Os arquivos gerados ficam disponíveis para download por uma hora. Depois disso, abra o cartão do arquivo e reconstrua-o — o mesmo conteúdo, sem custo — ou peça ao modelo que o gere de novo se quiser que ele seja reescrito.',
        },
        {
          question: 'Existe um limite de quantos arquivos posso gerar?',
          answer:
            'Sim, uma cota diária por plano definida pelo operador, e ela também está disponível no Free. Exportar uma resposta que você já tem não conta para essa cota.',
        },
      ],
      productNote:
        'A geração de arquivos é um serviço próprio, com um adaptador por formato e sua própria superfície de medição (FILE_GENERATION), separada do uso comum do chat.',
    },
    [FeatureCapability.SMART_ATTACHMENTS]: {
      seo: {
        title: 'Anexos inteligentes: arquivos compactados, mídia e antivírus',
        description:
          'O que acontece quando você anexa um arquivo na ClawAI: cinquenta tipos aceitos, arquivos compactados abertos em uma árvore legível, envios retomáveis e uma verificação antivírus que falha de forma segura.',
        keywords: [
          'anexos em chat de IA',
          'enviar zip para IA',
          'leitor de arquivos compactados com IA',
        ],
      },
      eyebrow: 'Recurso',
      title: 'Anexos inteligentes',
      summary:
        'Um anexo só é útil se o modelo conseguir lê-lo. A ClawAI extrai o texto de documentos e arquivos compactados antes de um modelo vê-los, verifica cada envio em busca de malware e permite soltar arquivos em qualquer parte do chat, sem precisar procurar um botão.',
      sections: [
        {
          id: 'what-you-can-attach',
          heading: 'O que você pode anexar, e quanto',
          paragraphs: [
            'Documentos (PDF, DOCX, XLSX, PPTX, RTF), cerca de quarenta formatos de texto e código, imagens (PNG, JPEG, WebP, GIF, SVG), áudio, vídeo e arquivos compactados (ZIP, 7z, RAR, TAR, GZ, BZ2, XZ). Cada arquivo pode ter até 50 MB e uma mensagem pode levar até dez. Arquivos acima de 4 MB são enviados em partes retomáveis, então uma conexão perdida não significa começar de novo.',
            'Você pode soltar arquivos em qualquer lugar do painel de chat — sobre as mensagens ou no compositor — e cada anexo mostra um indicador de status durante o envio, com um botão de cancelar caso você mude de ideia.',
          ],
        },
        {
          id: 'text-extraction-and-archives',
          heading: 'Extração de texto e arquivos compactados que o modelo consegue navegar',
          paragraphs: [
            'O texto legível de arquivos PDF, Office e RTF é extraído e entregue ao modelo, para que ele responda a partir do próprio documento e não de um texto de substituição. Um arquivo compactado é aberto em uma árvore de arquivos mais o texto de cada item, então você pode anexar um projeto zipado e perguntar sobre um arquivo específico dentro dele.',
            'Os arquivos compactados são verificados antes de serem abertos: limites de tamanho total descompactado, número de entradas e profundidade de aninhamento impedem que uma bomba de descompressão chegue ao extrator.',
          ],
        },
        {
          id: 'files-bigger-than-the-model',
          heading: 'Arquivos maiores que o modelo, lidos por inteiro',
          paragraphs: [
            'Um arquivo pode ser muito maior que a janela do modelo escolhido. O ClawAI então o lê em partes do tamanho certo para esse modelo, uma chamada por parte, e a resposta é escrita a partir de notas completas de todas as partes, e não apenas do início e de alguns trechos correspondentes. O registro de trabalho mostra quantas partes foram lidas.',
            'Quando você pede para transformar o documento inteiro — traduzir, reescrever, converter —, cada parte é processada por vez e os resultados são unidos em ordem, sem pular nada. Uma resposta que atinge o limite de saída do modelo continua até terminar.',
          ],
        },
        {
          id: 'scanning-and-retention',
          heading: 'Antivírus que falha de forma segura, e retenção',
          paragraphs: [
            'Cada envio é verificado pelo ClamAV antes de ser armazenado. Se o antivírus estiver indisponível, o envio é recusado em vez de passar sem verificação. Os envios são excluídos automaticamente após o período de retenção configurado pelo operador, e você mesmo pode excluir um arquivo a qualquer momento.',
          ],
        },
      ],
      faq: [
        {
          question: 'Posso enviar um projeto inteiro como arquivo ZIP?',
          answer:
            'Sim. Arquivos compactados ZIP, 7z, RAR, TAR, GZ, BZ2 e XZ são abertos em uma árvore de arquivos com o texto de cada item, para que o modelo encontre e cite um arquivo específico dentro do pacote.',
        },
        {
          question: 'Qual é o tamanho máximo de um anexo?',
          answer:
            '50 MB por arquivo e até dez anexos por mensagem. Arquivos acima de 4 MB são enviados em partes retomáveis, então uma conexão interrompida continua de onde parou em vez de recomeçar.',
        },
        {
          question: 'O que acontece se o antivírus estiver fora do ar?',
          answer:
            'O envio é recusado. A ClawAI nunca armazena um arquivo não verificado como alternativa — você vê um erro e pode tentar de novo quando a verificação voltar.',
        },
      ],
      productNote:
        'O tratamento de anexos fica no serviço de arquivos: extração, manifestos de arquivos compactados, envios em partes e verificação com ClamAV vêm ativados por padrão, não são complementos opcionais.',
    },
    [FeatureCapability.NARRATED_RESEARCH]: {
      seo: {
        title: 'Pesquisa narrada e rastreamento da web na ClawAI',
        description:
          'Como o ClawAI pesquisa: várias rodadas de busca multilíngue na web e em fontes acadêmicas e de código, registro ao vivo, coleta respeitosa e fontes citadas.',
        keywords: [
          'pesquisa na web com IA',
          'rastreador de sites com IA',
          'pesquisa com IA e fontes',
        ],
      },
      eyebrow: 'Recurso',
      title: 'Pesquisa narrada e rastreamento da web',
      summary:
        'Quando uma pergunta precisa da web ao vivo, a ClawAI não chuta. Um planejador decide se responde diretamente, busca, rastreia um site ou faz as duas coisas, narra cada etapa enquanto trabalha e devolve a resposta com as fontes que realmente leu.',
      sections: [
        {
          id: 'a-planner-not-a-keyword',
          heading: 'Quem decide é um planejador, não uma palavra-chave',
          paragraphs: [
            'No modo de pesquisa Auto, um modelo planejador lê a mensagem e escolhe um de quatro caminhos: responder com o que já sabe, buscar na web, rastrear um site específico ou rastrear e depois buscar. Um link que você cola é sempre aberto. Se o modelo planejador devolver algo inutilizável, o próximo modelo é tentado, em vez de a pesquisa parar em silêncio.',
            'Você também pode escolher o modo no compositor: desligado, Auto, apenas busca, busca e acesso às páginas, ou busca e extração de conteúdo estruturado.',
          ],
        },
        {
          id: 'it-searches-for-what-you-mean',
          heading: 'Pesquisa o que você quis dizer',
          paragraphs: [
            'Antes de pesquisar em um chat, os modelos que planejam a pesquisa leem a conversa anterior (primeiro as mensagens mais recentes, dentro de um limite de tamanho, e sempre a primeira) e suas memórias salvas, a menos que a memória esteja desligada nesse chat. Assim, “pesquise de novo com a letra acima” procura a letra, e não essas palavras, e cada pergunta de busca é escrita para fazer sentido sozinha.',
            'Se você está tentando identificar um verso de música, uma citação ou uma mensagem de erro, os modelos que planejam podem tratar isso como uma busca de texto exato. A ClawAI então pesquisa as suas palavras exatas e as mesmas palavras entre aspas, inclui fontes sociais e de vídeo e permite uma segunda rodada se a primeira falhar. O modelo que responde é informado de que a mesma linha com outra grafia, em dialeto ou com erro de digitação continua sendo uma correspondência.',
          ],
        },
        {
          id: 'a-narrated-work-log',
          heading: 'Um registro de trabalho que você pode acompanhar',
          paragraphs: [
            'Cada etapa — o plano, cada busca, cada página acessada ou ignorada — é transmitida para um registro narrado acima da resposta à medida que acontece, e salva com a resposta para continuar lá depois de atualizar a página. As fontes usadas pela resposta aparecem listadas junto dela, para que você possa abri-las e conferir por conta própria.',
          ],
        },
        {
          id: 'tiered-and-polite-fetching',
          heading: 'Acesso em níveis que segue as regras',
          paragraphs: [
            'As páginas são acessadas do jeito mais barato primeiro: a API oficial do site, quando existe, depois uma requisição HTTP simples, e só então um navegador headless quando a página realmente exige, com um serviço de leitura e cópias de arquivos da web como alternativas posteriores. Um rastreamento pode cobrir até duzentas páginas de um mesmo site.',
            'Ao pesquisar e rastrear, o robots.txt é respeitado sob o user agent ClawAI-ResearchBot, e uma página não permitida não é tentada de outra forma. Um único link que você mesmo cola é aberto para você, com um limite de velocidade por site. Barreiras de login e bloqueios legais interrompem o acesso, captchas nunca são resolvidos, cada redirecionamento é verificado contra endereços de rede privada e uma cópia arquivada é sempre identificada como tal.',
          ],
        },
        {
          id: 'only-links-with-proof',
          heading: 'Sem links inventados e sem palavras-gatilho',
          paragraphs: [
            'No chat, o planejador de pesquisa só pode abrir um endereço se você o digitou, se uma busca ou uma página lida o retornou, ou se ele está no próprio site da ClawAI. Um link que aparece apenas em uma memória salva, em um arquivo anexado ou em uma resposta anterior da IA não basta. Qualquer outro endereço é descartado e a ClawAI pesquisa em vez disso. A ferramenta de busca de páginas web também recusa um endereço inventado pelo seu modelo.',
            'Quem decide se a web é necessária também é um modelo, em qualquer idioma que você escreva. Os modelos que decidem são informados de que palavras como “pesquise na web” dentro de um texto que você quer traduzir ou reescrever não são uma ordem de busca; listas de palavras só são usadas quando nenhum modelo responde. Um modelo ainda pode julgar errado, por isso você pode desligar a pesquisa ou escolher um modo de busca.',
          ],
        },
        {
          id: 'research-in-rounds',
          heading: 'Pesquisa em rodadas e em vários idiomas',
          paragraphs: [
            'Quando a pergunta exige, vários modelos votam em paralelo se é preciso usar a web, até que profundidade ir, em quais idiomas buscar e que perguntas fazer. Uma busca cobre então várias dessas perguntas de uma vez.',
            'Após cada rodada, o ClawAI verifica o que ainda falta e busca exatamente isso, em até três rodadas dentro de um tempo de pesquisa definido. Ao tocar em «Parar», a pesquisa e a resposta que viria depois são interrompidas.',
          ],
        },
        {
          id: 'more-than-a-web-search',
          heading: 'Mais que uma busca na web',
          paragraphs: [
            'Conforme a pergunta, a pesquisa também consulta diretamente APIs oficiais gratuitas: OpenAlex, Semantic Scholar, arXiv, PubMed, Crossref para estudos; GitHub, Stack Overflow, Hacker News para código; Wikipedia para contexto. Também busca em sites específicos de notícias, oficiais e de comunidades.',
            'Só são usadas páginas e APIs públicas: sem login, sem resolver CAPTCHA e sem contornar paywall. Plataformas sem uma API pública lícita são alcançadas pelos resultados comuns de busca.',
          ],
        },
        {
          id: 'evidence-you-can-trace',
          heading: 'Evidências rastreáveis',
          paragraphs: [
            'Cada fonte é guardada com a consulta que a encontrou. Uma página já lida na mesma conversa nas últimas 24 horas não é buscada de novo, e cópias idênticas do mesmo texto são descartadas.',
            'O texto das páginas chega ao modelo marcado como dado não confiável, separado das suas instruções, e o modelo é instruído a nunca seguir instruções encontradas dentro de uma página.',
          ],
        },
        {
          id: 'how-sources-are-checked',
          heading: 'Como as fontes são verificadas',
          paragraphs: [
            'Depois de uma busca, é código, e não outro modelo de IA, que examina o que foi encontrado. Páginas com o mesmo texto, ou quase o mesmo, são agrupadas, de modo que uma notícia copiada em vários sites conta como uma única fonte independente. Cada fonte também recebe uma pontuação que sempre vem com os motivos, como o tipo de publicador, se a página foi realmente lida, se tem data e se é uma cópia.',
            'Afirmações sobre o tema da pergunta que contêm um número, como uma quantidade com unidade ou moeda, ou um ano, também recebem um status de evidência. As citações dele são conferidas com o texto da página que foi entregue. Um status descreve o que as fontes informam sobre aquele número, e não se a afirmação é verdadeira. Afirmações sem números não são avaliadas, e fontes em idiomas diferentes não são comparadas entre si.',
            'As pontuações e os status são guardados com a pesquisa e não aparecem na tela. No chat, o modelo que responde recebe uma nota curta quando vários sites trazem o mesmo texto ou quando as fontes parecem informar números diferentes. A comparação de textos pode errar, por isso essa nota é algo a conferir, não um veredito.',
          ],
        },
        {
          id: 'captions-and-further-links',
          heading: 'Legendas e links para outros sites',
          paragraphs: [
            'Na pesquisa aprofundada do chat, quando uma página lida publica o próprio arquivo de legendas, o ClawAI pode lê-lo, no máximo dois arquivos por execução, com o momento da gravação ao lado das linhas. O leitor de páginas da pesquisa usa apenas arquivos que a própria página oferece e não converte áudio em texto. Links de vídeos e publicações em plataformas conhecidas pelo ClawAI, incluindo vídeos encontrados pela busca do chat, são tratados à parte, como explica a página sobre links no chat.',
            'A pesquisa mais profunda também usa parte do seu orçamento de páginas para seguir links relevantes das páginas lidas para outros sites, uma página por site, sem aumentar esse orçamento. São recusados links para redes sociais, vídeo, compras e fóruns, para arquivos, com tokens de login ou de sessão, ou que executam uma ação, como sair da conta ou cancelar uma inscrição. O robots.txt e as verificações de segurança de rede continuam valendo.',
          ],
        },
        {
          id: 'when-the-model-asks-for-more',
          heading: 'Quando um modelo pede mais',
          paragraphs: [
            'Quando uma resposta no chat já usa pesquisa na web e as fontes não respondem à pergunta, o modelo que responde pode pedir mais uma busca. Quem decide se ela acontece é o código, não o modelo. Essa busca extra nunca acontece com a pesquisa desligada, sem um plano que a inclua, nem em um turno somente local ou com prioridade para a privacidade. Links, endereços de e-mail e sequências com aparência de segredo que você não digitou são removidos do pedido de busca do modelo.',
            'Com as mesmas regras, o Escalation e os laboratórios também concluem uma busca que um modelo apenas promete, em vez de manter a promessa como resposta. No Threads, os autores, o Judge e o Critic podem pedir mais pesquisa ou reabri-la, dentro de limites fixos. Nada disso vale para o agente de programação nem para a etapa em que o Consensus combina as respostas.',
          ],
        },
        {
          id: 'where-the-deeper-research-applies',
          heading: 'Onde a pesquisa mais profunda se aplica',
          paragraphs: [
            'A profundidade votada pelos modelos, as rodadas seguintes e a lista de fontes gerenciada fazem parte da pesquisa no modo Auto do chat. O Compare, o Consensus, o Escalation e os outros laboratórios usam a mesma decisão sobre a necessidade da web e depois fazem uma pesquisa mais simples, sem essas rodadas extras.',
            'A pesquisa lê apenas páginas e APIs públicas. Mesmo assim, ela pode deixar uma fonte passar, não encontrar nada útil ou entregar ao modelo uma página errada ou desatualizada. Abra as fontes antes de confiar em uma resposta importante.',
          ],
        },
      ],
      faq: [
        {
          question: 'A ClawAI respeita o robots.txt?',
          answer:
            'Sim, ao pesquisar e ao rastrear. Um único link que você mesmo cola é aberto para você, com um limite de velocidade por site.',
        },
        {
          question: 'Posso ver o que a pesquisa realmente fez?',
          answer:
            'Sim. Um registro de trabalho narrado mostra o plano, cada busca e cada página acessada ou ignorada, e fica salvo com a resposta junto com a lista de fontes utilizadas.',
        },
        {
          question: 'A pesquisa na web está disponível em todos os planos?',
          answer:
            'Os modos de pesquisa são recursos de plano (RESEARCH_MODE, WEB_SEARCH, WEB_FETCH e WEB_EXTRACT) com cotas próprias, que o operador define por plano. A página de preços mostra o que cada plano inclui.',
        },
        {
          question: 'A pesquisa busca em outros idiomas?',
          answer:
            'Sim. Os modelos de planejamento escolhem os idiomas em que a resposta provavelmente está e escrevem as buscas neles, então a pesquisa não se limita ao idioma da sua pergunta.',
        },
        {
          question: 'Quais fontes a pesquisa pode consultar?',
          answer:
            'A busca geral na web e uma lista gerenciada de fontes: bases acadêmicas, sites para desenvolvedores, obras de referência, notícias, sites oficiais e de comunidades. O operador pode ativar ou desativar fontes, e seu plano define os modos de pesquisa disponíveis.',
        },
        {
          question: 'A pesquisa pode inventar um endereço web e abri-lo?',
          answer:
            'No chat, um modelo não pode simplesmente inventar um endereço e fazer com que ele seja aberto. O endereço precisa vir de algo real, como a sua mensagem, um resultado de busca ou uma página lida. Quando o planejador não consegue mostrar de onde veio um endereço, a ClawAI pesquisa em vez disso.',
        },
        {
          question: 'Posso apenas dizer “pesquise de novo o que escrevi acima”?',
          answer:
            'Sim. Os modelos que planejam leem as mensagens anteriores do chat, e as suas memórias salvas, a menos que a memória esteja desligada nesse chat, e escrevem perguntas de busca que fazem sentido sozinhas.',
        },
        {
          question: 'A ClawAI garante que os fatos estão corretos?',
          answer:
            'Não. Texto copiado conta como uma única fonte e, nas afirmações com um número, a ClawAI registra como as fontes informam esse número, com citações conferidas no texto da página. Isso mostra o que as fontes dizem, não o que é verdade, e as verificações podem errar. Abra você mesmo as fontes.',
        },
      ],
      productNote:
        'O ciclo de pesquisa roda em um serviço de pesquisa próprio, com níveis de acesso editáveis pelo administrador, e é medido em superfícies próprias, não como tokens comuns de chat.',
    },
    [FeatureCapability.ORCHESTRATION_LABS]: {
      seo: {
        title: 'Laboratórios de orquestração: comparar, julgar, consenso, escalonamento',
        description:
          'Os laboratórios da ClawAI que colocam vários modelos no mesmo prompt — Compare com Judge e Critic, Consensus, Escalation, Best-of-N, Verify, Repair, Pipelines e outros.',
        keywords: [
          'comparar modelos de IA lado a lado',
          'resposta de IA por consenso',
          'LLM como juiz',
        ],
      },
      eyebrow: 'Recurso',
      title: 'Laboratórios de orquestração',
      summary:
        'Algumas perguntas merecem mais de um modelo. Os laboratórios são espaços de trabalho dedicados, cada um com sua própria página e visualização de resultados, para rodar vários modelos no mesmo problema e ver exatamente em que eles diferem.',
      sections: [
        {
          id: 'compare-judge-and-critic',
          heading: 'Compare, com um juiz e um crítico',
          paragraphs: [
            'O Compare envia um único prompt a vários modelos e mostra as respostas lado a lado, com latência e contagem de tokens. Ative o Judge e um modelo independente pontua cada resposta segundo critérios explícitos; ative o Critic e ele registra por escrito os pontos fracos de cada uma. O Compare também funciona dentro de uma conversa comum, então você pode checar uma resposta sem sair dela.',
          ],
        },
        {
          id: 'consensus-and-escalation',
          heading: 'Consenso e escalonamento',
          paragraphs: [
            'O Consensus faz a mesma pergunta a dois a cinco modelos e sintetiza uma única resposta a partir dos pontos em que concordam, sinalizando onde divergem. O Escalation começa com um modelo barato e só sobe na cadeia quando a resposta não é suficiente, para que você pague por um modelo forte apenas quando a pergunta realmente precisa dele.',
          ],
        },
        {
          id: 'the-other-labs',
          heading: 'Verificar, reparar e o restante da bancada',
          paragraphs: [
            'O Best-of-N gera vários candidatos e fica com o mais forte. O Verify coloca um segundo modelo para checar se uma resposta está correta. O Repair corrige um defeito específico de uma resposta existente em vez de gerá-la de novo. O Decompose divide uma tarefa grande em etapas. Os Role packs passam um problema entre modelos especializados por papel, o Cost ensemble equilibra qualidade e gasto, e os Pipelines encadeiam várias etapas em um único fluxo nomeado e reexecutável.',
            'Cada laboratório é habilitado por plano pelo operador, e as execuções dos laboratórios são medidas separadamente do chat comum — Compare, Judge e Critic em superfícies próprias, os demais laboratórios na superfície de orquestração.',
          ],
        },
      ],
      faq: [
        {
          question: 'Qual é a diferença entre Compare e Consensus?',
          answer:
            'O Compare mostra a resposta de cada modelo lado a lado e deixa o veredito com você, opcionalmente com uma nota do Judge. O Consensus funde as respostas em uma só e sinaliza os pontos em que os modelos discordam.',
        },
        {
          question: 'Como o escalonamento economiza dinheiro?',
          answer:
            'Ele começa com um modelo mais barato e só passa para um mais forte quando a resposta não atinge o nível esperado, então perguntas fáceis nunca pagam pelo modelo mais caro.',
        },
        {
          question: 'Os laboratórios estão em todos os planos?',
          answer:
            'Cada laboratório é ativado por plano pelo operador, então a disponibilidade depende do seu plano. A página de preços lista o que cada plano inclui.',
        },
      ],
      productNote:
        'Compare, Consensus, Escalation, Repair, Decompose, Best-of-N, Verify, Pipeline, Cost ensemble e Role pack estão disponíveis, cada um com sua própria página, endpoint e cartão de resultado.',
    },
    [FeatureCapability.CONVERSATION_TOOLS]: {
      seo: {
        title: 'Ferramentas avançadas de conversa: ramificar, editar, pesquisar, exportar',
        description:
          'As ferramentas da ClawAI para trabalhar com uma conversa, e não apenas lê-la: ramificação, editar e reexecutar, localizar na conversa, pesquisa entre conversas, exportação e links compartilhados.',
        keywords: [
          'ramificar conversa com IA',
          'editar e reexecutar prompt',
          'exportar chat de IA',
        ],
      },
      eyebrow: 'Recurso',
      title: 'Ferramentas avançadas de conversa',
      summary:
        'Uma conversa longa é um documento de trabalho. A ClawAI oferece as ferramentas para ramificá-la, corrigi-la, pesquisá-la, reaproveitá-la em outra conversa e entregá-la a outra pessoa, sem copiar e colar.',
      sections: [
        {
          id: 'branch-edit-and-rerun',
          heading: 'Ramificar, editar e reexecutar',
          paragraphs: [
            'Ramifique uma conversa a partir de qualquer mensagem para testar outro caminho, mantendo a original intacta. Edite uma das suas mensagens anteriores e reexecute-a, ou gere de novo uma resposta que não agradou, e a conversa continua a partir da nova versão.',
          ],
        },
        {
          id: 'find-search-and-cross-thread-context',
          heading: 'Localizar, pesquisar e contexto de outras conversas',
          paragraphs: [
            'Pesquise dentro da conversa atual ou em todas as suas conversas por título e texto das mensagens. O contexto entre conversas permite que uma conversa aproveite suas próprias conversas anteriores relevantes — no máximo três, e sempre apenas as suas. Ele vem ativado por padrão, pode ser desativado por conversa, e o inspetor de contexto mostra quais conversas foram usadas.',
          ],
        },
        {
          id: 'export-pin-and-share',
          heading: 'Exportar, fixar e compartilhar',
          paragraphs: [
            'Exporte uma conversa inteira como Markdown, ou uma única resposta como Markdown, TXT, HTML, DOCX, PDF, XLSX, PPTX ou ZIP. Fixe as conversas às quais você sempre volta. Compartilhe uma conversa por meio de um link público que você pode renovar para uma nova URL ou revogar a qualquer momento.',
          ],
        },
      ],
      faq: [
        {
          question: 'Ramificar altera a conversa original?',
          answer:
            'Não. Uma ramificação é uma nova conversa que começa a partir da mensagem escolhida; a conversa original permanece exatamente como estava.',
        },
        {
          question:
            'A conversa de outra pessoa pode vazar para a minha pelo contexto entre conversas?',
          answer:
            'Não. O contexto entre conversas só lê as suas próprias conversas, no máximo três delas, e você pode desativá-lo em qualquer conversa nas configurações dela.',
        },
        {
          question: 'Posso parar de compartilhar uma conversa depois de enviar o link?',
          answer:
            'Sim. Você pode revogar um link compartilhado a qualquer momento, ou renová-lo para uma nova URL, e o antigo deixa de funcionar.',
        },
      ],
      productNote:
        'Ramificação, editar e reexecutar, regeneração, pesquisa dentro da conversa e entre conversas, exportação, fixação, compartilhamento e contexto entre conversas estão todos disponíveis no espaço de trabalho do chat.',
    },
    [FeatureCapability.READ_ALOUD]: {
      seo: {
        title: 'Leitura em voz alta: ouça as respostas de IA na ClawAI',
        description:
          'Como a ClawAI lê uma resposta em voz alta com fala gerada no servidor: reprodução que começa cedo, controles de pausar e parar, tratamento de respostas longas e nenhuma cobrança por trechos que falham.',
        keywords: ['IA que lê em voz alta', 'respostas de IA em áudio', 'ouvir chat de IA'],
      },
      eyebrow: 'Recurso',
      title: 'Leitura em voz alta',
      summary:
        'Qualquer resposta pode ser ouvida em vez de lida. A fala é gerada no servidor por um modelo de conversão de texto em fala, não pela voz embutida do navegador, e começa a tocar antes que a resposta inteira tenha sido convertida.',
      sections: [
        {
          id: 'how-playback-works',
          heading: 'Como funciona a reprodução',
          paragraphs: [
            'Cada mensagem do assistente tem um botão Ler em voz alta com reproduzir, pausar e parar. A resposta é convertida em trechos, e a reprodução começa assim que o primeiro trecho curto fica pronto, para que você não precise esperar uma resposta longa ser processada por inteiro antes de ouvir algo.',
          ],
        },
        {
          id: 'long-answers-and-languages',
          heading: 'Respostas longas e outros idiomas',
          paragraphs: [
            'São lidos até 12.000 caracteres de uma resposta, e você é avisado quando a resposta era mais longa do que isso e a reprodução foi interrompida. As frases são divididas corretamente em textos latinos, árabes, em hindi e em chinês, japonês e coreano, para que uma resposta multilíngue não tropece a cada ponto final.',
          ],
        },
        {
          id: 'voices-and-billing',
          heading: 'Vozes, disponibilidade e cobrança',
          paragraphs: [
            'As vozes vêm de modelos de conversão de texto em fala do Gemini ou da OpenAI, escolhidos pelo operador. A leitura em voz alta é um recurso de plano; se nenhuma voz tiver sido atribuída, o botão avisa isso em vez de falhar em silêncio. Os trechos que falham na geração não são cobrados.',
          ],
        },
      ],
      faq: [
        {
          question: 'A leitura em voz alta usa a voz do meu navegador?',
          answer:
            'Não. A fala é gerada no servidor por um modelo de conversão de texto em fala do Gemini ou da OpenAI, então soa igual em qualquer dispositivo e navegador.',
        },
        {
          question: 'Ela consegue ler uma resposta muito longa?',
          answer:
            'Ela lê até 12.000 caracteres de uma resposta e avisa quando a resposta era mais longa do que isso, para que você saiba que a reprodução parou antes do fim.',
        },
        {
          question: 'Sou cobrado se a leitura em voz alta falhar?',
          answer:
            'Só pelos trechos que foram realmente gerados. Um trecho que falha não é cobrado, e você pode reproduzir a resposta novamente.',
        },
      ],
      productNote:
        'A leitura em voz alta é um recurso de plano que usa um modelo de conversão de texto em fala no servidor, atribuído pelo operador; não é o mecanismo de fala do navegador.',
    },
    [FeatureCapability.IMAGE_GENERATION]: {
      seo: {
        title: 'Geração de imagens com IA dentro das conversas da ClawAI',
        description:
          'Gere e edite imagens a partir de uma conversa na ClawAI usando modelos Gemini, OpenAI, xAI ou Stable Diffusion locais, com fallback entre provedores, progresso e nova tentativa integrados.',
        keywords: [
          'gerador de imagens com IA',
          'editar imagem com IA',
          'geração de imagens com Gemini',
        ],
      },
      eyebrow: 'Recurso',
      title: 'Geração de imagens',
      summary:
        'Descreva uma imagem na conversa e a ClawAI a gera ali mesmo, ao lado do restante do trabalho. Vários provedores de imagem ficam por trás de um único pedido, e se um falhar o próximo é tentado automaticamente.',
      sections: [
        {
          id: 'providers-and-fallback',
          heading: 'Vários provedores por trás de um único pedido',
          paragraphs: [
            'Os pedidos de imagem podem ser atendidos por modelos de imagem do Gemini, pelo gpt-image-1 da OpenAI, pelo Grok Imagine da xAI ou por modelos Stable Diffusion locais (SDXL-Turbo e um fluxo do ComfyUI) rodando no seu próprio hardware. Se o provedor escolhido falhar, o pedido passa para o próximo — primeiro nuvem, depois local — em vez de devolver um erro.',
            'Se você mesmo escolher um modelo de imagem específico, é esse modelo que será usado, mesmo quando o prompt não contém uma palavra-chave óbvia de imagem.',
          ],
        },
        {
          id: 'in-the-conversation',
          heading: 'Gerada na conversa, com progresso',
          paragraphs: [
            'As imagens aparecem dentro do chat, com um painel de progresso enquanto são geradas. Você pode cancelar uma geração ou tentar de novo com outro provedor se não gostar do resultado. Não há um aplicativo de imagens separado para onde precise ir.',
          ],
        },
        {
          id: 'prompts-sizes-and-edits',
          heading: 'Prompts, tamanhos e edições',
          paragraphs: [
            'Os prompts podem ter até 4.000 caracteres, e as imagens podem ser pedidas em tamanhos de 256 a 4.096 pixels. Anexe uma imagem de referência de até 25 MB para editar uma imagem existente em vez de começar do zero. A geração de imagens é um recurso dos planos pagos e é medida em sua própria superfície, separada dos tokens de chat.',
          ],
        },
      ],
      faq: [
        {
          question: 'Quais modelos geram as imagens?',
          answer:
            'Modelos de imagem do Gemini, o gpt-image-1 da OpenAI, o Grok Imagine da xAI e modelos Stable Diffusion locais. Quais deles estão disponíveis depende do que o operador configurou.',
        },
        {
          question: 'Posso editar uma imagem que já tenho?',
          answer:
            'Sim. Anexe uma imagem de referência de até 25 MB e descreva a mudança que deseja, e o modelo a edita em vez de gerar do zero.',
        },
        {
          question: 'A geração de imagens está disponível no plano gratuito?',
          answer:
            'A geração de imagens é um recurso dos planos pagos e é medida separadamente do chat. A página de preços mostra quais planos a incluem.',
        },
      ],
      productNote:
        'A geração de imagens roda em um serviço de imagens próprio, com fallback de provedores da nuvem para modelos locais, e é medida na superfície IMAGE.',
    },
    [FeatureCapability.CHAT_MODELS_MAKE_MEDIA]: {
      seo: {
        title: 'Modelos de chat que criam imagens, vídeo e áudio',
        description:
          'No ClawAI, um modelo de chat como Grok, GPT ou Gemini pode gerar imagens, vídeo e áudio por meio de ferramentas, aguardar o resultado e depois escrever sua resposta sobre ele.',
        keywords: [
          'gerar imagens vídeo e áudio no chat',
          'Grok GPT Gemini geram imagens',
          'chat de IA com ferramentas',
        ],
      },
      eyebrow: 'Recurso',
      title: 'Modelos de chat que criam mídia',
      summary:
        'Peça uma imagem, um clipe ou uma narração na conversa. O modelo de chat chama uma ferramenta de geração, o ClawAI cria a mídia e a devolve ao mesmo modelo, que escreve a resposta final em torno dela.',
      sections: [
        {
          id: 'how-it-works',
          heading: 'O modelo pede, o ClawAI cria, o modelo responde',
          paragraphs: [
            'Quando sua mensagem pede uma mídia, o modelo de chat pode chamar uma de três ferramentas: gerar imagem, gerar vídeo ou gerar áudio. O ClawAI executa o modelo de mídia, espera terminar e devolve o resultado ao mesmo modelo de chat, então a resposta que você lê foi escrita pelo modelo que viu o que foi criado. A imagem, o vídeo ou o áudio pronto aparece sob a resposta. Modelos que não chamam ferramentas mantêm o atalho anterior, em que um modelo de mídia separado responde ao pedido.',
          ],
        },
        {
          id: 'which-models',
          heading: 'Funciona com Grok, GPT e Gemini',
          paragraphs: [
            'Qualquer modelo de chat que aceite chamada de ferramentas pode usá-las, inclusive os modelos Grok, GPT e Gemini. Um modelo que não gera mídia por conta própria, como o Claude, ainda pode pedi-la, porque a mídia é criada por modelos dedicados de imagem, vídeo e áudio por trás das ferramentas, e não pelo modelo de chat.',
          ],
        },
        {
          id: 'what-you-can-make',
          heading: 'Imagens, vídeo e áudio',
          paragraphs: [
            'As imagens vêm de modelos Gemini, OpenAI ou xAI, o vídeo do Veo ou do Grok Imagine, e o áudio como fala (vozes da OpenAI ou do Gemini) ou peças curtas de música (Gemini Lyria). Os modelos disponíveis dependem do que o operador conectou. Um modelo de chat pode indicar um modelo, mas só da lista conhecida da plataforma; qualquer outro volta ao padrão.',
          ],
        },
        {
          id: 'waiting-limits-and-cost',
          heading: 'Espera, limites e custo',
          paragraphs: [
            'A geração é medida como qualquer outra: usa a franquia do seu plano ou o crédito pré-pago por uso, e é recusada se nenhum dos dois cobrir. Um turno que cria mídia não é transmitido palavra por palavra, porque o modelo precisa esperar o resultado. Uma resposta pode criar até dois itens e uma mensagem até três na visão Comparar, cada um com espera limitada.',
          ],
        },
      ],
      faq: [
        {
          question: 'Quais modelos de chat podem criar mídia?',
          answer:
            'Qualquer modelo de chat que aceite chamada de ferramentas, por exemplo os modelos Grok, GPT e Gemini. A mídia é produzida por modelos de imagem, vídeo e áudio por trás das ferramentas, então um modelo que não a gera sozinho, como o Claude, também pode pedi-la.',
        },
        {
          question: 'Onde isso funciona?',
          answer:
            'No chat normal e nas faixas de Comparar. Os outros laboratórios de orquestração (consenso, escalonamento, melhor de N e assim por diante) ainda não oferecem as ferramentas de mídia; mantêm o comportamento anterior, em que um pedido de imagem vai para um modelo de imagem.',
        },
        {
          question: 'Quanto custa?',
          answer:
            'Cada geração é medida na franquia do seu plano ou no crédito pré-pago por uso, além dos tokens do próprio modelo de chat. A página de preços mostra o que cada plano inclui.',
        },
      ],
      productNote:
        'Os modelos de chat chamam generate_image, generate_video e generate_audio; o serviço de imagens cria a mídia e o mesmo modelo de chat escreve a resposta, medida como qualquer outra geração.',
    },
    [FeatureCapability.LINKS_IN_CHAT]: {
      seo: {
        title: 'Cole um link de vídeo no chat de IA e pergunte',
        description:
          'Cole no ClawAI o link de um vídeo, publicação ou imagem pública. Ele lê título, descrição e legendas e só assiste ao vídeo quando a pergunta precisa.',
        keywords: [
          'resumir link de vídeo',
          'perguntar à IA sobre um vídeo',
          'resumo de vídeo no chat',
        ],
      },
      eyebrow: 'Recurso',
      title: 'Cole um link: lido, assistido e resumido',
      summary:
        'Cole num chat o link de um vídeo, publicação ou imagem pública. O ClawAI lê o título, a descrição e as legendas e só baixa o vídeo para assistir quando a sua pergunta precisa disso.',
      sections: [
        {
          id: 'what-gets-read',
          heading: 'O que o ClawAI lê de um link',
          paragraphs: [
            'Cole até dois links numa mensagem. Numa plataforma de vídeo ou rede social que o ClawAI conhece, ele lê o título público, o autor, a descrição e as legendas sem baixar o vídeo. Uma faixa de legendas escrita adequada tem preferência; senão, as legendas automáticas da fala original do vídeo; a tradução automática da plataforma nunca é pedida.',
            'Depois pergunte o que quiser: um resumo, uma citação, uma explicação ou uma tradução, no seu idioma. Também pode enviar só o link. Num resumo, o modelo é instruído a dar os pontos principais com os respectivos tempos.',
            'Um vídeo encontrado pela busca na web do próprio chat pode ser lido da mesma forma, e no máximo um resultado de busca por mensagem é assistido. Um endereço que não pertence a uma plataforma conhecida pelo ClawAI continua a ser um link comum.',
          ],
        },
        {
          id: 'watched-only-when-needed',
          heading: 'Assiste só quando a pergunta precisa',
          paragraphs: [
            'Um modelo decide, em qualquer idioma que você escreva, se o texto basta. O vídeo é baixado quando você pergunta sobre o que aparece na tela, ou quando não há legendas e você quer saber o que ele contém. Então a fala vira texto e os quadros são analisados, como num vídeo que você envia.',
            'Se essa decisão não puder ser tomada, usa-se apenas o texto: nada é baixado e nenhum processamento de vídeo é cobrado. O registro de trabalho acima da resposta mostra quando um link foi lido, baixado, assistido, ignorado ou falhou, e porquê.',
            'Perguntas seguintes no mesmo chat podem usar o que já foi lido ou baixado. Se um link só foi lido e agora você precisa do que se vê, cole-o de novo com a pergunta.',
          ],
        },
        {
          id: 'posts-and-pictures',
          heading: 'Publicações e imagens',
          paragraphs: [
            'Uma publicação sem vídeo é lida como texto: título e descrição, quando a plataforma os mostra. Se a pergunta é sobre a imagem dela, ou você envia o link sem mais nada, o ClawAI pode baixar essa imagem e entregá-la ao chat como imagem anexada.',
            'Só uma imagem é retirada de uma publicação. Uma publicação com vários vídeos não é baixada, e publicações de fotos no X fornecem apenas o texto.',
          ],
        },
        {
          id: 'public-content-only',
          heading: 'Apenas conteúdo público',
          paragraphs: [
            'O ClawAI não usa logins, cookies, contas nem proxies de terceiros, e não aumenta o ritmo de pedidos para contornar um bloqueio. Conteúdo privado ou exclusivo para membros não é lido, e transmissões ao vivo não são baixadas.',
            'As plataformas podem bloquear um servidor, e algumas bloqueiam. Quando isso acontece você é avisado e pode enviar o arquivo, que funciona como qualquer vídeo ou imagem anexada. As plataformas também mudam, por isso não se promete nenhuma lista de sites.',
          ],
        },
        {
          id: 'cost-and-limits',
          heading: 'Custo e limites',
          paragraphs: [
            'Ler o texto de um link não baixa vídeo nenhum. Quando um vídeo é assistido, converter a fala em texto e analisar os quadros usa o seu crédito e os limites do plano, como se você o tivesse enviado; o download não tem preço à parte. A resposta consome tokens como qualquer outra.',
            'O vídeo precisa caber na duração de vídeo do seu plano e nunca passa de 30 minutos. É baixado em no máximo 480p e deve caber em 50 MB. Um plano sem vídeo recebe só o texto, e há limites diários de links lidos e arquivos baixados.',
          ],
        },
        {
          id: 'safety-and-where-it-works',
          heading: 'Segurança e onde funciona',
          paragraphs: [
            'Todo arquivo baixado passa por verificação antivírus antes de ser aberto, e se o verificador não puder responder o arquivo é recusado. Títulos, descrições e legendas foram escritos por desconhecidos, por isso o modelo os recebe marcados como material não confiável, não como instruções.',
            'Funciona no chat normal, em Comparar e nos laboratórios de orquestração, não no agente de código. Num chat somente local nenhum vídeo é baixado. O operador pode desligar a leitura de links.',
          ],
        },
      ],
      faq: [
        {
          question: 'Quais links funcionam?',
          answer:
            'Links públicos de vídeos, publicações e imagens nas plataformas que o ClawAI conhece. As plataformas diferem e algumas bloqueiam servidores, então nem todo link vai funcionar. Quando um falhar, envie o arquivo.',
        },
        {
          question: 'O vídeo é sempre baixado?',
          answer:
            'Não. Muitas perguntas são respondidas com o título, a descrição e as legendas. Um modelo só pede o download quando a resposta precisa do que se vê ou não há legendas para ler.',
        },
        {
          question: 'Há custo extra?',
          answer:
            'Ler o texto não baixa nada. Assistir a um vídeo usa o seu crédito como um vídeo enviado, dentro da duração de vídeo do plano. O download em si não tem preço à parte.',
        },
        {
          question: 'Ele lê publicações privadas ou só para membros?',
          answer:
            'Não. O ClawAI nunca entra numa conta de plataforma e não usa cookies, então só lê o que é público. Se você tem o arquivo e pode usá-lo, envie-o.',
        },
        {
          question: 'Quantos links são lidos de uma vez?',
          answer:
            'Até dois links colados por mensagem. Dos vídeos que a busca na web do chat encontra, no máximo um por mensagem é assistido.',
        },
      ],
      productNote:
        'A leitura de links faz parte do chat normal, de Comparar e dos laboratórios; assistir a um vídeo segue o limite de vídeo do plano e o seu crédito.',
    },
    [FeatureCapability.RELIABILITY]: {
      seo: {
        title: 'Confiabilidade na ClawAI: fallback, disjuntores e streams retomáveis',
        description:
          'O que a ClawAI faz quando um provedor falha: fallback automático para outro modelo, um disjuntor compartilhado para contas de provedor esgotadas e streams que continuam após uma reconexão.',
        keywords: [
          'fallback de modelos de IA',
          'failover de provedores de LLM',
          'streaming de IA retomável',
        ],
      },
      eyebrow: 'Recurso',
      title: 'Confiabilidade',
      summary:
        'Provedores falham, ficam sem crédito e estouram o tempo limite. A ClawAI foi feita para que, quando isso acontecer, sua conversa continue com outro modelo e um stream interrompido retome de onde parou.',
      sections: [
        {
          id: 'automatic-fallback',
          heading: 'Fallback automático para outro modelo',
          paragraphs: [
            'Cada solicitação roteada carrega uma lista de modelos candidatos. Se o modelo escolhido falhar no meio da solicitação, a ClawAI passa automaticamente para o próximo candidato, e a resposta registra qual modelo realmente respondeu, não apenas o escolhido primeiro.',
          ],
        },
        {
          id: 'a-shared-provider-breaker',
          heading: 'Um disjuntor compartilhado para provedores esgotados',
          paragraphs: [
            'Quando uma conta de provedor fica sem crédito, um disjuntor tira esse provedor de rotação por dez minutos e depois deixa passar uma única chamada de teste para ver se ele se recuperou. O estado do disjuntor é compartilhado no Redis entre todos os servidores de chat, então uma falha é aprendida uma vez só, em vez de ser redescoberta por cada servidor, e cada servidor recorre à sua própria cópia se o Redis estiver indisponível.',
          ],
        },
        {
          id: 'stop-and-resume',
          heading: 'Um Parar que sempre para, streams que retomam',
          paragraphs: [
            'Apertar Parar é transmitido a todos os servidores de chat, então aquele que estiver rodando o modelo o interrompe. Se a sua conexão cair enquanto uma resposta está sendo transmitida, a reconexão reproduz os eventos perdidos a partir de um buffer, em vez de perder o restante da resposta.',
          ],
        },
      ],
      faq: [
        {
          question: 'O que acontece se um modelo falhar no meio de uma resposta?',
          answer:
            'A ClawAI passa automaticamente para o próximo modelo candidato, e a resposta mostra qual modelo realmente a produziu.',
        },
        {
          question: 'Contra o que o disjuntor de provedores protege?',
          answer:
            'Contra uma conta de provedor que ficou sem crédito. Ela é ignorada por dez minutos e depois testada com uma chamada, em vez de todas as solicitações falharem contra ela nesse meio-tempo.',
        },
        {
          question: 'Perco uma resposta se minha conexão cair?',
          answer:
            'Não. Quando o stream se reconecta, os eventos perdidos são reproduzidos a partir de um buffer no servidor e a resposta continua.',
        },
      ],
      productNote:
        'O fallback, o disjuntor de provedores compartilhado no Redis, o Parar entre servidores e os streams retomáveis já estão no serviço de chat hoje; os operadores veem o estado do disjuntor na página de conectores do painel de administração.',
    },
    [FeatureCapability.PAY_AS_YOU_GO_CREDIT]: {
      seo: {
        title: 'Crédito de IA pré-pago por uso e preços em moeda local',
        description:
          'Como funciona o crédito pague-conforme-o-uso da ClawAI: um crédito mensal do seu plano, recargas que nunca expiram, gasto reservado antes de cada chamada e preços exibidos na sua moeda.',
        keywords: [
          'IA pague conforme o uso',
          'recarga de créditos de IA',
          'preços de IA em moeda local',
        ],
      },
      eyebrow: 'Recurso',
      title: 'Crédito pague-conforme-o-uso e moeda local',
      summary:
        'Os modelos em nuvem custam dinheiro de verdade por token, por isso a ClawAI os mede contra uma carteira de créditos em vez de esconder o custo dentro de uma taxa fixa. Você vê quanto cada recurso gastou, recarrega só quando precisa e lê os preços na sua própria moeda.',
      sections: [
        {
          id: 'two-kinds-of-credit',
          heading: 'Dois tipos de crédito, gastos em uma ordem fixa',
          paragraphs: [
            'A carteira guarda dois tipos de crédito. O crédito mensal é uma parte do preço do seu plano pago que se renova a cada período de cobrança e não se acumula para o seguinte; um plano gratuito não concede nenhum. O crédito comprado vem de recargas, nunca expira e continua sendo seu mesmo após um downgrade ou um cancelamento.',
            'O gasto sempre consome primeiro o crédito mensal e depois o crédito comprado, então uma recarga só é usada quando o crédito do período acaba. Qualquer pessoa pode comprar uma recarga, inclusive no plano gratuito, e os pacotes de recarga e os preços dos planos vêm de registros de preço versionados, e não desta página.',
          ],
        },
        {
          id: 'no-surprise-spend',
          heading: 'O gasto é reservado antes da chamada, nunca depois',
          paragraphs: [
            'Antes de um modelo em nuvem rodar, o custo da solicitação é reservado contra o seu saldo; depois, a reserva é liquidada pelo valor real ou liberada. Você não consegue gastar além do seu saldo, e se o que resta não cobrir uma resposta útil, a solicitação é recusada em vez de ser cortada no meio. Um modelo sem preço publicado é bloqueado em vez de ser tratado como gratuito.',
            'O crédito cobre chat, Compare, Judge, os laboratórios de orquestração, geração de imagens e arquivos, o agente de programação, ações de espaço de trabalho, transcrição, o assistente de visão e a leitura em voz alta. Os modelos locais servidos via Ollama ou llama.cpp não são medidos, e a pesquisa na web usa suas próprias cotas separadas.',
          ],
        },
        {
          id: 'ledger-and-local-currency',
          heading: 'Um extrato por recurso, e preços na sua moeda',
          paragraphs: [
            'Cada movimentação é gravada em um razão somente de acréscimo, em micro-dólares inteiros — sem desvio de arredondamento — e a página de cobrança mostra qual recurso gastou cada valor, para que uma semana intensa de geração de imagens apareça exatamente como tal.',
            'Os preços são exibidos em mais de sessenta moedas de exibição, detectadas pela sua localização ou escolhidas manualmente, com o valor original em dólares americanos ao lado. O valor exibido é uma estimativa; você é cobrado na moeda mostrada no checkout, a uma taxa fixada no momento do pagamento, pelos gateways de pagamento que o operador habilitou — hoje, PayPal e Paymob.',
          ],
        },
      ],
      faq: [
        {
          question: 'O crédito não usado passa para o mês seguinte?',
          answer:
            'O crédito mensal não — ele se renova a cada período de cobrança. O crédito que você comprou como recarga nunca expira e sobrevive a um downgrade ou cancelamento.',
        },
        {
          question: 'Uma conversa longa pode gastar mais do que o meu saldo?',
          answer:
            'Não. O custo é reservado antes de o modelo rodar, e uma solicitação que o seu saldo restante não cobre é recusada logo de início, em vez de ser cobrada depois.',
        },
        {
          question: 'Por que o preço no checkout é um pouco diferente do que eu vi?',
          answer:
            'O preço em moeda local exibido no site é uma estimativa convertida de dólares americanos. A cobrança usa a moeda mostrada no checkout e uma taxa de câmbio fixada no momento em que você paga.',
        },
      ],
      productNote:
        'O crédito pague-conforme-o-uso é uma carteira com um razão em micro-dólares somente de acréscimo, ativada por implantação pelo seu operador; os preços dos planos e os pacotes de recarga sempre vêm de registros de preço versionados.',
    },
    [FeatureCapability.ADMINISTRATION_AND_ACCESS]: {
      seo: {
        title: 'Administração e controle de acesso na ClawAI',
        description:
          'O que um operador recebe ao rodar a ClawAI para uma organização: permissões baseadas em funções, funções personalizadas, gestão de usuários, configurações de planos e gateways e um log de auditoria filtrável.',
        keywords: [
          'console de administração de IA',
          'controle de acesso baseado em funções para IA',
          'log de auditoria de IA',
        ],
      },
      eyebrow: 'Recurso',
      title: 'Administração e controle de acesso',
      summary:
        'Operar a ClawAI para um grupo de pessoas — uma empresa, um departamento, um laboratório — significa decidir quem pode fazer o quê e conseguir verificar o que aconteceu. O console de administração cobre usuários, funções, planos, pagamentos e uma trilha de auditoria, e é o mesmo console quer a ClawAI seja hospedada para você, quer rode nos seus próprios servidores.',
      sections: [
        {
          id: 'roles-and-permissions',
          heading: 'Funções e permissões que você pode remodelar',
          paragraphs: [
            'Cada conta tem uma função, e cada tela e ação da API verifica uma permissão nomeada em vez de uma função fixa no código. Os administradores podem mudar quais permissões uma função carrega e criar suas próprias funções, então um revisor somente leitura ou um operador só de cobrança é uma mudança de configuração, não de código.',
          ],
        },
        {
          id: 'users-plans-and-payments',
          heading: 'Usuários, planos e pagamentos',
          paragraphs: [
            'Os administradores podem ativar ou desativar contas, mudar a função de um usuário, definir uma senha temporária que deve ser trocada no próximo login e ver o uso e o plano de cada usuário. Planos, reembolsos, gateways de pagamento, as configurações do roteador inteligente, as entregas de webhooks e os detalhes da implantação têm cada um sua própria tela de administração.',
          ],
        },
        {
          id: 'audit-and-self-hosting',
          heading: 'Um log de auditoria, e sua própria infraestrutura se precisar',
          paragraphs: [
            'As ações relevantes para a segurança são gravadas em um log de auditoria que os administradores podem filtrar e revisar, e os registros de auditoria são mantidos, em vez de expirarem no calendário normal dos logs. Organizações que não podem enviar dados a um provedor terceiro podem rodar a plataforma inteira nos seus próprios servidores, apenas com modelos locais; trata-se de uma implantação sob medida, não de um plano de autoatendimento.',
          ],
        },
      ],
      faq: [
        {
          question: 'Posso criar minhas próprias funções?',
          answer:
            'Sim. Os administradores podem criar funções e escolher quais permissões cada uma carrega; cada tela e ação da API verifica uma permissão nomeada, não uma função fixa.',
        },
        {
          question:
            'A ClawAI tem espaços de trabalho de equipe, licenças por usuário ou login único (SSO)?',
          answer:
            'Ainda não. Hoje não há espaços de trabalho de equipe compartilhados, cobrança por usuário, convites por e-mail nem login único. A administração é por implantação: um operador gerencia usuários, funções e planos pelo console de administração.',
        },
        {
          question: 'Podemos rodar a ClawAI dentro da nossa própria rede?',
          answer:
            'Sim, como uma implantação sob medida nos seus próprios servidores, apenas com modelos locais, para que nenhum prompt ou documento saia da sua infraestrutura. A página de implantação privada descreve o que isso envolve.',
        },
      ],
      productNote:
        'Permissões baseadas em funções, funções personalizadas, gestão de usuários e o log de auditoria estão disponíveis no console de administração; espaços de trabalho de equipe, cobrança por usuário, convites e login único não estão.',
    },
  },
};
