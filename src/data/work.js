// All portfolio items, assembled from src/cms/*.json (edited in /admin) with image sizes measured at build.
import social from "../cms/social.json";
import brandsFile from "../cms/brands.json";
import printFile from "../cms/print.json";
import uiFile from "../cms/ui.json";
import { sized, dims } from "./dims.js";

const list = (a) => (a || []).map((x) => sized(typeof x === "string" ? x : x.src));

const socialCats = social.categories.map((cat) => ({
  key: cat.key, name: cat.name, nameAr: cat.nameAr,
  clients: (cat.clients || []).map((c) => {
    const feed = list(c.feed), stories = list(c.stories);
    return {
      slug: c.slug, name: c.name, nameAr: c.nameAr, tag: c.tag, tagAr: c.tagAr, logo: c.logo || "", logoBg: c.logoBg || "#fff",
      feed, stories, items: [...stories, ...feed],
      carousels: (c.carousels || []).map((cr) => ({ en: cr.en, ar: cr.ar, slides: list(cr.slides) })),
    };
  }),
}));

const book = (b) => {
  const pages = (b.pages || []).map((p) => ({
    ...sized(p.src),
    links: (p.links || []).map((l) => {
      const o = { box: [+l.x, +l.y, +l.w, +l.h] };
      if (l.uri) o.uri = l.uri; else if (l.page !== null && l.page !== undefined && l.page !== "") o.page = +l.page;
      return o;
    }),
  }));
  return { slug: b.slug, name: b.name, nameAr: b.nameAr, tag: b.tag, tagAr: b.tagAr, rtl: !!b.rtl, interactive: pages.some((p) => p.links.length), pages };
};
const print = (printFile.books || []).map(book);
// company profiles library (same flip-book format) and roll-up banners
const profiles = (printFile.profiles || []).map(book);
const rollups = (printFile.rollups || []).map((r) => ({ name: r.name, nameAr: r.nameAr, ...sized(r.src) }));
const billboards = (printFile.billboards || []).map((r) => ({ name: r.name, nameAr: r.nameAr, kind: r.kind, kindAr: r.kindAr, ...sized(r.src) }));

const ui = uiFile.sites.map((u) => ({
  slug: u.slug, name: u.name, nameAr: u.nameAr, tag: u.tag, tagAr: u.tagAr, url: u.url,
  ...sized(u.desktop), mobile: sized(u.mobile),
}));

const store = { shatta: Object.fromEntries(Object.entries(printFile.store || {}).map(([k, src]) => [k, sized(src)])) };

export default {
  socialCats,
  branding: brandsFile.brands.map((b) => ({ slug: b.slug, name: b.name_en, nameAr: b.name_ar })),
  print, profiles, rollups, billboards, ui, store,
};
export { dims };
