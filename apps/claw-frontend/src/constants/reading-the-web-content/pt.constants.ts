import type { PublicPageSeoCopy } from '@/types/content-registry.types';
import type { ReadingTheWebDictionary } from '@/types/deep-research-marketing-content.types';

/** Public "How we read the web" page copy (pt). Shape and rules: `ReadingTheWebDictionary`. */
export const PT_READING_THE_WEB_CONTENT: ReadingTheWebDictionary = {
  eyebrow: 'Nosso leitor',
  title: 'Como lemos a web',
  intro:
    'Quando o ClawAI pesquisa uma pergunta, ele lê páginas públicas da web em seu nome. Esta página explica como nosso leitor se comporta e como o dono de um site, ou qualquer pessoa citada em uma página, pode pedir que paremos.',
  sectionNavLabel: 'Nesta página',
  sections: [
    {
      title: 'Quem somos',
      body: 'Nosso leitor se chama ClawAI-ResearchBot. Suas requisições simples levam esse nome, então você o vê nos registros do seu servidor. As regras que você escreve para ClawAI-ResearchBot em um arquivo robots.txt valem para ele. Algumas páginas são abertas com um navegador comum, e essas visitas não levam este nome; a verificação do robots.txt vem primeiro nos dois casos.',
    },
    {
      title: 'robots.txt',
      body: 'Antes de abrir uma página, nosso leitor lê o robots.txt do site e não abre o que o arquivo proíbe para ele. Ele espaça suas requisições. Uma única exceção: quando uma pessoa dá ao ClawAI um link específico e pede para ler aquela página, ele lê só aquela página.',
    },
    {
      title: 'O que ele lê',
      body: 'Somente páginas públicas. Ele não faz login, não usa a conta de ninguém e não tenta contornar um login ou um paywall.',
    },
    {
      title: 'Pedir que paremos ou que removamos algo',
      body: 'Para pedir que não leiamos seu site, adicione regras para ClawAI-ResearchBot ao seu robots.txt. Para pedir que removamos uma página ou publicação sua dos resultados de pesquisa guardados, escreva para nós com o endereço da página e, se puder, o site ou a pessoa a quem ela pertence. Vamos analisar e agir.',
    },
    {
      title: 'Pedidos de remoção',
      body: 'Para que uma página, uma publicação ou algo sobre você seja retirado da nossa pesquisa, escreva para o endereço abaixo com o assunto “Removal request”. Informe o endereço da página ou do site, o que deve sair e, se for sobre uma pessoa, quem ela é. Paramos de ler esse site, apagamos as cópias de páginas que guardamos dele e respondemos a você. Uma pessoa analisa cada pedido, é gratuito e você não precisa dar um motivo.',
    },
  ],
  contactLabel: 'Escreva para',
  featuresCta: 'Veja o que o ClawAI pode fazer',
};

export const PT_READING_THE_WEB_SEO: PublicPageSeoCopy = {
  title: 'Como o ClawAI lê a web: o nome do nosso leitor, o robots.txt e como pedir que paremos',
  description:
    'O nome do leitor de pesquisa do ClawAI, como ele segue o robots.txt, o que lê e como o dono de um site ou uma pessoa pode pedir que paremos ou removamos algo.',
  keywords: [
    'ClawAI-ResearchBot',
    'robots.txt',
    'rastreador de IA',
    'remover minha página da pesquisa com IA',
  ],
};
