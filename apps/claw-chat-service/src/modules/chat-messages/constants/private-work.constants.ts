/** Another Latin letter or digit: scripts written without spaces may touch a name on either side. */
export const PRIVATE_NAME_NEIGHBOUR = /[\p{Script=Latin}\p{N}]/u;

/**
 * What makes AUTO research stay off the web for a user with a connected app: words that point at the user's OWN work,
 * where a private repository or project name is likely. Deliberately narrower than `platform-first.constants` (which
 * decides file work): "release", "tag", "issue" or "problem" alone are everyday words, and a question with them must
 * still be researched.
 */

/** Words about a repository. Enough alone. Latin ones count only as whole words ("committee" is not "commit"). */
export const PRIVATE_REPOSITORY_PATTERNS: readonly RegExp[] = [
  /(?<![\p{L}\p{N}])(?:repos?|repositor(?:y|ies)|repositorios?|repositórios?|dépôts?|commits?|committed|pull requests?)(?![\p{L}\p{N}])/iu,
  /مستودع|ريبو|كوميت|طلب سحب|репозитор|коммит|仓库|倉庫|拉取请求|リポジトリ|コミット|プルリクエスト|저장소|커밋|रेपो|कमिट/u,
];

/**
 * An object of an app (issue, ticket, branch ...) counts only when the message says it is the user's own, or names
 * one by number or key.
 */
export const PRIVATE_OBJECT_PATTERNS: readonly RegExp[] = [
  /(?<![\p{L}\p{N}])(?:my|our|mi|mis|nuestr[oa]s?|mon|ma|mes|notre|nos|meus?|minha|nosso|mio|mia|miei|mein[enmr]{0,2}|unser[enmr]{0,2}|benim)\s[\p{L}\s-]{0,24}?(?<![\p{L}])(?:issues?|tickets?|releases?|tags?|workflows?|pipelines?|branch(?:es)?|ramas?|branche|ramo|zweig|incidencias?)(?![\p{L}\p{N}])/iu,
  /(?<![\p{L}])(?:мо[йяеию]|моем|моих|наш(?:а|е|и|у|ей|их)?)\s[\p{L}\s]{0,24}?(?<![\p{L}])(?:тикет|ветк|проблем)/iu,
  /(?:我的|我们的|私の|내\s).{0,6}(?:分支|问题|工单|ブランチ|課題|イシュー|브랜치|이슈)/u,
  /(?:मेरा|मेरी|मेरे|हमार[ाीे]).{0,8}(?:ब्रांच|इश्यू)/u,
  /تذكرتي|تذاكري|مشكلتي|مشاكلي|فرعنا|تذكرتنا/u,
  /(?<![\p{L}])(?:issues?|tickets?|pull|PR)\s*(?:#\d+|[A-Z][A-Z0-9]+-\d+)/iu,
];
