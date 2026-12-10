/**
 * The `$claw_scanner_probe` map of `infra/nginx/nginx.conf`, which nginx answers with its own 404.
 * `__tests__/scanner-probe.spec.ts` reads the nginx file and fails when the two differ, so change
 * nginx first and then this list.
 */
export const SCANNER_PROBE_PATTERNS: readonly string[] = [
  String.raw`^[^?]*(?:\.\.|%2e%2e|%252e)(?:/|%2f|%5c|%252f)`,
  String.raw`^[^?]*\?.*(?:(?:\.|%2e){2}(?:/|%2f|%5c)){2}`,
  String.raw`^[^?]*\?.*(?:%2e(?:\.|%2e)|\.%2e)(?:/|%2f|%5c)`,
  String.raw`^[^?]*\?.*(?:%252e(?:%252e|\.)|\.%252e)(?:/|%2f|%5c|%252f)`,
  String.raw`^[^?]*\?.*\.\.(?:/|%2f|%5c)+(?:etc(?:/|%2f|%5c)+(?:passwd|shadow)|proc(?:/|%2f|%5c)+self)`,
  String.raw`^[^?]*/(?:\.|%2e)(?!well-known(?:/|\?|$))`,
  String.raw`^[^?]*(?:\.(?:php[0-9]?|phtml|asp|aspx|jsp|jspx|cgi)(?:/|\?|$)|/(?:wp-admin|wp-login|wp-content|wp-includes|wp-json|xmlrpc|phpmyadmin(?:[-_]?[0-9][^/?]*)?|actuator|cgi-bin|server-status|server-info|vendor/phpunit|boaform|HNAP1)(?![\w-])|/(?:@id/__vite|@fs/)|/pma(?:/|\?|$))`,
  String.raw`^/(?!api/|_next/)[^?]*\.(?:sql|sqlite3?|db|bak|backup|old|orig|swp|save|log|ini|conf|cfg|toml|ya?ml|pem|key|p12|pfx|tar|tgz|zip|rar|7z|tar\.gz|sql\.gz)(?:\?|$)`,
  String.raw`^/(?!api/|_next/)(?:[^?]*/)?(?:docker-compose[^/?]*\.(?:ya?ml|env)(?:[.~_%;][^/?]*)?|dockerfile|package(?:-lock)?\.json|composer\.(?:json|lock)|yarn\.lock|pnpm-lock\.yaml|tsconfig[^/?]*\.json|appsettings[^/?]*\.json|config\.json|credentials\.json|secrets?\.json|serviceaccount[^/?]*\.json|firebase\.json|web\.config|crossdomain\.xml|swagger[^/?]*\.(?:json|ya?ml)|swagger-ui(?:[^/?]*\.[a-z0-9]+)?|swagger-resources|openapi\.(?:json|ya?ml)|v2/api-docs|phpinfo[0-9]*(?:\.[^/?]*)?)(?:\?|$|/)`,
];

/** nginx matches at most this much of a request line before refusing it outright. */
export const SCANNER_PROBE_MAX_LENGTH = 8_192;
