import { FeatureCapability } from '@/enums/feature-capability.enum';
import type { FeaturesFlagshipDictionary } from '@/types/features-cluster.types';

export const EN_FEATURES_FLAGSHIP_CONTENT: FeaturesFlagshipDictionary = {
  capabilitiesIntro:
    'The sections above are the short version. Each capability below has a full page: what the feature actually does, how it is gated or metered, and the limits that apply, checked against the shipped product.',
  cardSummaries: {
    [FeatureCapability.MULTIMODAL_AI]:
      'Voice and video notes, a helper that describes images for models that cannot see, and routing that picks a model able to handle the attachment.',
    [FeatureCapability.FILES_FROM_CHAT]:
      'Ask for a PDF, a spreadsheet or a slide deck in plain language and get a real file back, named by the model that wrote it.',
    [FeatureCapability.SMART_ATTACHMENTS]:
      'Drop documents, code, media or whole archives into the chat; every upload is virus-scanned and its text extracted for the model.',
    [FeatureCapability.NARRATED_RESEARCH]:
      'Research that searches in rounds and several languages, across the web, academic and developer sources, narrates each step and respects robots.txt.',
    [FeatureCapability.ORCHESTRATION_LABS]:
      'Dedicated labs that put several models on one problem — compare with a judge, consensus, escalation, verification and more.',
    [FeatureCapability.CONVERSATION_TOOLS]:
      'Branch a conversation, edit and rerun a message, search your threads, export an answer and let one thread draw on another.',
    [FeatureCapability.READ_ALOUD]:
      'Listen to any answer instead of reading it, with playback that starts after the first short part is ready.',
    [FeatureCapability.IMAGE_GENERATION]:
      'Generate and edit images inside the conversation, across several image providers with automatic fallback between them.',
    [FeatureCapability.CHAT_MODELS_MAKE_MEDIA]:
      'Ask any tool-calling chat model for an image, a video or a voice clip: it calls a tool, ClawAI makes the media, and the same model writes the reply.',
    [FeatureCapability.LINKS_IN_CHAT]:
      'Paste a link to a public video, post or picture: ClawAI reads its title, description and captions, and watches the video only when your question needs it.',
    [FeatureCapability.RELIABILITY]:
      'Automatic fallback to another model, a shared breaker for providers that run out of credit, and streams that survive a reconnect.',
    [FeatureCapability.PAY_AS_YOU_GO_CREDIT]:
      'A monthly credit grant from your plan plus top-ups that never expire, reserved before every call and shown in your own currency.',
    [FeatureCapability.ADMINISTRATION_AND_ACCESS]:
      'Roles you can reshape, user and plan management, and a filterable audit log for whoever runs ClawAI for an organisation.',
  },
  capabilities: {
    [FeatureCapability.MULTIMODAL_AI]: {
      seo: {
        title: 'Multimodal AI in ClawAI: voice, video and vision',
        description:
          'How ClawAI handles voice notes, video notes and images: transcription, sampled video frames, a vision helper for text-only models, and routing by attachment type.',
        keywords: ['AI voice notes', 'AI video understanding', 'multimodal AI routing'],
      },
      eyebrow: 'Feature',
      title: 'Multimodal AI: voice, video and vision',
      summary:
        'You can talk to ClawAI, show it a video, or hand it a picture, and the message still reaches a model that can make sense of it. Recording, transcription, frame sampling and a vision helper are shipped parts of the chat, not a separate app.',
      sections: [
        {
          id: 'voice-and-video-notes',
          heading: 'Voice and video notes from the composer',
          paragraphs: [
            'The composer has a record button for voice and video notes. It asks for permission first, shows a live waveform while you record, and caps one recording at five minutes. The recording is transcribed — Gemini is tried first and OpenAI Whisper is the fallback — and the answering model is told the message arrived as a voice note, so it replies to what you said rather than to a file.',
            'Audio you already have works the same way: WebM, OGG, MP3, MP4 and M4A, WAV, FLAC and AAC uploads are transcribed before they reach the model.',
          ],
        },
        {
          id: 'video-understanding',
          heading: 'Video the model can actually follow',
          paragraphs: [
            'An uploaded video is transcribed with timestamps, and up to six frames per video are sampled and shown to the model alongside the transcript, so it can answer questions about what happens on screen as well as what is said. A silent video is reported as having no speech instead of producing an empty transcript, and you can stop processing a long video at any point.',
            'Every plan has a video-length allowance set by the operator; independent of plan, one video can never exceed thirty minutes or 4K resolution. Supported containers are MP4, MOV, WebM, AVI and MPEG.',
          ],
        },
        {
          id: 'vision-helper-and-modality-routing',
          heading: 'A vision helper, and routing by attachment type',
          paragraphs: [
            'Not every model can see. When the model answering a message is text-only, a second model can describe up to four images for it, including any text in them, and the answering model is told it is working from a description. In Local-Only and privacy-first conversations, only local helpers served through Ollama or llama.cpp are used.',
            'In Auto mode, the router also ranks candidate models by how well they handle the kind of attachment in the message, so an image, a PDF or a video tends to land on a model that accepts it natively rather than relying on the helper.',
          ],
        },
      ],
      faq: [
        {
          question: 'How long can a voice or video note be?',
          answer:
            'One recording made in the composer can run for up to five minutes. Uploaded videos are limited by your plan’s video-length allowance, and never beyond thirty minutes or 4K resolution on any plan.',
        },
        {
          question: 'What happens if I send an image to a model that cannot see images?',
          answer:
            'If the vision helper is enabled on your plan, a vision-capable model describes the image and transcribes its text, and the answering model works from that description, knowing it is a description rather than the image itself.',
        },
        {
          question: 'Does ClawAI pick a different model because of my attachment?',
          answer:
            'In Auto mode, yes: the router ranks candidates by how well they handle the attachment type. If you pin a model yourself, your choice is kept and the vision helper fills the gap where it is enabled.',
        },
      ],
      productNote:
        'Voice and video notes, transcription and modality-aware routing are shipped; the vision helper is a plan feature that an operator switches on by assigning a helper model.',
    },
    [FeatureCapability.FILES_FROM_CHAT]: {
      seo: {
        title: 'Files from chat: PDF, DOCX, XLSX, PPTX and ZIP',
        description:
          'Ask ClawAI for a document, spreadsheet, slide deck or archive in plain language and download a real file in one of ten formats, named and summarised by the model.',
        keywords: ['AI generate PDF', 'AI create spreadsheet', 'AI PowerPoint generator'],
      },
      eyebrow: 'Feature',
      title: 'Files from chat',
      summary:
        'Say “make this a PDF” or “put that in a spreadsheet” and ClawAI hands you a file, not a block of text to copy. The model writes the content, a format adapter builds the file, and the result sits in the conversation ready to download.',
      sections: [
        {
          id: 'ten-formats-from-plain-language',
          heading: 'Ten file formats from a plain-language request',
          paragraphs: [
            'A request such as “create a PDF of this plan” or “export the table as CSV” is recognised and sent to file generation. The supported formats are PDF, DOCX, XLSX, PPTX, ZIP, HTML, Markdown, plain text, CSV and JSON — each built by its own adapter, so a spreadsheet has real cells and a slide deck has real slides rather than one long page.',
          ],
        },
        {
          id: 'named-by-the-model',
          heading: 'Named and summarised by the model that wrote it',
          paragraphs: [
            'Instead of “document (3).pdf”, the model gives each file a descriptive title of up to 120 characters and a one-sentence summary, which appear on the file card in the chat. Titles in Arabic, Chinese, Hindi or any other script are kept as written rather than transliterated.',
            'Separately, any single answer can be exported with one click as Markdown, TXT, HTML, DOCX, PDF, XLSX, PPTX or ZIP. Those exports convert an answer you already have, so they never count against your daily file allowance.',
          ],
        },
        {
          id: 'downloads-and-allowances',
          heading: 'Private downloads, and a daily allowance on every plan',
          paragraphs: [
            'Only the person who created a file can download it, through an authenticated link. The download stays available for one hour; after that you can rebuild the same file for free, or ask the model to regenerate it with fresh content.',
            'Every plan, including Free, has a daily allowance of AI-written files set by the operator, and higher tiers raise it or remove the cap. Your normal usage allowance also applies to the writing itself, and whichever limit is reached first applies.',
          ],
        },
      ],
      faq: [
        {
          question: 'Which file formats can ClawAI create?',
          answer:
            'Ten: PDF, DOCX, XLSX, PPTX, ZIP, HTML, Markdown, plain text, CSV and JSON. Answer export covers eight of them — Markdown, TXT, HTML, DOCX, PDF, XLSX, PPTX and ZIP.',
        },
        {
          question: 'Why did my download link stop working?',
          answer:
            'Generated files stay downloadable for one hour. After that, open the file card and rebuild it — the same content, at no cost — or ask the model to regenerate it if you want it rewritten.',
        },
        {
          question: 'Is there a limit on how many files I can generate?',
          answer:
            'Yes, a daily allowance per plan that the operator sets, and it is available on Free as well. Exporting an answer you already have does not count toward it.',
        },
      ],
      productNote:
        'File generation is its own service with one adapter per format and its own metered surface (FILE_GENERATION), separate from ordinary chat usage.',
    },
    [FeatureCapability.SMART_ATTACHMENTS]: {
      seo: {
        title: 'Smart attachments: archives, media and virus scanning',
        description:
          'What happens when you attach a file in ClawAI: fifty supported types, archives unpacked into a readable tree, resumable uploads and an antivirus scan that fails closed.',
        keywords: ['AI chat file attachments', 'upload zip to AI', 'AI archive reader'],
      },
      eyebrow: 'Feature',
      title: 'Smart attachments',
      summary:
        'An attachment is only useful if the model can read it. ClawAI extracts the text from documents and archives before a model sees them, scans every upload for malware, and lets you drop files anywhere in the chat rather than hunting for a button.',
      sections: [
        {
          id: 'what-you-can-attach',
          heading: 'What you can attach, and how much',
          paragraphs: [
            'Documents (PDF, DOCX, XLSX, PPTX, RTF), around forty text and code formats, images (PNG, JPEG, WebP, GIF, SVG), audio, video, and archives (ZIP, 7z, RAR, TAR, GZ, BZ2, XZ). Each file can be up to 50 MB and a message can carry up to ten. Files over 4 MB upload in resumable chunks, so a dropped connection does not mean starting again.',
            'You can drop files anywhere in the chat panel — onto the messages or the composer — and each attachment shows a status chip while it uploads, with a cancel button if you change your mind.',
          ],
        },
        {
          id: 'text-extraction-and-archives',
          heading: 'Text extraction, and archives the model can navigate',
          paragraphs: [
            'The readable text of PDF, Office and RTF files is extracted and handed to the model, so it answers from the document itself rather than a placeholder. An archive is unpacked into a file tree plus the text of each member, so you can attach a zipped project and ask about a specific file inside it.',
            'Archives are checked before they are unpacked: limits on total unpacked size, entry count and nesting depth stop a decompression bomb from ever reaching the extractor.',
          ],
        },
        {
          id: 'files-bigger-than-the-model',
          heading: 'Files bigger than the model, read in full',
          paragraphs: [
            'A file can be far larger than the window of the model you picked. ClawAI then reads it in parts sized to that model, one call per part, and the answer is written from complete notes of every part — not from the opening and a few matching passages. The work log shows how many parts were read.',
            "When you ask for the whole document to be transformed — translated, rewritten, converted — each part is processed in turn and the results are joined in order, so nothing is skipped. An answer that hits the model's output limit is continued until it ends.",
          ],
        },
        {
          id: 'scanning-and-retention',
          heading: 'Virus scanning that fails closed, and retention',
          paragraphs: [
            'Every upload is scanned by ClamAV before it is stored. If the scanner is unavailable, the upload is refused rather than let through unscanned. Uploads are deleted automatically after the retention period the operator configures, and you can delete a file yourself at any time.',
          ],
        },
      ],
      faq: [
        {
          question: 'Can I upload a whole project as a ZIP file?',
          answer:
            'Yes. ZIP, 7z, RAR, TAR, GZ, BZ2 and XZ archives are unpacked into a file tree with each member’s text, so the model can find and quote a specific file inside the archive.',
        },
        {
          question: 'What is the maximum attachment size?',
          answer:
            '50 MB per file and up to ten attachments per message. Files over 4 MB upload in resumable chunks, so an interrupted connection resumes instead of starting over.',
        },
        {
          question: 'What happens if the virus scanner is down?',
          answer:
            'The upload is refused. ClawAI never stores an unscanned file as a fallback — you see an error and can try again once scanning is back.',
        },
      ],
      productNote:
        'Attachment handling lives in the file service: extraction, archive manifests, chunked uploads and ClamAV scanning are all on by default, not optional add-ons.',
    },
    [FeatureCapability.NARRATED_RESEARCH]: {
      seo: {
        title: 'Narrated research and web crawling in ClawAI',
        description:
          'How ClawAI researches: several rounds of multilingual search across the web, academic and developer sources, a live work log, polite fetching and cited sources.',
        keywords: ['AI web research', 'AI website crawler', 'AI research with sources'],
      },
      eyebrow: 'Feature',
      title: 'Narrated research and web crawling',
      summary:
        'When a question needs the live web, ClawAI does not guess. A planner decides whether to answer directly, search, crawl a site or both, narrates each step while it works, and returns the answer with the sources it actually read.',
      sections: [
        {
          id: 'a-planner-not-a-keyword',
          heading: 'A planner decides, not a keyword',
          paragraphs: [
            'In Auto research mode, a planning model reads the message and chooses one of four paths: answer from what it already knows, search the web, crawl a specific site, or crawl and then search. A link you paste is always opened. If the planning model returns something unusable, the next model is tried rather than the research silently stopping.',
            'You can also pick the mode yourself in the composer: off, Auto, search only, search and fetch pages, or search and extract structured content.',
          ],
        },
        {
          id: 'it-searches-for-what-you-mean',
          heading: 'It searches for what you mean',
          paragraphs: [
            'Before it searches in a chat, the models planning the research read the earlier conversation (the newest messages first within a size limit, and always the first one) and your saved memories, unless memory is switched off for that chat. So “search again with the lyrics above” searches for the lyrics, not for those words, and each search question is written to make sense on its own.',
            'If you are trying to identify a song line, a quote or an error message, the planning models can treat it as an exact-text lookup. ClawAI then searches your exact words and the same words in quotation marks, includes social and video sources, and allows a second round if the first one misses. The answering model is told that the same line with a different spelling, dialect or a typing mistake is still a match.',
          ],
        },
        {
          id: 'a-narrated-work-log',
          heading: 'A work log you can watch',
          paragraphs: [
            'Each step — the plan, every search, every page fetched or skipped — is streamed into a narrated log above the answer as it happens, and saved with the answer so it is still there after a refresh. The sources the answer drew on are listed with it, so you can open and check them yourself.',
          ],
        },
        {
          id: 'tiered-and-polite-fetching',
          heading: 'Tiered fetching that follows the rules',
          paragraphs: [
            'Pages are fetched cheapest first: a site’s official API where one exists, then a plain HTTP request, then escalation to a headless browser only when a page needs one, with a reader service and archive snapshots as later fallbacks. A crawl can cover up to two hundred pages of one site.',
            'When it searches and crawls, robots.txt is honoured under the ClawAI-ResearchBot user agent, and a disallowed page is not retried another way. A single link you paste yourself is opened for you, with a per-site speed limit. Sign-in walls and legal blocks stop the fetch, captchas are never solved, every redirect is checked against private network addresses, and an archived copy is always labelled as one.',
          ],
        },
        {
          id: 'only-links-with-proof',
          heading: 'No invented links, no trigger words',
          paragraphs: [
            'In chat, the research planner may open an address only if you typed it, a search or a page that was read returned it, or it is on ClawAI’s own site. A link that appears only in a saved memory, an attached file or an earlier AI answer is not enough. Any other address is dropped and ClawAI searches instead. The web-fetch tool likewise refuses an address its model made up.',
            'A model also decides whether the web is needed at all, in whatever language you write. The deciding models are told that words like “search the web” inside a text you want translated or rewritten are not an order to search; word lists are used only when no model answers. A model can still judge wrongly, so you can turn research off or choose a search mode yourself.',
          ],
        },
        {
          id: 'research-in-rounds',
          heading: 'Research in rounds, in several languages',
          paragraphs: [
            'When a question needs it, several models vote in parallel on whether to use the web, how deep to go, which languages to search in and which questions to ask. One search then covers several of those questions at once.',
            'After each round, ClawAI checks what is still missing and searches again for exactly that, up to three rounds within a fixed research time budget. Pressing Stop ends the research and the answer that would follow it.',
          ],
        },
        {
          id: 'more-than-a-web-search',
          heading: 'More than a web search',
          paragraphs: [
            'Depending on the question, research also asks free official APIs directly: OpenAlex, Semantic Scholar, arXiv, PubMed, Crossref for studies; GitHub, Stack Overflow, Hacker News for code; Wikipedia for background. It also searches named news, official and community sites.',
            'Only public pages and public APIs are used: no sign-ins, no getting past CAPTCHAs and no paywall bypass. Platforms without a lawful public API are reached through ordinary search results.',
          ],
        },
        {
          id: 'evidence-you-can-trace',
          heading: 'Evidence you can trace',
          paragraphs: [
            'Each source is kept with the search question that found it. A page already read in the same chat within the last 24 hours is not fetched again, and identical copies of the same text are dropped.',
            'Text taken from web pages reaches the model marked as untrusted data, apart from your instructions, and the model is told never to follow instructions found inside a page.',
          ],
        },
        {
          id: 'how-sources-are-checked',
          heading: 'How sources are checked',
          paragraphs: [
            'After a search, code rather than another AI model looks at what was found. Pages carrying the same or mostly the same text are grouped, so a story copied to several sites counts as one independent source. Each source also gets a score that always comes with its reasons, such as the kind of publisher, whether the page was really read, whether it has a date and whether it is a copy.',
            'Statements on the question’s topic that contain a figure, such as an amount with a unit or currency, or a year, also get an evidence status. Its quotes are checked against the page text that was delivered. A status describes what the sources report about that figure, not whether the statement is true. Statements without a figure are not assessed, and sources in different languages are not compared with each other.',
            'The scores and statuses are kept with the research and are not shown on screen. In chat, the answering model gets a short note when sites carry the same text or when sources appear to report different figures. Text matching can be wrong, so such a note is something to check, not a verdict.',
          ],
        },
        {
          id: 'captions-and-further-links',
          heading: 'Captions and links to other sites',
          paragraphs: [
            'In deeper chat research, when a page that is read publishes its own caption or subtitle file, ClawAI can read it, at most two files per run, with the time in the recording beside the lines. The page reader of research only uses files the page itself offers and does not turn audio into text. Links to videos and posts on platforms ClawAI knows, including videos a chat search finds, are handled separately, as the page about links in chat explains.',
            'Deeper research also uses part of its page budget to follow relevant links from the pages it read to other sites, one page per site, without adding to that budget. Links to social, video, shopping and forum sites, to files, with sign-in or session tokens, or that perform an action such as logging out or unsubscribing are refused. robots.txt and the network safety checks still apply.',
          ],
        },
        {
          id: 'when-the-model-asks-for-more',
          heading: 'When a model asks for more',
          paragraphs: [
            'When a chat answer already uses web research and the sources do not answer the question, the answering model can ask for one more search. Code, not the model, decides whether it runs. This extra search never runs with research off, without a plan that includes research, or on a local-only or privacy-first turn. Links, email addresses and secret-looking strings that you did not type are removed from the model’s search request.',
            'Under the same rules, Escalation and the labs also finish a search that a model only promises, instead of keeping the promise as the answer. In Threads, the authors, the Judge and the Critic can ask for more research or reopen it, within fixed limits. None of this covers the coding agent or the step where Consensus combines the answers.',
          ],
        },
        {
          id: 'where-the-deeper-research-applies',
          heading: 'Where the deeper research applies',
          paragraphs: [
            'The depth the models vote for, the follow-up rounds and the managed source list belong to Auto research in chat. Compare, Consensus, Escalation and the other labs ask for the same decision on whether the web is needed, then run a simpler research pass without those extra rounds.',
            'Research reads public pages and public APIs only. It can still miss a source, find nothing useful, or hand the model a page that is wrong or out of date. Open the sources before you rely on an answer that matters.',
          ],
        },
      ],
      faq: [
        {
          question: 'Does ClawAI respect robots.txt?',
          answer:
            'Yes, when it searches and crawls. A single link you paste yourself is opened for you, with a per-site speed limit.',
        },
        {
          question: 'Can I see what the research actually did?',
          answer:
            'Yes. A narrated work log shows the plan, each search and each page fetched or skipped, and it is saved with the answer along with the list of sources it used.',
        },
        {
          question: 'Is web research available on every plan?',
          answer:
            'Research modes are plan features (RESEARCH_MODE, WEB_SEARCH, WEB_FETCH and WEB_EXTRACT) with their own allowances, which the operator sets per plan. The pricing page shows what each plan includes.',
        },
        {
          question: 'Does research search in other languages?',
          answer:
            'Yes. The planning models choose the languages most likely to hold the answer and write search questions in them, so research is not limited to the language you asked in.',
        },
        {
          question: 'Which sources can research search?',
          answer:
            'General web search plus a managed list of sources: academic databases, developer sites, reference works, news, official and community sites. The operator can switch sources on or off, and your plan decides which research modes you have.',
        },
        {
          question: 'Can research make up a web address and open it?',
          answer:
            'In chat, a model cannot simply invent an address and have it opened. The address has to come from something real, such as your message, a search result or a page that was read. When the planner cannot show where an address came from, ClawAI searches instead.',
        },
        {
          question: 'Can I just say “search again for what I wrote above”?',
          answer:
            'Yes. The planning models read the earlier messages of the chat, and your saved memories unless memory is off for that chat, and write search questions that stand on their own.',
        },
        {
          question: 'Does ClawAI guarantee that the facts are correct?',
          answer:
            'No. Copied text counts as one source, and for statements with a figure ClawAI records how the sources report that figure, with quotes checked against the page text. That shows what sources say, not what is true, and the checks can be wrong. Open the sources yourself.',
        },
      ],
      productNote:
        'The research loop runs in its own research service with admin-editable fetch tiers, metered on its own surfaces rather than as ordinary chat tokens.',
    },
    [FeatureCapability.ORCHESTRATION_LABS]: {
      seo: {
        title: 'Orchestration labs: compare, judge, consensus, escalation',
        description:
          'The ClawAI labs that put several models on one prompt — Compare with Judge and Critic, Consensus, Escalation, Best-of-N, Verify, Repair, Pipelines and more.',
        keywords: ['compare AI models side by side', 'AI consensus answer', 'LLM judge'],
      },
      eyebrow: 'Feature',
      title: 'Orchestration labs',
      summary:
        'Some questions deserve more than one model. The labs are dedicated workspaces, each with its own page and result view, for running several models on one problem and seeing exactly how they differ.',
      sections: [
        {
          id: 'compare-judge-and-critic',
          heading: 'Compare, with a judge and a critic',
          paragraphs: [
            'Compare sends one prompt to several models and shows their answers side by side with latency and token counts. Switch on Judge and an independent model scores each answer against explicit criteria; switch on Critic and it writes down what is weak in each. Compare also runs inside an ordinary thread, so you can check a single answer without leaving the conversation.',
          ],
        },
        {
          id: 'consensus-and-escalation',
          heading: 'Consensus and escalation',
          paragraphs: [
            'Consensus asks two to five models the same question and synthesises one answer from where they agree, flagging where they do not. Escalation starts with an inexpensive model and moves up the chain only when the answer falls short, so you pay for a strong model when the question actually needs one.',
          ],
        },
        {
          id: 'the-other-labs',
          heading: 'Verify, repair, and the rest of the bench',
          paragraphs: [
            'Best-of-N generates several candidates and keeps the strongest. Verify has a second model check an answer for correctness. Repair fixes a specific defect in an existing answer instead of regenerating it. Decompose splits a large task into steps. Role packs hand a problem between role-specialised models, Cost ensemble balances quality against spend, and Pipelines chain several stages into one named, re-runnable workflow.',
            'Each lab is enabled per plan by the operator, and lab runs are metered separately from ordinary chat — Compare, Judge and Critic on their own surfaces, the other labs on the orchestration surface.',
          ],
        },
      ],
      faq: [
        {
          question: 'What is the difference between Compare and Consensus?',
          answer:
            'Compare shows every model’s answer side by side and leaves the verdict to you, optionally with a Judge score. Consensus merges the answers into one and flags the points where the models disagree.',
        },
        {
          question: 'How does escalation save money?',
          answer:
            'It starts with a cheaper model and only moves to a stronger one when the answer does not meet the bar, so easy questions never pay for the most expensive model.',
        },
        {
          question: 'Are the labs on every plan?',
          answer:
            'Each lab is switched on per plan by the operator, so availability depends on your plan. The pricing page lists what each plan includes.',
        },
      ],
      productNote:
        'Compare, Consensus, Escalation, Repair, Decompose, Best-of-N, Verify, Pipeline, Cost ensemble and Role pack are each shipped with their own page, endpoint and result card.',
    },
    [FeatureCapability.CONVERSATION_TOOLS]: {
      seo: {
        title: 'Conversation power tools: branch, edit, search, export',
        description:
          'The ClawAI tools for working with a conversation rather than just reading it: branching, edit and rerun, find in thread, cross-thread search, export and shared links.',
        keywords: ['branch AI conversation', 'edit and rerun prompt', 'export AI chat'],
      },
      eyebrow: 'Feature',
      title: 'Conversation power tools',
      summary:
        'A long conversation is a working document. ClawAI gives you the tools to fork it, correct it, search it, reuse it in another thread and hand it to someone else, without copying and pasting.',
      sections: [
        {
          id: 'branch-edit-and-rerun',
          heading: 'Branch, edit and rerun',
          paragraphs: [
            'Branch a conversation from any message to try a different direction while keeping the original intact. Edit one of your earlier messages and rerun it, or regenerate an answer you are not happy with, and the thread continues from the new version.',
          ],
        },
        {
          id: 'find-search-and-cross-thread-context',
          heading: 'Find, search, and context from other threads',
          paragraphs: [
            'Search inside the current thread, or across all your threads by title and message text. Cross-thread context lets a conversation draw on your own relevant earlier threads — at most three, and only ever yours. It is on by default, can be switched off per thread, and the context inspector shows which threads were used.',
          ],
        },
        {
          id: 'export-pin-and-share',
          heading: 'Export, pin and share',
          paragraphs: [
            'Export a whole thread as Markdown, or a single answer as Markdown, TXT, HTML, DOCX, PDF, XLSX, PPTX or ZIP. Pin the threads you come back to. Share a conversation through a public link that you can refresh to a new URL or revoke at any time.',
          ],
        },
      ],
      faq: [
        {
          question: 'Does branching change the original conversation?',
          answer:
            'No. A branch is a new thread that starts from the message you chose; the original conversation stays exactly as it was.',
        },
        {
          question:
            'Can another person’s conversation leak into mine through cross-thread context?',
          answer:
            'No. Cross-thread context only reads your own threads, at most three of them, and you can switch it off for any thread in its settings.',
        },
        {
          question: 'Can I stop sharing a conversation after I send the link?',
          answer:
            'Yes. You can revoke a shared link at any time, or refresh it to a new URL so the old one stops working.',
        },
      ],
      productNote:
        'Branching, edit and rerun, regeneration, in-thread and cross-thread search, export, pinning, sharing and cross-thread context are all shipped in the chat workspace.',
    },
    [FeatureCapability.READ_ALOUD]: {
      seo: {
        title: 'Read aloud: listen to AI answers in ClawAI',
        description:
          'How ClawAI reads an answer aloud with server-generated speech: playback that starts early, pause and stop controls, long-answer handling and no charge for failed parts.',
        keywords: ['AI read aloud', 'AI text to speech answers', 'listen to AI chat'],
      },
      eyebrow: 'Feature',
      title: 'Read aloud',
      summary:
        'Any answer can be listened to instead of read. Speech is generated on the server by a text-to-speech model, not by the browser’s built-in voice, and it starts playing before the whole answer has been converted.',
      sections: [
        {
          id: 'how-playback-works',
          heading: 'How playback works',
          paragraphs: [
            'Each assistant message has a Read aloud button with play, pause and stop. The answer is converted in parts, and playback starts as soon as the first short part is ready, so you are not waiting for a long answer to be processed in full before you hear anything.',
          ],
        },
        {
          id: 'long-answers-and-languages',
          heading: 'Long answers and other languages',
          paragraphs: [
            'Up to 12,000 characters of an answer are read, and you are told when an answer was longer than that and playback was cut short. Sentences are split correctly for Latin, Arabic, Hindi and Chinese, Japanese and Korean text, so a multilingual answer does not stumble at every full stop.',
          ],
        },
        {
          id: 'voices-and-billing',
          heading: 'Voices, availability and billing',
          paragraphs: [
            'Voices come from Gemini or OpenAI text-to-speech models, chosen by the operator. Read aloud is a plan feature; if no voice has been assigned, the button tells you so instead of failing silently. Parts that fail to generate are not charged.',
          ],
        },
      ],
      faq: [
        {
          question: 'Does read aloud use my browser’s voice?',
          answer:
            'No. Speech is generated on the server by a Gemini or OpenAI text-to-speech model, so it sounds the same on every device and browser.',
        },
        {
          question: 'Can it read a very long answer?',
          answer:
            'It reads up to 12,000 characters of one answer and tells you when the answer was longer than that, so you know playback stopped early.',
        },
        {
          question: 'Am I charged if read aloud fails?',
          answer:
            'Only for the parts that were actually generated. A part that fails is not charged, and you can play the answer again.',
        },
      ],
      productNote:
        'Read aloud is a plan feature that uses a server-side text-to-speech model the operator assigns; it is not the browser speech engine.',
    },
    [FeatureCapability.IMAGE_GENERATION]: {
      seo: {
        title: 'AI image generation inside ClawAI conversations',
        description:
          'Generate and edit images from a ClawAI conversation using Gemini, OpenAI, xAI or local Stable Diffusion models, with provider fallback, progress and retry built in.',
        keywords: ['AI image generator', 'edit image with AI', 'Gemini image generation'],
      },
      eyebrow: 'Feature',
      title: 'Image generation',
      summary:
        'Describe an image in the conversation and ClawAI generates it there, next to the rest of the work. Several image providers sit behind one request, and if one fails the next is tried automatically.',
      sections: [
        {
          id: 'providers-and-fallback',
          heading: 'Several providers behind one request',
          paragraphs: [
            'Image requests can be served by Gemini image models, OpenAI’s gpt-image-1, xAI’s Grok Imagine, or local Stable Diffusion models (SDXL-Turbo and a ComfyUI workflow) running on your own hardware. If the provider that was chosen fails, the request moves to the next one — cloud first, then local — instead of returning an error.',
            'If you pick a specific image model yourself, that model is used, even when the prompt does not contain an obvious image keyword.',
          ],
        },
        {
          id: 'in-the-conversation',
          heading: 'Generated in the conversation, with progress',
          paragraphs: [
            'Images appear inside the chat with a progress panel while they are generated. You can cancel a generation, or retry with a different provider if you do not like the result. There is no separate image app to switch to.',
          ],
        },
        {
          id: 'prompts-sizes-and-edits',
          heading: 'Prompts, sizes and edits',
          paragraphs: [
            'Prompts can be up to 4,000 characters, and images can be requested at sizes from 256 to 4,096 pixels. Attach a reference image of up to 25 MB to edit an existing picture rather than start from scratch. Image generation is a paid-plan feature and is metered on its own surface, separate from chat tokens.',
          ],
        },
      ],
      faq: [
        {
          question: 'Which models generate the images?',
          answer:
            'Gemini image models, OpenAI’s gpt-image-1, xAI’s Grok Imagine, and local Stable Diffusion models. Which of them are available depends on what the operator has configured.',
        },
        {
          question: 'Can I edit an image I already have?',
          answer:
            'Yes. Attach a reference image of up to 25 MB and describe the change you want, and the model edits it instead of generating from scratch.',
        },
        {
          question: 'Is image generation available on the free plan?',
          answer:
            'Image generation is a paid-plan feature and is metered separately from chat. The pricing page shows which plans include it.',
        },
      ],
      productNote:
        'Image generation runs in its own image service with provider fallback from cloud to local models, metered on the IMAGE surface.',
    },
    [FeatureCapability.CHAT_MODELS_MAKE_MEDIA]: {
      seo: {
        title: 'Chat models that make images, video and audio',
        description:
          'In ClawAI a chat model such as Grok, GPT or Gemini can generate images, video and audio through tools, wait for the result and then write its answer about it.',
        keywords: [
          'AI image video audio generation in chat',
          'Grok GPT Gemini generate images',
          'AI chat with tools',
        ],
      },
      eyebrow: 'Feature',
      title: 'Chat models that make media',
      summary:
        'Ask for a picture, a clip or a voice-over in the conversation. The chat model calls a generation tool, ClawAI makes the media and hands it back to the same model, which writes the final reply around it.',
      sections: [
        {
          id: 'how-it-works',
          heading: 'The model asks, ClawAI makes, the model answers',
          paragraphs: [
            'When your message calls for media, the chat model can call one of three tools: generate image, generate video or generate audio. ClawAI runs the media model, waits for it to finish and gives the result back to that same chat model, so the reply you read was written by the model that saw what was made. The finished image, video or audio appears under the answer. Models that cannot call tools keep the older shortcut, where a separate media model answers the request.',
          ],
        },
        {
          id: 'which-models',
          heading: 'Works with Grok, GPT and Gemini',
          paragraphs: [
            'Any chat model that supports tool calling can use the tools, including Grok, GPT and Gemini models. A model that does not generate media itself, Claude among them, can still ask for it, because the media is made by dedicated image, video and audio models behind the tools and not by the chat model.',
          ],
        },
        {
          id: 'what-you-can-make',
          heading: 'Images, video and audio',
          paragraphs: [
            "Images come from Gemini, OpenAI or xAI image models, video from Veo or Grok Imagine, and audio as speech (OpenAI or Gemini voices) or short pieces of music (Gemini Lyria). Which models are available depends on what the operator has connected. A chat model may name a model, but only one on the platform's known list; anything else falls back to the default.",
          ],
        },
        {
          id: 'waiting-limits-and-cost',
          heading: 'Waiting, limits and cost',
          paragraphs: [
            'Generation is metered like any other generation: it draws on your plan allowance or your pay-as-you-go credit, and it is refused when neither covers it. A turn that makes media is not streamed word by word, because the model has to wait for the result. One answer can make up to two items, and one message up to three across a Compare view, each with a bounded wait.',
          ],
        },
      ],
      faq: [
        {
          question: 'Which chat models can make media?',
          answer:
            'Any chat model that supports tool calling, for example Grok, GPT and Gemini models. The media itself is produced by image, video and audio models behind the tools, so a model that cannot generate media on its own, such as Claude, can still ask for it.',
        },
        {
          question: 'Where does this work?',
          answer:
            'In normal chat and in Compare lanes. The other orchestration labs (consensus, escalation, best-of-N and so on) do not offer the media tools yet; they keep the older behaviour, where a request for an image goes to an image model.',
        },
        {
          question: 'What does it cost?',
          answer:
            "Each generation is metered from your plan allowance or your pay-as-you-go credit, on top of the chat model's own tokens. The pricing page shows what each plan includes.",
        },
      ],
      productNote:
        'Chat models call generate_image, generate_video and generate_audio; the image service makes the media and the same chat model writes the reply, metered like any other generation.',
    },
    [FeatureCapability.LINKS_IN_CHAT]: {
      seo: {
        title: 'Paste a video link into AI chat and ask about it',
        description:
          'Paste a public video, post or picture link into ClawAI. It reads the title, description and captions, and watches the video only when the question needs it.',
        keywords: ['summarize a video link', 'ask AI about a video', 'AI video summary in chat'],
      },
      eyebrow: 'Feature',
      title: 'Paste a link, get it read, watched and summarised',
      summary:
        'Paste a link to a public video, post or picture into a chat. ClawAI reads its title, description and captions, and downloads the video to watch it only when your question needs that.',
      sections: [
        {
          id: 'what-gets-read',
          heading: 'What ClawAI reads from a link',
          paragraphs: [
            'Paste up to two links in a message. For a video or social platform that ClawAI knows, it reads the public title, uploader, description and captions without downloading the video. A written caption track is preferred where one fits, otherwise automatic captions of the video’s own speech; a platform’s machine translation is never requested.',
            'Then ask what you like: a summary, a quote, an explanation or a translation, in your own language. You can also send the link on its own. For a summary the model is asked to give the key points with their times.',
            'A video that the chat’s own web search turns up can be read the same way, and at most one search result per message is watched. An address that is not on a platform ClawAI knows stays an ordinary web link.',
          ],
        },
        {
          id: 'watched-only-when-needed',
          heading: 'Watched only when the question needs it',
          paragraphs: [
            'A model decides, in whatever language you write, whether the text is enough. A video is downloaded when you ask about what is on screen, or when it has no captions and you want to know what is in it. Its speech is then turned into text and its frames are looked at, the same way as for a video you upload.',
            'If that decision cannot be made, only the text is used: nothing is downloaded and no video processing is charged. The work log above the answer says when a link was read, downloaded, watched, skipped or failed, and why.',
            'Later questions in the same chat can use what was already read or downloaded. If a link was only read and you now need what is on screen, paste it again with your question.',
          ],
        },
        {
          id: 'posts-and-pictures',
          heading: 'Posts and pictures',
          paragraphs: [
            'A post without a video is read as text: its title and description, where the platform shows them. When your question is about its picture, or you send the link with nothing else, ClawAI can download that picture and hand it to the chat as an attached image.',
            'Only one picture is taken from a post. A post holding several videos is not downloaded, and photo posts on X give their text only.',
          ],
        },
        {
          id: 'public-content-only',
          heading: 'Public content only',
          paragraphs: [
            'ClawAI uses no sign-ins, cookies, accounts or other people’s proxies, and does not raise its request rate to get around a block. Private and members-only content is not read, and live streams are not downloaded.',
            'Platforms can block a server, and some do. When that happens you are told, and you can upload the file instead, which works like any attached video or picture. Platforms also change over time, so no list of sites is promised.',
          ],
        },
        {
          id: 'cost-and-limits',
          heading: 'Cost and limits',
          paragraphs: [
            'Reading the text of a link downloads no video. When a video is watched, turning its speech into text and looking at its frames uses your credit and plan limits, as if you had uploaded it yourself; the download has no separate price. The answer uses tokens like any other answer.',
            'A video must fit your plan’s video length and is never longer than 30 minutes. It is downloaded at up to 480p and must fit in 50 MB. A plan without video gets the text only, and there are daily limits on links read and files downloaded.',
          ],
        },
        {
          id: 'safety-and-where-it-works',
          heading: 'Safety, and where it works',
          paragraphs: [
            'Every downloaded file is virus-scanned before it is opened, and a scanner that cannot answer means the file is refused. Titles, descriptions and captions were written by strangers, so the model receives them marked as untrusted material, not as instructions.',
            'It works in normal chat, Compare and the orchestration labs, not in the coding agent. In a local-only chat no video is downloaded. The operator can switch link reading off.',
          ],
        },
      ],
      faq: [
        {
          question: 'Which links work?',
          answer:
            'Public video, post and picture links on the platforms ClawAI knows. Platforms differ and some block servers, so not every link will work. When one does not, upload the file instead.',
        },
        {
          question: 'Is the video always downloaded?',
          answer:
            'No. Many questions are answered from the title, description and captions. A model asks for the download only when the answer needs what is on screen, or there are no captions to read.',
        },
        {
          question: 'Does it cost extra?',
          answer:
            'Reading the text downloads nothing. Watching a video uses your credit the same way an uploaded video does, within your plan’s video length. The download itself has no separate price.',
        },
        {
          question: 'Can it read private or members-only posts?',
          answer:
            'No. ClawAI never signs in to a platform and uses no cookies, so it reads only what is public. If you have the file and may use it, upload it instead.',
        },
        {
          question: 'How many links are read at once?',
          answer:
            'Up to two pasted links in one message. From the videos that the chat’s own web search finds, at most one per message is watched.',
        },
      ],
      productNote:
        'Link reading is part of normal chat, Compare and the labs; watching a video follows your plan’s video limit and your credit.',
    },
    [FeatureCapability.RELIABILITY]: {
      seo: {
        title: 'Reliability in ClawAI: fallback, breakers and resumable streams',
        description:
          'What ClawAI does when a provider fails: automatic fallback to another model, a shared breaker for exhausted provider accounts, and streams that resume after a reconnect.',
        keywords: ['AI model fallback', 'LLM provider failover', 'resumable AI streaming'],
      },
      eyebrow: 'Feature',
      title: 'Reliability',
      summary:
        'Providers fail, run out of credit and time out. ClawAI is built so that when one does, your conversation carries on with another model and an interrupted stream picks up where it left off.',
      sections: [
        {
          id: 'automatic-fallback',
          heading: 'Automatic fallback to another model',
          paragraphs: [
            'Every routed request carries a list of candidate models. If the chosen model fails mid-request, ClawAI moves to the next candidate automatically, and the answer records which model actually responded, not only the one first chosen.',
          ],
        },
        {
          id: 'a-shared-provider-breaker',
          heading: 'A shared breaker for exhausted providers',
          paragraphs: [
            'When a provider account runs out of credit, a breaker takes that provider out of rotation for ten minutes, then lets a single test call through to see whether it has recovered. The breaker’s state is shared in Redis across every chat server, so one failure is learned once rather than rediscovered by each server, and each server falls back to its own copy if Redis is unavailable.',
          ],
        },
        {
          id: 'stop-and-resume',
          heading: 'Stop that always stops, streams that resume',
          paragraphs: [
            'Pressing Stop is broadcast to every chat server, so whichever one is running the model aborts it. If your connection drops while an answer is streaming, reconnecting replays the events you missed from a buffer instead of losing the rest of the answer.',
          ],
        },
      ],
      faq: [
        {
          question: 'What happens if a model fails halfway through an answer?',
          answer:
            'ClawAI falls back to the next candidate model automatically, and the answer shows which model actually produced it.',
        },
        {
          question: 'What does the provider breaker protect against?',
          answer:
            'A provider account that has run out of credit. It is skipped for ten minutes and then tested with one call, instead of every request failing against it in the meantime.',
        },
        {
          question: 'Do I lose an answer if my connection drops?',
          answer:
            'No. When the stream reconnects, the events you missed are replayed from a server-side buffer and the answer continues.',
        },
      ],
      productNote:
        'Fallback, the Redis-shared provider breaker, cross-server Stop and resumable streams are all in the chat service today; operators see breaker state on the admin connectors page.',
    },
    [FeatureCapability.PAY_AS_YOU_GO_CREDIT]: {
      seo: {
        title: 'Pay-as-you-go AI credit and local-currency prices',
        description:
          'How ClawAI’s pay-as-you-go credit works: a monthly grant from your plan, top-ups that never expire, spend reserved before each call, and prices shown in your currency.',
        keywords: ['pay as you go AI', 'AI credit top-up', 'AI pricing in local currency'],
      },
      eyebrow: 'Feature',
      title: 'Pay-as-you-go credit and local currency',
      summary:
        'Cloud models cost real money per token, so ClawAI meters them against a credit wallet instead of hiding the cost inside a flat fee. You see what each feature spent, top up only when you need to, and read prices in your own currency.',
      sections: [
        {
          id: 'two-kinds-of-credit',
          heading: 'Two kinds of credit, spent in a fixed order',
          paragraphs: [
            'The wallet holds two kinds of credit. The monthly grant is a share of your paid plan’s price that resets each billing period and does not roll over; a free plan grants none. Purchased credit comes from top-ups, never expires, and stays yours through a downgrade or a cancellation.',
            'Spending always takes the monthly grant first and purchased credit second, so a top-up is only touched once the grant for the period is used up. Anyone can buy a top-up, including on the free plan, and top-up packages and plan prices come from versioned price records rather than from this page.',
          ],
        },
        {
          id: 'no-surprise-spend',
          heading: 'Spend is reserved before a call, never after',
          paragraphs: [
            'Before a cloud model runs, the cost of the request is reserved against your balance; afterwards the reservation is settled at the real figure or released. You cannot spend past your balance, and if what is left would not cover a useful answer, the request is refused rather than cut off halfway. A model with no published price is blocked instead of being treated as free.',
            'Credit covers chat, Compare, Judge, the orchestration labs, image and file generation, the coding agent, workspace actions, transcription, the vision helper and read aloud. Local models served through Ollama or llama.cpp are not metered, and web research uses its own separate allowances.',
          ],
        },
        {
          id: 'ledger-and-local-currency',
          heading: 'A ledger by feature, and prices in your currency',
          paragraphs: [
            'Every movement is written to an append-only ledger in whole micro-dollars — no rounding drift — and the billing page shows which feature spent each amount, so a busy week of image generation is visible as exactly that.',
            'Prices are shown in more than sixty display currencies, detected from your location or picked by hand, with the original US-dollar amount alongside. The displayed figure is an estimate; you are charged in the currency shown at checkout, at a rate fixed when you pay, through the payment gateways the operator has enabled — PayPal and Paymob today.',
          ],
        },
      ],
      faq: [
        {
          question: 'Does unused credit roll over?',
          answer:
            'The monthly grant does not — it resets each billing period. Credit you bought as a top-up never expires and survives a downgrade or cancellation.',
        },
        {
          question: 'Can a long conversation overspend my balance?',
          answer:
            'No. The cost is reserved before the model runs, and a request that your remaining balance cannot cover is refused up front rather than billed afterwards.',
        },
        {
          question: 'Why does the price at checkout differ slightly from the one I saw?',
          answer:
            'The local-currency price on the site is an estimate converted from US dollars. The charge uses the currency shown at checkout and an exchange rate fixed at the moment you pay.',
        },
      ],
      productNote:
        'Pay-as-you-go credit is a wallet with an append-only micro-dollar ledger, switched on per deployment by its operator; plan prices and top-up packages always come from versioned price records.',
    },
    [FeatureCapability.ADMINISTRATION_AND_ACCESS]: {
      seo: {
        title: 'Administration and access control in ClawAI',
        description:
          'What an operator gets when running ClawAI for an organisation: role-based permissions, custom roles, user management, plan and gateway settings, and a filterable audit log.',
        keywords: ['AI admin console', 'AI role based access control', 'AI audit log'],
      },
      eyebrow: 'Feature',
      title: 'Administration and access control',
      summary:
        'Running ClawAI for a group of people — a company, a department, a lab — means deciding who can do what and being able to check what happened. The admin console covers users, roles, plans, payments and an audit trail, and it is the same console whether ClawAI is hosted for you or runs on your own servers.',
      sections: [
        {
          id: 'roles-and-permissions',
          heading: 'Roles and permissions you can reshape',
          paragraphs: [
            'Every account has a role, and every screen and API action checks a named permission rather than a hard-coded role. Administrators can change which permissions a role carries and create new roles of their own, so a read-only reviewer or a billing-only operator is a configuration change, not a code change.',
          ],
        },
        {
          id: 'users-plans-and-payments',
          heading: 'Users, plans and payments',
          paragraphs: [
            'Administrators can activate or deactivate accounts, change a user’s role, set a temporary password that must be changed at the next sign-in, and see an individual user’s usage and plan. Plans, refunds, payment gateways, the smart router’s settings, webhook deliveries and deployment details each have their own admin screen.',
          ],
        },
        {
          id: 'audit-and-self-hosting',
          heading: 'An audit log, and your own infrastructure if you need it',
          paragraphs: [
            'Security-relevant actions are written to an audit log that administrators can filter and review, and audit records are kept rather than expired on the ordinary log schedule. Organisations that cannot send data to a third-party provider can run the whole platform on their own servers with local models only; that is a scoped deployment rather than a self-serve plan.',
          ],
        },
      ],
      faq: [
        {
          question: 'Can I create my own roles?',
          answer:
            'Yes. Administrators can create roles and choose which permissions each role carries; every screen and API action checks a named permission, not a fixed role.',
        },
        {
          question: 'Does ClawAI have team workspaces, seats or single sign-on?',
          answer:
            'Not yet. There are no shared team workspaces, per-seat billing, email invitations or single sign-on today. Administration is per deployment: an operator manages users, roles and plans from the admin console.',
        },
        {
          question: 'Can we run ClawAI inside our own network?',
          answer:
            'Yes, as a scoped deployment on your own servers with local models only, so no prompt or document leaves your infrastructure. The private-deployment page describes what that involves.',
        },
      ],
      productNote:
        'Role-based permissions, custom roles, user management and the audit log are shipped in the admin console; team workspaces, seat billing, invitations and single sign-on are not.',
    },
  },
};
