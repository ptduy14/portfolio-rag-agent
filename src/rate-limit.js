import { DurableObject } from "cloudflare:workers";
import { DAILY_NEURON_LIMIT } from "./config.js";

// Neurons spent today by the whole Worker; resets with Cloudflare's quota at 00:00 UTC.
export class DailyCap extends DurableObject {
  async spent() {
    const state = await this.ctx.storage.get("state");
    return state?.day === today() ? state.neurons || 0 : 0;
  }

  async add(neurons) {
    const total = (await this.spent()) + neurons;
    await this.ctx.storage.put("state", { day: today(), neurons: total });
  }
}

const today = () => new Date().toISOString().slice(0, 10);
const dailyCap = (env) => env.DAILY_CAP.get(env.DAILY_CAP.idFromName("global"));

export const recordNeurons = (env, neurons) => dailyCap(env).add(neurons);

// Workers AI error 3036: the account's free neurons for today are gone.
export const isQuotaError = (err) => /\b3036\b|daily free allocation/i.test(err?.message || "");

const ipOf = (request) => request.headers.get("CF-Connecting-IP") || "unknown";

export async function feedbackAllowed(request, env) {
  const { success } = await env.IP_LIMITER.limit({ key: `feedback:${ipOf(request)}` });
  return success;
}

// Returns null when allowed, or the scope that blocked the request ("ip" | "daily").
export async function checkLimits(request, env) {
  const { success } = await env.IP_LIMITER.limit({ key: ipOf(request) });
  if (!success) return "ip";

  return (await dailyCap(env).spent()) >= DAILY_NEURON_LIMIT ? "daily" : null;
}
