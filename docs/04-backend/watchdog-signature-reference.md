# Security Watchdog: attack signature reference

What the log watcher recognises in one nginx access-log line, and what it deliberately does not.
Code: `apps/claw-security-watchdog/src/watchers/log/detectors/attack-signature.detector.ts` and
`src/watchers/log/signatures/`. What each alert kind means and what to do about it:
[detector catalog](watchdog-detector-catalog.md).

**Who reads it:** a developer changing a signature, and an operator asking why a request was or was not flagged.

## What is read

The path, the query, the referer and the user agent. Each is matched twice: as typed (lower-cased) and
normalised.

Normalising: lower-case; decode `%xx`, IIS `%uxxxx` and nginx's own `\xHH` log escapes up to **3 rounds**;
decode JSON escapes of ASCII (`\u0024`); turn the overlong UTF-8 and full-width spellings of `.`, `/` and `\`
(and `%u2215`, `%u2216`) into those characters; read `+` as a space in the
query only; drop NUL bytes; turn `\` into `/`; collapse repeated slashes (the `//` of `scheme://` stays).
Only the first 16,384 characters of each part are read. Anything encoded more than 3 deep is matched as it
stands after the third round.

## Families

| Category              | Looked for in | Matches                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Deliberately does not match                                                                                                                                   |
| --------------------- | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sqli`                | all four      | `union select` (only SQL glue between the words), versioned comments `/*!...`, `or 1=1`, `or 2=2--`, `' or 'a'='a`, `admin'--`, `order by n--`, `sleep(n)`, `pg_sleep` after `;` or `\|\|`, `waitfor delay`, `extractvalue(`, `(select version())`, `benchmark(`, `; drop` / `truncate` / `delete from`, `xp_cmdshell`; weak: `select ... from` with SQL around it                                                                                                                                                                                                                                                                     | "union membership, how to select"; `/threads/sql-union-vs-select-explained`; "or 1 = 1 pizza"; "select a plan from the list"                                  |
| `xss`                 | all four      | `<script` (also as `&#60;script`), `<img ... onerror`, any tag with `onpageshow` / `ontoggle` / `onfocus` and similar, `<iframe srcdoc=`, `<object data=data:text/html`; weak: `javascript:` followed by code, `onerror=` / `onload=` / `onmouseover=`, `onfocus=alert(`, `document.cookie`                                                                                                                                                                                                                                                                                                                                            | "javascript: the good parts"; `version=`                                                                                                                      |
| `path-traversal`      | all four      | three `../`; two outside a search box; one `../` before a sensitive target; `..%2f` and `..;/` in the path; double-encoded, encoded-dot and overlong forms; `/etc/passwd`, `/etc/shadow`, `/proc/self/environ`, `win.ini`, `/@fs/`; a file-like parameter pointed at `/etc/hosts`, `/proc/...`, `/root/`, `windows/`, a mounted secret or `id_rsa`                                                                                                                                                                                                                                                                                     | `v1..v2`, `...`, a single `../` outside the path, an import path in a search (`?q=../../utils/helpers`)                                                       |
| `command-injection`   | all four      | `;`, `\|` or `&&` followed by a shell command (also `sleep n`, `ls -la`, `busybox`, `python -c`), `1.2.3.4\|id`, a new line then a command, `;env`, `base64 -d \| sh`, `cmd=cat /...`, `$(id)` and backticks, `${IFS}`, a shell being run (`;/bin/sh`, `/bin/sh -c`, or `/bin/sh` in the path), Shellshock; a single `&` then a space and `whoami`; a program by full path (`;/usr/bin/id`) or brace form (`;{cat,/x}`); `;ls /`; a call-out to a host (`;nslookup a.b`, `;ping 1.2.3.4`, `;curl a.b`, `$(nslookup ...)`); `$(echo ...)`; `/dev/tcp/host/port`; Windows `type c:\`, `powershell -enc`, `cmd /c` after `;`, `\|` or `&` | a pipe-separated list, `&id=5`, "docker /bin/sh not found", `#!/bin/bash`, "curl and wget" after a semicolon, `fields=name\|dig\|ping`, a search for `cmd /c` |
| `ssrf`                | path, query   | cloud metadata addresses and names, `gopher://`, `dict://`, `file:///`, an internal host (loopback, private ranges, a numeric or hex IP, a container name such as `redis:`) in a `url=`, `callback=` or `webhook=` parameter; an internal host also as link-local, `0`, octal or hex parts, behind `user@`, as `//127.0.0.1`, a dotless `claw-*`, `pg-*` or `*-service` name, `host.docker.internal`, `kubernetes.default`, or with `ldap://` / `tftp://`; `jar:` and `netdoc:`                                                                                                                                                        | `redirect_uri=http://127.0.0.1:...` (native OAuth callbacks), `callbackUrl=`, any referer, a public `url=`, `claw-ai.co`, `my-service.example.com`            |
| `jndi`                | all four      | `${jndi:`, and the usual ways of hiding it (`${lower:`, `${upper:`, `${::-j}`, nested `${${`); Text4Shell `${script:javascript:`, `${dns:address\|`, `${url:UTF-8:`                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `${price}`, shell `${VAR:-default}`, the word "jndi", `${url}`, `${env:PATH}`                                                                                 |
| `template-injection`  | all four      | arithmetic probes (`{{7*7}}`, `${7*7}`), `__class__.__mro__`, Java runtime class names, Spring4Shell `class.module.classLoader`; `*{7*7}`, `%{7*7}`, `@(7*7)`, `{{config}}`, `{{self}}`, `config.items()`, the `\|attr(` filter, `{% import os %}`, `.constructor('return`, `T(java.lang.X)`, OGNL, ERB `<%= system(`, `{system('`, `{$smarty.`, Velocity `#set($x=`                                                                                                                                                                                                                                                                   | `{{name}}`, `7*7` without template brackets, `{{config.name}}`, `{% for item in items %}`, `%{count}`                                                         |
| `php-wrapper`         | path, query   | `php://filter` / `input`, `phar://`, `expect://`, `data://text/plain`, `allow_url_include=`, a remote `.php` / `.txt` in an include-like parameter; `php://stdin` and the other streams, `zip://`, `rar://`, `glob://`, `ogg://`, `data:` in an include-like parameter or carrying base64 PHP, `<?php` or `<?=` that runs something or reads the request, `eval($_POST`                                                                                                                                                                                                                                                                | `page=3`, a remote URL that is not a script, `<?php echo $title ?>`, a `data:image` value in a search                                                         |
| `nosql`               | path, query   | operator keys: `name[$ne]=`, `{"$where": ...}`; more operators (`$or`, `$in`, `$eq`, `$nor`, `$expr`, `$function` and others), `$where=` with `this.` or a function, quote-break JavaScript (`' \|\| '1'=='1`, `';return true;`)                                                                                                                                                                                                                                                                                                                                                                                                       | `filter[name]=`, a `$` in a price, OData `$filter=`, `$where=price>10`                                                                                        |
| `crlf`                | path, query   | a decoded line break followed by a header name and `:`, or by `HTTP/1.1 200`; also `Bcc`, `Access-Control-Allow-*`, `Content-Security-Policy` and invented `X-...` headers, an empty line followed by `<html>`, the `%E5%98%8D` look-alike of CR/LF                                                                                                                                                                                                                                                                                                                                                                                    | multi-line text in a parameter, "X-Men:" in a message body                                                                                                    |
| `prototype-pollution` | path, query   | `__proto__[`, `__proto__.x`, `__proto__=`, `constructor[prototype]`; `["__proto__"]`, nested JSON `"constructor":{"prototype":`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | a page or search about prototypes                                                                                                                             |
| `known-cve`           | path          | the paths in `known-cve-paths.constants.ts` (table below)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | anything this application serves                                                                                                                              |

## Weak patterns and severity

Each entry in `evidence.matches` says the family, the **part** that matched, the pattern, and whether it is
`weak` (it also fits ordinary text). A weak match outside the path is reported but never counts toward
`confirmed-threat`.

- Answered with no content (refused at the edge, rate-limited, refused, not found, redirected): `suspicious`.
- Otherwise, two or more counted families: `confirmed-threat`; one: `suspicious`.
- Path traversal or a system file in the path, or a **file-like parameter whose value is a server path**
  (`path=`, `file=`, `url=` and the others in `signatures/file-parameters.ts`), **served**: kind
  `attack-served`, `confirmed-threat`. A search box (`q=`, `search=`) that mentions `/etc/passwd` is only an
  `attack-signature`. The newer families do not raise this kind.

## Which matches mark the address

An address is remembered as an attacker (so its next sign-in or admin request is critical) only when the
finding is `confirmed-threat`, or has a strong match in the **path**, or nginx refused it at the edge with a
strong match. A weak match, or text only in the query of an answered request, is reported and forgotten.

## Response size

A served SQL or script injection carries `evidence.responseSize: { bytes, usualBytes, samples, larger, note }`.
The usual size is the median of the last 20 ordinary 200 answers of the same method and path (at least 5, kept
in memory, at most 2,000 paths, empty after a restart). `larger` means at least twice and 1 KiB more; the
summary then says so.

## Scanner tag

A user agent of a known tool (sqlmap, Nikto, Nmap, masscan, ZGrab, Nuclei, Gobuster, DirBuster,
feroxbuster, ffuf, WPScan, Acunetix, Nessus, OpenVAS, Netsparker, Censys, Expanse, LeakIX) adds
`evidence.scanner`. It never lowers a severity or hides a finding. A scanner user agent on its own is not
a finding.

An address inside a research scanner's published ranges adds `evidence.researchScanner` to every web finding,
and the `known-scanner` tag to its address profile. Only Censys is listed
([their page](https://docs.censys.com/docs/opt-out-of-data-collection), read 2026-12-10); the list is in
`src/ip-intel/research-scanners.ts` and nothing is looked up at run time.

## Probe families

`evidence.probeFamily: { id, name, cves }` names the probe set; the first matching rule wins.

| id                      | Probe                                    | CVE                                            |
| ----------------------- | ---------------------------------------- | ---------------------------------------------- |
| `phpunit-eval-stdin`    | PHPUnit `eval-stdin.php`                 | CVE-2017-9841                                  |
| `apache-path-traversal` | Apache 2.4.49 `/cgi-bin/.%2e/`           | CVE-2021-41773, CVE-2021-42013                 |
| `laravel-ignition`      | `/_ignition/execute-solution`            | CVE-2021-3129                                  |
| `spring-cloud-gateway`  | `/actuator/gateway/routes`               | CVE-2022-22947                                 |
| `f5-icontrol-rest`      | `/mgmt/tm/util/bash`                     | CVE-2022-1388                                  |
| `gpon-router`           | `/GponForm/diag_Form`                    | CVE-2018-10561, CVE-2018-10562                 |
| `wp-file-manager`       | File Manager `connector.minimal.php`     | CVE-2020-25213                                 |
| `exchange-proxyshell`   | `/autodiscover/autodiscover.json`        | CVE-2021-34473                                 |
| `vite-fs-read`          | `/@fs/`                                  | CVE-2025-30208, CVE-2025-31125, CVE-2025-31486 |
| `env-file-hunt`         | `/.env` and variants                     | none                                           |
| `wordpress`             | `wp-login.php`, `wp-admin`, `xmlrpc.php` | none                                           |
| `spring-actuator`       | `/actuator`                              | none                                           |
| `generic-lfi`           | traversal or a system file               | none                                           |

The tag is attached to a signature finding. A request that only fits a probe family and matches no
signature family (a plain `/.env` or `/wp-login.php`) is **not** a signature finding; a served secret file
is still reported by `probe-succeeded`.

To add a probe: add a rule to `probe-family.ts`, or to `known-cve-paths.constants.ts` when a CVE id is
certain (that also makes it a signature), and a line to the table test in
`detectors/__tests__/attack-signature.detector.spec.ts`. Every pattern must be linear; the specs time them. A new
signature also gets its near-misses (`detectors/__tests__/signature-gaps.spec.ts`, `src/__corpus__/`).

## What this watcher cannot see

Over HTTP/2 nginx rejects some requests (a path that climbs above the root) and logs the request line as
`"-"` with status 400, so **the path is not in the log** and no signature can match it. Three such lines
from one address within 10 minutes raise one `method-anomaly`; a single one, a 408, or a 400 that sent no
bytes (a closed connection) raises nothing.

**Request bodies are not logged, so an attack sent in a POST body is invisible here.** The same is true of
cookies and of every header except `Referer` and `User-Agent` (a Log4Shell string in `X-Api-Version` is not
seen). A match is evidence of what was asked, not of what the application did with it.

What would close the gap, none of it built:

- the services reporting rejected input (validation failures, with the field name and a redacted sample) as
  events the watchdog reads;
- a web application firewall at the edge that inspects bodies and headers and logs its verdict;
- logging selected headers in the access log. Logging whole bodies is not recommended: they carry
  passwords, tokens and users' private content.
