import type { PublicPageSeoCopy } from '@/types/content-registry.types';
import type { PlatformConnectionsMarketingDictionary } from '@/types/platform-connections-marketing-content.types';

export const PT_PLATFORM_CONNECTIONS_MARKETING_CONTENT: PlatformConnectionsMarketingDictionary = {
  eyebrow: 'Novidade no ClawAI: conexões de plataformas',
  title: 'Pergunte com palavras simples. Conecte a plataforma de que precisa.',
  intro:
    'Escreva uma mensagem normal em qualquer modo de chat. Se a resposta precisar de uma plataforma que você ainda não conectou, o ClawAI mostra um cartão para conectá-la. Depois de conectada, o ClawAI pergunta antes de ler sua conta e antes de alterar qualquer coisa, e você escolhe permitir uma vez ou sempre.',
  statusNote:
    'As plataformas entram uma a uma, depois de passarem nos nossos testes. A lista dentro do app é a que funciona hoje. Esta página não cita nenhuma.',
  openCta: 'Abrir Conexões',
  signUpCta: 'Criar uma conta grátis',
  howItWorksCta: 'Ver como funciona',
  sectionNavLabel: 'Nesta página',
  stepsTitle: 'Como funciona',
  stepsIntro: 'Você nunca abre primeiro uma página de configurações. A pergunta vem primeiro.',
  steps: [
    {
      title: 'Pergunte normalmente',
      body: 'Escreva o que quer, curto ou vago, no seu idioma. Você não cita uma plataforma nem digita um comando.',
    },
    {
      title: 'Conecte quando pedir',
      body: 'Se o ClawAI precisar de uma plataforma não conectada, um cartão pede que você a conecte. Você entra na página da própria plataforma, e o ClawAI nunca vê sua senha. Se você recusar, ou o cartão ficar esperando, a resposta é escrita sem a plataforma e avisa.',
    },
    {
      title: 'Permita o que ele pode fazer',
      body: 'Na primeira vez que o ClawAI leria sua conta, e a cada alteração, ele pergunta. Você pode permitir uma vez, para este chat, sempre para aquela ferramenta, ou negar.',
    },
    {
      title: 'Receba a resposta',
      body: 'A mesma resposta continua com os dados da plataforma. A conta fica conectada até você desconectar.',
    },
  ],
  asksTitle: 'Pergunta antes de agir',
  asksIntro:
    'Ler dados privados e alterá-los são coisas diferentes, e o ClawAI as trata de forma diferente.',
  asks: [
    {
      title: 'Ler sua conta',
      body: 'Na primeira vez, pergunta. Ferramentas que não usam conta, como a data ou uma página web pública, não perguntam.',
    },
    {
      title: 'Alterar algo',
      body: 'Criar, editar ou enviar pergunta até você permitir aquela ferramenta. Numa execução de Comparar ou Consenso, uma pergunta cobre todas as respostas e a alteração acontece uma vez.',
    },
    {
      title: 'Excluir',
      body: 'Excluir pergunta sempre, não importa o que você permitiu antes.',
    },
    {
      title: 'Depois de um texto que você não escreveu',
      body: 'Uma página web, um e-mail ou um ticket pode esconder instruções. Quando um deles está na conversa, toda alteração pergunta de novo, mesmo com uma ferramenta sempre permitida.',
    },
  ],
  controlTitle: 'Você mantém o controle',
  controlIntro: 'Uma página lista tudo o que está conectado.',
  control: [
    {
      title: 'Perguntar, Sempre ou Nunca',
      body: 'Defina por ferramenta, ou para todas as leituras e todas as alterações de uma vez.',
    },
    {
      title: 'Desconecte quando quiser',
      body: 'Desconectar pede confirmação e depois remove a conexão. As configurações da conta na plataforma também podem revogá-la.',
    },
    {
      title: 'Conversas só locais',
      body: 'Uma conversa que fica no seu dispositivo não oferece plataforma, não mostra cartão e não envia nada para fora.',
    },
  ],
  everywhereTitle: 'Em todos os modos de chat',
  everywhereIntro: 'Os mesmos cartões funcionam onde quer que o ClawAI responda.',
  everywhere: [
    {
      title: 'Chat normal',
      body: 'O cartão aparece na conversa e a resposta espera por você.',
    },
    {
      title: 'Comparar e Consenso',
      body: 'Respostas à mesma pergunta compartilham um cartão, e uma alteração roda uma vez.',
    },
    {
      title: 'Os outros modos',
      body: 'Escalonamento e os outros laboratórios funcionam do mesmo jeito. Reparar, Verificar e os juízes não recebem plataformas, porque só reescrevem ou avaliam uma resposta.',
    },
  ],
  limitsTitle: 'Limites honestos',
  limits: [
    {
      title: 'Nem todas as plataformas',
      body: 'Alguns fornecedores não oferecem uma conexão hospedada que um app comum possa usar. Essas não são listadas.',
    },
    {
      title: 'Configuradas por um administrador',
      body: 'Algumas plataformas precisam de um app criado uma vez no fornecedor. Até lá não é possível conectá-las.',
    },
    {
      title: 'Seu plano',
      body: 'Quantas plataformas e chamadas você pode usar depende do seu plano. Veja a página de preços.',
    },
    {
      title: 'Só o que sua conta permite',
      body: 'O ClawAI só pode fazer o que sua conta na plataforma permite, e a plataforma pode ficar fora do ar ou mudar.',
    },
  ],
  faqTitle: 'Perguntas',
  faq: [
    {
      question: 'O ClawAI vê minha senha?',
      answer:
        'Não. Você entra na página da plataforma. O ClawAI guarda um token de acesso criptografado e não o mostra a ninguém.',
    },
    {
      question: 'O ClawAI pode alterar meus dados sem perguntar?',
      answer:
        'Não sozinho. Uma alteração pergunta até você permitir a ferramenta, excluir sempre pergunta, e uma ferramenta sempre permitida pergunta de novo depois de um texto que você não escreveu.',
    },
    {
      question: 'E se eu disser não?',
      answer: 'A resposta é escrita sem a plataforma e avisa.',
    },
    {
      question: 'Quais plataformas são compatíveis?',
      answer:
        'A lista dentro do app é a que funciona hoje. Adicionamos as plataformas uma a uma, depois dos testes, por isso esta página não as lista.',
    },
    {
      question: 'Posso interromper?',
      answer:
        'Sim. Use Parar e a execução termina. Desconecte uma plataforma para remover o acesso dela.',
    },
    {
      question: 'Custa a mais?',
      answer: 'Depende do seu plano. Veja a página de preços.',
    },
  ],
  closingTitle: 'Experimente numa mensagem normal',
  closingBody: 'Abra um chat e peça algo que precise de uma das suas contas.',
};

export const PT_PLATFORM_CONNECTIONS_MARKETING_SEO: PublicPageSeoCopy = {
  title: 'Conexões de plataformas em cada chat: pergunte, conecte, permita | ClawAI',
  description:
    'Escreva uma mensagem normal e o ClawAI pede para conectar a plataforma de que precisa, depois pergunta antes de ler sua conta ou alterar algo. Permita uma vez ou sempre.',
  keywords: [
    'conexões de plataformas',
    'conectar apps ao chat com IA',
    'permissões do chat com IA',
    'conexões MCP',
    'perguntar antes de ler',
  ],
};
