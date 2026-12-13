// /sitemap.xml: home, links page and every client page (new clients added in /admin appear automatically).
import work from "../data/work.js";

export function GET({ site }) {
  const base = (site?.href || "https://jtcl1.com/").replace(/\/$/, "");
  const today = new Date().toISOString().slice(0, 10);
  const urls = ["/", "/links", ...work.socialCats.flatMap((c) => c.clients.map((cl) => `/work/${cl.slug}/`))];
  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
    .map((u) => `  <url><loc>${base}${u}</loc><lastmod>${today}</lastmod><priority>${u === "/" ? "1.0" : u === "/links" ? "0.8" : "0.6"}</priority></url>`)
    .join("\n")}\n</urlset>\n`;
  return new Response(body, { headers: { "content-type": "application/xml; charset=utf-8" } });
}
