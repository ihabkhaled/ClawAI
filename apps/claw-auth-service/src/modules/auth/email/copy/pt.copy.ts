import { AuthEmailKind } from '../../enums/auth-email-kind.enum';
import type { AuthEmailDictionary } from '../types/auth-email-copy.type';

// Portuguese (formal) translation of EN_AUTH_EMAIL_DICTIONARY. Same keys, same
// order and the same placeholders as the English source of truth.
export const PT_AUTH_EMAIL_DICTIONARY: AuthEmailDictionary = {
  chrome: {
    greeting: 'Olá {value},',
    greetingFallback: 'Olá,',
    signOff: 'Com os melhores cumprimentos,',
    teamName: 'A equipa ClawAI',
    footerNote:
      'Esta é uma mensagem automática relativa à sua conta ClawAI. Por favor, não responda a este e-mail — as respostas enviadas para este endereço não são lidas.',
    linkLabel: 'Abrir esta ligação',
    rightsReserved: 'Todos os direitos reservados.',
  },
  emails: {
    [AuthEmailKind.VERIFICATION]: {
      subject: 'Confirme o seu endereço de e-mail para ativar a sua conta ClawAI',
      preheader: 'Falta apenas um passo: confirme o seu endereço e a sua conta ficará pronta.',
      heading: 'Confirme o seu endereço de e-mail',
      intro:
        'Obrigado por criar uma conta ClawAI. Para proteger a sua conta, precisamos de confirmar que este endereço lhe pertence.',
      bodyLines: [
        'A sua conta foi criada, mas ainda não está ativa. Enquanto este endereço não for confirmado, não lhe será possível iniciar sessão.',
        'Selecione o botão abaixo para confirmar o seu endereço e concluir a configuração da sua conta.',
      ],
      actionLabel: 'Confirmar o meu endereço de e-mail',
      fallbackNote: 'Se o botão não funcionar, copie o endereço abaixo para o seu navegador:',
      expiryNote:
        'Por motivos de segurança, esta ligação de confirmação expira dentro de {expiry}.',
      securityNote:
        'Se não criou uma conta ClawAI, pode ignorar esta mensagem com segurança — nenhuma conta será ativada sem esta confirmação.',
    },
    [AuthEmailKind.PASSWORD_RESET]: {
      subject: 'Redefina a sua palavra-passe ClawAI',
      preheader: 'Utilize a ligação segura incluída para escolher uma nova palavra-passe.',
      heading: 'Redefina a sua palavra-passe',
      intro:
        'Recebemos um pedido de redefinição da palavra-passe da conta ClawAI associada a este endereço.',
      bodyLines: [
        'Selecione o botão abaixo para escolher uma nova palavra-passe. A sua palavra-passe atual permanece válida até que o faça.',
        'Para sua segurança, poderá ser necessário iniciar sessão novamente nos seus outros dispositivos após a alteração.',
      ],
      actionLabel: 'Escolher uma nova palavra-passe',
      fallbackNote: 'Se o botão não funcionar, copie o endereço abaixo para o seu navegador:',
      expiryNote:
        'Por motivos de segurança, esta ligação de redefinição expira dentro de {expiry} e só pode ser utilizada uma vez.',
      securityNote:
        'Se não solicitou a redefinição da palavra-passe, não é necessária qualquer ação — a sua palavra-passe não foi alterada. Se esta situação se repetir, contacte a nossa equipa de apoio ao cliente.',
    },
    [AuthEmailKind.TEMPORARY_PASSWORD]: {
      subject: 'Foi emitida uma palavra-passe temporária para a sua conta ClawAI',
      preheader: 'Inicie sessão com a palavra-passe temporária e defina de imediato uma nova.',
      heading: 'A sua palavra-passe temporária',
      intro:
        'Um administrador emitiu uma palavra-passe temporária para a sua conta ClawAI. A sua palavra-passe anterior deixou de ser válida.',
      bodyLines: [
        'A sua palavra-passe temporária é: {value}',
        'Inicie sessão com ela e ser-lhe-á pedido que escolha imediatamente uma nova palavra-passe. Não partilhe esta palavra-passe com ninguém.',
      ],
      actionLabel: 'Iniciar sessão no ClawAI',
      fallbackNote: 'Se o botão não funcionar, copie o endereço abaixo para o seu navegador:',
      expiryNote:
        'Por favor, inicie sessão e altere esta palavra-passe assim que lhe for possível.',
      securityNote:
        'Se não estava à espera desta mensagem, contacte de imediato a nossa equipa de apoio ao cliente — alguém com acesso de administrador alterou os seus dados de início de sessão.',
    },
    [AuthEmailKind.EMAIL_CHANGE_OTP]: {
      subject: 'O seu código de verificação para alterar o seu endereço de e-mail ClawAI',
      preheader: 'Introduza este código para confirmar a alteração de endereço na sua conta.',
      heading: 'Confirme esta alteração de endereço',
      intro:
        'Foi efetuado um pedido para alterar o endereço de e-mail da sua conta ClawAI para {value}. Para continuar, confirme-o a partir do seu endereço atual.',
      bodyLines: [
        'Introduza este código de verificação na janela do navegador onde iniciou a alteração.',
      ],
      actionLabel: null,
      fallbackNote: null,
      expiryNote:
        'Este código expira dentro de {expiry}. Nunca o partilhe com ninguém, incluindo os nossos colaboradores.',
      securityNote:
        'Se não solicitou esta alteração, não introduza o código. Altere imediatamente a sua palavra-passe e contacte a nossa equipa de apoio ao cliente — alguém poderá ter acesso à sua conta.',
    },
    [AuthEmailKind.EMAIL_CHANGE_CONFIRM]: {
      subject: 'Confirme o seu novo endereço de e-mail ClawAI',
      preheader: 'Confirme este endereço para concluir a transferência da sua conta.',
      heading: 'Confirme o seu novo endereço',
      intro:
        'Este endereço foi indicado como o novo endereço de e-mail de uma conta ClawAI. Uma última confirmação conclui a alteração.',
      bodyLines: [
        'Depois de confirmado, este passa a ser o endereço com o qual inicia sessão e o endereço para o qual enviamos as mensagens relativas à sua conta.',
      ],
      actionLabel: 'Confirmar este endereço',
      fallbackNote: 'Se o botão não funcionar, copie o endereço abaixo para o seu navegador:',
      expiryNote:
        'Por motivos de segurança, esta ligação de confirmação expira dentro de {expiry}.',
      securityNote:
        'Se não estava à espera desta mensagem, ignore-a. A alteração não pode ser concluída sem esta confirmação.',
    },
    [AuthEmailKind.EMAIL_CHANGE_COMPLETED]: {
      subject: 'O endereço de e-mail da sua conta ClawAI foi alterado',
      preheader: 'Uma confirmação de que o endereço da sua conta foi alterado.',
      heading: 'O seu endereço de e-mail foi alterado',
      intro:
        'O endereço de e-mail utilizado para iniciar sessão na sua conta ClawAI foi alterado. Enviamos esta mensagem para o seu endereço anterior para que fique com um registo do sucedido.',
      bodyLines: [
        'As mensagens relativas à conta passarão a ser enviadas para o novo endereço, que será também utilizado no início de sessão a partir de agora.',
      ],
      actionLabel: null,
      fallbackNote: null,
      expiryNote: null,
      securityNote:
        'Se não efetuou esta alteração, contacte imediatamente a nossa equipa de apoio ao cliente — outra pessoa poderá ter acesso à sua conta.',
    },
    [AuthEmailKind.THREAD_READY_FOR_REVIEW]: {
      subject: 'O rascunho do seu Thread está pronto para revisão',
      preheader: 'Leia-o e aprove para publicar, ou peça alterações.',
      heading: 'O seu Thread está pronto para revisão',
      intro:
        'Os autores, o Judge e o Critic concluíram o seu Thread. Está guardado em privado e ainda não há nada público.',
      bodyLines: ['Abra-o para ler o rascunho e as fontes. Só é publicado quando o aprovar.'],
      actionLabel: 'Rever o meu Thread',
      fallbackNote: 'Se o botão não funcionar, copie o endereço abaixo para o seu navegador:',
      expiryNote: null,
      securityNote:
        'Recebe esta mensagem porque iniciou um Thread no ClawAI. Pode desativar estes e-mails nas definições de notificações.',
    },
    [AuthEmailKind.THREAD_PUBLISHED]: {
      subject: 'O seu Thread já é público',
      preheader: 'Os leitores já o podem abrir.',
      heading: 'O seu Thread está publicado',
      intro: '«{value}» já está publicado no ClawAI. Qualquer pessoa com a ligação pode lê-lo.',
      bodyLines: [
        'Pode partilhá-lo, ver quantas pessoas o leram ou cancelar a publicação a qualquer momento na sua página de Threads.',
      ],
      actionLabel: 'Abrir o meu Thread',
      fallbackNote: 'Se o botão não funcionar, copie o endereço abaixo para o seu navegador:',
      expiryNote: null,
      securityNote:
        'Recebe esta mensagem porque iniciou um Thread no ClawAI. Pode desativar estes e-mails nas definições de notificações.',
    },
    [AuthEmailKind.THREAD_FAILED]: {
      subject: 'Não foi possível concluir o seu Thread',
      preheader: 'O valor reservado foi libertado. Pode tentar novamente.',
      heading: 'Não foi possível concluir o seu Thread',
      intro: 'Ocorreu um problema enquanto o seu Thread era escrito e não foi possível concluí-lo.',
      bodyLines: [
        'O valor reservado foi libertado e a nossa equipa foi avisada. Pode iniciá-lo de novo na sua página de Threads.',
      ],
      actionLabel: 'Ir para os meus Threads',
      fallbackNote: 'Se o botão não funcionar, copie o endereço abaixo para o seu navegador:',
      expiryNote: null,
      securityNote:
        'Recebe esta mensagem porque iniciou um Thread no ClawAI. Pode desativar estes e-mails nas definições de notificações.',
    },
    [AuthEmailKind.THREAD_COMMENTED]: {
      subject: 'Novo comentário no seu Thread',
      preheader: 'Alguém entrou na conversa.',
      heading: 'Novo comentário no seu Thread',
      intro: 'Alguém comentou em “{value}”.',
      bodyLines: ['Abra o Thread para lê-lo e participar da conversa.'],
      actionLabel: 'Abrir o Thread',
      fallbackNote: 'Se o botão não funcionar, copie o endereço abaixo para o seu navegador:',
      expiryNote: null,
      securityNote:
        'Você recebeu esta mensagem porque participou deste Thread no ClawAI. Você pode desativar estes e-mails nas configurações de notificação.',
    },
    [AuthEmailKind.THREAD_COMMENT_REPLIED]: {
      subject: 'Alguém respondeu ao seu comentário',
      preheader: 'Abra a conversa para ler a resposta.',
      heading: 'Alguém respondeu ao seu comentário',
      intro: 'Uma resposta foi adicionada ao seu comentário em “{value}”.',
      bodyLines: ['Abra o Thread para lê-lo e participar da conversa.'],
      actionLabel: 'Abrir o Thread',
      fallbackNote: 'Se o botão não funcionar, copie o endereço abaixo para o seu navegador:',
      expiryNote: null,
      securityNote:
        'Você recebeu esta mensagem porque participou deste Thread no ClawAI. Você pode desativar estes e-mails nas configurações de notificação.',
    },
    [AuthEmailKind.THREAD_MENTIONED]: {
      subject: 'Você foi mencionado em um comentário',
      preheader: 'Alguém marcou você em uma conversa.',
      heading: 'Você foi mencionado em um comentário',
      intro: 'Você foi mencionado em um comentário em “{value}”.',
      bodyLines: ['Abra o Thread para lê-lo e participar da conversa.'],
      actionLabel: 'Abrir o Thread',
      fallbackNote: 'Se o botão não funcionar, copie o endereço abaixo para o seu navegador:',
      expiryNote: null,
      securityNote:
        'Você recebeu esta mensagem porque participou deste Thread no ClawAI. Você pode desativar estes e-mails nas configurações de notificação.',
    },
    [AuthEmailKind.THREAD_REACTED]: {
      subject: 'Seu Thread recebeu uma reação',
      preheader: 'Um leitor reagiu ao seu Thread.',
      heading: 'Seu Thread recebeu uma reação',
      intro: 'Um leitor reagiu a “{value}”.',
      bodyLines: ['Abra o Thread para lê-lo e participar da conversa.'],
      actionLabel: 'Abrir o Thread',
      fallbackNote: 'Se o botão não funcionar, copie o endereço abaixo para o seu navegador:',
      expiryNote: null,
      securityNote:
        'Você recebeu esta mensagem porque participou deste Thread no ClawAI. Você pode desativar estes e-mails nas configurações de notificação.',
    },
    [AuthEmailKind.THREAD_COMMENT_REACTED]: {
      subject: 'Alguém curtiu o seu comentário',
      preheader: 'Seu comentário está sendo apreciado.',
      heading: 'Alguém curtiu o seu comentário',
      intro: 'Seu comentário em “{value}” recebeu uma curtida.',
      bodyLines: ['Abra o Thread para lê-lo e participar da conversa.'],
      actionLabel: 'Abrir o Thread',
      fallbackNote: 'Se o botão não funcionar, copie o endereço abaixo para o seu navegador:',
      expiryNote: null,
      securityNote:
        'Você recebeu esta mensagem porque participou deste Thread no ClawAI. Você pode desativar estes e-mails nas configurações de notificação.',
    },
    [AuthEmailKind.THREAD_CHANGE_REQUESTED]: {
      subject: 'Uma alteração foi sugerida para o seu Thread',
      preheader: 'Revise a sugestão e aceite ou recuse.',
      heading: 'Uma alteração foi sugerida para o seu Thread',
      intro: 'Um leitor sugeriu uma alteração em “{value}”.',
      bodyLines: ['Abra o Thread para lê-lo e participar da conversa.'],
      actionLabel: 'Abrir o Thread',
      fallbackNote: 'Se o botão não funcionar, copie o endereço abaixo para o seu navegador:',
      expiryNote: null,
      securityNote:
        'Você recebeu esta mensagem porque participou deste Thread no ClawAI. Você pode desativar estes e-mails nas configurações de notificação.',
    },
    [AuthEmailKind.THREAD_CHANGE_ACCEPTED]: {
      subject: 'Sua sugestão foi aceita',
      preheader: 'O autor vai aplicá-la ao Thread.',
      heading: 'Sua sugestão foi aceita',
      intro: 'O autor de “{value}” aceitou a alteração que você sugeriu.',
      bodyLines: ['Avisaremos quando o Thread for atualizado.'],
      actionLabel: 'Ver minhas sugestões',
      fallbackNote: 'Se o botão não funcionar, copie o endereço abaixo para o seu navegador:',
      expiryNote: null,
      securityNote:
        'Você recebeu esta mensagem porque participou deste Thread no ClawAI. Você pode desativar estes e-mails nas configurações de notificação.',
    },
    [AuthEmailKind.THREAD_CHANGE_APPLIED]: {
      subject: 'Sua sugestão já está no Thread',
      preheader: 'O Thread foi atualizado com a sua ideia.',
      heading: 'Sua sugestão foi aplicada',
      intro: '“{value}” foi atualizado com a alteração que você sugeriu.',
      bodyLines: [
        'Obrigado por ajudar a melhorá-lo. Você aparece nos créditos da página do Thread.',
      ],
      actionLabel: 'Abrir o Thread',
      fallbackNote: 'Se o botão não funcionar, copie o endereço abaixo para o seu navegador:',
      expiryNote: null,
      securityNote:
        'Você recebeu esta mensagem porque participou deste Thread no ClawAI. Você pode desativar estes e-mails nas configurações de notificação.',
    },
    [AuthEmailKind.THREAD_CHANGE_DECLINED]: {
      subject: 'Sua sugestão não foi usada',
      preheader: 'O autor decidiu não aplicá-la.',
      heading: 'Sua sugestão foi recusada',
      intro: 'O autor de “{value}” decidiu não aplicar a alteração que você sugeriu.',
      bodyLines: ['Você pode ler a resposta do autor, se houver, em Minhas sugestões.'],
      actionLabel: 'Ver minhas sugestões',
      fallbackNote: 'Se o botão não funcionar, copie o endereço abaixo para o seu navegador:',
      expiryNote: null,
      securityNote:
        'Você recebeu esta mensagem porque participou deste Thread no ClawAI. Você pode desativar estes e-mails nas configurações de notificação.',
    },
    [AuthEmailKind.MCP_SERVER_APPROVED]: {
      subject: 'O seu servidor MCP foi aprovado',
      preheader: 'Já o pode usar no chat.',
      heading: 'O seu servidor MCP está aprovado',
      intro: 'Um administrador aprovou «{value}».',
      bodyLines: [
        'As suas ferramentas já estão disponíveis nas suas conversas. Pode desativá-lo ou alterar as permissões das ferramentas a qualquer momento na página de servidores MCP.',
      ],
      actionLabel: 'Abrir os meus servidores MCP',
      fallbackNote: 'Se o botão não funcionar, copie o endereço abaixo para o seu navegador:',
      expiryNote: null,
      securityNote:
        'Recebe esta mensagem porque adicionou um servidor MCP no ClawAI. Pode desativar estes e-mails nas definições de notificações.',
    },
    [AuthEmailKind.MCP_SERVER_REJECTED]: {
      subject: 'O seu servidor MCP não foi aprovado',
      preheader: 'Abra a página para ver o motivo.',
      heading: 'O seu servidor MCP não foi aprovado',
      intro: 'Um administrador não aprovou «{value}».',
      bodyLines: [
        'Abra a página de servidores MCP para ver o motivo. Pode remover o servidor e adicionar um corrigido.',
      ],
      actionLabel: 'Abrir os meus servidores MCP',
      fallbackNote: 'Se o botão não funcionar, copie o endereço abaixo para o seu navegador:',
      expiryNote: null,
      securityNote:
        'Recebe esta mensagem porque adicionou um servidor MCP no ClawAI. Pode desativar estes e-mails nas definições de notificações.',
    },
    [AuthEmailKind.HIGHLIGHTS_READY]: {
      subject: 'Os seus clipes em destaque estão prontos',
      preheader: 'Transfira-os já: são eliminados em breve. Voltar a tê-los implica pagar de novo.',
      heading: 'Os seus destaques estão prontos',
      intro: 'O Highlight Studio concluiu o seu trabalho.',
      bodyLines: [
        'Pré-visualize os clipes, edite os títulos e as etiquetas e transfira tudo o que quer manter.',
        'Quando o prazo de transferência termina, os clipes, as miniaturas, as legendas, os títulos, as descrições e as etiquetas são eliminados definitivamente. Para os ter de novo tem de iniciar um novo trabalho e pagar de novo.',
      ],
      actionLabel: 'Abrir os meus destaques',
      fallbackNote: 'Se o botão não funcionar, copie o endereço abaixo para o seu navegador:',
      expiryNote: 'Transfira-os antes de {expiry}.',
      securityNote:
        'Recebe esta mensagem porque iniciou uma tarefa no Highlight Studio no ClawAI. Pode desativar estes e-mails nas definições de notificações.',
    },
    [AuthEmailKind.HIGHLIGHTS_FAILED]: {
      subject: 'A sua tarefa não produziu clipes',
      preheader: 'Abra a tarefa para ver o que aconteceu.',
      heading: 'Não foi criado nenhum clipe',
      intro: 'O Highlight Studio não conseguiu criar clipes a partir do seu vídeo.',
      bodyLines: [
        'Abra a tarefa para ver o motivo. Pode iniciar uma nova com outro vídeo ou outras definições.',
      ],
      actionLabel: 'Abrir a tarefa',
      fallbackNote: 'Se o botão não funcionar, copie o endereço abaixo para o seu navegador:',
      expiryNote: null,
      securityNote:
        'Recebe esta mensagem porque iniciou uma tarefa no Highlight Studio no ClawAI. Pode desativar estes e-mails nas definições de notificações.',
    },
    [AuthEmailKind.YOUTUBE_REAUTH_REQUIRED]: {
      subject: 'Volte a ligar o seu canal do YouTube',
      preheader: 'Os carregamentos estão em pausa até voltar a ligar.',
      heading: 'O seu canal do YouTube tem de ser ligado novamente',
      intro: 'O ClawAI já não consegue aceder ao seu canal do YouTube associado.',
      bodyLines: [
        'Os carregamentos em espera para este canal estão em pausa. Volte a ligá-lo no Highlight Studio para continuar. Pode continuar a transferir os seus clipes.',
      ],
      actionLabel: 'Voltar a ligar o YouTube',
      fallbackNote: 'Se o botão não funcionar, copie o endereço abaixo para o seu navegador:',
      expiryNote: null,
      securityNote:
        'Recebe esta mensagem porque ligou um canal do YouTube ao Highlight Studio no ClawAI. Pode desativar estes e-mails nas definições de notificações.',
    },
    [AuthEmailKind.DEEP_RESEARCH_NEEDS_ANSWER]: {
      subject: 'Sua pesquisa aprofundada está esperando você',
      preheader:
        'Ela atingiu seu limite de gasto. Adicione dinheiro ou finalize agora antes do prazo.',
      heading: 'Sua pesquisa aprofundada está esperando você',
      intro: 'A pesquisa aprofundada que você iniciou atingiu o limite de gasto que você definiu.',
      bodyLines: [
        'Abra para adicionar dinheiro e continuar, ou para finalizar agora. Sem resposta até o prazo, escrevemos o relatório com o que foi encontrado.',
      ],
      actionLabel: 'Responder agora',
      fallbackNote: 'Se o botão não funcionar, copie o endereço abaixo para o seu navegador:',
      expiryNote: null,
      securityNote:
        'Recebe esta mensagem porque iniciou uma pesquisa aprofundada no ClawAI. Pode desativar estes e-mails nas definições de notificações.',
    },
    [AuthEmailKind.DEEP_RESEARCH_EXPIRING]: {
      subject: 'O seu relatório de pesquisa aprofundada será apagado em breve',
      preheader: 'Abra-o e guarde uma cópia antes da data de eliminação.',
      heading: 'O seu relatório de pesquisa aprofundada será apagado em breve',
      intro: 'Um dos seus relatórios de pesquisa aprofundada está perto da data de eliminação.',
      bodyLines: [
        'Abra-o para ver a data e transferir uma cópia. Depois dessa data, o relatório e as suas fontes são apagados definitivamente.',
      ],
      actionLabel: 'Abrir a minha pesquisa',
      fallbackNote: 'Se o botão não funcionar, copie o endereço abaixo para o seu navegador:',
      expiryNote: null,
      securityNote:
        'Recebe esta mensagem porque iniciou uma pesquisa aprofundada no ClawAI. Pode desativar estes e-mails nas definições de notificações.',
    },
    [AuthEmailKind.DEEP_RESEARCH_READY]: {
      subject: 'A sua pesquisa aprofundada está pronta',
      preheader: 'Abra a Pesquisa aprofundada para ver os resultados.',
      heading: 'A sua pesquisa está pronta',
      intro: 'O ClawAI concluiu a pesquisa aprofundada que iniciou.',
      bodyLines: ['Abra-a para ler os resultados e as fontes, ou adicione-os a uma conversa.'],
      actionLabel: 'Abrir a minha pesquisa',
      fallbackNote: 'Se o botão não funcionar, copie o endereço abaixo para o seu navegador:',
      expiryNote: null,
      securityNote:
        'Recebe esta mensagem porque iniciou uma pesquisa aprofundada no ClawAI. Pode desativar estes e-mails nas definições de notificações.',
    },
    [AuthEmailKind.DEEP_RESEARCH_FAILED]: {
      subject: 'A sua pesquisa aprofundada não terminou',
      preheader: 'Abra a Pesquisa aprofundada para ver o que aconteceu.',
      heading: 'A sua pesquisa não terminou',
      intro: 'A pesquisa aprofundada que iniciou parou antes de terminar.',
      bodyLines: ['Abra-a para ver o que aconteceu e o que foi recolhido. Pode iniciar outra.'],
      actionLabel: 'Abrir a minha pesquisa',
      fallbackNote: 'Se o botão não funcionar, copie o endereço abaixo para o seu navegador:',
      expiryNote: null,
      securityNote:
        'Recebe esta mensagem porque iniciou uma pesquisa aprofundada no ClawAI. Pode desativar estes e-mails nas definições de notificações.',
    },
    [AuthEmailKind.SEARCH_PROVIDER_OUT_OF_CREDIT]: {
      subject: 'Um provedor de pesquisa ficou sem crédito',
      preheader: 'Abra a tela de provedores para remover a marca.',
      heading: 'Um provedor de pesquisa ficou sem crédito',
      intro:
        'Um provedor de pesquisa informou que o crédito acabou, por isso o ClawAI deixou de consultá-lo.',
      bodyLines: [
        'Os outros provedores continuam respondendo. Recarregue a conta no provedor e depois remova a marca de crédito esgotado na tela de provedores.',
      ],
      actionLabel: 'Abrir provedores de pesquisa',
      fallbackNote: 'Se o botão não funcionar, copie o endereço abaixo para o seu navegador:',
      expiryNote: null,
      securityNote:
        'Você recebe isto porque é administrador no ClawAI. Pode desativar estes e-mails nas configurações de notificações.',
    },
    [AuthEmailKind.HIGHLIGHT_SOURCE_FETCH_LIMITED]: {
      subject: 'Busca de vídeo: limite mensal de execuções atingido',
      preheader: 'Atualize o plano para reativar os links do YouTube.',
      heading: 'Busca de vídeo: limite mensal de execuções atingido',
      intro:
        'A Apify recusou a busca paga porque o plano da conta atingiu o limite mensal de execuções.',
      bodyLines: [
        'A busca fica pausada até amanhã (UTC). Depois de atualizar o plano, toque em Testar no cartão de busca do Highlight para retomar na hora.',
      ],
      actionLabel: 'Abrir as configurações do Highlight',
      fallbackNote: 'Se o botão não funcionar, copie o endereço abaixo para o seu navegador:',
      expiryNote: null,
      securityNote:
        'Você recebe isto porque é administrador no ClawAI. Pode desativar estes e-mails nas configurações de notificações.',
    },
  },
};
