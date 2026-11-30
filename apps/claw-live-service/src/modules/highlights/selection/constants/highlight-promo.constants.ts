// Sentences that sell or sign off: an outro, a sponsor read, a request to subscribe, follow or visit.
// They are never part of a highlight. The judges are asked to refuse these too; this list is the part
// that does not depend on a model. Every repeat is bounded and no group is nested.

/** Near the end of a video, such a sentence starts the outro: nothing after it is a highlight. */
export const HIGHLIGHT_OUTRO_MIN_WINDOW_MS = 60_000;
export const HIGHLIGHT_OUTRO_MAX_WINDOW_MS = 300_000;
export const HIGHLIGHT_OUTRO_WINDOW_SHARE = 0.15;
export const HIGHLIGHT_PROMO_LINE_MAX_CHARS = 600;

export const HIGHLIGHT_PROMO_PATTERNS: readonly RegExp[] = [
  /\b(?:like|please|and|don'?t forget to|make sure to|remember to) (?:and )?subscribe\b/iu,
  /\bsubscribe (?:to (?:our|my|the|this) (?:channel|newsletter|podcast|page)|for more\b)/iu,
  /\bsubscribe (?:now|today|below)\b/iu,
  /\bthank(?:s| you)(?: so much| very much)? for (?:watching|tuning in|listening)\b/iu,
  /\bsee you (?:next time|in the next (?:video|one|episode))\b/iu,
  /\b(?:sponsored by|brought to you by|today'?s sponsor)\b/iu,
  /\blinks? (?:is |are )?(?:down )?in the (?:description|bio)\b/iu,
  /\b(?:follow|visit) us (?:on|at)\b/iu,
  /^(?:and )?for (?:even )?more\b(?!\s+than\b)[^.?!]{0,80}\b(?:visit|stay tuned|go to|check out|subscribe|follow|science|news|stories|videos|information)\b/iu,
  /^(?:and )?(?:so )?(?:please )?(?:visit|go to|head (?:over )?to)\b[^?!]{0,80}\.(?:gov|com|org|net|tv|io)\b/iu,
  /suscr[ií]b(?:ete|anse|ase)|gracias por ver\b/iu,
  /abonn(?:e|ez)[- ](?:toi|vous)|merci d['’]avoir regard/iu,
  /abonniert (?:den|unseren|meinen) kanal|danke f(?:ü|u)rs zuschauen/iu,
  /inscreva-se|obrigad[oa] por assistir/iu,
  /iscri(?:viti|vetevi) al canale|grazie per la visione/iu,
  /подписывайтесь на (?:наш )?канал|спасибо за просмотр/iu,
  /اشتركوا? (?:في |ب)(?:ال)?قناة|شكر(?:ا|اً) (?:على|لكم على) (?:حسن )?(?:ال)?مشاهدة|شكر(?:ا|اً) لمتابعتكم/u,
  /کانال(?: ما)? را (?:دنبال|سابسکرایب) کنید/u,
  /सब्सक्राइब (?:करें|कीजिए|करना)/u,
  /チャンネル登録/u,
  /订阅(?:我们的|我的)?(?:频道|账号)|感谢(?:您的)?(?:观看|收看)/u,
  /กดติดตาม/u,
];
