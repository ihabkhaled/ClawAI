import type { PublicPageSeoCopy } from '@/types/content-registry.types';
import type { DeepResearchMarketingDictionary } from '@/types/deep-research-marketing-content.types';

/** Public Deep research page copy (pt). Shape and rules: `DeepResearchMarketingDictionary`. */
export const PT_DEEP_RESEARCH_MARKETING_CONTENT: DeepResearchMarketingDictionary = {
  eyebrow: 'Pesquisa aprofundada',
  title: 'Relatórios de pesquisa longos e citados, a partir de muitas fontes e idiomas',
  intro:
    'Faça uma grande pergunta e o ClawAI trabalha nela em segundo plano: pesquisa a fundo, lê o que consegue abrir e escreve um relatório longo com as fontes listadas, enquanto você segue com o seu dia. Comece por um chat ou pela página própria.',
  scopeNote:
    'Ela lê a web pública: notícias em muitos idiomas, fóruns, blogs e publicações públicas em redes sociais. Não consegue abrir páginas privadas, páginas atrás de login ou paywall, nem nada que um site não deixe ler, e o relatório diz o que não conseguiu abrir.',
  openCta: 'Abrir Pesquisa aprofundada',
  signUpCta: 'Criar uma conta grátis',
  howWeReadCta: 'Como lemos a web',
  getsCta: 'Veja o que você recebe',
  teaserCta: 'Veja como funciona a pesquisa aprofundada',
  teaserBody:
    'Faça uma grande pergunta e receba um relatório longo com as fontes listadas, pesquisado em segundo plano em muitas fontes e idiomas.',
  sectionNavLabel: 'Nesta página',
  getsTitle: 'O que você recebe',
  getsIntro: 'Um assistente de pesquisa que continua trabalhando quando você olha para outro lado.',
  gets: [
    {
      title: 'Um relatório longo, com fontes',
      body: 'Não é uma resposta curta: é um relatório estruturado que percorre os achados tema por tema. Cada parte aponta para as fontes de onde veio, para você conferir por conta própria.',
    },
    {
      title: 'Muitas fontes, muitos idiomas',
      body: 'Vai além da primeira página de resultados e além do inglês: veículos de notícias, fóruns, blogs e publicações públicas, nos idiomas em que o assunto é discutido.',
    },
    {
      title: 'Trabalha em segundo plano',
      body: 'Uma pesquisa pode levar minutos. Você continua conversando ou trabalhando, vê o andamento e é avisado quando o relatório fica pronto.',
    },
    {
      title: 'Pelo chat ou pela página própria',
      body: 'Escolha Pesquisa aprofundada no menu do chat ou abra a página dela e veja todas as suas pesquisas em uma única tabela.',
    },
    {
      title: 'Guardado, pesquisável e exportável',
      body: 'Os relatórios prontos ficam na sua página de Pesquisa aprofundada. Pesquise, filtre, abra o que precisa e exporte.',
    },
    {
      title: 'Escrito pelo modelo de chat que você escolher',
      body: 'O relatório é escrito pelo modelo de chat que você escolheu, do mesmo jeito que escolhe um modelo em qualquer chat.',
    },
  ],
  anatomyTitle: 'Como é um relatório',
  anatomyIntro: 'Todo relatório segue o mesmo roteiro, então você sempre sabe onde olhar.',
  anatomyLabel: 'Roteiro de exemplo, não um relatório real',
  anatomy: [
    {
      title: 'O relatório',
      body: 'Um texto longo, dividido em seções, que percorre o assunto tema por tema, com as fontes por trás de cada parte.',
    },
    {
      title: 'Uma linha de cobertura',
      body: 'Quantas fontes foram pesquisadas e lidas, para você avaliar quanto terreno a pesquisa cobriu.',
    },
    {
      title: 'Fontes por tipo e idioma',
      body: 'Cada fonte aparece com seu tipo e seu idioma. Quando a propriedade de uma fonte é conhecida por um registro público citado, ela recebe um rótulo, como estatal ou independente; quando não temos certeza, o rótulo fica de fora.',
    },
    {
      title: 'O que não pôde ser aberto',
      body: 'Páginas bloqueadas, privadas ou que saíram do ar são listadas, para que uma lacuna no relatório nunca fique escondida.',
    },
  ],
  sourcesTitle: 'Onde ela procura',
  sourcesIntro: 'A web pública, não uma rede fechada.',
  sources: [
    {
      title: 'Notícias em muitos idiomas',
      body: 'Veículos e agências de muitos países, inclusive independentes.',
    },
    {
      title: 'Fóruns e sites de discussão',
      body: 'Tópicos públicos em que as pessoas trocam ideias e debatem.',
    },
    {
      title: 'Blogs e sites pequenos',
      body: 'Textos pessoais e independentes que raramente chegam à primeira página de uma busca.',
    },
    {
      title: 'Publicações públicas em redes sociais',
      body: 'Publicações que qualquer pessoa lê sem fazer login. Contas privadas e grupos fechados nunca são lidos.',
    },
  ],
  sourcesNote:
    'Não afirmamos ler tudo. Alguns sites recusam leitores automáticos e parte do conteúdo fica atrás de um login. O relatório lista o que não pôde ser aberto.',
  honestTitle: 'Limites honestos',
  honest: [
    {
      title: 'Só conteúdo público',
      body: 'Sem logins, sem mensagens privadas, sem grupos fechados e sem como contornar um paywall.',
    },
    {
      title: 'Algumas páginas não abrem',
      body: 'Um site pode bloquear a leitura automática ou estar fora do ar. Essas páginas são listadas no relatório em vez de serem ignoradas em silêncio.',
    },
    {
      title: 'Um relatório é um ponto de partida',
      body: 'Ele pode conter erros, como qualquer texto. Abra as fontes antes de confiar em uma afirmação importante.',
    },
  ],
  plansTitle: 'Seu plano e a pesquisa aprofundada',
  plansIntro:
    'Quantas pesquisas cada plano inclui por mês, atualizado ao vivo a partir dos nossos planos.',
  plansJobs: '{count} por mês',
  plansUnlimited: 'Sem limite mensal',
  plansNone: 'Não incluída',
  plansOverage:
    'Depois das pesquisas incluídas, você compra mais uma com o orçamento que escolher; o preço de tabela é {price} e o que não for gasto volta para você.',
  plansPricingCta: 'Ver planos e preços',
  faqTitle: 'Perguntas',
  faq: [
    {
      question: 'O que é a pesquisa aprofundada?',
      answer:
        'Um modo que pesquisa uma pergunta em muitas fontes públicas, em segundo plano, e escreve um relatório longo com as fontes listadas.',
    },
    {
      question: 'Quanto tempo leva uma pesquisa?',
      answer:
        'Em geral minutos, não segundos. Você pode continuar usando o ClawAI enquanto isso, e o relatório pronto fica na sua página de Pesquisa aprofundada.',
    },
    {
      question: 'Ela lê todos os sites?',
      answer:
        'Não. Ela lê a web pública: notícias em muitos idiomas, fóruns, blogs e publicações públicas. Conteúdo privado ou só com login fica fora do alcance, e o relatório lista o que não pôde ser aberto.',
    },
    {
      question: 'Qual modelo escreve o relatório?',
      answer: 'O modelo de chat que você escolheu. Você o escolhe como em qualquer chat.',
    },
    {
      question: 'Consigo achar meus relatórios antigos?',
      answer:
        'Sim. Eles ficam na página de Pesquisa aprofundada, onde você pode pesquisar, filtrar, abrir e exportar.',
    },
    {
      question: 'Quanto custa?',
      answer:
        'Cada plano inclui um número de pesquisas por mês, exibido ao vivo na seção de planos desta página e na página de preços. Você é informado do preço antes de qualquer pesquisa que não esteja incluída.',
    },
  ],
  costAnswerPaid:
    'Cada relatório é pago com o seu crédito num plano pago, até um limite que você aceita antes de começar. Os valores atuais e o custo de um cancelamento aparecem nesta página.',
  closingTitle: 'Faça a pergunta que precisa de mais de uma busca',
  closingBody:
    'Comece uma pesquisa aprofundada por um chat ou pela página própria e siga com o seu dia.',
};

export const PT_DEEP_RESEARCH_MARKETING_SEO: PublicPageSeoCopy = {
  title: 'Pesquisa aprofundada no ClawAI: relatórios longos com fontes, em muitos idiomas',
  description:
    'Faça uma grande pergunta e o ClawAI a pesquisa em segundo plano em muitas fontes públicas e idiomas, e escreve um relatório longo com as fontes e o que não conseguiu abrir.',
  keywords: [
    'pesquisa aprofundada',
    'relatório de pesquisa com IA',
    'relatório com fontes',
    'pesquisa multilíngue',
  ],
};
