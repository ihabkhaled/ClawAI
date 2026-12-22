import type { PublicPageSeoCopy } from '@/types/content-registry.types';
import type { HighlightStudioMarketingDictionary } from '@/types/highlight-studio-marketing-content.types';

/**
 * The Portuguese copy of the public Highlight Studio page. Every claim mirrors the English file
 * (`en.constants.ts`); no price, plan allowance or new claim is added here.
 */
export const PT_HIGHLIGHT_STUDIO_MARKETING_CONTENT: HighlightStudioMarketingDictionary = {
  eyebrow: 'Novidade no ClawAI: Highlight Studio',
  title: 'De um vídeo longo aos seus melhores clipes curtos',
  intro:
    'Cole o link de um vídeo gravado longo, do YouTube ou de uma das muitas outras plataformas que aceitamos. Os servidores da ClawAI analisam cada quadro e todo o áudio, e os modelos de IA que você escolhe estudam os momentos mais fortes com a ajuda de uma pesquisa na web sobre o tema. Você recebe clipes curtos, cada um com título, descrição e tags no seu idioma, prontos para copiar e baixar.',
  launchNote:
    'Os clipes funcionam melhor em vídeos narrados. Em falas sem roteiro, como entrevistas, podcasts ou programas ao vivo, um clipe pode começar ou terminar no meio de uma frase.',
  heroAlt:
    'Um trabalho concluído na ClawAI: três clipes, cada um com botão para baixar e com título, descrição e tags, cada um com seu botão de copiar.',
  screenshotNote:
    'Capturas de tela reais do app em inglês, de testes com um vídeo de ciência. Imagens do vídeo: NASA Science. A NASA não endossa a ClawAI.',
  openCta: 'Abrir o Highlight Studio',
  signUpCta: 'Criar conta grátis',
  howItWorksCta: 'Veja como funciona',
  teaserCta: 'Veja como funciona o Highlight Studio',
  teaserBody:
    'Cole o link de um vídeo longo, escolha seus juízes de IA e receba clipes curtos, cada um com título, descrição e tags no seu idioma, prontos para copiar e baixar.',
  sectionNavLabel: 'Nesta página',
  stepsTitle: 'Como funciona, em cinco passos',
  stepsIntro:
    'De um link colado a clipes prontos para publicar. As imagens são capturas de tela reais do app.',
  steps: [
    {
      title: 'Cole o link de um vídeo longo',
      body: 'Use um vídeo gravado do YouTube ou de outra plataforma que aceitamos. A duração máxima depende do seu plano, e você vê esse limite antes de começar. A ClawAI confere se consegue ler o vídeo antes de qualquer coisa começar.',
    },
    {
      title: 'Escolha de 3 a 5 modelos de IA',
      body: 'Selecione os modelos que vão avaliar o seu vídeo entre os que o seu plano oferece. Qualquer um serve: os modelos que veem imagens aparecem marcados na lista e também recebem imagens dos momentos mais fortes. No plano Free você escolhe 3.',
    },
    {
      title: 'Defina os seus clipes',
      body: 'Diga quantos clipes você quer, até o limite do seu plano, que tipos de momentos procurar, se em vertical, horizontal ou ambos, e o idioma dos títulos. Antes de começar, você vê uma estimativa de custo, ou que a ClawAI cobre o vídeo.',
    },
    {
      title: 'Deixe a ClawAI encontrar os momentos',
      body: 'Nossos servidores analisam cada quadro e o som do início ao fim. Depois, os seus modelos estudam os momentos mais fortes com uma pesquisa na web sobre o tema, e as avaliações deles são combinadas em um único ranking.',
    },
    {
      title: 'Copie, baixe e publique',
      body: 'Cada clipe vem com título, descrição e uma linha de tags separadas por vírgulas, cada um com seu botão de copiar. Baixe os clipes e publique você mesmo.',
    },
  ],
  platformsCta: 'Ver as plataformas que aceitamos',
  momentsTitle: 'Escolha o que conta como destaque',
  momentsIntro:
    'Misture os tipos de momentos que combinam com o seu vídeo e adicione um conjunto feito para games, esportes, notícias, tecnologia, talk shows ou apresentações ao vivo.',
  moments: [
    {
      title: 'Melhores jogadas e melhores cenas',
      body: 'A ação que se destaca, o grande final e as cenas de que todo mundo fala depois.',
    },
    {
      title: 'Os momentos mais engraçados',
      body: 'Piadas, reações, falhas e os momentos que ninguém esperava.',
    },
    {
      title: 'Maior potencial de viralizar',
      body: 'Os momentos que os modelos consideram mais capazes de chamar atenção sozinhos. É a opinião deles, não uma previsão de visualizações.',
    },
    {
      title: 'Os mais incríveis e intensos',
      body: 'Jogadas decisivas, momentos no limite e lances confiantes sob pressão.',
    },
    {
      title: 'Emocionantes e surpreendentes',
      body: 'Grandes reações, revelações e reviravoltas que mudam a história.',
    },
    {
      title: 'Informativos e citáveis',
      body: 'Pontos-chave, frases que valem ser compartilhadas e dicas práticas de palestras, notícias e vídeos de tecnologia.',
    },
  ],
  momentsNote:
    'Um vídeo pode não ter momentos fortes suficientes de cada tipo que você escolher, então você pode receber menos clipes do que pediu. A ClawAI nunca completa a seleção com clipes fracos.',
  analysisTitle: 'Como um vídeo longo é lido',
  analysisIntro: 'Três coisas acontecem antes de um único clipe ser cortado.',
  analysis: [
    {
      title: 'Cada quadro e todo o áudio, nos nossos servidores',
      body: 'Os servidores da ClawAI percorrem cada quadro do vídeo e o som dele do início ao fim, procurando movimento, mudanças de cena e mudanças no som, e a fala é transcrita.',
    },
    {
      title: 'Pesquisa na web sobre o tema',
      body: 'A ClawAI pesquisa na web sobre o assunto do vídeo, como o jogo, a partida, o evento ou o produto, para que os modelos saibam quem é quem e como é um grande momento.',
    },
    {
      title: 'Os seus modelos avaliam os momentos mais fortes',
      body: 'Os candidatos mais fortes vão para os 3 a 5 modelos que você escolheu. Cada um os avalia por conta própria, a partir do que é dito, das notas da ClawAI sobre a imagem e da pesquisa (um modelo que vê imagens também recebe imagens), e a ClawAI combina as notas deles em um único ranking.',
    },
  ],
  analysisNote:
    'Os modelos de IA não olham cada quadro: eles estudam os momentos mais fortes que a análise encontra. Um momento muito curto ou silencioso ainda pode passar despercebido, e os resultados da web podem estar errados ou desatualizados, então confira nomes e fatos antes de publicar.',
  outputTitle: 'Cada clipe chega pronto para publicar',
  outputIntro: 'Cada clipe é um vídeo curto com tudo o que você precisa para publicá-lo.',
  output: [
    {
      title: 'Vertical, horizontal ou ambos',
      body: 'Receba clipes 9:16 para celulares, clipes 16:9 para telas largas ou as duas versões de cada clipe. Quando o formato é diferente do original, a imagem inteira aparece sobre um fundo desfocado e pode parecer pequena no celular; confira cada clipe antes de publicar.',
    },
    {
      title: 'Título e descrição no seu idioma',
      body: 'Escritos com base no que realmente acontece no clipe e na pesquisa sobre o tema, no idioma que você escolher entre os 13 idiomas do app.',
    },
    {
      title: 'Tags prontas para colar',
      body: 'Uma linha de tags separadas por vírgulas, pronta para colar no YouTube ou onde você publicar.',
    },
    {
      title: 'Botões de copiar e downloads',
      body: 'Copie cada título, descrição e linha de tags com um clique, e baixe cada clipe para guardar ou publicar você mesmo.',
    },
  ],
  limitsTitle: 'Bom saber',
  limits: [
    {
      title: 'Feito para gravações longas',
      body: 'A duração que um vídeo pode ter depende do seu plano. O que o seu plano permite, como o vídeo mais longo, o número de clipes e quantos trabalhos você pode rodar, aparece antes de começar.',
    },
    {
      title: 'Vídeos públicos que o servidor consegue ler',
      body: 'Vídeos privados não podem ser lidos, e uma plataforma pode recusar um servidor mesmo em um vídeo público. A ClawAI confere o link e avisa você antes de qualquer coisa começar.',
    },
    {
      title: 'Baixe em até 4 horas',
      body: 'Os clipes, as miniaturas, as legendas, os títulos, as descrições e as etiquetas podem ser baixados por 4 horas depois que o trabalho termina. Depois são apagados para sempre, e tê-los de novo exige um novo trabalho que você paga de novo. Até lá a cópia do vídeo de origem também é apagada dos nossos servidores.',
    },
    {
      title: 'Vídeos longos levam tempo',
      body: 'Não é instantâneo. Um vídeo longo leva um tempo para ser processado, e você pode acompanhar cada etapa do trabalho enquanto ele roda.',
    },
    {
      title: 'Leia antes de publicar',
      body: 'A IA pode errar: um corte pode começar um pouco antes ou depois, um momento pode ficar de fora e um título pode errar um nome. Confira cada clipe e cada linha de texto antes de publicar.',
    },
    {
      title: 'Preço pela duração, pelos clipes gerados e pelo uso dos modelos',
      body: 'O preço depende da duração do vídeo de origem, de quantas versões de clipes são geradas e dos modelos que você escolher. Antes de começar, você vê uma estimativa de custo, ou que a ClawAI cobre o vídeo, e um trabalho que custaria mais do que você aprovou é pausado e pergunta a você primeiro. A página do trabalho mostra o que foi descontado do seu saldo.',
    },
    {
      title: 'No plano Free',
      body: 'A ClawAI paga os modelos de IA que avaliam seu vídeo e escrevem os textos. Vídeos do Free têm limites menores e dividem um orçamento diário definido pela ClawAI: quando ele acaba, talvez você precise tentar de novo em outro dia.',
    },
  ],
  faqTitle: 'Perguntas frequentes',
  faq: [
    {
      question: 'O que é o Highlight Studio?',
      answer:
        'Uma ferramenta da ClawAI que transforma um vídeo gravado longo em clipes curtos com os seus destaques, cada um com título, descrição e tags sugeridos no seu idioma, prontos para copiar e baixar.',
    },
    {
      question: 'Quais vídeos posso usar?',
      answer:
        'Um vídeo gravado do YouTube ou de uma das muitas outras plataformas que aceitamos. A duração máxima depende do seu plano. A ClawAI confere o link antes de o trabalho começar, e vídeos privados não podem ser lidos. Você também pode enviar um arquivo de vídeo do seu computador.',
    },
    {
      question: 'Um modelo de IA olha cada quadro?',
      answer:
        'Não. Nossos servidores analisam cada quadro e todo o áudio para encontrar os momentos que se destacam. Depois, os 3 a 5 modelos que você escolher estudam de perto esses momentos mais fortes, junto com a pesquisa sobre o tema.',
    },
    {
      question: 'Quantos clipes eu recebo?',
      answer:
        'Você escolhe, até o limite do seu plano. Se o vídeo não tiver momentos fortes suficientes dos tipos escolhidos, você recebe menos clipes em vez de clipes fracos.',
    },
    {
      question: 'Em quais idiomas ficam os títulos, as descrições e as tags?',
      answer:
        'No idioma que você escolher: inglês, árabe, alemão, espanhol, persa, francês, hindi, italiano, japonês, português, russo, tailandês ou chinês. Cada um tem seu botão de copiar.',
    },
    {
      question: 'A ClawAI pode enviar os clipes para o meu canal do YouTube?',
      answer:
        'Ainda não. O envio para o seu próprio canal do YouTube não está disponível hoje. Baixe seus clipes e publique você mesmo. Quando o envio for liberado, você também poderá agendar os clipes para ficarem públicos um depois do outro. A publicação no TikTok também não está disponível.',
    },
    {
      question: 'Preciso ser dono do vídeo?',
      answer:
        'Você precisa ter o direito de usá-lo. Conseguir colar um link não dá a você o direito de reutilizar um vídeo; use apenas vídeos que são seus ou que você tem permissão para usar.',
    },
    {
      question: 'Por quanto tempo posso baixar os meus clipes?',
      answer:
        'Por 4 horas depois que o trabalho termina. Depois os clipes e os seus textos são apagados para sempre, e para tê-los de novo você inicia um novo trabalho e paga de novo. No plano Free, um novo trabalho também usa um dos seus trabalhos mensais. A cópia do vídeo de origem é apagada dos nossos servidores dentro do mesmo prazo.',
    },
    {
      question: 'Quanto custa?',
      answer:
        'O preço tem três partes: cada minuto do vídeo de origem, cada versão de clipe gerada e o uso dos modelos que você escolher. Antes de o trabalho começar, você vê uma estimativa de custo, ou que a ClawAI cobre o vídeo. No plano Free, a ClawAI paga os modelos de IA. Depois, a página do trabalho mostra o que foi realmente descontado do seu saldo.',
    },
    {
      question: 'Os meus clipes vão viralizar?',
      answer:
        'Ninguém pode prometer isso. “Maior potencial de viralizar” é a opinião dos modelos sobre quais momentos se destacam; as visualizações dependem do seu público e da plataforma.',
    },
  ],
  closingTitle: 'O seu próximo vídeo longo, em clipes curtos',
  closingBody:
    'Cole um link, escolha os seus modelos e os momentos que quer, e receba clipes com títulos, descrições e tags prontos para publicar.',
};

/** Portuguese SEO copy for the page. */
export const PT_HIGHLIGHT_STUDIO_MARKETING_SEO: PublicPageSeoCopy = {
  title: 'Highlight Studio: clipes de destaques com IA a partir de vídeos longos',
  description:
    'Cole o link de um vídeo longo e receba os melhores momentos em clipes curtos verticais ou horizontais, cada um com título, descrição e tags no seu idioma, prontos para copiar e baixar.',
  keywords: [
    'clipes de destaques com IA',
    'vídeo longo em clipes curtos',
    'criador de destaques de vídeo',
    'clipes verticais de vídeos longos',
    'títulos e tags de vídeo com IA',
  ],
};
