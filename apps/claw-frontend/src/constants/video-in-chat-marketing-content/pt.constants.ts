import type { PublicPageSeoCopy } from '@/types/content-registry.types';
import type { VideoInChatMarketingDictionary } from '@/types/video-in-chat-marketing-content.types';

/** Public "Voice and video in chat" page copy (pt). Shape and rules: `VideoInChatMarketingDictionary`. */
export const PT_VIDEO_IN_CHAT_MARKETING_CONTENT: VideoInChatMarketingDictionary = {
  eyebrow: 'Voz e vídeo no chat',
  title: 'Peça um vídeo ou uma narração num chat e receba um arquivo',
  intro:
    'Descreva o que você quer em uma conversa normal. O modelo que você escolher, como Claude, GPT ou Gemini, escreve o roteiro e a lista de cenas e dirige o trabalho, e modelos de vídeo e de voz de parceiros criam as imagens e a fala. Você recebe um vídeo de até 60 segundos, com voz se você pediu.',
  scopeNote:
    'Até 60 segundos hoje, um limite que poderá ser aumentado. As cenas filmadas são criadas por modelos parceiros, então uma cena pode sair errada e alguns pedidos são recusados.',
  openCta: 'Abrir um chat',
  signUpCta: 'Criar uma conta grátis',
  getsCta: 'Veja o que você recebe',
  pricingCta: 'Ver planos e preços',
  teaserCta: 'Veja como funcionam voz e vídeo no chat',
  teaserBody:
    'Peça um vídeo em uma conversa. O modelo que você escolher o escreve e o dirige, modelos de parceiros o filmam e o narram, e você recebe um arquivo de até 60 segundos.',
  sectionNavLabel: 'Nesta página',
  getsTitle: 'O que você recebe',
  getsIntro: 'Um vídeo curto e uma voz, a partir de um pedido em palavras simples.',
  gets: [
    {
      title: 'O modelo que você escolher escreve e dirige',
      body: 'O modelo que você escolher, como Claude, GPT ou Gemini, transforma seu pedido em um roteiro e uma lista de cenas, decide como cada cena deve parecer e mantém as peças coerentes do começo ao fim.',
    },
    {
      title: 'Modelos parceiros filmam',
      body: 'Para as cenas que devem parecer filmadas, modelos de vídeo de parceiros criam as imagens seguindo as orientações do modelo que você escolher. O ClawAI escolhe um modelo parceiro para o trabalho.',
    },
    {
      title: 'Uma voz para o seu vídeo',
      body: 'Peça um narrador e um modelo de voz parceiro lê o roteiro, no idioma que você pedir quando essa voz o suportar, e ele é colocado sobre o vídeo.',
    },
    {
      title: 'Vídeos desenhados também',
      body: 'Para uma explicação, um gráfico ou uma peça de título e texto, o ClawAI pode desenhar o vídeo ele mesmo a partir de texto, imagens e gráficos, com legendas quando tem voz.',
    },
    {
      title: 'Largo, vertical ou quadrado',
      body: 'Peça o formato a que o vídeo se destina, largo, vertical ou quadrado, onde o modelo que o cria suportar esse formato.',
    },
  ],
  stepsTitle: 'Como um vídeo é feito',
  stepsIntro: 'Quatro passos, todos dentro do chat.',
  steps: [
    {
      title: 'Você pede',
      body: 'Escreva sobre o que é o vídeo, para quem é e quanto deve durar, como diria a uma pessoa.',
    },
    {
      title: 'O modelo planeja',
      body: 'O modelo que você escolher escreve o roteiro e as cenas e decide o que filmar e o que desenhar.',
    },
    {
      title: 'As cenas são criadas',
      body: 'Os modelos parceiros filmam as cenas filmadas, o ClawAI desenha as desenhadas e uma voz é criada se você pediu.',
    },
    {
      title: 'Junta e entrega',
      body: 'As cenas, a voz e a música, se houver, são unidas num só arquivo que você reproduz e baixa no chat.',
    },
  ],
  kindsTitle: 'Filmado e desenhado',
  kindsIntro: 'Dois tipos de vídeo, e você pode pedir qualquer um.',
  kinds: [
    {
      title: 'Filmado',
      body: 'Cenas que parecem filmagem real, criadas por modelos de vídeo parceiros. É o que “faça um vídeo sobre…” dá por padrão.',
    },
    {
      title: 'Desenhado',
      body: 'Texto, imagens e gráficos animados pelo ClawAI. Use quando pedir, no plano grátis ou quando não for possível filmar.',
    },
  ],
  honestTitle: 'Limites honestos',
  honest: [
    {
      title: 'Até 60 segundos',
      body: 'É o vídeo mais longo hoje. O limite é uma configuração que poderemos aumentar; então atualizaremos esta página.',
    },
    {
      title: 'Nem toda cena funciona',
      body: 'As cenas filmadas vêm de modelos parceiros e um modelo pode errar um detalhe. Veja o resultado antes de publicar.',
    },
    {
      title: 'Alguns pedidos são recusados',
      body: 'Recusamos conteúdo sexual envolvendo pessoas reais e qualquer conteúdo sexual, abusivo ou de exploração envolvendo menores. Os modelos parceiros aplicam, além disso, seus próprios filtros.',
    },
    {
      title: 'Vídeos grátis levam o nosso cartão final',
      body: 'Um vídeo feito no plano grátis termina com um breve cartão do ClawAI.',
    },
  ],
  costTitle: 'Quanto custa',
  costIntro:
    'Os planos pagos pagam o vídeo com seu crédito. O vídeo desenhado mensal do plano Grátis está incluído. Os preços exatos e as cotas dos planos estão na página de preços.',
  cost: [
    {
      title: 'Preço por duração e qualidade',
      body: 'Um vídeo mais longo ou mais nítido custa mais. Um trabalho maior mostra o preço antes de começar e você decide se continua.',
    },
    {
      title: 'Planos pagos usam crédito',
      body: 'Cada plano pago pode criar vídeo com o seu crédito. O plano grátis inclui um pequeno vídeo desenhado por mês.',
    },
    {
      title: 'Uma cena que falhou pode ser tentada de novo',
      body: 'Se uma cena falhar, o ClawAI pode tentá-la de novo por conta própria, dentro de limites que definimos, incluindo um limite diário.',
    },
  ],
  faqTitle: 'Perguntas',
  faq: [
    {
      question: 'O que são voz e vídeo no chat?',
      answer:
        'Uma forma de pedir um vídeo curto, com ou sem voz, em uma conversa normal. O modelo que você escolher o escreve e o dirige, e modelos de parceiros criam as imagens e a fala.',
    },
    {
      question: 'Quanto um vídeo pode durar?',
      answer: 'Até 60 segundos hoje. Se você não disser a duração, o ClawAI faz um curto.',
    },
    {
      question: 'Quem filma o vídeo?',
      answer:
        'Modelos de vídeo de parceiros filmam as cenas seguindo as orientações do modelo que você escolher. O ClawAI escolhe o modelo para o trabalho.',
    },
    {
      question: 'Posso ter um vídeo sem filmagem?',
      answer:
        'Sim. Peça um vídeo desenhado e o ClawAI anima texto, imagens e gráficos por conta própria.',
    },
    {
      question: 'Quais planos podem criar vídeo?',
      answer:
        'Os planos pagos criam vídeo com o seu crédito e o plano grátis inclui um pequeno vídeo desenhado por mês. Os números atuais estão na página de preços.',
    },
    {
      question: 'O que acontece se eu não tiver crédito suficiente?',
      answer:
        'O vídeo não é iniciado e o chat diz claramente que você precisa adicionar crédito e pedir de novo.',
    },
  ],
  demoTitle: 'Vídeos feitos no chat do ClawAI',
  demoIntro:
    'Os dois foram feitos pedindo num chat. São mostrados como saíram, com som e legendas.',
  filmedDemoTitle: 'Filmado, duas cenas, voz em árabe',
  filmedDemoBody:
    'O mar ao pôr do sol e uma xícara de café sobre a mesa, com uma narração curta em árabe egípcio e legendas.',
  drawnDemoTitle: 'Desenhado, 15 segundos, voz em inglês',
  drawnDemoBody:
    'Uma explicação de como a chuva se forma, desenhada com texto e formas, com voz, música e legendas.',
  transcriptLabel: 'O que é dito',
  shotsTitle: 'O cartão de vídeo no chat',
  filmedShotAlt:
    'Cartão de vídeo num chat do ClawAI marcado como Filmado e Pronto, com um player mostrando uma praia ao pôr do sol, botão de download e todas as etapas concluídas.',
  filmedShotCaption: 'Um vídeo filmado: você vê cada etapa e cada tomada, depois assiste ou baixa.',
  drawnShotAlt:
    'Cartão de vídeo num chat do ClawAI marcado como Desenhado e Pronto, com um player mostrando o título How Rain Forms, botão de download e as etapas.',
  drawnShotCaption: 'Um vídeo desenhado: o mesmo cartão, sem a etapa de filmagem.',
  closingTitle: 'Diga a um chat o que filmar',
  closingBody: 'Descreva o vídeo que você quer e receba-o como arquivo, de até 60 segundos.',
};

export const PT_VIDEO_IN_CHAT_MARKETING_SEO: PublicPageSeoCopy = {
  title: 'Voz e vídeo no chat do ClawAI: peça um vídeo de até 60 segundos',
  description:
    'Peça um vídeo ou uma locução em uma conversa. O modelo que você escolher o escreve e o dirige, modelos de parceiros o filmam e o narram, e você recebe um arquivo de até 60 segundos.',
  keywords: ['vídeo com IA no chat', 'narração com IA', 'texto para vídeo'],
};
