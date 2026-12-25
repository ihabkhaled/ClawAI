# Media Pricing: filmed video, pictures, music, vendor tools

**Status: business record. Videos of several scenes are on for users since 2026-12-24 (live test: a filmed two-scene 720p video cost the user $0.36; a drawn 15 s video and the Free video also worked).** The public page is `/features/video-in-chat`; it names no price. The numbers are owner decisions of 2026-12-24
(`OWNER-DECISIONS.md`) and are seeded defaults, each an admin setting (rule 76). The user texts in section 4 are a
proposal: they change no live page until the slice that owns the page copies them in.

## 1. What the owner decided

| #   | Decision                                                                                                                                                                                                 | Setting or place                                                                                                                                                                                                               |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | "Make a video about X" is a **filmed** video first (Grok first, Google for best quality). A **drawn** (motion) video is the second kind: on request, for Free, and when filming fails or credit runs out | `media.video.*` (image-service)                                                                                                                                                                                                |
| 2   | Longest video 60 s by default, raisable by the admin on a bigger server. Length when the user gives none: 15 s                                                                                           | `media.video.maxSeconds` 60, `media.video.defaultSeconds` 15                                                                                                                                                                   |
| 3   | Every paid plan makes video **from its credit**. Free gets **one drawn 15 s video a month**                                                                                                              | `media.video.freePerMonth` 1, `freeMaxSeconds` 15 (image-service settings, no plan field); credit is not used for it. Free filmed video is refused even with credit (`FREE_NOT_ALLOWED`)                                       |
| 4   | **20% margin** on filmed video, music and pictures. None on voice and storyboard                                                                                                                         | `auth.mediaMarginBps` 2,000                                                                                                                                                                                                    |
| 5   | The user sees the price first; **Start** is asked above $1; one repeat of a bad scene is paid by the platform                                                                                            | `media.video.confirmAboveCents` 100, `media.video.remakesPerShot` 1                                                                                                                                                            |
| 6   | A small ClawAI end card on **Free only**; paid plans carry only hidden file data                                                                                                                         | video render option                                                                                                                                                                                                            |
| 7   | Vendors' own search and code tools are **on**, metered and charged ("even extra payment"), for paid plans only (the accepted option; Free is off). Never inside research or deep research                | `chat.vendorToolsEnabled` (on), `chat.vendorToolsFreePlanEnabled` (off), `chat.vendorWebSearchEnabled`, `chat.vendorCodeExecutionEnabled`, per answer `chat.vendorWebSearchesPerAnswer` 3 and `chat.vendorCodeRunsPerAnswer` 2 |
| 8   | Real people are allowed; vendors' filters decide. Hard refusals stay (minors, sexual content of real people)                                                                                             | moderation, unchanged                                                                                                                                                                                                          |

Row 1, as built: a paid user who does not have enough credit when asking is told so; a drawn video is not offered in its
place. A drawn video replaces a filmed scene that no vendor can make at the quoted price.

## 2. Who pays, per plan

Credit is 50% of the plan's **live** monthly price (ADR-209). The live price decides, not the seed: an administrator set
Starter $4, Plus $7, Pro $12, Team $20, Scale $35 and Unlimited $120 on 2026-09-15, so the credit is $2.00, $3.50, $6.00,
$10.00, $17.50 and $60.00. The seed catalogue (`plan-catalog.json`: $5, $10, $20, $50, $100, $200) differs and only fills a
fresh install. A filmed minute ($2.16 even on the cheapest rung) costs more than a whole Starter month of credit, which is
why the price is shown first.

| Plan                   | Drawn video                     | Filmed video     | Longest | Paid from                                                                                                                        |
| ---------------------- | ------------------------------- | ---------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Free                   | 1 a month, 15 s, 720p, end card | no               | 15 s    | the platform, at a fixed price with its own cap (`media.video.freeMaxCostCents` 15); never the wallet, never the token allowance |
| Starter ($2.00 credit) | yes                             | yes, from credit | 60 s    | credit                                                                                                                           |
| Plus ($3.50)           | yes                             | yes, from credit | 60 s    | credit                                                                                                                           |
| Pro ($6.00)            | yes                             | yes, from credit | 60 s    | credit                                                                                                                           |
| Team ($10.00)          | yes                             | yes, from credit | 60 s    | credit                                                                                                                           |
| Scale ($17.50)         | yes                             | yes, from credit | 60 s    | credit                                                                                                                           |
| Unlimited ($60.00)     | yes                             | yes, from credit | 60 s    | credit                                                                                                                           |

- Free has $0.00 credit and the free allowance refuses every unit-priced surface (rule 37 item 22 and the Prohibited list), so
  the Free video is a platform-paid fixed-price admission (rule 37 item 25), the same pattern as an included deep research job. It
  must never be built as a wallet or allowance charge.
- **Not built:** the per-plan fields for filmed and drawn video that PLAN-V2 proposed do not exist in auth-service. Today the rule is in
  code: a plan slug of `free` may make one drawn video a month and no filmed video; every other plan may make both, from credit.
  `allowImageGeneration` is checked in chat-service only; the image-service project routes have no plan check of their own.
- Daily counts and the largest size per plan stay settings; the seeds are in PLAN.md section 6 and are not repeated here.

## 3. What a video costs the user (estimate, with the 20%)

Prices are vendor rates read on 2026-12-24 (routing seed v22, `model-cost-seed-media.constants.ts`) and are **not verified against a real
bill**; the first live bill confirms them (the xAI page prints one price, OpenRouter lists one per size).

**Formula, once.** Filmed shot: `charge = ceil(seconds x per-second micro-USD of the price row x (10,000 + 2,000) / 10,000)` micro-USD,
one micro-dollar is $0.000001. Voice: `characters x micro-USD per character`, no margin. Music: `100,000 x 1.2 = 120,000` micro-USD for
one song (Lyria 4). A drawn render has no vendor bill and is not charged. The planner model that writes the storyboard is chat tokens and
is not in these numbers. Pictures are not part of a project today and are not in the table.

| Per-second row used (micro-USD)                                           | 15 s   | 30 s   | 60 s   | What the row is                                                                                         |
| ------------------------------------------------------------------------- | ------ | ------ | ------ | ------------------------------------------------------------------------------------------------------- |
| Grok 1.5 Lite `@720p`, 30,000                                             | $0.54  | $1.08  | $2.16  | filmed video only, normal quality (first rung)                                                          |
| Omni 1.2 `@720p`, 69,504                                                  | $1.25  | $2.50  | $5.00  | filmed video only, best quality (first rung)                                                            |
| Omni 1.2 `@1080p`, 104,256                                                | $1.88  | $3.75  | $7.51  | filmed video only; 60 s fits the default `maxCostCents` ($8, raised from $6 by the owner on 2026-12-24) |
| Drawn, voice only (Grok TTS, 15 per char, at most 15 characters a second) | $0.003 | $0.007 | $0.014 | no vendor film                                                                                          |
| Drawn, voice and music                                                    | $0.12  | $0.13  | $0.13  | the row above plus $0.12 for one song                                                                   |

Worked check, Omni 720p 15 s: 69,504 x 15 = 1,042,560; x 1.2 = 1,251,072 micro-USD = $1.25. Grok 1.5 Lite 720p 15 s: 30,000 x 15 =
450,000; x 1.2 = 540,000 = $0.54. With the second voice slot (ElevenLabs Turbo, 40 per char) the voice rows are $0.009, $0.018, $0.036.
Filmed video with voice and music is the film row plus the voice and music amounts. The earlier version of this table ($1.56 for Omni 720p
15 s) had included music and three pictures without saying so, and its Grok rows were not computed from the seed; both are replaced.

- A 15 s film on the first (Lite) rung is $0.54, below `media.video.confirmAboveCents` ($1), so it **starts without a question**. A 15 s
  film at best quality (Omni 720p, $1.25) is above $1, so it **asks for Start first**. The rule is a price rule, not a length rule.
- Starter ($2.00) pays for three 15 s Lite films ($0.54 each) or one 15 s Omni 720p film ($1.25) a month if credit goes to nothing else. A request above
  `media.video.maxCostCents` is refused with a plain reason.
- The quote is the highest the video can cost. A later vendor of the ladder is used for a failed shot only if it costs no more than
  the quote for that shot; otherwise the shot is drawn and the user is told. If credit runs out mid-job, the unfilmed shots become drawn
  scenes. The user never pays more than the number shown. The one repeated shot is platform cost, inside `media.video.platformDailyCents`.
- The user is shown one number: what it takes from their credit. Never a vendor price, our cost or the margin (rule 37 Prohibited
  list; [billing threat model](../03-architecture/billing-threat-model.md)). The percentage is therefore **not** in any user text below.
- Money is held and settled per paid step, not charged at Start ([ADR-329](../13-adr/adr-329-a-video-is-a-storyboard-small-paid-steps-and-one-local-render.md),
  "Change of decision"). There is no `video-allowance` and no `VIDEO_STUDIO` surface.

## 4. Proposed wording (13 languages)

Locale files: `apps/claw-frontend/src/lib/i18n/locales/{en,ar,de,es,fa,fr,hi,it,ja,pt,ru,th,zh}.ts`, plus `i18n.types.ts`
(rule 20 items 2 and 3). Translations below are drafts to be read by a native speaker before release (rule 20 item 5: loanwords only
where genuinely identical). "ClawAI" is a brand and stays.

### 4.1 Where each text goes

| Key (proposed)                                      | Text                                      | Page and place                                                                                                                                  |
| --------------------------------------------------- | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `billing.pricing.mediaVideoCredit`                  | T1                                        | Plans page (`billing.pricing`, `apps/claw-frontend/src/lib/i18n/locales/*.ts` near `paygCreditLabel`): one feature line on every paid plan card |
| `billing.pricing.mediaFreeVideo`                    | T2                                        | Same page: one feature line on the Free card, and Free highlight 4                                                                              |
| `billing.pricing.mediaServiceFee`                   | T3                                        | Billing page (`billing.plans` area, under the credit balance) and the plans page footnote                                                       |
| `billing.pricing.vendorSearchNote`                  | T4                                        | Billing page next to the credit explanation, and the chat tool switch help text                                                                 |
| `marketing.*` media page                            | T1 to T4 (same wording)                   | Public marketing page for the feature (rule 66), written by the slice that owns it                                                              |
| FAQ `plansBilling` (`marketing...faq.plansBilling`) | T3 as a new Q/A "What does a video cost?" | Public FAQ                                                                                                                                      |

### 4.2 English (source)

Corrected 2026-12-24 to promise only what the code does: a quote above `media.video.confirmAboveCents` waits for Start (`video-project-create.service.ts` `afterCreate`), a cheaper one starts at once; the user is charged for what was used, so no "you pay the price you see"; the 15-second length is the setting `media.video.freeMaxSeconds`, so no number in the text.

- **T1** Filmed AI video, paid from your monthly credit. Larger videos show the price and wait for you to press Start.
- **T2** A free drawn video each month, with a small ClawAI end card.
- **T3** Prices for filmed video, pictures and music already include our service fee.
- **T4** Web search and code tools from the AI provider are optional and charged per use from your credit. They are never used inside Research.

### 4.3 Translations

| Lang | T1                                                                                                                                                     | T2                                                                                    | T3                                                                                              | T4                                                                                                                                                              |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ar   | فيديو مصوَّر بالذكاء الاصطناعي يُدفع من رصيدك الشهري. الفيديوهات الأكبر تعرض السعر وتنتظر أن تضغط «ابدأ».                                                 | فيديو مرسوم مجاني كل شهر، مع بطاقة ختامية صغيرة من ClawAI.                            | أسعار الفيديو المصوَّر والصور والموسيقى تشمل رسوم خدمتنا.                                         | أدوات البحث على الويب وتنفيذ الشيفرة من مزوّد الذكاء الاصطناعي اختيارية وتُحاسَب عند كل استخدام من رصيدك. لا تُستخدم أبدًا داخل البحث المعمّق.                        |
| de   | KI-Videos mit echten Aufnahmen, bezahlt aus Ihrem Monatsguthaben. Größere Videos zeigen den Preis und warten, bis Sie auf Start drücken.               | Jeden Monat ein kostenloses gezeichnetes Video, mit einer kleinen ClawAI-Endkarte.    | Die Preise für gefilmte Videos, Bilder und Musik enthalten bereits unsere Servicegebühr.        | Websuche und Code-Werkzeuge des KI-Anbieters sind optional und werden pro Nutzung von Ihrem Guthaben abgerechnet. In der Recherche werden sie nie verwendet.    |
| es   | Vídeo filmado con IA, pagado con tu crédito mensual. Los vídeos más grandes muestran el precio y esperan a que pulses Iniciar.                         | Cada mes, un vídeo dibujado gratis, con una pequeña tarjeta final de ClawAI.          | Los precios del vídeo filmado, las imágenes y la música ya incluyen nuestra tarifa de servicio. | La búsqueda web y las herramientas de código del proveedor de IA son opcionales y se cobran por uso de tu crédito. Nunca se usan dentro de Investigación.       |
| fa   | ویدیوی فیلم‌برداری‌شده با هوش مصنوعی که از اعتبار ماهانه شما پرداخت می‌شود. ویدیوهای بزرگ‌تر قیمت را نشان می‌دهند و منتظر می‌مانند تا «شروع» را بزنید. | هر ماه یک ویدیوی نقاشی‌شدهٔ رایگان، با یک کارت پایانی کوچک ClawAI.                     | قیمت ویدیوی فیلم‌برداری‌شده، تصویر و موسیقی از پیش شامل کارمزد خدمت ما است.                     | جست‌وجوی وب و ابزارهای کد از سوی ارائه‌دهنده هوش مصنوعی اختیاری است و هر بار استفاده از اعتبار شما کسر می‌شود. هرگز در پژوهش استفاده نمی‌شود.                   |
| fr   | Vidéo filmée par IA, payée avec votre crédit mensuel. Les vidéos plus importantes affichent le prix et attendent que vous appuyiez sur Démarrer.       | Chaque mois, une vidéo dessinée gratuite, avec une petite carte de fin ClawAI.        | Les prix de la vidéo filmée, des images et de la musique incluent déjà nos frais de service.    | La recherche web et les outils de code du fournisseur d'IA sont facultatifs et facturés à l'usage sur votre crédit. Ils ne servent jamais dans la Recherche.    |
| hi   | एआई से फ़िल्माया गया वीडियो, आपके मासिक क्रेडिट से भुगतान। बड़े वीडियो कीमत दिखाते हैं और आपके «शुरू करें» दबाने की प्रतीक्षा करते हैं।                                        | हर महीने एक मुफ़्त बनाया हुआ (ड्रॉन) वीडियो, एक छोटे ClawAI एंड कार्ड के साथ।                   | फ़िल्माए गए वीडियो, चित्रों और संगीत की कीमतों में हमारा सेवा शुल्क पहले से शामिल है।                         | एआई प्रदाता के वेब खोज और कोड टूल वैकल्पिक हैं और हर उपयोग पर आपके क्रेडिट से लिए जाते हैं। इन्हें रिसर्च के भीतर कभी इस्तेमाल नहीं किया जाता।                                         |
| it   | Video filmato con l'IA, pagato con il tuo credito mensile. I video più grandi mostrano il prezzo e aspettano che tu prema Avvia.                       | Ogni mese un video disegnato gratis, con una piccola scheda finale ClawAI.            | I prezzi di video filmato, immagini e musica includono già la nostra commissione di servizio.   | La ricerca web e gli strumenti di codice del fornitore di IA sono facoltativi e addebitati a ogni uso sul tuo credito. Non vengono mai usati nella Ricerca.     |
| ja   | AI が実写風に撮影する動画を、毎月のクレジットで支払えます。大きな動画は料金を表示し、「開始」を押すまで待ちます。                                      | 毎月、描画動画を 1 本無料で作れます(小さな ClawAI のエンドカード付き)。               | 撮影動画・画像・音楽の料金には、当社のサービス手数料がすでに含まれています。                    | AI プロバイダーの Web 検索とコードツールは任意で、利用ごとにクレジットから差し引かれます。リサーチ中には使用されません。                                        |
| pt   | Vídeo filmado por IA, pago com o seu crédito mensal. Vídeos maiores mostram o preço e esperam você tocar em Iniciar.                                   | Todo mês, um vídeo desenhado grátis, com um pequeno cartão final da ClawAI.           | Os preços de vídeo filmado, imagens e música já incluem a nossa taxa de serviço.                | A busca na web e as ferramentas de código do provedor de IA são opcionais e cobradas por uso do seu crédito. Nunca são usadas dentro da Pesquisa.               |
| ru   | Снятое ИИ видео, оплата из вашего месячного кредита. Для более крупных видео показывается цена, и они ждут, пока вы нажмёте «Начать».                  | Каждый месяц одно нарисованное видео бесплатно, с небольшой заставкой ClawAI в конце. | Цены на снятое видео, изображения и музыку уже включают наш сервисный сбор.                     | Веб-поиск и инструменты кода от поставщика ИИ необязательны и оплачиваются по факту использования из вашего кредита. В Исследовании они никогда не применяются. |
| th   | วิดีโอถ่ายทำโดย AI จ่ายจากเครดิตรายเดือนของคุณ วิดีโอที่ใหญ่กว่าจะแสดงราคาและรอให้คุณกด «เริ่ม»                                                                         | วิดีโอแบบวาดฟรีทุกเดือน พร้อมการ์ดปิดท้าย ClawAI ขนาดเล็ก                                       | ราคาวิดีโอถ่ายทำ รูปภาพ และเพลง รวมค่าบริการของเราไว้แล้ว                                               | เครื่องมือค้นหาเว็บและโค้ดจากผู้ให้บริการ AI เป็นตัวเลือก และคิดค่าบริการตามการใช้งานจากเครดิตของคุณ จะไม่ถูกใช้ภายในงานวิจัย                                                           |
| zh   | 由 AI 实拍生成的视频,从您的每月额度中扣费。较大的视频会显示价格,并等您点击“开始”。                                                                     | 每月免费生成一条绘制视频,片尾带有小型 ClawAI 结束卡。                                 | 实拍视频、图片和音乐的价格已包含我们的服务费。                                                  | AI 提供商的网页搜索和代码工具为可选项,按次从您的额度中扣费,绝不会用于研究模式内。                                                                               |

Notes for the translator:

- "Filmed" means the vendor model produces real-looking footage; "drawn" means our motion storyboard (title cards, charts, pictures).
  Do not translate either as "generated" alone, or the two kinds blur.
- "Research" is the product name of the Research mode in each locale (use the existing `marketing` and `research` locale value).
- Start is the existing button label in each locale; reuse it, do not retranslate.
- T3 deliberately names no percentage (rule 37, billing threat model). If the owner wants the 20% shown, that is a rule change, not a
  copy change.

## 5. Docs that must say the same (rule 63)

- `docs/business/plan-allowances.md`: media table and Free video row (corrected in this change).
- `docs/business/margin-model.md`: media margin and vendor tools (corrected in this change).
- Public marketing page and docs pages of the feature (rule 66): each owner of those slices uses T1 to T4.
- `docs/business/rollout-and-notice.md`: the Free video and the new charges are **additions**, not reductions of an allowance, so no
  notice obligation arises. A later cut of the Free count or of the 60 s maximum would owe notice.

## 6. Open points

- Margin: Starter and Plus on a yearly term already have zero margin at full draw ([margin-model.md](margin-model.md)). The 20% helps
  on media; it does not remove that. Sign-off still **unassigned**.
- The Free video platform cost needs a platform budget line; nobody owns it yet. Vendor cost of one Free 15 s drawn video is $0.003 with voice only and about $0.10 with voice and music; the cap is `media.video.freeMaxCostCents` 15 ($0.15) and the platform day cap `platformDailyCents` 2,000 ($20).
- Vendor prices in section 3 are research-file figures, not invoices. The Grok per-second rows were corrected in seed v22 from the 480p price to the 720p price, the size the adapter sends; the first real xAI bill confirms them.

## Every synced model has a price (2026-12-24)

Owner order: every model is priced, by the vendor's list, or by an estimate when the vendor publishes nothing. On
2026-12-24 the last 300 models without a price got one, and the admin list of unpriced models was empty. Each price row
says in its note where the number comes from; an estimate starts with the word "Estimate".

How OpenRouter's public list (`/api/v1/models?output_modalities=all`, `/api/v1/videos/models`) becomes our units:

| Kind                                                  | Their unit                                                                                                  | Our field                                        |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Speech                                                | `prompt` per character, when `completion` is 0                                                              | `ttsPerCharacterMicroUsd`, rounded up            |
| Transcription                                         | `prompt` per second of audio, when `completion` is 0. Microsoft's three are listed per hour: divide by 3600 | `audioPerUnitMicroUsd`, rounded up               |
| Picture                                               | `image_output` per token; one 1-megapixel picture is 4,175 or 4,096 tokens                                  | `imagePerUnitMicroUsd`                           |
| Picture from a token-priced model (Gemini, GPT Image) | tokens                                                                                                      | input rate, and the picture token rate as output |
| Video                                                 | per second, the dearest price up to 1080p with sound                                                        | `videoPerUnitMicroUsd`                           |
| Video priced in tokens (Seedance)                     | width x height x 24 / 1024 tokens a second                                                                  | `videoPerUnitMicroUsd`                           |
| Decision                                              | tokens; output is free                                                                                      | input rate                                       |

- One row holds one price, so a 4K clip or a large picture of these models costs more than the row says. None of the media
  models is offered in chat; before one is switched on as a tool, give it rows per size (`model@1080p`), as Grok and Gemini have.
- After a connector sync, open the unpriced list again: new models arrive without a price.

## Live Intelligence and Highlight vendor calls: who pays and where the cost is kept (checked in code, 2026-12-25)

| Call                                                                | The user pays                                                          | Vendor cost is kept in                                                     |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Live speech, translation, vision, council                           | By the minute (`LIVE_INTELLIGENCE` fixed price) after the free seconds | `live_provider_costs`, per processing run (a run is shared by its viewers) |
| Highlight research, caption correction, OBSERVE sweep, clip re-hear | Paid plans: fixed price at the real cost (ADR-303); Free: nothing      | `highlight_provider_costs`, per job                                        |
| Every other Highlight platform call                                 | Nothing of its own (the platform pays)                                 | `highlight_provider_costs`, per job                                        |
| Speech answers nobody could use, or never delivered                 | Nothing                                                                | the caller's table above, or file-service `transcription_platform_costs`   |

Since 2026-12-25 (not deployed) the cost of a finished Highlight job is sent to auth and counts toward the user's
monthly money limit, less the part the job's credit debits paid, unless it failed through our fault, or the row is a successful
platform pick or has no known cost. New jobs and Live sessions ask auth whether they may start. The platform's daily budget
bounds Live's run costs; a known open point about them is tracked internally. Details:
[service guide](../04-backend/service-guide-live.md).
