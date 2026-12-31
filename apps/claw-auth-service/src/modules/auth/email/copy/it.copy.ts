import { AuthEmailKind } from '../../enums/auth-email-kind.enum';
import type { AuthEmailDictionary } from '../types/auth-email-copy.type';

// Italian (formal "Lei") translation of EN_AUTH_EMAIL_DICTIONARY. Same keys, same
// order and the same placeholders as the English source of truth.
export const IT_AUTH_EMAIL_DICTIONARY: AuthEmailDictionary = {
  chrome: {
    greeting: 'Gentile {value},',
    greetingFallback: 'Gentile utente,',
    signOff: 'Cordiali saluti,',
    teamName: 'Il team di ClawAI',
    footerNote:
      'Questo è un messaggio automatico relativo al Suo account ClawAI. La preghiamo di non rispondere: le risposte inviate a questo indirizzo non vengono lette.',
    linkLabel: 'Apri questo link',
    rightsReserved: 'Tutti i diritti riservati.',
  },
  emails: {
    [AuthEmailKind.VERIFICATION]: {
      subject: 'Confermi il Suo indirizzo email per attivare il Suo account ClawAI',
      preheader: 'Manca un solo passaggio: confermi il Suo indirizzo e il Suo account sarà pronto.',
      heading: 'Confermi il Suo indirizzo email',
      intro:
        'Grazie per aver creato un account ClawAI. Per proteggere il Suo account dobbiamo verificare che questo indirizzo Le appartenga.',
      bodyLines: [
        'Il Suo account è stato creato ma non è ancora attivo. Finché questo indirizzo non sarà confermato non Le sarà possibile accedere.',
        'Selezioni il pulsante qui sotto per confermare il Suo indirizzo e completare la configurazione del Suo account.',
      ],
      actionLabel: 'Conferma il mio indirizzo email',
      fallbackNote: 'Se il pulsante non funziona, copi il seguente indirizzo nel Suo browser:',
      expiryNote: 'Per motivi di sicurezza, questo link di conferma scade tra {expiry}.',
      securityNote:
        'Se non ha creato un account ClawAI, può ignorare tranquillamente questo messaggio: nessun account verrà attivato senza questa conferma.',
    },
    [AuthEmailKind.PASSWORD_RESET]: {
      subject: 'Reimposti la Sua password ClawAI',
      preheader: 'Utilizzi il link sicuro qui accluso per scegliere una nuova password.',
      heading: 'Reimposti la Sua password',
      intro:
        "Abbiamo ricevuto una richiesta di reimpostazione della password dell'account ClawAI associato a questo indirizzo.",
      bodyLines: [
        'Selezioni il pulsante qui sotto per scegliere una nuova password. La Sua password attuale resterà valida fino a quel momento.',
        'Per la Sua sicurezza, dopo la modifica potrebbe esserLe richiesto di accedere nuovamente sugli altri Suoi dispositivi.',
      ],
      actionLabel: 'Scegli una nuova password',
      fallbackNote: 'Se il pulsante non funziona, copi il seguente indirizzo nel Suo browser:',
      expiryNote:
        'Per motivi di sicurezza, questo link di reimpostazione scade tra {expiry} e può essere utilizzato una sola volta.',
      securityNote:
        'Se non ha richiesto la reimpostazione della password, non deve fare nulla: la Sua password non è stata modificata. Se la situazione dovesse ripetersi, La preghiamo di contattare il nostro servizio di assistenza.',
    },
    [AuthEmailKind.TEMPORARY_PASSWORD]: {
      subject: 'È stata emessa una password temporanea per il Suo account ClawAI',
      preheader: 'Acceda con la password temporanea e ne imposti subito una nuova.',
      heading: 'La Sua password temporanea',
      intro:
        'Un amministratore ha emesso una password temporanea per il Suo account ClawAI. La Sua password precedente non è più valida.',
      bodyLines: [
        'La Sua password temporanea è: {value}',
        'Acceda con questa password e Le verrà chiesto di sceglierne subito una nuova. Non condivida questa password con nessuno.',
      ],
      actionLabel: 'Accedi a ClawAI',
      fallbackNote: 'Se il pulsante non funziona, copi il seguente indirizzo nel Suo browser:',
      expiryNote: 'La preghiamo di accedere e modificare questa password il prima possibile.',
      securityNote:
        'Se non si aspettava questo messaggio, contatti immediatamente il nostro servizio di assistenza: qualcuno con accesso da amministratore ha modificato le Sue credenziali di accesso.',
    },
    [AuthEmailKind.EMAIL_CHANGE_OTP]: {
      subject: 'Il Suo codice di verifica per la modifica del Suo indirizzo email ClawAI',
      preheader: 'Inserisca questo codice per confermare il cambio di indirizzo sul Suo account.',
      heading: 'Confermi questo cambio di indirizzo',
      intro:
        "È stata effettuata una richiesta di modifica dell'indirizzo email del Suo account ClawAI in {value}. Per procedere, la confermi dal Suo indirizzo attuale.",
      bodyLines: [
        'Inserisca questo codice di verifica nella finestra del browser in cui ha avviato la modifica.',
      ],
      actionLabel: null,
      fallbackNote: null,
      expiryNote:
        'Questo codice scade tra {expiry}. Non lo condivida mai con nessuno, nemmeno con il nostro personale.',
      securityNote:
        'Se non ha richiesto questa modifica, non inserisca il codice. Cambi immediatamente la Sua password e contatti il nostro servizio di assistenza: qualcuno potrebbe avere accesso al Suo account.',
    },
    [AuthEmailKind.EMAIL_CHANGE_CONFIRM]: {
      subject: 'Confermi il Suo nuovo indirizzo email ClawAI',
      preheader: 'Confermi questo indirizzo per completare il trasferimento del Suo account.',
      heading: 'Confermi il Suo nuovo indirizzo',
      intro:
        "Questo indirizzo è stato indicato come nuovo indirizzo email di un account ClawAI. Un'ultima conferma completerà la modifica.",
      bodyLines: [
        "Una volta confermato, questo indirizzo diventerà quello con cui effettuerà l'accesso e quello a cui invieremo i messaggi relativi al Suo account.",
      ],
      actionLabel: 'Conferma questo indirizzo',
      fallbackNote: 'Se il pulsante non funziona, copi il seguente indirizzo nel Suo browser:',
      expiryNote: 'Per motivi di sicurezza, questo link di conferma scade tra {expiry}.',
      securityNote:
        'Se non si aspettava questo messaggio, lo ignori. La modifica non può essere completata senza questa conferma.',
    },
    [AuthEmailKind.EMAIL_CHANGE_COMPLETED]: {
      subject: "L'indirizzo email del Suo account ClawAI è stato modificato",
      preheader: "Una conferma dell'avvenuta modifica dell'indirizzo del Suo account.",
      heading: 'Il Suo indirizzo email è stato modificato',
      intro:
        "L'indirizzo email utilizzato per accedere al Suo account ClawAI è stato modificato. Inviamo questo messaggio al Suo indirizzo precedente affinché ne conservi traccia.",
      bodyLines: [
        "I messaggi relativi al Suo account verranno ora inviati al nuovo indirizzo, che da questo momento sarà utilizzato anche per l'accesso.",
      ],
      actionLabel: null,
      fallbackNote: null,
      expiryNote: null,
      securityNote:
        'Se non ha effettuato Lei questa modifica, contatti immediatamente il nostro servizio di assistenza: qualcun altro potrebbe avere accesso al Suo account.',
    },
    [AuthEmailKind.THREAD_READY_FOR_REVIEW]: {
      subject: 'La bozza del tuo Thread è pronta per la revisione',
      preheader: 'Leggila, poi approvala per pubblicarla o chiedi modifiche.',
      heading: 'Il tuo Thread è pronto per la revisione',
      intro:
        'Gli autori, il Judge e il Critic hanno completato il tuo Thread. È salvato in privato e non è ancora pubblico nulla.',
      bodyLines: [
        'Aprilo per leggere la bozza e le sue fonti. Viene pubblicato solo quando lo approvi.',
      ],
      actionLabel: 'Rivedi il mio Thread',
      fallbackNote: 'Se il pulsante non funziona, copi il seguente indirizzo nel Suo browser:',
      expiryNote: null,
      securityNote:
        'Ricevi questo messaggio perché hai avviato un Thread su ClawAI. Puoi disattivare queste e-mail nelle impostazioni delle notifiche.',
    },
    [AuthEmailKind.THREAD_PUBLISHED]: {
      subject: 'Il tuo Thread è ora pubblico',
      preheader: 'I lettori possono aprirlo adesso.',
      heading: 'Il tuo Thread è online',
      intro: '«{value}» è ora pubblicato su ClawAI. Chiunque abbia il link può leggerlo.',
      bodyLines: [
        'Puoi condividerlo, vedere quante persone lo hanno letto o rimuoverlo dalla pubblicazione in qualsiasi momento dalla tua pagina Threads.',
      ],
      actionLabel: 'Apri il mio Thread',
      fallbackNote: 'Se il pulsante non funziona, copi il seguente indirizzo nel Suo browser:',
      expiryNote: null,
      securityNote:
        'Ricevi questo messaggio perché hai avviato un Thread su ClawAI. Puoi disattivare queste e-mail nelle impostazioni delle notifiche.',
    },
    [AuthEmailKind.THREAD_FAILED]: {
      subject: 'Non è stato possibile completare il tuo Thread',
      preheader: 'La spesa riservata è stata rilasciata. Puoi riprovare.',
      heading: 'Non è stato possibile completare il tuo Thread',
      intro:
        'Qualcosa è andato storto durante la scrittura del tuo Thread e non è stato possibile completarlo.',
      bodyLines: [
        'La spesa riservata è stata rilasciata e il nostro team è stato avvisato. Puoi riavviarlo dalla tua pagina Threads.',
      ],
      actionLabel: 'Vai ai miei Threads',
      fallbackNote: 'Se il pulsante non funziona, copi il seguente indirizzo nel Suo browser:',
      expiryNote: null,
      securityNote:
        'Ricevi questo messaggio perché hai avviato un Thread su ClawAI. Puoi disattivare queste e-mail nelle impostazioni delle notifiche.',
    },
    [AuthEmailKind.THREAD_COMMENTED]: {
      subject: 'Nuovo commento sul tuo Thread',
      preheader: 'Qualcuno si è unito alla discussione.',
      heading: 'Nuovo commento sul tuo Thread',
      intro: 'Qualcuno ha commentato «{value}».',
      bodyLines: ['Apri il Thread per leggerlo e unirti alla conversazione.'],
      actionLabel: 'Apri il Thread',
      fallbackNote: 'Se il pulsante non funziona, copi il seguente indirizzo nel Suo browser:',
      expiryNote: null,
      securityNote:
        'Ricevi questo messaggio perché hai partecipato a questo Thread su ClawAI. Puoi disattivare queste e-mail nelle impostazioni delle notifiche.',
    },
    [AuthEmailKind.THREAD_COMMENT_REPLIED]: {
      subject: 'Qualcuno ha risposto al tuo commento',
      preheader: 'Apri la conversazione per leggere la risposta.',
      heading: 'Qualcuno ha risposto al tuo commento',
      intro: 'È stata aggiunta una risposta al tuo commento su «{value}».',
      bodyLines: ['Apri il Thread per leggerlo e unirti alla conversazione.'],
      actionLabel: 'Apri il Thread',
      fallbackNote: 'Se il pulsante non funziona, copi il seguente indirizzo nel Suo browser:',
      expiryNote: null,
      securityNote:
        'Ricevi questo messaggio perché hai partecipato a questo Thread su ClawAI. Puoi disattivare queste e-mail nelle impostazioni delle notifiche.',
    },
    [AuthEmailKind.THREAD_MENTIONED]: {
      subject: 'Sei stato menzionato in un commento',
      preheader: 'Qualcuno ti ha taggato in una discussione.',
      heading: 'Sei stato menzionato in un commento',
      intro: 'Sei stato menzionato in un commento su «{value}».',
      bodyLines: ['Apri il Thread per leggerlo e unirti alla conversazione.'],
      actionLabel: 'Apri il Thread',
      fallbackNote: 'Se il pulsante non funziona, copi il seguente indirizzo nel Suo browser:',
      expiryNote: null,
      securityNote:
        'Ricevi questo messaggio perché hai partecipato a questo Thread su ClawAI. Puoi disattivare queste e-mail nelle impostazioni delle notifiche.',
    },
    [AuthEmailKind.THREAD_REACTED]: {
      subject: 'Il tuo Thread ha ricevuto una reazione',
      preheader: 'Un lettore ha reagito al tuo Thread.',
      heading: 'Il tuo Thread ha ricevuto una reazione',
      intro: 'Un lettore ha reagito a «{value}».',
      bodyLines: ['Apri il Thread per leggerlo e unirti alla conversazione.'],
      actionLabel: 'Apri il Thread',
      fallbackNote: 'Se il pulsante non funziona, copi il seguente indirizzo nel Suo browser:',
      expiryNote: null,
      securityNote:
        'Ricevi questo messaggio perché hai partecipato a questo Thread su ClawAI. Puoi disattivare queste e-mail nelle impostazioni delle notifiche.',
    },
    [AuthEmailKind.THREAD_COMMENT_REACTED]: {
      subject: 'A qualcuno è piaciuto il tuo commento',
      preheader: 'Il tuo commento è apprezzato.',
      heading: 'A qualcuno è piaciuto il tuo commento',
      intro: 'Il tuo commento su «{value}» ha ricevuto un mi piace.',
      bodyLines: ['Apri il Thread per leggerlo e unirti alla conversazione.'],
      actionLabel: 'Apri il Thread',
      fallbackNote: 'Se il pulsante non funziona, copi il seguente indirizzo nel Suo browser:',
      expiryNote: null,
      securityNote:
        'Ricevi questo messaggio perché hai partecipato a questo Thread su ClawAI. Puoi disattivare queste e-mail nelle impostazioni delle notifiche.',
    },
    [AuthEmailKind.THREAD_CHANGE_REQUESTED]: {
      subject: 'È stata suggerita una modifica al tuo Thread',
      preheader: 'Esamina il suggerimento e accettalo o rifiutalo.',
      heading: 'È stata suggerita una modifica al tuo Thread',
      intro: 'Un lettore ha suggerito una modifica a «{value}».',
      bodyLines: ['Apri il Thread per leggerlo e unirti alla conversazione.'],
      actionLabel: 'Apri il Thread',
      fallbackNote: 'Se il pulsante non funziona, copi il seguente indirizzo nel Suo browser:',
      expiryNote: null,
      securityNote:
        'Ricevi questo messaggio perché hai partecipato a questo Thread su ClawAI. Puoi disattivare queste e-mail nelle impostazioni delle notifiche.',
    },
    [AuthEmailKind.THREAD_CHANGE_ACCEPTED]: {
      subject: 'Il tuo suggerimento è stato accettato',
      preheader: 'L’autore lo applicherà al Thread.',
      heading: 'Il tuo suggerimento è stato accettato',
      intro: 'L’autore di «{value}» ha accettato la modifica che hai suggerito.',
      bodyLines: ['Ti avviseremo quando il Thread sarà aggiornato.'],
      actionLabel: 'Vedi i miei suggerimenti',
      fallbackNote: 'Se il pulsante non funziona, copi il seguente indirizzo nel Suo browser:',
      expiryNote: null,
      securityNote:
        'Ricevi questo messaggio perché hai partecipato a questo Thread su ClawAI. Puoi disattivare queste e-mail nelle impostazioni delle notifiche.',
    },
    [AuthEmailKind.THREAD_CHANGE_APPLIED]: {
      subject: 'Il tuo suggerimento è ora nel Thread',
      preheader: 'Il Thread è stato aggiornato con la tua idea.',
      heading: 'Il tuo suggerimento è stato applicato',
      intro: '«{value}» è stato aggiornato con la modifica che hai suggerito.',
      bodyLines: [
        'Grazie per aver aiutato a migliorarlo. Il tuo nome compare nella pagina del Thread.',
      ],
      actionLabel: 'Apri il Thread',
      fallbackNote: 'Se il pulsante non funziona, copi il seguente indirizzo nel Suo browser:',
      expiryNote: null,
      securityNote:
        'Ricevi questo messaggio perché hai partecipato a questo Thread su ClawAI. Puoi disattivare queste e-mail nelle impostazioni delle notifiche.',
    },
    [AuthEmailKind.THREAD_CHANGE_DECLINED]: {
      subject: 'Il tuo suggerimento non è stato usato',
      preheader: 'L’autore ha deciso di non applicarlo.',
      heading: 'Il tuo suggerimento è stato rifiutato',
      intro: 'L’autore di «{value}» ha deciso di non applicare la modifica che hai suggerito.',
      bodyLines: ['Puoi leggere l’eventuale risposta dell’autore in I miei suggerimenti.'],
      actionLabel: 'Vedi i miei suggerimenti',
      fallbackNote: 'Se il pulsante non funziona, copi il seguente indirizzo nel Suo browser:',
      expiryNote: null,
      securityNote:
        'Ricevi questo messaggio perché hai partecipato a questo Thread su ClawAI. Puoi disattivare queste e-mail nelle impostazioni delle notifiche.',
    },
    [AuthEmailKind.MCP_SERVER_APPROVED]: {
      subject: 'Il tuo server MCP è stato approvato',
      preheader: 'Ora puoi usarlo in chat.',
      heading: 'Il tuo server MCP è approvato',
      intro: 'Un amministratore ha approvato «{value}».',
      bodyLines: [
        'I suoi strumenti sono ora disponibili nelle tue chat. Puoi disattivarlo o cambiare i permessi dei suoi strumenti in qualsiasi momento dalla pagina dei server MCP.',
      ],
      actionLabel: 'Apri i miei server MCP',
      fallbackNote: 'Se il pulsante non funziona, copi il seguente indirizzo nel Suo browser:',
      expiryNote: null,
      securityNote:
        'Ricevi questo messaggio perché hai aggiunto un server MCP su ClawAI. Puoi disattivare queste e-mail nelle impostazioni delle notifiche.',
    },
    [AuthEmailKind.MCP_SERVER_REJECTED]: {
      subject: 'Il tuo server MCP non è stato approvato',
      preheader: 'Apri la pagina per vedere il motivo.',
      heading: 'Il tuo server MCP non è stato approvato',
      intro: 'Un amministratore non ha approvato «{value}».',
      bodyLines: [
        'Apri la pagina dei server MCP per vedere il motivo. Puoi rimuovere il server e aggiungerne uno corretto.',
      ],
      actionLabel: 'Apri i miei server MCP',
      fallbackNote: 'Se il pulsante non funziona, copi il seguente indirizzo nel Suo browser:',
      expiryNote: null,
      securityNote:
        'Ricevi questo messaggio perché hai aggiunto un server MCP su ClawAI. Puoi disattivare queste e-mail nelle impostazioni delle notifiche.',
    },
    [AuthEmailKind.HIGHLIGHTS_READY]: {
      subject: 'Le tue clip migliori sono pronte',
      preheader: 'Scaricale ora: vengono eliminate presto. Riaverle significa pagare di nuovo.',
      heading: 'Le tue clip migliori sono pronte',
      intro: 'Highlight Studio ha terminato il tuo lavoro.',
      bodyLines: [
        'Guarda l’anteprima delle clip, modifica titoli e tag e scarica tutto quello che vuoi tenere.',
        'Allo scadere del tempo per il download, clip, miniature, sottotitoli, titoli, descrizioni e tag vengono eliminati per sempre. Per riaverli devi avviare un nuovo lavoro e pagare di nuovo.',
      ],
      actionLabel: 'Apri le mie clip migliori',
      fallbackNote: 'Se il pulsante non funziona, copi il seguente indirizzo nel Suo browser:',
      expiryNote: 'Scaricale prima del {expiry}.',
      securityNote:
        'Ricevi questo messaggio perché hai avviato un lavoro in Highlight Studio su ClawAI. Puoi disattivare queste e-mail nelle impostazioni delle notifiche.',
    },
    [AuthEmailKind.HIGHLIGHTS_FAILED]: {
      subject: 'Il tuo lavoro non ha prodotto clip',
      preheader: 'Apri il lavoro per vedere cosa è successo.',
      heading: 'Nessuna clip creata',
      intro: 'Highlight Studio non è riuscito a creare clip dal tuo video.',
      bodyLines: [
        'Apri il lavoro per vedere il motivo. Puoi avviarne uno nuovo con un altro video o altre impostazioni.',
      ],
      actionLabel: 'Apri il lavoro',
      fallbackNote: 'Se il pulsante non funziona, copi il seguente indirizzo nel Suo browser:',
      expiryNote: null,
      securityNote:
        'Ricevi questo messaggio perché hai avviato un lavoro in Highlight Studio su ClawAI. Puoi disattivare queste e-mail nelle impostazioni delle notifiche.',
    },
    [AuthEmailKind.YOUTUBE_REAUTH_REQUIRED]: {
      subject: 'Ricollega il tuo canale YouTube',
      preheader: 'I caricamenti sono in pausa finché non lo ricolleghi.',
      heading: 'Il tuo canale YouTube va ricollegato',
      intro: 'ClawAI non riesce più ad accedere al tuo canale YouTube collegato.',
      bodyLines: [
        'I caricamenti in attesa per questo canale sono in pausa. Ricollegalo in Highlight Studio per continuare. Puoi comunque scaricare le tue clip.',
      ],
      actionLabel: 'Ricollega YouTube',
      fallbackNote: 'Se il pulsante non funziona, copi il seguente indirizzo nel Suo browser:',
      expiryNote: null,
      securityNote:
        'Ricevi questo messaggio perché hai collegato un canale YouTube a Highlight Studio su ClawAI. Puoi disattivare queste e-mail nelle impostazioni delle notifiche.',
    },
    [AuthEmailKind.DEEP_RESEARCH_NEEDS_ANSWER]: {
      subject: 'La tua ricerca approfondita ti aspetta',
      preheader:
        'Ha raggiunto il tuo limite di spesa. Aggiungi denaro o termina ora prima della scadenza.',
      heading: 'La tua ricerca approfondita ti aspetta',
      intro:
        'La ricerca approfondita che hai avviato ha raggiunto il limite di spesa che avevi fissato.',
      bodyLines: [
        'Aprila per aggiungere denaro e continuare, o per terminare ora. Se non rispondi entro la scadenza, scriviamo il rapporto con quanto trovato.',
      ],
      actionLabel: 'Rispondi ora',
      fallbackNote: 'Se il pulsante non funziona, copi il seguente indirizzo nel Suo browser:',
      expiryNote: null,
      securityNote:
        'Ricevi questo messaggio perché hai avviato una ricerca approfondita su ClawAI. Puoi disattivare queste e-mail nelle impostazioni delle notifiche.',
    },
    [AuthEmailKind.DEEP_RESEARCH_EXPIRING]: {
      subject: 'Il tuo rapporto di ricerca approfondita sarà eliminato a breve',
      preheader: 'Aprilo per salvarne una copia prima della data di eliminazione.',
      heading: 'Il tuo rapporto di ricerca approfondita sarà eliminato a breve',
      intro: 'Un tuo rapporto di ricerca approfondita è vicino alla data di eliminazione.',
      bodyLines: [
        'Aprilo per vedere la data e scaricarne una copia. Dopo quella data il rapporto e le sue fonti vengono eliminati per sempre.',
      ],
      actionLabel: 'Apri la mia ricerca',
      fallbackNote: 'Se il pulsante non funziona, copi il seguente indirizzo nel Suo browser:',
      expiryNote: null,
      securityNote:
        'Ricevi questo messaggio perché hai avviato una ricerca approfondita su ClawAI. Puoi disattivare queste e-mail nelle impostazioni delle notifiche.',
    },
    [AuthEmailKind.DEEP_RESEARCH_READY]: {
      subject: 'La tua ricerca approfondita è pronta',
      preheader: 'Apri Ricerca approfondita per vedere i risultati.',
      heading: 'La tua ricerca è pronta',
      intro: 'ClawAI ha terminato la ricerca approfondita che hai avviato.',
      bodyLines: ['Aprila per leggere i risultati e le fonti, oppure aggiungili a una chat.'],
      actionLabel: 'Apri la mia ricerca',
      fallbackNote: 'Se il pulsante non funziona, copi il seguente indirizzo nel Suo browser:',
      expiryNote: null,
      securityNote:
        'Ricevi questo messaggio perché hai avviato una ricerca approfondita su ClawAI. Puoi disattivare queste e-mail nelle impostazioni delle notifiche.',
    },
    [AuthEmailKind.DEEP_RESEARCH_FAILED]: {
      subject: 'La tua ricerca approfondita non è terminata',
      preheader: 'Apri Ricerca approfondita per vedere cosa è successo.',
      heading: 'La tua ricerca non è terminata',
      intro: 'La ricerca approfondita che hai avviato si è fermata prima della fine.',
      bodyLines: [
        'Aprila per vedere cosa è successo e cosa è stato raccolto. Puoi avviarne una nuova.',
      ],
      actionLabel: 'Apri la mia ricerca',
      fallbackNote: 'Se il pulsante non funziona, copi il seguente indirizzo nel Suo browser:',
      expiryNote: null,
      securityNote:
        'Ricevi questo messaggio perché hai avviato una ricerca approfondita su ClawAI. Puoi disattivare queste e-mail nelle impostazioni delle notifiche.',
    },
    [AuthEmailKind.SEARCH_PROVIDER_OUT_OF_CREDIT]: {
      subject: 'Un provider di ricerca ha esaurito il credito',
      preheader: 'Apri la schermata dei provider per rimuovere il segno.',
      heading: 'Un provider di ricerca ha esaurito il credito',
      intro:
        'Un provider di ricerca ha segnalato che il suo credito è esaurito, quindi ClawAI ha smesso di interrogarlo.',
      bodyLines: [
        'Gli altri provider continuano a rispondere. Ricarica l’account presso il fornitore, poi rimuovi il segno di credito esaurito nella schermata dei provider.',
      ],
      actionLabel: 'Apri i provider di ricerca',
      fallbackNote: 'Se il pulsante non funziona, copia il seguente indirizzo nel tuo browser:',
      expiryNote: null,
      securityNote:
        'Ricevi questo messaggio perché sei un amministratore su ClawAI. Puoi disattivare queste e-mail nelle impostazioni delle notifiche.',
    },
    [AuthEmailKind.HIGHLIGHT_SOURCE_FETCH_LIMITED]: {
      subject: 'Recupero video: limite mensile di esecuzioni raggiunto',
      preheader: 'Aggiorna il piano per riattivare i link di YouTube.',
      heading: 'Recupero video: limite mensile di esecuzioni raggiunto',
      intro:
        "Apify ha rifiutato il recupero a pagamento perché il piano dell'account ha raggiunto il limite mensile di esecuzioni.",
      bodyLines: [
        "Il recupero è in pausa fino a domani (UTC). Dopo l'aggiornamento del piano, premi Prova nella scheda di recupero Highlight per riprendere subito.",
      ],
      actionLabel: 'Apri le impostazioni Highlight',
      fallbackNote: 'Se il pulsante non funziona, copia il seguente indirizzo nel tuo browser:',
      expiryNote: null,
      securityNote:
        'Ricevi questo messaggio perché sei un amministratore su ClawAI. Puoi disattivare queste e-mail nelle impostazioni delle notifiche.',
    },
  },
};
