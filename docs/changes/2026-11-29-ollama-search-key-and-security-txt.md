# Ollama web search uses your key, and a security contact file

## Ollama web search

Production already had an Ollama key on the Ollama connector, but the research search provider
did not read it. Every Ollama web search went out without a key, Ollama refused it, and results
were scraped from other search engines instead, often too weak to use.

The search provider now uses the connector's key when it has none of its own. It only does this
for ollama.com. Nothing needs to be configured.

Checked on production before the change: without the key, refused (401); with the existing key,
3 results (200). Checked locally after the change: 5 results straight from ollama.com.

## Security contact

`/.well-known/security.txt` now tells security researchers to use the site's contact page.
