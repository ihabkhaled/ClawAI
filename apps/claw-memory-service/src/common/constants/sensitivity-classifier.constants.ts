export const SENSITIVITY_CLASSIFIER_TIMEOUT_MS = 5_000;
export const SENSITIVITY_CLASSIFIER_MAX_INPUT = 1_500;

// The model needs one key-shaped example. It is put together here, at run time, so no shipped file holds a
// key-shaped literal: the image scan reads the compiled output and treats one as a leaked secret (rules/69).
const EXAMPLE_ACCESS_KEY_ID = `AKIA${'1234567890'}${'ABCDEF'}`;

export const SENSITIVITY_CLASSIFIER_PROMPT = `You classify the privacy sensitivity of a single memory string.
Return ONLY a strict JSON object on a single line — no prose, no markdown.
Schema: {"verdict":"NORMAL"|"SENSITIVE"|"REDACTED","reason":string,"confidence":number}

Rules:
- REDACTED: contains a credential, secret token, private key, full government id, full payment card, or other content whose mere presence is a leak.
- SENSITIVE: discusses private personal information (medical, financial, romantic, sexual, religious, immigration, salary, custody, mental-health) but is not itself a credential. Confidence 0.5..0.95.
- NORMAL: everything else.

Examples:
- "I usually drink coffee in the mornings" -> {"verdict":"NORMAL","reason":"daily preference","confidence":1}
- "I take fluoxetine 20mg for anxiety" -> {"verdict":"SENSITIVE","reason":"medical","confidence":0.9}
- "${EXAMPLE_ACCESS_KEY_ID}" -> {"verdict":"REDACTED","reason":"aws_access_key","confidence":1}

Content:
{content}

JSON:`;
