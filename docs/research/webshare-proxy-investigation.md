# Webshare proxies for the YouTube block — investigation (2026-12-13)

**Question asked:** would Webshare's proxies, starting at $2.99 a month, fix the YouTube blocking we hit when we
download videos for Highlight Studio and chat link analysis?

**Answer: NO-GO.** The cheap plan buys the one kind of address YouTube already refuses. The kind that is reported to
work is billed per gigabyte, which costs more per video than the whole job earns, and it would replace our own
safety check on outgoing requests with a stranger's. It also reverses a decision the owner already took on
2026-12-05.

Investigation only. Nothing was bought, nothing was implemented, no code was changed.

## 1. What we are trying to fix

YouTube refuses our server's address at times, with "Sign in to confirm you're not a bot", a 403, or no usable
formats. It comes and goes per address and per moment: on 2026-12-02 production saw 4 bot checks in 6 hours, and over
12 hours the link check answered `HIGHLIGHT_SOURCE_SERVER_BLOCKED` 4 times and `HIGHLIGHT_SOURCE_TIMEOUT` 5 times,
while the same video had read fine hours earlier
([service guide](../04-backend/service-guide-live.md#youtube-link-path-2026-12-02-owner-decision-best-effort-never-around-the-bot-check)).

The same video downloaded fine from a home connection. That points at the address, not at our command line.

## 2. The root cause, in plain words

yt-dlp's maintainers say it directly: the error "means that YT does not trust your IP address enough to allow
anonymous access" (2026-02-12), and "YouTube does not like data center IP addresses; use your home
internet/residential IP address" (2026-06-29). Contributors close these reports because "IP blocks are nothing that
can be affected from the yt-dlp side".

So the trigger is the address class — a cloud or hosting range, with no logged-in session. Cloud ranges are published,
so YouTube can tell. Two things follow:

- A PO token does not help a refused address. The token provider's own README says it "does not bypass IP-based login
  restrictions" and that on datacenter addresses you "additionally need to pass cookies".
- Changing the player client only shifts which formats we get. We already retry with `android_vr`, then
  `android_vr,web_safari`.

## 3. Webshare: what is really on sale (checked 2026-12-13)

| Plan                             | Price                         | What you get                  | Bandwidth                   |
| -------------------------------- | ----------------------------- | ----------------------------- | --------------------------- |
| Free                             | $0                            | 10 shared datacenter proxies  | 1 GB a month                |
| Datacenter, shared               | $2.99/mo                      | 100 shared datacenter proxies | 250 GB, hard stop           |
| ISP (static residential), shared | $0.30 per proxy ($30 for 100) | static residential addresses  | 250 GB, fair-use throttling |
| Rotating residential             | $3.50 per GB                  | 80M+ address pool             | pay per GB                  |

Confirmed details:

- **The $2.99 claim is true**, and it is datacenter. 100 proxies, 250 GB, billed monthly
  ([pricing](https://www.webshare.io/pricing)).
- **Running out of bandwidth stops the proxies**; it does not bill overage. There is no per-GB top-up. The documented
  route is to upgrade the plan, which resets the allowance
  ([help](https://help.webshare.io/en/articles/8370524-how-does-the-bandwidth-limit-work)).
- **No setup fee, no minimum term.** Refunds only within 2 days and under 1 GB used, at Webshare's discretion.
- **Concurrency** is 500 on all paid plans; a paid add-on raises it
  ([help](https://help.webshare.io/en/articles/8375281-what-does-concurrency-mean)).
- **Unlimited-bandwidth plans are throttled, not unlimited.** 10 TB is guaranteed, then speed can fall from 300-400
  Mbps to as low as 10 Kbps ([fair usage](https://www.webshare.io/fair-usage-policy)).
- **Policy:** scraping, streaming and YouTube are not named as allowed or forbidden. Downloading pirated
  copyright-protected content is forbidden
  ([restricted activities](https://help.webshare.io/en/articles/9987853-restricted-activities-with-webshare-proxies)).
- **Operations are fine on paper:** rotation per request or sticky sessions, user/password or address allow-list, free
  automatic replacement of dead addresses, 99.98% uptime claimed, no SLA with credits. An independent test (Proxyway,
  April 2026) measured 99.93% success and about 19 MB/s on datacenter proxies — on ordinary sites, not YouTube.
- **Recurring complaint** on Trustpilot (about 4.2 over ~1,100 reviews): accounts suspended by an automatic compliance
  check, some reinstated after appeal.

## 4. Does it actually get past YouTube?

**Datacenter: the evidence says no.**

- A downstream project tested a Webshare datacenter proxy on 2026-10-18: "0 of 2 with yt-dlp even with retries".
- One report says 30 of 100 Webshare datacenter proxies worked on YouTube (forum post, could not be opened directly).
- A proxy vendor's own blog says datacenter proxies "just move you to another blocked class".

**ISP (static residential): nobody has tested it publicly.** Only vendor reasoning. Reviewers also warn that some of
Webshare's "residential" addresses behave like datacenter ones.

**Rotating residential: reported to work, and that is where the money problem starts.** A developer's write-up
(March 2026) says a cloud server failed and a residential proxy worked. He measured about 400 MB for a 17-minute
1080p video at $3.50/GB, and concluded that for a public service the proxy bill would dwarf the compute bill.

All of the above is anecdote or vendor material. Nobody publishes a measured YouTube success rate per proxy type.

## 5. What it would cost us

Our own limits set the bandwidth, and they are generous: Highlight accepts sources up to 8 GiB and 1080p, and up to
240 minutes on the top plans; the per-run wire cap is the byte cap plus 10% plus 64 MiB. A failed download restarts
from zero, and we try several player clients, so one blocked video can pull the same bytes more than once.

Taking the measured 400 MB per 17 minutes as the yardstick:

| Scenario                                       | Bandwidth    | Cost at $3.50/GB          |
| ---------------------------------------------- | ------------ | ------------------------- |
| One 17-minute 1080p video                      | 0.4 GB       | about $1.40               |
| One 60-minute video                            | about 1.4 GB | about $4.90               |
| A Pro user's 80 monthly jobs, 20 min average   | about 38 GB  | about $132                |
| 250 GB (the datacenter plan's whole allowance) | 250 GB       | about $875 on residential |

A Pro subscription does not cover that. The $2.99 plan's 250 GB would be eaten by roughly 10 hours of 1080p video a
month — but that plan is the one that does not work.

## 6. What it would break in our system

- **Our safety check on outgoing requests would move to a stranger.** Every yt-dlp run already goes through our own
  local gate, which resolves each name itself, refuses private addresses and connects to the checked address rather
  than the name. A third-party proxy resolves and connects on its own, so that protection moves outside our control.
  Our "refused internal address" counter stops counting.
- **The credentials have nowhere safe to live.** The container that runs yt-dlp is deliberately kept secret-free and
  has no env file; the Highlight worker refuses to boot if forbidden secret names are present. A `user:pass@` proxy
  URL on the command line would sit in that container's process list, in the request body that carries the arguments,
  and in error text.
- **Our chaining code cannot carry a password today.** The existing upstream option rejects any URL with a username or
  password and sends no proxy authorisation header. Supporting a vendor means changing the egress adapter, its types
  and the network tests that pin which container may reach the internet — a security change under rule 69.
- **Third-party visibility.** The vendor sees every destination hostname. Our own scraping survey already rejected
  commercial unblockers for exactly that reason.
- **Scanning is unaffected.** Rule 73 scans bytes after they land on disk, so the route they took does not matter.

## 7. The decision this would reverse

On 2026-12-02 the owner decided the YouTube link path is best effort and we never go around the bot check: no cookies,
no account, **no proxy or residential pool**, no PO-token provider, no higher request rate. Users who need a sure
result upload their own file. It is written in
[ADR-237's addendum](../13-adr/adr-237-highlight-studio.md), in the
[live service guide](../04-backend/service-guide-live.md), and in the chat link-analysis constants ("Never add one").
On 2026-12-05 the owner dropped the YouTube proxy work entirely.

Nothing found in this investigation changes the facts that decision rested on. It confirms them.

## 8. Legal and account risk, briefly

YouTube's terms already forbid downloading and automated access, with or without a proxy. The API developer policies
separately forbid circumventing "IP address-based restrictions", though that clause is written around geography. In
2026 courts let DMCA section 1201 claims about yt-dlp survive dismissal in two music-industry cases, while Google's
own anti-bot circumvention claim against SerpApi was dismissed. None of it targets a clip tool for public videos, but
adding a deliberate evasion layer moves us the wrong way.

## 9. If we ever revisit it

Cheaper or safer answers exist, none of them a cheap datacenter proxy:

- **Keep what we have:** best-effort links plus file upload. Costs nothing, already shipped.
- **Official analysis instead of download:** Gemini accepts a public YouTube URL directly, free in preview, capped at
  8 hours a day. It analyses; it does not hand us a file to cut clips from.
- **A hosted video-fetch API** (Apify from about $2.50 per 1,000 small downloads, others at $1-2/GB). It moves the
  policy exposure to a vendor and can break or reprice without notice.
- **Cookies from a throwaway account.** yt-dlp's own wiki warns the account can be banned.
- **Rotating residential**, at the per-video cost in section 5, and with provider-sourcing risk: Google took down the
  Ipidea residential network in January 2026 after finding "ethically sourced" claims inaccurate.

## 10. Blockers if the owner still says go

1. The owner must reverse the 2026-12-02 decision in writing, in ADR-237 and the live service guide.
2. A new ADR for routing our egress through a third party, with the security pass of rule 69.
3. The egress adapter must learn to exit through an authenticated upstream, keeping our address check as the first
   hop; the network tests and the secret-free worker rule must be revisited.
4. Proxy credentials go in env (rule 15); every limit, cap and switch goes in the settings registry (rule 76).
5. A measured proof of concept first: the free tier is 1 GB of datacenter addresses, which is enough to prove the
   datacenter case fails and nothing more. Proving the residential case costs real money per video.

## Sources

Webshare: [pricing](https://www.webshare.io/pricing) ·
[free tier](https://help.webshare.io/en/articles/8375287-do-you-offer-proxies-for-free) ·
[bandwidth limit](https://help.webshare.io/en/articles/8370524-how-does-the-bandwidth-limit-work) ·
[concurrency](https://help.webshare.io/en/articles/8375281-what-does-concurrency-mean) ·
[fair usage](https://www.webshare.io/fair-usage-policy) ·
[restricted activities](https://help.webshare.io/en/articles/9987853-restricted-activities-with-webshare-proxies) ·
[terms](https://www.webshare.io/terms-of-service) ·
[static residential](https://www.webshare.io/static-residential-proxy) ·
[rotating residential](https://www.webshare.io/residential-proxy)

yt-dlp and YouTube: [issue 12475](https://github.com/yt-dlp/yt-dlp/issues/12475) ·
[issue 17093](https://github.com/yt-dlp/yt-dlp/issues/17093) ·
[PO token guide](https://github.com/yt-dlp/yt-dlp/wiki/PO-Token-Guide) ·
[bgutil provider](https://github.com/Brainicism/bgutil-ytdlp-pot-provider) ·
[FAQ](https://github.com/yt-dlp/yt-dlp/wiki/FAQ) ·
[Extractors wiki](https://github.com/yt-dlp/yt-dlp/wiki/Extractors) ·
[YouTube terms](https://www.youtube.com/static?template=terms&gl=US&hl=en) ·
[API developer policies](https://developers.google.com/youtube/terms/developer-policies)

Tests and reports: [Proxyway review](https://proxyway.com/reviews/webshare-proxies) ·
[datacenter proxy test](https://github.com/kbhatiya999/adam-seeker-metadata/pull/370) ·
[residential cost write-up](https://dev.to/osovsky/i-was-building-a-cloud-video-service-youtube-turned-me-into-an-ip-trafficker-1l9o) ·
[Ipidea takedown](https://en.wikipedia.org/wiki/Ipidea)

Ours: [ADR-237](../13-adr/adr-237-highlight-studio.md) ·
[live service guide](../04-backend/service-guide-live.md) ·
[scraping tools survey](scraping-tools-survey.md)

Update 2026-12-13: proxies stay NO-GO. The path taken is a paid fetch service that downloads the video for us after our own server was refused, not a proxy: [ADR-302](../13-adr/adr-302-highlight-paid-fetch-for-refused-youtube-links.md).
