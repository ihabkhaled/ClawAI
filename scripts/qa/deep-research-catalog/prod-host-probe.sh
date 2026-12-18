#!/bin/bash
# Read-only probe of public home pages FROM THE PRODUCTION HOST (second vantage point, 2026-12-18).
# Does only: dig (apex and www at 1.1.1.1 and 8.8.8.8), one robots.txt GET and one home-page GET per domain, bot name
# ClawAI-ResearchBot/1.0, at most 4 domains at once, 15 s timeouts. It writes no file and touches no service on the host.
# Run:  { cat prod-host-probe.sh; echo "xargs -P4 -I{} bash -c 'one {}' <<'LIST'"; cat domains.txt; echo LIST; } | ssh ClawAI 'bash -s' > out.tsv
# Output, one record per domain: domain, dns=<CF apex>/<CF www>/<G apex>/<G www> a=<apex A count> w=<www A count>,
# robots=<status|disallow|junk>, http=<status> curlx=<curl exit> final=<host after redirects>, title=<first 90 chars>.
# A name is dead only when all four DNS answers are NXDOMAIN (SERVFAIL is not NXDOMAIN). Never print or store page text.
one(){
d="$1"; UA='ClawAI-ResearchBot/1.0'
dns(){ dig +time=3 +tries=1 @"$1" "$2" A +noall +comments 2>/dev/null | grep -o 'status: [A-Z]*' | head -1 | cut -d' ' -f2; }
dans(){ dig +time=3 +tries=1 @"$1" "$2" A +short 2>/dev/null | grep -c '^[0-9]'; }
ca=$(dns 1.1.1.1 $d); cw=$(dns 1.1.1.1 www.$d); ga=$(dns 8.8.8.8 $d); gw=$(dns 8.8.8.8 www.$d)
na=$(dans 1.1.1.1 $d); nw=$(dans 1.1.1.1 www.$d)
host="$d"; if [ "${na:-0}" = 0 ] && [ "${nw:-0}" != 0 ]; then host="www.$d"; fi
rbody=$(curl -s -m 15 -A "$UA" -L --max-redirs 3 --max-filesize 300000 -w '\n@@%{http_code}' "https://$host/robots.txt" 2>/dev/null | head -c 300000); rb=${rbody##*@@}; [ ${#rb} -gt 3 ] && rb=junk
blocked=no
if [ "$rb" = 200 ]; then printf '%s\n' "$rbody" | awk 'BEGIN{IGNORECASE=1} /^user-agent:/{g=($0 ~ /\*|ClawAI/)} g&&/^disallow:[ \t]*\/[ \t\r]*$/{f=1} END{exit f?0:1}' && blocked=yes; fi
if [ $blocked = yes ]; then printf '%s\tdns=%s/%s/%s/%s a=%s w=%s\trobots=disallow\thttp=-\tfinal=-\ttitle=-\n' "$d" "$ca" "$cw" "$ga" "$gw" "$na" "$nw"; return; fi
get(){ curl -s -m 15 -A "$UA" -L --max-redirs 5 --max-filesize 1500000 -w '\n@@%{http_code}|%{url_effective}|%{exitcode}' "$1" 2>/dev/null | head -c 1600000; }
res=$(get "https://$host/"); meta=${res##*@@}; code=${meta%%|*}
if [ "$code" = 000 ] || [ -z "$code" ]; then res=$(get "http://$host/"); meta=${res##*@@}; code=${meta%%|*}; fi
fin=$(echo "$meta" | cut -d'|' -f2 | sed -E 's#^https?://([^/]+).*#\1#'); cx=${meta##*|}
title=$(printf '%s' "$res" | head -c 200000 | tr '\n\r\t' '   ' | grep -io '<title[^>]*>[^<]*' | head -1 | sed -E 's/<title[^>]*>//I' | cut -c1-90)
printf '%s\tdns=%s/%s/%s/%s a=%s w=%s\trobots=%s\thttp=%s curlx=%s\tfinal=%s\ttitle=%s\n' "$d" "$ca" "$cw" "$ga" "$gw" "$na" "$nw" "$rb" "$code" "$cx" "$fin" "$title"
}
export -f one
