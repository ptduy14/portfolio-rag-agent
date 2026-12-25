import { DurableObject } from "cloudflare:workers";

// One counter for the whole Worker; resets when the UTC date changes.
export class DailyCap extends DurableObject {
  async increment() {
    const today = new Date().toISOString().slice(0, 10);
    const state = (await this.ctx.storage.get("state")) || {};
    const count = state.day === today ? state.count + 1 : 1;
    await this.ctx.storage.put("state", { day: today, count });
    return count;
  }
}

// Returns null when allowed, or the scope that blocked the request ("ip" | "daily").
export async function checkLimits(request, env) {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const { success } = await env.IP_LIMITER.limit({ key: ip });
  if (!success) return "ip";

  const cap = env.DAILY_CAP.get(env.DAILY_CAP.idFromName("global"));
  const used = await cap.increment();
  return used > Number(env.DAILY_LIMIT) ? "daily" : null;
}
