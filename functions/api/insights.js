// GET /api/insights?days=7|30|90  → JSON for /admin/insights.html
// Visits come from Cloudflare Web Analytics (GraphQL API); site events come from the STATS KV namespace (see track.js).
// Protect /admin/* and /api/insights with Cloudflare Access (HOSTING.md). As a second lock this function refuses
// requests that did not pass through Access, unless the env var ALLOW_NO_ACCESS = "1".
// Env vars (Pages → Settings → Variables): CF_API_TOKEN (Account Analytics: Read), CF_ACCOUNT_ID, CF_SITE_TAG.

const GQL = "https://api.cloudflare.com/client/v4/graphql";
const QUERY = `query($acc: String!, $site: String!, $from: Date!, $to: Date!) {
  viewer { accounts(filter: { accountTag: $acc }) {
    byDay: rumPageloadEventsAdaptiveGroups(limit: 400, filter: { siteTag: $site, date_geq: $from, date_leq: $to }, orderBy: [date_ASC]) { count sum { visits } dimensions { date } }
    pages: rumPageloadEventsAdaptiveGroups(limit: 12, filter: { siteTag: $site, date_geq: $from, date_leq: $to }, orderBy: [count_DESC]) { count dimensions { requestPath } }
    countries: rumPageloadEventsAdaptiveGroups(limit: 12, filter: { siteTag: $site, date_geq: $from, date_leq: $to }, orderBy: [count_DESC]) { count dimensions { countryName } }
    devices: rumPageloadEventsAdaptiveGroups(limit: 6, filter: { siteTag: $site, date_geq: $from, date_leq: $to }, orderBy: [count_DESC]) { count dimensions { deviceType } }
    referrers: rumPageloadEventsAdaptiveGroups(limit: 12, filter: { siteTag: $site, date_geq: $from, date_leq: $to }, orderBy: [count_DESC]) { count dimensions { refererHost } }
    browsers: rumPageloadEventsAdaptiveGroups(limit: 6, filter: { siteTag: $site, date_geq: $from, date_leq: $to }, orderBy: [count_DESC]) { count dimensions { userAgentBrowser } }
  } }
}`;

const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

export async function onRequestGet({ request, env }) {
  if (env.ALLOW_NO_ACCESS !== "1" && !request.headers.get("cf-access-authenticated-user-email")) return json({ error: "locked" }, 401);
  const days = Math.min(Math.max(parseInt(new URL(request.url).searchParams.get("days") || "30", 10) || 30, 1), 365);
  const to = new Date(), from = new Date(Date.now() - (days - 1) * 864e5);
  const d = (x) => x.toISOString().slice(0, 10);
  const out = { days, from: d(from), to: d(to), visits: null, events: null };

  if (env.CF_API_TOKEN && env.CF_ACCOUNT_ID && env.CF_SITE_TAG) {
    const r = await fetch(GQL, {
      method: "POST",
      headers: { authorization: `Bearer ${env.CF_API_TOKEN}`, "content-type": "application/json" },
      body: JSON.stringify({ query: QUERY, variables: { acc: env.CF_ACCOUNT_ID, site: env.CF_SITE_TAG, from: d(from), to: d(to) } }),
    });
    const g = await r.json().catch(() => ({}));
    const a = g?.data?.viewer?.accounts?.[0];
    if (a) {
      const pick = (rows, k) => (rows || []).map((x) => ({ name: x.dimensions[k] || "(direct)", count: x.count }));
      out.visits = {
        byDay: (a.byDay || []).map((x) => ({ date: x.dimensions.date, views: x.count, visits: x.sum?.visits ?? 0 })),
        pages: pick(a.pages, "requestPath"), countries: pick(a.countries, "countryName"), devices: pick(a.devices, "deviceType"),
        referrers: pick(a.referrers, "refererHost"), browsers: pick(a.browsers, "userAgentBrowser"),
      };
    } else out.visitsError = g?.errors?.[0]?.message || `HTTP ${r.status}`;
  }

  if (env.STATS) {
    const totals = {}, byDay = {};
    let cursor;
    do {
      const page = await env.STATS.list({ prefix: "e:", cursor });
      for (const k of page.keys) {
        const [, day, ...rest] = k.name.split(":"); const ev = rest.join(":");
        if (day < out.from) continue;
        const n = parseInt((await env.STATS.get(k.name)) || "0", 10);
        totals[ev] = (totals[ev] || 0) + n; byDay[day] = (byDay[day] || 0) + n;
      }
      cursor = page.list_complete ? undefined : page.cursor;
    } while (cursor);
    out.events = { totals, byDay };
  }
  return json(out);
}
