/**
 * A password given beside a lock verb with no label and no "with": "now lock it, 6161",
 * "واقفلهم 2468", "unlock it (open-77)", and the old one in "the old one is open-77".
 */

/** What is locked, or a word of the order itself: none of them is a value or a subject. */
export const LOCK_OBJECT_WORDS: ReadonlySet<string> = new Set([
  ...['it', 'this', 'that', 'them', 'these', 'those', 'both', 'all', 'the', 'one', 'ones', 'now'],
  ...['please', 'pls', 'again', 'too', 'also', 'result', 'and', 'my'],
  ...['ده', 'دي', 'دول', 'هذا', 'هذه', 'الكل', 'كلهم', 'كله', 'تاني', 'كمان', 'لو', 'سمحت'],
  ...['es', 'sie', 'ihn', 'das', 'die', 'den', 'beide', 'alle', 'alles', 'bitte', 'jetzt'],
  ...['lo', 'la', 'los', 'las', 'el', 'este', 'esto', 'esta', 'todo', 'todos', 'ahora'],
  ...['le', 'les', 'ce', 'cet', 'ça', 'ceci', 'tout', 'tous', 'maintenant', 'il', 'li', 'questo'],
  ...['tutto', 'tutti', 'ora', 'o', 'os', 'isto', 'tudo', 'agora', 'его', 'её', 'ее', 'их', 'это'],
  ...['все', 'всё', 'این', 'را', 'رو', 'همه', 'کن', 'इसे', 'इन्हें', 'इसको', 'सब', 'करो', 'दो'],
]);

// invariant(security): how far from its verb a value may stand; a parsing rule, not a tunable.
export const LOCK_VALUE_MAX_WORDS = 5;
// invariant(security): how many words an unquoted value like "abc 123" may have.
export const LOCK_PHRASE_MAX_WORDS = 3;

/** Letters and digits in one word ("open-77", "tr404"), or a number of three digits and more. */
export const BARE_VALUE_PATTERN =
  /^(?=.{3,99}$)(?:\d{3,}|(?=.*\d)(?=.*\p{L})(?=.{4})[\p{L}\p{N}_.!@#$%^&*+-]+)$/u;

/** A verb of cryptography talks about a method more often than about a password. */
export const CIPHER_VERB_PATTERN = /^(?:encrypt|verschlüssel|cifra|chiffr|criptograf|зашифр)/iu;

/** "the old one is X", "القديم هو X", "旧密码 X": the password the file has now. */
export const OLD_PASSWORD_PATTERN =
  // oxlint-disable-next-line security/detect-unsafe-regex -- a list of words with bounded gaps; hostile text is timed in bare-lock-value.utility.spec
  /(?<!\p{L})(?:(?:old|current|previous|alte[ns]?|bisherige[ns]?|actual|anterior|vieja|antigua|ancien(?:ne)?|actuel(?:le)?|vecchia|attuale|antiga|atual|стар\p{L}{1,3}|текущ\p{L}{1,3}|(?:ال)?قديم[ةه]?|(?:ال)?حالي[ةه]?|قبلی|पुराना|मौजूदा)(?:\s{1,5}(?:one|password|passwort|kennwort|contraseña|mot de passe|password|senha|пароль|باسورد|كلمة السر|رمز|पासवर्ड))?|旧密码|旧密碼|原密码|古いパスワード|元のパスワード|รหัสเดิม|รหัสเก่า)\s{0,5}(?:is|was|ist|war|es|era|est|était|è|é|هو|هي|كان|كانت|है|था|это|было|是|は|คือ|[:=-])?\s{0,5}([^\s,،;)]{3,99})/giu;
