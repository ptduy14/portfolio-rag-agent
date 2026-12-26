import { MAX_HISTORY_CHARS, MAX_HISTORY_MESSAGES, MAX_MESSAGE_CHARS, missingConfig } from "./config.js";
import { corsHeaders, json } from "./http.js";
import { streamReply } from "./llm.js";
import { systemPrompt } from "./prompt.js";
import { checkLimits, isQuotaError } from "./rate-limit.js";
import { retrieve } from "./retrieval.js";
import { pingDatabase } from "./supabase.js";

export { DailyCap } from "./rate-limit.js";

function parseChat(body) {
  const message = typeof body?.message === "string" ? body.message.trim() : "";
  if (!message) return { error: "message_required" };
  if (message.length > MAX_MESSAGE_CHARS) return { error: "message_too_long" };

  const history = (Array.isArray(body.history) ? body.history : [])
    .filter((m) => (m?.role === "user" || m?.role === "assistant") && typeof m.content === "string")
    .slice(-MAX_HISTORY_MESSAGES)
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_HISTORY_CHARS) }));
  return { message, history };
}

async function handleChat(request, env, ctx, cors) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "invalid_json" }, 400, cors);
  }
  const input = parseChat(body);
  if (input.error) return json({ error: input.error }, 400, cors);

  const blocked = await checkLimits(request, env);
  if (blocked) return json({ error: "rate_limited", scope: blocked }, 429, cors);

  const docs = await retrieve(env, input.message, input.history);
  const messages = [
    { role: "system", content: systemPrompt(docs, input.message) },
    ...input.history,
    { role: "user", content: input.message },
  ];
  const stream = await streamReply(env, ctx, messages, docs);
  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", ...cors },
  });
}

async function handleHeartbeat(env, cors) {
  try {
    await pingDatabase(env);
    return json({ status: "ok" }, 200, cors);
  } catch (err) {
    console.error("heartbeat:", err.message);
    return json({ status: "db_unreachable" }, 503, cors);
  }
}

export default {
  async fetch(request, env, ctx) {
    const cors = corsHeaders(request, env);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

    const missing = missingConfig(env);
    if (missing.length) {
      console.error("missing config:", missing.join(", "));
      return json({ error: "misconfigured" }, 500, cors);
    }

    const { pathname } = new URL(request.url);
    try {
      if (pathname === "/heartbeat" && request.method === "GET") return await handleHeartbeat(env, cors);
      if (pathname === "/chat" && request.method === "POST") return await handleChat(request, env, ctx, cors);
      return json({ error: "not_found" }, 404, cors);
    } catch (err) {
      console.error(pathname, err.message);
      if (isQuotaError(err)) return json({ error: "rate_limited", scope: "daily" }, 429, cors);
      return json({ error: "internal_error" }, 500, cors);
    }
  },

  async scheduled(event, env) {
    try {
      await pingDatabase(env);
      console.log("keep-alive ok", event.cron);
    } catch (err) {
      console.error("keep-alive failed:", err.message);
      throw err; // marks the cron run as failed in the dashboard
    }
  },
};
