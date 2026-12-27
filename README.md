# portfolio-rag-agent

Backend of the **Ask Me** terminal on [duypt14.is-a.dev](https://duypt14.is-a.dev). A visitor asks a question about me; the Worker finds the most relevant facts in `knowledge.json` (RAG) and streams an answer written in the first person.

## Architecture

```
browser ──POST /chat──▶ Cloudflare Worker
                          ├─ rate limit: 5 req/min per IP + daily neuron cap (Durable Object)
                          ├─ embed question ── Workers AI  @cf/baai/bge-m3 (follow-ups: also with the previous question)
                          ├─ find facts ────── Supabase    rpc/search_knowledge (pgvector)
                          └─ answer (SSE) ──── Workers AI  @cf/zai-org/glm-4.7-flash
cron every 12h ─────────▶ ping Supabase so the free project never pauses
```

`search_knowledge` takes the 5 closest facts, then returns **every** fact of the best 2 topics (a topic is one project, company or type), plus the profile facts, project list and a summary of each project (facts tagged `description` or `tech`) that are always present. Each fact reaches the model with its topic as a label, so facts of one project are not used to answer about another.

| Path | What it does |
| --- | --- |
| `POST /chat` | Body `{ message, history? }` (message ≤ 500 chars, history ≤ 6 `{role, content}`). Replies with Server-Sent Events: `token {text}`, `tool {name}`, `done {id, neurons}`, then `saved {id}` if the question was kept for review, or `error {error}`. `429 {error:"rate_limited", scope:"ip"\|"daily"}` when limited. |
| `POST /feedback` | Body `{ id, rating: "up"\|"down", question, answer, context? }`; `id` comes from the `done` event. Stores the rating. |
| `GET /admin/questions` | The latest 200 saved questions, unhandled first: `{ questions, hasMore }`. |
| `PATCH /admin/questions/:id` | Body `{ status: "new"\|"done" }`. |
| `DELETE /admin/questions/:id` | Deletes one saved question. |
| `GET /heartbeat` | `{status:"ok"}` when the database answers; used by the frontend status line. |

After each answer a second short model call decides whether it was `answered`, `partial`, `missing` or `off_topic`. Partial and missing questions are saved in `chat_questions` (emails and phone numbers masked, no IP) so the knowledge can be improved.

The `/admin` routes need `Authorization: Bearer <Supabase access token>`. The Worker checks the token's signature with the project's public keys and accepts one user only (`ADMIN_USER_ID` in `src/config.js`): `401` when not signed in, `403` for anyone else.

Config lives in `wrangler.jsonc` (`vars`): allowed origins, `CHAT_MODEL`, `THINKING` (`off` = faster, cheaper answers). The daily neuron cap and search sizes are in `src/config.js`.

## Local development

```bash
npm install
cp .dev.vars.example .dev.vars   # fill in the values
npm run dev                      # http://localhost:8787
npx wrangler dev --test-scheduled  # then open /__scheduled to run the cron once
```

Workers AI always runs remotely, so local `/chat` calls spend the free daily quota (10,000 neurons, about 2–12 per question).

## Updating the knowledge

1. Edit `knowledge.json` (each item: `id`, `type`, `content`, optional `group`, `tags`, `priority`).
2. `npm run seed` — embeds every item, upserts it into `documents_v2` and removes ids that were deleted from the file.

The tables and search function are in `sql/schema.sql` (run in the Supabase SQL editor, again after each change and before deploying; safe to re-run).

## Deploy

Manual only: GitHub Actions → **Deploy Worker** → *Run workflow* (runs `wrangler deploy` from `main`). Merging to `main` does not deploy.

Secrets, set once per environment:

```bash
npx wrangler secret put SUPABASE_URL
npx wrangler secret put SUPABASE_SECRET_KEY
```

## History

The first version (Express + Groq on a Hugging Face Space, kept alive by a GitHub Actions ping) is kept in [`legacy/express-hf/`](legacy/express-hf/LEGACY.md).
