import { handleAdmin } from "./admin.js";
import { MAX_HISTORY_CHARS, MAX_HISTORY_MESSAGES, MAX_MESSAGE_CHARS, missingConfig } from "./config.js";
import { corsHeaders, json, readJson } from "./http.js";
import { streamReply } from "./llm.js";
import { systemPrompt } from "./prompt.js";
import { parseFeedback } from "./questions.js";
import { checkLimits, feedbackAllowed, isQuotaError } from "./rate-limit.js";
import { retrieve } from "./retrieval.js";
import { pingDatabase, saveQuestion } from "./supabase.js";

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
  const body = await readJson(request);
  if (body === undefined) return json({ error: "invalid_json" }, 400, cors);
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
  const turn = {
    id: crypto.randomUUID(),
    question: input.message,
    context: input.history.filter((m) => m.role === "user").at(-1)?.content,
  };
  const stream = await streamReply(env, ctx, messages, turn);
  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", ...cors },
  });
}

// Visitor rating of one answer; the pair is sent back because answered questions are not stored.
async function handleFeedback(request, env, cors) {
  if (!(await feedbackAllowed(request, env))) return json({ error: "rate_limited", scope: "ip" }, 429, cors);
  const feedback = parseFeedback(await readJson(request));
  if (!feedback) return json({ error: "invalid_feedback" }, 400, cors);
  await saveQuestion(env, feedback);
  return json({ status: "ok" }, 200, cors);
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
      if (pathname === "/feedback" && request.method === "POST") return await handleFeedback(request, env, cors);
      if (pathname.startsWith("/admin/")) return await handleAdmin(request, env, pathname, cors);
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
