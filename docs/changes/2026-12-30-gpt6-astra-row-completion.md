# 2026-12-30: GPT-6 Astra price rows completed (model cost seed v25)

Source: the Standard tier of https://developers.openai.com/api/docs/pricing, read 2026-12-30.
Per million tokens: $8 input, $0.40 cached input, $10 cache write (30 minutes), $40 output;
above 272,000 input tokens $16 / $0.80 / $60.

Direct OpenAI rows `gpt-6.3-astra`, `gpt-6.3-astra-healthcare` and `gpt-6.2-astra-healthcare`
(entered by an administrator):

| Field                               | Before                           | After             |
| ----------------------------------- | -------------------------------- | ----------------- |
| Input, cached input, output         | $8 / $0.40 / $40                 | unchanged         |
| Cache write                         | none, billed as input ($8)       | $10               |
| Above 272K input                    | none, billed at $8 / $0.40 / $40 | $16 / $0.80 / $60 |
| Class of `gpt-6.3-astra-healthcare` | STANDARD                         | ULTRA             |

Effect on money:

1. Until this change these three models were **under-charged**: cache-write tokens by 20%, and a
   prompt above 272K input at half the input price and two thirds of the output price. Past usage
   is not re-billed.
2. `gpt-6.3-astra-healthcare` is no longer open to plans that only reach STANDARD models. It now
   matches `gpt-6.2-astra-healthcare` and `gpt-6.3-astra`.

The fill only adds what is empty and only raises a class; a rate an administrator entered stays.
`gpt-6-astra-healthcare` keeps no cache-write rate because OpenAI publishes none for it.

OpenAI states the `gpt-6.3-astra-healthcare` and `gpt-6.2-astra-healthcare` rates are promotional "at least
through December 31, 2026" (developers.openai.com/api/docs/pricing, read 2026-12-30). Re-read that page on
2027-01-01 and update the rows if the rates changed.
