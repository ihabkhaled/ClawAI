/* eslint-disable no-control-regex -- U+0001 is the separator `matchableText` puts between the two forms of a text. */
import { FILE_PARAMETERS } from './file-parameters';
import { KNOWN_CVE_PATHS } from './known-cve-paths.constants';
import type { RequestPart, SignatureFamily } from './signature.types';

/*
 * Every pattern reads lower-cased text and must stay linear: bound each repetition and never nest
 * one inside another. The spec times all of them against hostile input.
 */

const EVERY_PART: readonly RequestPart[] = ['path', 'query', 'referer', 'userAgent'];
/** A referer or user agent that names an internal address or an object key is not a request for it. */
const TARGET_ONLY: readonly RequestPart[] = ['path', 'query'];

/** A request that names one of these asks for a file of the server itself. */
export const SYSTEM_FILE_PATTERNS: readonly RegExp[] = [
  /\betc\/passwd\b/,
  /\betc\/shadow\b/,
  /\bproc\/self\/environ\b/,
  /\bwin\.ini\b/,
  /\/@fs\//,
];

/** A file-like parameter pointed straight at a file of the server. */
// eslint-disable-next-line security/detect-non-literal-regexp -- built from constants only.
const FILE_PARAMETER_READ = new RegExp(
  `[?&](?:${FILE_PARAMETERS.join('|')})=(?:file:/{1,3}|[a-z]:/|/)(?:etc/(?:hosts|group|issue|hostname)\\b|proc/(?:self|\\d{1,7})/[a-z]{1,10}|var/run/secrets/|root/|windows/|winnt/|home/[^&\\s]{0,60}/\\.ssh/)`,
);

/** Parameters whose value the server may fetch. OAuth `redirect_uri` is not one. */
const FETCHED_PARAMETERS =
  'url|uri|src|source|target|dest|proxy|fetch|image|img|link|feed|host|load|callback|webhook|webhook_url|callback_url|endpoint';
/** Hosts only the server can reach: loopback, private ranges, a numeric IP, a container name. */
const INTERNAL_HOSTS = [
  String.raw`localhost\b|127\.|0\.0\.0\.0|\[::|10\.\d|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.`,
  // Link-local (the metadata range) and Oracle's metadata address.
  String.raw`169\.254\.|192\.0\.0\.192`,
  // An address written as one number, as `0`, or with octal or hex parts (`0177.0.0.1`, `0x7f.0.0.1`).
  String.raw`\d{8,10}(?![\d.])|0x[0-9a-f]{8}\b|0(?=[/:?#&\u0001]|$)|0[0-7]{2,3}\.\d|0x[0-9a-f]{1,2}\.`,
  String.raw`host\.docker\.internal|kubernetes\.default`,
  // A container name has no dot, so `claw-ai.co` and `my-service.example.com` are not one.
  String.raw`(?:redis|postgres|mongo|mongodb|rabbitmq|ollama|clamav)(?::\d|/)`,
  String.raw`(?:(?:claw|pg)-[a-z0-9-]{1,40}|[a-z0-9-]{1,40}-service)(?=[/:&\u0001]|$)`,
].join('|');
/** `http://anything@127.0.0.1` goes to 127.0.0.1, so a user-info part is skipped over. */
// eslint-disable-next-line security/detect-non-literal-regexp -- built from constants only.
const INTERNAL_FETCH = new RegExp(
  `[?&](?:${FETCHED_PARAMETERS})=(?:https?|ftp|ldaps?|tftp)://(?:[^/?#&@\\s\\u0001]{0,80}@)?(?:${INTERNAL_HOSTS})`,
);
/** `//127.0.0.1` borrows the page's scheme; normalising folds the two slashes into one. */
const INTERNAL_FETCH_NO_SCHEME = new RegExp(
  `[?&](?:${FETCHED_PARAMETERS})=/{1,2}(?:127\\.\\d|169\\.254\\.\\d|192\\.168\\.\\d|0\\.0\\.0\\.0|localhost:\\d)`,
);

export const SIGNATURE_FAMILIES: readonly SignatureFamily[] = [
  {
    category: 'sqli',
    name: 'SQL-injection',
    parts: EVERY_PART,
    patterns: [
      // Only SQL glue between the two words: "union membership, how to select" is English.
      // eslint-disable-next-line security/detect-unsafe-regex -- every repetition is bounded; the spec times it.
      /\bunion(?:\s|\(|\)|\/\*[^*]{0,20}\*\/|all\b|distinct\b){1,12}select\b/,
      // MySQL runs what is inside a versioned comment.
      /\/\*!\d{0,6}\s{0,5}(?:union|select|order|and|or)\b/,
      // `or 1=1`, unless ordinary words go on after it ("or 1 = 1 pizza").
      /\bor\b\s{1,10}['"]?1['"]?\s{0,10}=\s{0,10}['"]?1(?!\d)(?!['"]?\s{1,10}(?!(?:and|or|union|limit|order)\b)[a-z])/,
      /\bor\s{1,10}(\d{1,6})\s{0,10}=\s{0,10}\1\s{0,10}(?:--|#|\/\*)/,
      // A quote closed to compare two equal strings: ' or 'a'='a
      /['"]\s{0,10}(?:or|and)\s{1,10}(['"])(\w{0,20})\1\s{0,10}=\s{0,10}\1\2/,
      // A value cut off by a quote and a comment: admin'--
      /=[\w@.]{0,40}'\s{0,3}(?:--|#)(?=[\s&\u0001-]|$)/,
      /\border\s{1,10}by\s{1,10}\d{1,4}\s{0,10}(?:--|#|\/\*)/,
      /(?:;|\|\||'|\bselect|\band|\bor)\s{0,10}pg_sleep\s{0,3}\(/,
      /\bwaitfor\s{1,10}delay\s{0,10}'/,
      /\b(?:extractvalue|updatexml)\s{0,3}\(\s{0,3}\w{1,10}\s{0,3},/,
      /\(\s{0,5}select\s{1,10}(?:@@\w{1,30}|(?:version|user|database|current_user|current_database)\s{0,3}\()/,
      /;\s{0,10}truncate\s{1,10}table\b/,
      /;\s{0,10}delete\s{1,10}from\s{1,10}[\w.`]{1,60}\s{0,10}(?:;|--|#|where\b|&|\u0001|$)/,
      /\bsleep\(\s{0,10}\d{1,10}\s{0,10}\)/,
      /'\s{0,10}(?:or|and)\s{0,10}'?1'?\s{0,10}=\s{0,10}'?1/,
      /;\s{0,10}drop\s{1,10}table/,
      /\bbenchmark\(/,
      /\bxp_cmdshell\b/,
    ],
    // "select a plan from the list" is English, so `select ... from` needs something SQL around it. The
    // spacing after `select` leaves a slug like /select-a-model-from-the-list alone.
    weakPatterns: [
      // `*` or a column list.
      // eslint-disable-next-line security/detect-unsafe-regex -- every repetition is bounded; the spec times it.
      /\bselect(?=[\s(*/])\s{0,10}(?:\*|[\w.]{1,40}(?:\s{0,5},\s{0,5}[\w.]{1,40}){1,10})\s{0,10}\bfrom\b/,
      // A comment, a quote, a function call or a server variable before `from`.
      /\bselect(?=[\s(*/])[\s\S]{0,40}?(?:\/\*|@@|\w\(|['"])[\s\S]{0,40}?\bfrom\b/,
      // What follows the table name: a clause, a terminator or a comment. An apostrophe inside a word is not one.
      /\bselect(?=[\s(*/])[\s\S]{0,40}?\bfrom\b(?:\s{0,10}(?:\/\*|\()|\s{1,10}[\w.`]{1,60}(?:\s{0,10}(?:;|--|\)|['"](?![a-z]))|\s{1,10}(?:where\b|union\b|limit\s{1,5}\d|(?:order|group)\s{1,5}by\b)))/,
      // The database's own tables.
      /\bselect(?=[\s(*/])[\s\S]{0,80}?\bfrom\s{1,10}(?:information_schema|pg_catalog|pg_shadow|pg_user|sqlite_master|mysql\.|sys\.)/,
      // Something closed or opened right before it.
      /[('";]\s{0,10}select(?=[\s(*/])[\s\S]{0,40}?\bfrom\b/,
    ],
  },
  {
    category: 'xss',
    name: 'XSS',
    parts: EVERY_PART,
    patterns: [
      /<script\b/,
      /<img\b[^<>]{0,200}onerror/,
      // Any tag with an event handler that runs something.
      /<[a-z]{1,15}\b[^<>]{0,200}[\s/'"]on(?:pageshow|toggle|focus|animationstart|pointerenter|begin|start)\s{0,5}=/,
      /<iframe\b[^<>]{0,200}\bsrcdoc\s{0,5}=/,
      /<(?:object|embed)\b[^<>]{0,200}\b(?:data|src)\s{0,5}=\s{0,5}['"]?data:text\/html/,
      // `<script` spelled as an HTML entity.
      /&#(?:0{0,5}60|x0{0,5}3c);?\s{0,3}(?:script|img|svg|iframe)\b/,
    ],
    weakPatterns: [
      // Code after the colon: "javascript: the good parts" is a book.
      /javascript:\s{0,5}(?:\/\/|[\w$.[\]'"]{0,60}\s{0,3}[(=`])/,
      /\bon(?:error|load|mouseover)\s{0,10}=/,
      /\bon(?:pageshow|toggle|focus)\s{0,10}=\s{0,10}['"]?[\w.]{1,40}[(`]/,
      /document\.cookie/,
    ],
  },
  {
    category: 'path-traversal',
    name: 'Path-traversal',
    parts: EVERY_PART,
    patterns: [
      // Three `../` in a row climbs further than any import a developer would search for.
      /(?:\.\.\/){3}/,
      // One `../` aimed at something worth stealing.
      /\.\.\/(?:\.(?:env|git|ssh|aws|kube|docker|npmrc|htaccess|htpasswd|bash_history)\b|(?:etc|proc|root|windows|winnt)\/|(?:boot\.ini|web\.config|wp-config|id_rsa)\b)/,
      // Encoded twice, or with the dots encoded: nothing ordinary writes it that way.
      /\.\.%(?:25){1,2}(?:2f|5c)/,
      /%(?:25){0,2}2e%(?:25){0,2}2e(?:\/|%(?:25){0,2}(?:2f|5c))/,
      /%c0%a[ef]|%c1%9c/,
      ...SYSTEM_FILE_PATTERNS,
      FILE_PARAMETER_READ,
      /[?&](?:file|filename|filepath|path)=[^&\s]{0,120}\bid_(?:rsa|ed25519|ecdsa)\b/,
    ],
    // Two or more `../`, next to each other or with names between them.
    outsideSearchPatterns: [/\.\.\/[!-~]{0,80}?\.\.\//],
    // A single `..%2f` is how a browser sends a search for "../docs", so it counts only in the path.
    // `..;/` is how a Java server is tricked into reading `../`.
    pathPatterns: [/\.\.%(?:2f|5c)/, /\.\.;\//],
  },
  {
    category: 'command-injection',
    name: 'Command-injection',
    parts: EVERY_PART,
    patterns: [
      /(?:;|\||&&)\s{0,5}(?:cat\s{1,5}\/|whoami\b|uname\s{1,5}-|(?:wget|curl)\s{1,5}(?:-|https?:)|nc\s{1,5}-|(?:ba)?sh\s{1,5}-[ci]|rm\s{1,5}-[rf]|ping\s{1,5}-[cn]|chmod\s{1,5}[0-7+])/,
      // `;id` only: a pipe-separated field list (`name|id|provider`) is ordinary.
      /;\s{0,5}id\s{0,5}(?:;|\||&|$)/,
      /(?:\$\(|`)\s{0,5}(?:id|whoami|uname|cat|wget|curl|sleep|ping)\b[^)`]{0,80}(?:\)|`)/,
      /\$\{ifs\}|\$ifs\$/,
      // A shell that is being run, not one a person mentions ("/bin/sh not found").
      /(?:[;|&`=]|\$\()\s{0,5}\/bin\/(?:ba|da|z)?sh\b/,
      /\/bin\/(?:ba|da|z)?sh\s{1,5}-[ci]\b/,
      /\d\s{0,3}\|\s{0,3}id\s{0,3}(?:;|&|\u0001|$)/,
      // A new line, then a command.
      /\n[ \t]{0,3}(?:(?:id|whoami)[ \t]{0,3}(?:;|&|\u0001|$)|cat[ \t]{1,5}\/|ls[ \t]{1,5}-[a-z]|uname[ \t]{1,5}-)/,
      /(?:;|\||&&)\s{0,5}(?:ls\s{1,5}-[al]{1,4}|sleep\s{1,5}\d{1,4})\s{0,3}(?:;|\||&|#|\u0001|$)/,
      /(?:;|\||&&)\s{0,5}(?:busybox\s{1,5}(?:nc|sh|wget|telnet)\b|(?:python[23]?|perl|ruby|php|node)\s{1,5}-[cer]\b)/,
      /\bbase64\s{1,5}(?:-d|--decode)\s{0,5}\|\s{0,5}(?:ba)?sh\b/,
      /=[\d.]{0,40};\s{0,3}env\s{0,3}(?:;|\||&|\u0001|$)/,
      /[?&](?:cmd|command|exec)=\s{0,3}(?:cat\s{1,5}\/|(?:id|whoami)(?:&|\u0001|$))/,
      // Shellshock.
      /\(\)\s{0,3}\{\s{0,3}:\s{0,3};\s{0,3}\}\s{0,3};/,
      // A single `&` with a space after it: a real parameter name never starts with one.
      /&\s{1,5}whoami\b(?!\s{0,3}=)/,
      // A program named by its full path, and brace expansion written to avoid spaces.
      /(?:;|\||&&|\$\()\s{0,5}\/(?:usr\/)?(?:local\/)?s?bin\/(?:id|whoami|cat|ls|uname|nc|ncat|wget|curl|env|ping|sleep|nslookup|python[23]?|perl)\b/,
      /(?:;|\||&&|\$\()\s{0,3}\{(?:cat|ls|curl|wget|bash|nc|ping|echo),[-/h$]/,
      /(?:;|\||&&)\s{0,5}ls\s{1,5}\//,
      // Calling out to a host the sender watches. The argument has to look like a host.
      // eslint-disable-next-line security/detect-unsafe-regex -- each round ends at a literal dot; bounded and timed.
      /(?:;|\||&&)\s{0,5}(?:nslookup\s{1,5}[\w-]{1,63}\.[a-z]|ping\s{1,5}\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}|(?:curl|wget)\s{1,5}(?:[\w-]{1,63}\.){1,6}[a-z]{2,20}(?![\w.-]))/,
      /\$\(\s{0,5}(?:echo|nslookup|dig|expr|printenv|hostname)\b[^)`]{0,80}\)/,
      /`\s{0,5}(?:nslookup|dig)\s{1,5}[\w-]{1,63}\.[^`]{0,80}`/,
      // A reverse shell through bash's network device.
      /\/dev\/(?:tcp|udp)\/[\w.-]{1,80}\/\d{1,5}/,
      // Windows.
      /[;|&]\s{0,5}type\s{1,5}[a-z]:\//,
      /[;|&]\s{0,5}(?:powershell(?:\.exe)?\s{1,5}-(?:e|ec|enc|encodedcommand|nop|noprofile|w|windowstyle|c|command)\b|cmd(?:\.exe)?\s{1,5}\/[ck]\b)/,
    ],
    pathPatterns: [/\/bin\/(?:ba|da|z)?sh\b/],
  },
  {
    category: 'ssrf',
    name: 'SSRF',
    parts: TARGET_ONLY,
    patterns: [
      // Cloud metadata services, including the decimal and hex spellings of 169.254.169.254.
      /\b169\.254\.169\.254\b|\b169\.254\.170\.2\b|\b100\.100\.100\.200\b|fd00:ec2::254/,
      /metadata\.google\.internal|\/latest\/meta-data\b|\/computemetadata\/v1/,
      /:\/\/(?:2852039166|0xa9fea9fe)\b/,
      /\b(?:gopher|dict):\/\//,
      /\bfile:\/\/\//,
      // Java's own ways of fetching.
      /\bjar:(?:https?|file|ftp):|\bnetdoc:\//,
      // An internal host, only in a parameter that names something to fetch.
      INTERNAL_FETCH,
      INTERNAL_FETCH_NO_SCHEME,
    ],
  },
  {
    category: 'jndi',
    name: 'JNDI/Log4Shell',
    parts: EVERY_PART,
    patterns: [
      /\$\{\s{0,5}jndi\s{0,5}:/,
      // The usual ways of hiding the word `jndi`.
      /\$\{\s{0,5}(?:lower|upper)\s{0,5}:/,
      // A one-letter default, or a nested lookup. `${VAR:-default}` is shell.
      /\$\{[^{}$]{0,20}:-(?:[a-z$:/]\}|\$\{)/,
      /\$\{\$\{/,
      // Text4Shell: the same trick through Apache Commons Text lookups.
      /\$\{\s{0,3}(?:script:(?:javascript|js|groovy|jexl):|dns:(?:address|name|canonical-name)[|:]|url:utf-8:)/,
    ],
  },
  {
    category: 'template-injection',
    name: 'Template-injection',
    parts: EVERY_PART,
    patterns: [
      /(?:\{\{|\$\{|#\{|\*\{|%\{|<%=|@\()\s{0,5}\d{1,6}\s{0,5}\*\s{0,5}'?\d{1,6}/,
      /\{\{[^{}]{0,80}(?:__class__|__globals__|__builtins__|constructor\.constructor|request\.application|self\._)/,
      /__class__\.__(?:mro|base|bases|subclasses)__/,
      /freemarker\.template\.utility|java\.lang\.runtime/,
      // Spring4Shell.
      /\bclass\.module\.classloader\b/,
      // Jinja and Twig: the framework's own objects, the `attr` filter and statement blocks.
      /\{\{\s{0,5}(?:config|self)\s{0,5}\}\}/,
      /\{\{\s{0,5}(?:config\.(?:items|from_object|from_pyfile)\s{0,3}\(|self\.__)/,
      /\{[{%][^{}]{0,80}\|\s{0,3}attr\s{0,3}\(/,
      /\{%-?\s{0,5}(?:import\s{1,5}(?:os|sys|subprocess)\b|debug\s{0,5}-?%\})/,
      /\.constructor\s{0,3}\(\s{0,3}['"]return\b/,
      // Spring expressions and Struts OGNL.
      /\bt\(\s{0,3}java\.lang\.\w{1,30}\s{0,3}\)/,
      /@ognl\.ognlcontext@|#_memberaccess\b|@java\.lang\.\w{1,30}@/,
      // ERB, Smarty and Velocity.
      /<%=?\s{0,5}(?:system|exec|eval|io\.popen|file\.(?:open|read))\s{0,3}\(/,
      /\{\s{0,3}(?:system|passthru|shell_exec)\s{0,3}\(\s{0,3}['"]/,
      /\{\$smarty\.(?:version|server|env|get|template|const)\b/,
      /#set\s{0,3}\(\s{0,3}\$\w{1,30}\s{0,3}=/,
    ],
  },
  {
    category: 'php-wrapper',
    name: 'PHP wrapper/remote-include',
    parts: TARGET_ONLY,
    patterns: [
      /\bphp:\/\/(?:filter|input|fd|memory|temp|stdin|stdout|stderr|output)/,
      /\b(?:phar|expect|zlib|compress\.zlib|ssh2\.[a-z]{1,10}|zip|rar|glob|ogg):\/\//,
      // A `data:` address given to a parameter PHP includes, or carrying base64 that starts `<?ph`.
      /[?&](?:include|inc|file|page|template|require|module)=data:/,
      /\bdata:[\w/+.-]{0,40};base64,pd9wah/,
      // PHP code that runs something or reads the request. `<?php echo $title ?>` does neither.
      /<\?(?:php\b|=)[\s\S]{0,40}?(?:\b(?:system|exec|passthru|shell_exec|eval|assert|phpinfo|popen|proc_open)\s{0,3}\(|`|\$_(?:get|post|request|cookie)\b)/,
      // eslint-disable-next-line security/detect-unsafe-regex -- one optional group, every repetition bounded; timed.
      /\b(?:system|exec|passthru|shell_exec|eval|assert)\s{0,3}\(\s{0,3}(?:base64_decode\s{0,3}\(\s{0,3})?\$_(?:get|post|request|cookie)\b/,
      /\bdata:\/\/text\/plain/,
      /\b(?:allow_url_include|auto_prepend_file)\s{0,5}=/,
      // A parameter that PHP code includes, pointed at a remote script.
      /[?&](?:include|inc|file|page|template|require|module)=(?:https?|ftp):\/\/[^&\s]{1,200}\.(?:php|txt|phtml)\b/,
    ],
  },
  {
    category: 'nosql',
    name: 'NoSQL-injection',
    parts: TARGET_ONLY,
    patterns: [
      /\[\$(?:ne|eq|gt|gte|lt|lte|in|nin|regex|where|exists|or|and|not|nor|all|expr|elemmatch|type|size|mod|function|accumulator|jsonschema)\]/,
      /[{,]\s{0,5}["']?\$(?:ne|eq|gt|gte|lt|lte|in|nin|regex|where|exists|or|and|nor|not|expr|function|accumulator|elemmatch)["']?\s{0,5}:/,
      // `$where` runs JavaScript. A plain comparison in it is how some public APIs filter.
      /[?&]\$where=[^&\u0001]{0,60}(?:this\.|function\s{0,3}\(|sleep\s{0,3}\()/,
      // The same JavaScript reached by closing a quote.
      /'\s{0,5}\|\|\s{0,5}(?:'?1'?\s{0,3}={2,3}\s{0,3}'?1|this\.\w{1,40}\.match\s{0,3}\()/,
      /';\s{0,5}return\s{1,5}(?:true|1)\s{0,3};/,
    ],
  },
  {
    category: 'crlf',
    name: 'CRLF/header-injection',
    parts: TARGET_ONLY,
    patterns: [
      /[\r\n]\s{0,5}(?:set-cookie|location|content-length|content-type|content-disposition|content-security-policy|transfer-encoding|refresh|www-authenticate|bcc|access-control-allow-[a-z]{1,15})\s{0,3}:/,
      // Invented headers a tool sends to prove the point. "X-Men:" in a message body is not one.
      /[\r\n]\s{0,5}x-(?:forwarded|injected|custom|accel|xss|frame|content|real|original|redirect|host|crlf|header)[a-z0-9-]{0,40}\s{0,3}:/,
      /[\r\n]\s{0,5}http\/1\.[01]\s{1,3}\d{3}/,
      // An empty line ends the headers: what follows becomes the page.
      /\r\n\r\n\s{0,5}<(?:html|script|!doctype)\b/,
      // Two characters whose low byte is CR or LF, which a careless server keeps.
      /%e5%98%8[ad](?:%e5%98%8[ad])?(?:set-cookie|location|content-)/,
    ],
  },
  {
    category: 'prototype-pollution',
    name: 'Prototype-pollution',
    parts: TARGET_ONLY,
    patterns: [
      /__proto__\s{0,3}(?:\[|\]|\.[a-z_$]|=|["']\s{0,3}[:\]])/,
      /\bconstructor(?:\]\[|\[|\.)["']?prototype\b/,
      // The same two keys as nested JSON.
      /["']constructor["']\s{0,3}:\s{0,3}\{\s{0,3}["']prototype["']\s{0,3}:/,
    ],
  },
  {
    category: 'known-cve',
    name: 'Known-CVE path',
    parts: ['path'],
    patterns: KNOWN_CVE_PATHS.map((entry) => entry.pattern),
  },
];
