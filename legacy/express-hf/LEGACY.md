# Legacy: Express RAG agent on Hugging Face Spaces

Kept as development history. Not built, deployed or run anymore.

## What it was

The first backend for the portfolio's "Ask Me" terminal (2025 – 2026):

- **Runtime:** Node.js + Express in a Docker container on Hugging Face Spaces (`server.js`, `Dockerfile`).
- **Embedding:** `Xenova/all-MiniLM-L6-v2` (384 dims, English only) run in-process with `@huggingface/transformers` (`embed.js`).
- **Vector search:** Supabase pgvector, RPC `match_documents_portfolio` (top 3, threshold 0.25). The SQL for that function was never in the repo.
- **LLM:** Groq `llama-3.1-8b-instant` with one tool, `download_cv` (`tools.js`, `build-promt.js`).
- **Ingestion:** `seed.js` embedded `knowledge.json` and upserted it into the `documents` table.
- **Keep-alive:** a GitHub Actions cron pinged `/heartbeat` once a day.

## Why it was replaced (December 2026)

- Groq shut down `llama-3.1-8b-instant` on 2026-08-16.
- The Supabase free project paused after a week without activity; GitHub disabled the keep-alive workflow after 60 days without repository activity, and its URL was wrong (404) anyway.
- CORS allowed `https://duypt14.is-a.dev/` with a trailing slash, so the live site was blocked.
- The English-only embedding model retrieved poorly for Vietnamese questions.

Replaced by the Cloudflare Worker at the repository root: Workers AI (`bge-m3` embeddings, `glm-4.7-flash`), Supabase `documents_v2` (1024 dims), a Worker cron for keep-alive, and SSE streaming.

`README.md` in this folder is the original README, including the Hugging Face Space front matter.
