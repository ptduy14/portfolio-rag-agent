import { ADMIN_USER_ID } from "./config.js";

const KEYS_REFRESH_MS = 60_000; // an unknown key id triggers a reload, at most this often
const keyCache = { url: null, keys: [], loadedAt: 0 };

const bytesOf = (part) => Uint8Array.from(atob(part.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const parsePart = (part) => JSON.parse(new TextDecoder().decode(bytesOf(part)));

async function publicKey(issuer, kid) {
  const url = `${issuer}/.well-known/jwks.json`;
  const find = () => (keyCache.url === url ? keyCache.keys.find((k) => k.kid === kid && k.kty === "EC") : undefined);
  const fresh = keyCache.url === url && Date.now() - keyCache.loadedAt < KEYS_REFRESH_MS;
  if (find() || fresh) return find();

  const res = await fetch(url);
  if (!res.ok) throw new Error(`jwks ${res.status}`);
  Object.assign(keyCache, { url, keys: (await res.json()).keys || [], loadedAt: Date.now() });
  return find();
}

// Returns the claims of a valid Supabase access token, or null.
async function verifyToken(token, issuer) {
  const [head, payload, signature, extra] = token.split(".");
  if (!signature || extra !== undefined) return null;
  let header, claims, signed;
  try {
    header = parsePart(head);
    claims = parsePart(payload);
    signed = bytesOf(signature);
  } catch {
    return null;
  }
  if (header?.alg !== "ES256") return null;

  const jwk = await publicKey(issuer, header.kid);
  if (!jwk) return null;
  const algorithm = { name: "ECDSA", namedCurve: "P-256" };
  const { kty, crv, x, y } = jwk;
  const key = await crypto.subtle.importKey("jwk", { kty, crv, x, y }, algorithm, false, ["verify"]);
  const data = new TextEncoder().encode(`${head}.${payload}`);
  if (!(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, signed, data))) return null;

  const current = claims?.iss === issuer && claims.aud === "authenticated" && claims.exp > Date.now() / 1000;
  return current ? claims : null;
}

// Returns null when the request comes from the signed-in owner, or the reason it is refused.
export async function refuseAdmin(request, env) {
  const token = request.headers.get("Authorization")?.match(/^Bearer (\S+)$/)?.[1];
  const claims = token && (await verifyToken(token, `${env.SUPABASE_URL.replace(/\/+$/, "")}/auth/v1`));
  if (!claims) return { error: "not_signed_in", status: 401 };
  if (claims.sub !== ADMIN_USER_ID) return { error: "not_admin", status: 403 };
  return null;
}
