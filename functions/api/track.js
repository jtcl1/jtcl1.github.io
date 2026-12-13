// POST /api/track  { e: "cv_download" | "link:LinkedIn" | ... }
// Counts site events per day in the STATS KV namespace (bound in Cloudflare Pages → Settings → Functions → KV bindings).
// No cookies, no IPs, no personal data: only "event X happened N times on day D".
const ALLOWED = /^[a-z0-9_:.\- ]{1,60}$/i;

export async function onRequestPost({ request, env }) {
  if (!env.STATS) return new Response(null, { status: 204 }); // not configured yet: accept silently
  let e = "";
  try { e = (await request.text()).trim(); if (e.startsWith("{")) e = JSON.parse(e).e || ""; } catch { /* ignore */ }
  if (!ALLOWED.test(e)) return new Response("bad event", { status: 400 });
  const day = new Date().toISOString().slice(0, 10);
  const key = `e:${day}:${e}`;
  const n = parseInt((await env.STATS.get(key)) || "0", 10) + 1;
  await env.STATS.put(key, String(n), { expirationTtl: 60 * 60 * 24 * 400 }); // keep ~13 months
  return new Response(null, { status: 204 });
}
export const onRequestGet = () => new Response("POST only", { status: 405 });
