import { MAX_OUTPUT_TOKENS, NEURONS_IF_UNKNOWN } from "./config.js";
import { TOOLS, TOOL_REPLIES } from "./prompt.js";
import { reviewAnswer } from "./questions.js";
import { isQuotaError, recordNeurons } from "./rate-limit.js";
import { sourcesOf } from "./sources.js";

const encoder = new TextEncoder();
const sse = (event, data) => encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

async function startModel(env, messages) {
  const input = { messages, tools: TOOLS, max_tokens: MAX_OUTPUT_TOKENS, temperature: 0.4, stream: true };
  if (env.THINKING !== "on") input.chat_template_kwargs = { enable_thinking: false };
  try {
    return await env.AI.run(env.CHAT_MODEL, input);
  } catch (err) {
    if (isQuotaError(err)) throw err;
    // A malformed tool call can fail the whole request; answering without tools beats an error.
    console.warn("model call failed, retrying without tools:", err.message);
    delete input.tools;
    return env.AI.run(env.CHAT_MODEL, input);
  }
}

// Re-emits the provider's OpenAI-style stream as our own events (token, tool, sources, done, saved, error),
// so the frontend never depends on one provider's format and never sees reasoning text.
async function pump(env, upstream, writer, docs, turn) {
  const reader = upstream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let answer = "";
  let tool = null;
  let neurons = null;
  let finished = false;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newline;
      while ((newline = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (payload === "[DONE]") continue;
        let event;
        try {
          event = JSON.parse(payload);
        } catch {
          continue;
        }
        const delta = event.choices?.[0]?.delta || {};
        if (delta.content) {
          answer += delta.content;
          await writer.write(sse("token", { text: delta.content }));
        }
        const name = delta.tool_calls?.[0]?.function?.name;
        if (name && !tool && TOOL_REPLIES[name]) {
          tool = name;
          await writer.write(sse("tool", { name }));
        }
        if (event.usage?.neurons != null) neurons = event.usage.neurons;
      }
    }
    if (!answer && tool) await writer.write(sse("token", { text: TOOL_REPLIES[tool] }));
    await writer.write(sse("sources", { sources: tool ? [] : sourcesOf(docs, answer) }));
    await writer.write(sse("done", { id: turn.id, neurons }));
    finished = true;
  } catch (err) {
    // Also reached when the visitor closes the page, where writing fails too.
    console.error("stream failed:", err?.message);
    await reader.cancel().catch(() => {});
    await writer.write(sse("error", { error: "stream_failed" })).catch(() => {});
  }
  await recordNeurons(env, neurons ?? NEURONS_IF_UNKNOWN).catch((err) => console.error("neuron count failed:", err.message));

  // The visitor already has the answer; if this fails only the saved copy is lost.
  if (finished && answer && !tool) {
    try {
      if (await reviewAnswer(env, { ...turn, answer })) await writer.write(sse("saved", { id: turn.id })).catch(() => {});
    } catch (err) {
      console.error("review failed:", err.message);
    }
  }
  await writer.close().catch(() => {});
}

export async function streamReply(env, ctx, messages, docs, turn) {
  const upstream = await startModel(env, messages);
  const { readable, writable } = new TransformStream();
  ctx.waitUntil(pump(env, upstream, writable.getWriter(), docs, turn));
  return readable;
}
