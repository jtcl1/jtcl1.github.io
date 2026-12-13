// Interactive brand case studies, from src/cms/brands.json (edited in /admin). Order there = order on the site.
import brandsFile from "../cms/brands.json";

export const brandCases = Object.fromEntries(
  brandsFile.brands.map((b) => {
    const c = {
      name: { en: b.name_en, ar: b.name_ar },
      tag: { en: b.tag_en, ar: b.tag_ar },
      logo: b.logo,
      hero: b.hero || "#ffffff",
      colors: b.colors || [],
      notes: (b.notes || []).map((n) => ({ ...n, x: +n.x, y: +n.y, lx: +n.lx, ly: +n.ly })),
      idea: { en: b.idea_en, ar: b.idea_ar },
      versions: (b.versions || []).map((v) => v.src),
      apps: (b.apps || []).map((a) => a.src),
      appNames: { en: (b.apps || []).map((a) => a.en), ar: (b.apps || []).map((a) => a.ar) },
    };
    if (b.ink) c.ink = b.ink;
    if (b.heroLogo) c.heroLogo = b.heroLogo;
    const L = b.live;
    if (L?.enabled) {
      c.live = {
        title: { en: L.title_en, ar: L.title_ar },
        text: { en: L.text_en, ar: L.text_ar },
        stats: L.stats || [],
        photos: (L.photos || []).map((p) => p.src),
        captions: { en: (L.photos || []).map((p) => p.en), ar: (L.photos || []).map((p) => p.ar) },
        links: L.links || [],
        credit: { en: L.credit_en, ar: L.credit_ar },
      };
    }
    return [b.slug, c];
  }),
);
